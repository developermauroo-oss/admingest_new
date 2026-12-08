-- Quotas: preserve previously assigned team members and enforce existing owner/supervisor authorization.
CREATE OR REPLACE FUNCTION public.save_monthly_commercial_cycle(p_ciclo_id uuid, p_fecha_inicio date, p_semanas integer, p_cuota_hhp_fp numeric, p_cuota_hhp_mass numeric, p_cuota_tabs numeric, p_cuota_acc numeric, p_cuota_sc_plus numeric, p_cuota_laminas numeric, p_cuota_ar_pct numeric, p_cuota_eco_pct numeric, p_personal jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
  where ciclo_id = p_ciclo_id;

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

alter policy cuotas_ciclos_insert on public.cuotas_ciclos_comerciales with check (exists (select 1 from public.current_employee_authorization() a where a.persona_active and a.authorization_active and a.role in ('owner', 'supervisor')));
alter policy cuotas_ciclos_update on public.cuotas_ciclos_comerciales using (exists (select 1 from public.current_employee_authorization() a where a.persona_active and a.authorization_active and a.role in ('owner', 'supervisor'))) with check (exists (select 1 from public.current_employee_authorization() a where a.persona_active and a.authorization_active and a.role in ('owner', 'supervisor')));
alter policy cuotas_ciclos_delete on public.cuotas_ciclos_comerciales using (exists (select 1 from public.current_employee_authorization() a where a.persona_active and a.authorization_active and a.role in ('owner', 'supervisor')));
alter policy cuotas_ciclo_personal_insert on public.cuotas_ciclo_personal with check (exists (select 1 from public.current_employee_authorization() a where a.persona_active and a.authorization_active and a.role in ('owner', 'supervisor')));
alter policy cuotas_ciclo_personal_update on public.cuotas_ciclo_personal using (exists (select 1 from public.current_employee_authorization() a where a.persona_active and a.authorization_active and a.role in ('owner', 'supervisor'))) with check (exists (select 1 from public.current_employee_authorization() a where a.persona_active and a.authorization_active and a.role in ('owner', 'supervisor')));
alter policy cuotas_ciclo_personal_delete on public.cuotas_ciclo_personal using (exists (select 1 from public.current_employee_authorization() a where a.persona_active and a.authorization_active and a.role in ('owner', 'supervisor')));

create or replace function public.delete_monthly_commercial_cycle(p_ciclo_id uuid)
returns uuid language plpgsql security invoker set search_path to public, pg_temp
as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not (exists (select 1 from public.current_employee_authorization() a where a.persona_active and a.authorization_active and a.role in ('owner', 'supervisor'))) then
    raise exception 'QUOTA_WRITE_REQUIRED' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('cuotas_ciclos_comerciales'));
  delete from public.cuotas_ciclos_comerciales where id = p_ciclo_id returning id into v_id;
  if not found then raise exception 'COMMERCIAL_CYCLE_NOT_FOUND'; end if;
  return v_id;
end;
$$;
revoke all on function public.delete_monthly_commercial_cycle(uuid) from public, anon;
grant execute on function public.delete_monthly_commercial_cycle(uuid) to authenticated;
insert into public.app_sql_versions(version, name) values (48, 'cuotas_mensuales_crud_verificado') on conflict (version) do nothing;
notify pgrst, 'reload schema';
