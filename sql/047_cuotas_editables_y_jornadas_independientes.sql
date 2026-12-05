-- Quotas remain editable and pending closures are kept as separate journeys.
begin;

-- fecha retains its unique constraint.
drop index if exists public.jornadas_venta_single_open_idx;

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

  if not exists (
    select 1 from public.current_employee_authorization() a
    where a.persona_active and a.authorization_active
      and a.role in ('owner', 'supervisor')
  ) then
    raise exception 'QUOTA_WRITE_REQUIRED' using errcode = '42501';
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

  update public.jornadas_venta
  set cuota_amt = round(p_cuota_amt, 2),
      cuota_laminas = round(p_cuota_laminas, 2),
      cuota_sc_plus = round(p_cuota_sc_plus, 2)
  where fecha = p_fecha and estado = 'abierta' and configurada;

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

create or replace function public.save_monthly_commercial_cycle(
  p_ciclo_id uuid,
  p_fecha_inicio date,
  p_semanas integer,
  p_cuota_hhp_fp numeric,
  p_cuota_hhp_mass numeric,
  p_cuota_tabs numeric,
  p_cuota_acc numeric,
  p_cuota_sc_plus numeric,
  p_cuota_laminas numeric,
  p_cuota_ar_pct numeric,
  p_cuota_eco_pct numeric,
  p_personal jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_id uuid;
  v_dias integer;
  v_previous_team uuid[];
  v_fin date;
  v_item jsonb;
  v_persona_id uuid;
  v_persona_dias integer;
  v_total_persona_dias integer := 0;
  v_seen uuid[] := array[]::uuid[];
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not exists (
    select 1 from public.current_employee_authorization() a
    where a.persona_active and a.authorization_active
      and a.role in ('owner', 'supervisor')
  ) then
    raise exception 'QUOTA_WRITE_REQUIRED' using errcode = '42501';
  end if;

  if p_fecha_inicio is null or p_semanas is null or p_semanas not in (4, 5) then
    raise exception 'INVALID_COMMERCIAL_CYCLE';
  end if;

  v_dias := p_semanas * 7;
  v_fin := p_fecha_inicio + (v_dias - 1);

  if p_cuota_hhp_fp is null
    or p_cuota_hhp_mass is null
    or p_cuota_tabs is null
    or p_cuota_acc is null
    or p_cuota_sc_plus is null
    or p_cuota_laminas is null
    or p_cuota_ar_pct is null
    or p_cuota_eco_pct is null
    or p_cuota_hhp_fp < 0
    or p_cuota_hhp_mass < 0
    or p_cuota_tabs < 0
    or p_cuota_acc < 0
    or p_cuota_sc_plus < 0
    or p_cuota_laminas < 0
    or p_cuota_ar_pct < 0
    or p_cuota_ar_pct > 100
    or p_cuota_eco_pct < 0
    or p_cuota_eco_pct > 100
  then
    raise exception 'INVALID_MONTHLY_TARGETS';
  end if;

  if jsonb_typeof(p_personal) <> 'array'
    or jsonb_array_length(p_personal) = 0
  then
    raise exception 'MONTHLY_TEAM_REQUIRED';
  end if;

  perform pg_advisory_xact_lock(hashtext('cuotas_ciclos_comerciales'));

  select coalesce(array_agg(persona_id), array[]::uuid[])
    into v_previous_team
  from public.cuotas_ciclo_personal
  where ciclo_id = p_ciclo_id
    and exists (
      select 1 from public.cuotas_ciclos_comerciales c
      where c.id = p_ciclo_id and (c.created_by = auth.uid() or public.is_owner())
    );

  if exists (
    select 1
    from public.cuotas_ciclos_comerciales c
    where (p_ciclo_id is null or c.id <> p_ciclo_id)
      and daterange(c.fecha_inicio, c.fecha_fin, '[]')
        && daterange(p_fecha_inicio, v_fin, '[]')
  ) then
    raise exception 'COMMERCIAL_CYCLE_OVERLAP';
  end if;

  if p_ciclo_id is null then
    insert into public.cuotas_ciclos_comerciales(
      fecha_inicio,
      fecha_fin,
      semanas,
      dias_comerciales,
      cuota_hhp_fp,
      cuota_hhp_mass,
      cuota_tabs,
      cuota_acc,
      cuota_sc_plus,
      cuota_laminas,
      cuota_ar_pct,
      cuota_eco_pct,
      created_by
    )
    values (
      p_fecha_inicio,
      v_fin,
      p_semanas,
      v_dias,
      round(p_cuota_hhp_fp, 2),
      round(p_cuota_hhp_mass, 2),
      round(p_cuota_tabs, 2),
      round(p_cuota_acc, 2),
      round(p_cuota_sc_plus, 2),
      round(p_cuota_laminas, 2),
      round(p_cuota_ar_pct, 2),
      round(p_cuota_eco_pct, 2),
      auth.uid()
    )
    returning id into v_id;
  else
    update public.cuotas_ciclos_comerciales
    set
      fecha_inicio = p_fecha_inicio,
      fecha_fin = v_fin,
      semanas = p_semanas,
      dias_comerciales = v_dias,
      cuota_hhp_fp = round(p_cuota_hhp_fp, 2),
      cuota_hhp_mass = round(p_cuota_hhp_mass, 2),
      cuota_tabs = round(p_cuota_tabs, 2),
      cuota_acc = round(p_cuota_acc, 2),
      cuota_sc_plus = round(p_cuota_sc_plus, 2),
      cuota_laminas = round(p_cuota_laminas, 2),
      cuota_ar_pct = round(p_cuota_ar_pct, 2),
      cuota_eco_pct = round(p_cuota_eco_pct, 2),
      updated_at = now()
    where id = p_ciclo_id;

    if not found then
      raise exception 'COMMERCIAL_CYCLE_NOT_FOUND';
    end if;

    v_id := p_ciclo_id;
    delete from public.cuotas_ciclo_personal where ciclo_id = v_id;
  end if;

  for v_item in
    select value from jsonb_array_elements(p_personal)
  loop
    begin
      v_persona_id := (v_item->>'persona_id')::uuid;
      v_persona_dias := (v_item->>'dias')::integer;
    exception
      when others then
        raise exception 'INVALID_MONTHLY_TEAM_MEMBER';
    end;

    if v_persona_id = any(v_seen) then
      raise exception 'DUPLICATE_MONTHLY_TEAM_MEMBER';
    end if;

    v_seen := array_append(v_seen, v_persona_id);

    if v_persona_dias < 0 or v_persona_dias > v_dias then
      raise exception 'INVALID_MONTHLY_PERSON_DAYS';
    end if;

    if not (v_persona_id = any(v_previous_team)) and not exists (
      select 1
      from public.current_personal_team_snapshot() p
      where p.persona_id = v_persona_id
        and p.is_active = true
        and p.puede_vender = true
    ) then
      raise exception 'PERSON_NOT_ELIGIBLE_FOR_MONTHLY_QUOTA';
    end if;

    insert into public.cuotas_ciclo_personal(
      ciclo_id,
      persona_id,
      dias_planificados
    )
    values (
      v_id,
      v_persona_id,
      v_persona_dias
    );

    v_total_persona_dias := v_total_persona_dias + v_persona_dias;
  end loop;

  if v_total_persona_dias <= 0 then
    raise exception 'MONTHLY_TEAM_DAYS_REQUIRED';
  end if;

  return v_id;
end;
$function$;

-- Return only the roster of a requested journey, without exposing personnel records.
create or replace function public.sales_day_roster(p_jornada_id uuid)
returns table(id uuid, nombre text, puesto text)
language sql
stable
security definer
set search_path = ''
as $function$
  select p.id, trim(concat_ws(' ', p.nombres, p.apellidos)), coalesce(pu.nombre, 'Personal')
  from public.jornada_personal jp
  join public.personas p on p.id = jp.persona_id
  left join public.puestos pu on pu.id = p.puesto_id
  where jp.jornada_id = p_jornada_id
    and exists (
      select 1 from public.user_profiles u
      where u.user_id = auth.uid() and u.is_active
        and u.role in ('owner', 'zonal', 'supervisor')
    );
$function$;

revoke execute on function public.sales_day_roster(uuid) from public, anon;
grant execute on function public.sales_day_roster(uuid) to authenticated;

insert into public.app_sql_versions(version, name) values (47, 'cuotas_editables_y_jornadas_independientes');
notify pgrst, 'reload schema';
commit;
