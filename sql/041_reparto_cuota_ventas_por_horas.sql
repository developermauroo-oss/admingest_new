-- Guarda el peso del reparto con la jornada. NULL representa reparto equitativo.
begin;

alter table public.jornada_personal
  add column if not exists minutos_pdv smallint
    check (minutos_pdv between 1 and 720);

create or replace function public.open_sales_day(
  p_fecha date,
  p_cuota_amt numeric,
  p_cuota_laminas numeric,
  p_cuota_sc_plus numeric,
  p_equipo jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_jornada_id uuid;
  v_estado text;
  v_configurada boolean;
  v_member jsonb;
  v_persona_id uuid;
  v_hora time;
  v_salida time;
  v_minutos_pdv integer;
  v_por_horas boolean;
  v_vendedores integer := 0;
  v_vende_hoy boolean;
  v_puede_vender boolean;
  v_is_active boolean;
  v_estado_laboral text;
  v_quota public.cuotas_tienda_diarias%rowtype;
  v_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if p_fecha is null or p_fecha <> (timezone('America/Lima', now()))::date then
    raise exception 'ONLY_CURRENT_DAY';
  end if;

  if p_cuota_amt is null
    or p_cuota_laminas is null
    or p_cuota_sc_plus is null
    or p_cuota_amt < 0
    or p_cuota_laminas < 0
    or p_cuota_sc_plus < 0
  then
    raise exception 'INVALID_DAILY_TARGETS';
  end if;

  if jsonb_typeof(p_equipo) is distinct from 'array' then
    raise exception 'DAILY_TEAM_REQUIRED';
  end if;

  if jsonb_array_length(p_equipo) = 0 then
    raise exception 'DAILY_TEAM_REQUIRED';
  end if;

  select exists (
    select 1 from jsonb_array_elements(p_equipo) as member(value)
    where member.value ? 'hora_salida'
  ) into v_por_horas;

  -- Comparte el bloqueo por fecha con el guardado desde Cuota diaria.
  perform pg_advisory_xact_lock(hashtext('cuota_tienda_diaria'), p_fecha - date '2000-01-01');

  select * into v_quota
  from public.cuotas_tienda_diarias
  where fecha = p_fecha;

  select id, estado, configurada
  into v_jornada_id, v_estado, v_configurada
  from public.jornadas_venta
  where fecha = p_fecha
  limit 1
  for update;

  if v_jornada_id is not null then
    if v_estado = 'cerrada' then
      raise exception 'DAY_ALREADY_CLOSED';
    end if;

    if v_configurada then
      raise exception 'DAY_ALREADY_CONFIGURED';
    end if;
  else
    if exists (
      select 1
      from public.jornadas_venta
      where estado = 'abierta'
    ) then
      raise exception 'ANOTHER_DAY_OPEN';
    end if;

    insert into public.jornadas_venta(
      fecha,
      estado,
      configurada,
      cuota_amt,
      cuota_laminas,
      cuota_sc_plus
    )
    values (
      p_fecha,
      'abierta',
      false,
      0,
      0,
      0
    )
    returning id into v_jornada_id;
  end if;

  delete from public.jornada_personal
  where jornada_id = v_jornada_id;

  for v_member in
    select value from jsonb_array_elements(p_equipo)
  loop
    begin
      v_persona_id := (v_member->>'persona_id')::uuid;
      v_hora := (v_member->>'hora_ingreso')::time;
      v_salida := (v_member->>'hora_salida')::time;
      v_vende_hoy := coalesce((v_member->>'vende_hoy')::boolean, false);
    exception
      when others then
        raise exception 'INVALID_TEAM_MEMBER';
    end;

    if v_persona_id is null or v_hora is null
      or v_hora < time '09:00'
      or v_hora > time '19:00'
    then
      raise exception 'INVALID_ENTRY_TIME';
    end if;

    if v_por_horas then
      if v_salida is null
        or least(v_salida, time '22:00') <= greatest(v_hora, time '10:00')
      then
        raise exception 'INVALID_STORE_TIME';
      end if;
      v_minutos_pdv := floor(extract(epoch from (
        least(v_salida, time '22:00') - greatest(v_hora, time '10:00')
      )) / 60)::integer;
      if v_minutos_pdv = 0 then
        raise exception 'INVALID_STORE_TIME';
      end if;
    end if;

    if exists (
      select 1
      from public.jornada_personal
      where jornada_id = v_jornada_id
        and persona_id = v_persona_id
    ) then
      raise exception 'DUPLICATE_TEAM_MEMBER';
    end if;

    select puede_vender, is_active, estado_laboral
    into v_puede_vender, v_is_active, v_estado_laboral
    from public.current_personal_team_snapshot() as team
    where team.persona_id = v_persona_id
    limit 1;

    if not found then
      raise exception 'PERSON_OUTSIDE_SALES_TEAM';
    end if;

    if not v_is_active then
      raise exception 'PERSON_NOT_ACTIVE';
    end if;

    if v_estado_laboral = 'vacaciones' then
      raise exception 'PERSON_ON_VACATION';
    end if;

    if v_vende_hoy and not v_puede_vender then
      raise exception 'PERSON_CANNOT_SELL';
    end if;

    insert into public.jornada_personal(
      jornada_id,
      persona_id,
      disponible,
      vende_hoy,
      hora_ingreso_programada,
      minutos_pdv,
      en_turno,
      inicio_turno,
      fin_turno,
      updated_at
    )
    values (
      v_jornada_id,
      v_persona_id,
      true,
      v_vende_hoy,
      v_hora,
      v_minutos_pdv,
      false,
      null,
      null,
      now()
    );

    v_count := v_count + 1;
    if v_vende_hoy then
      v_vendedores := v_vendedores + 1;
    end if;
  end loop;

  if v_count = 0 then
    raise exception 'DAILY_TEAM_REQUIRED';
  end if;

  if v_vendedores = 0 and (
    coalesce(v_quota.cuota_amt, round(p_cuota_amt, 2)) > 0
    or coalesce(v_quota.cuota_laminas, round(p_cuota_laminas, 2)) > 0
    or coalesce(v_quota.cuota_sc_plus, round(p_cuota_sc_plus, 2)) > 0
  ) then
    raise exception 'DAILY_SELLER_REQUIRED';
  end if;

  update public.jornadas_venta
  set
    configurada = true,
    cuota_amt = coalesce(v_quota.cuota_amt, round(p_cuota_amt, 2)),
    cuota_laminas = coalesce(v_quota.cuota_laminas, round(p_cuota_laminas, 2)),
    cuota_sc_plus = coalesce(v_quota.cuota_sc_plus, round(p_cuota_sc_plus, 2))
  where id = v_jornada_id;

  return v_jornada_id;
end;
$function$;

insert into public.app_sql_versions(version, name)
values (41, 'reparto_cuota_ventas_por_horas')
on conflict (version) do nothing;

notify pgrst, 'reload schema';
commit;
