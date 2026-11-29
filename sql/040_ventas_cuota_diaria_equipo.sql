-- Conserva la cuota registrada y valida el equipo con el alcance de la sesión.
begin;

create or replace function public.current_personal_team_snapshot()
returns table(persona_id uuid,nombres text,apellidos text,puesto text,tienda_id uuid,tienda_nombre text,is_active boolean,puede_vender boolean,estado_laboral text)
language plpgsql security definer set search_path=public,pg_temp as $$
declare v_role text; v_persona uuid;
begin
 select authz.role,up.persona_id into v_role,v_persona from public.current_employee_authorization() authz join public.user_profiles up on up.user_id=auth.uid() and up.role=authz.role where authz.persona_active and authz.authorization_active;
 if v_role is null then raise exception 'PERSONAL_ACCESS_REQUIRED' using errcode='42501'; end if;
 if v_role='owner' then
  return query with assignments as (select ts.persona_id,ts.tienda_id from public.tienda_supervisores ts where ts.valid_to is null and ts.persona_id is not null union select tp.persona_id,tp.tienda_id from public.tienda_promotores tp where tp.valid_to is null)
  select p.id,p.nombres,p.apellidos,pu.nombre,t.id,t.nombre,p.is_active,p.puede_vender,p.estado_laboral from public.personas p join public.puestos pu on pu.id=p.puesto_id left join assignments a on a.persona_id=p.id left join public.tiendas t on t.id=a.tienda_id order by p.apellidos,p.nombres,t.nombre;
  return;
 end if;
 if v_role<>'supervisor' then raise exception 'PERSONAL_ACCESS_REQUIRED' using errcode='42501'; end if;
 return query with assigned_stores as (select ts.tienda_id from public.tienda_supervisores ts where ts.valid_to is null and (ts.persona_id=v_persona or ts.user_id=auth.uid())), team as (select ts.persona_id,ts.tienda_id from public.tienda_supervisores ts join assigned_stores own on own.tienda_id=ts.tienda_id where ts.valid_to is null and ts.persona_id is not null union select tp.persona_id,tp.tienda_id from public.tienda_promotores tp join assigned_stores own on own.tienda_id=tp.tienda_id where tp.valid_to is null)
 select p.id,p.nombres,p.apellidos,pu.nombre,t.id,t.nombre,p.is_active,p.puede_vender,p.estado_laboral from team a join public.personas p on p.id=a.persona_id join public.puestos pu on pu.id=p.puesto_id join public.tiendas t on t.id=a.tienda_id order by p.apellidos,p.nombres,t.nombre;
end $$;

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
      false,
      null,
      null,
      now()
    );

    v_count := v_count + 1;
  end loop;

  if v_count = 0 then
    raise exception 'DAILY_TEAM_REQUIRED';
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

create or replace function public.save_daily_store_quota(
  p_fecha date,
  p_cuota_amt numeric,
  p_cuota_laminas numeric,
  p_cuota_sc_plus numeric
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if p_fecha is null
    or p_cuota_amt is null
    or p_cuota_laminas is null
    or p_cuota_sc_plus is null
    or p_cuota_amt < 0
    or p_cuota_laminas < 0
    or p_cuota_sc_plus < 0
  then
    raise exception 'INVALID_DAILY_TARGETS';
  end if;

  perform pg_advisory_xact_lock(hashtext('cuota_tienda_diaria'), p_fecha - date '2000-01-01');

  if exists (
    select 1
    from public.jornadas_venta
    where fecha = p_fecha
      and configurada = true
  ) then
    raise exception 'QUOTA_DAY_LOCKED';
  end if;

  insert into public.cuotas_tienda_diarias(
    fecha,
    cuota_amt,
    cuota_laminas,
    cuota_sc_plus,
    origen,
    updated_at
  )
  values (
    p_fecha,
    round(p_cuota_amt, 2),
    round(p_cuota_laminas, 2),
    round(p_cuota_sc_plus, 2),
    'manual',
    now()
  )
  on conflict (fecha) do update
  set
    cuota_amt = excluded.cuota_amt,
    cuota_laminas = excluded.cuota_laminas,
    cuota_sc_plus = excluded.cuota_sc_plus,
    origen = 'manual',
    updated_at = now()
  returning id into v_id;

  return v_id;
end;
$function$;

insert into public.app_sql_versions(version, name)
values (40, 'ventas_cuota_diaria_equipo')
on conflict (version) do nothing;

notify pgrst, 'reload schema';
commit;
