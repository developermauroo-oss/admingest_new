-- Valida la venta con el mismo equipo autorizado que usa la apertura.
begin;

create or replace function public.validate_sale_seller()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
begin
  if new.estado <> 'confirmada' or new.jornada_id is null then
    return new;
  end if;

  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not exists (
    select 1 from public.jornadas_venta
    where id = new.jornada_id and estado = 'abierta' and configurada
  ) then
    raise exception 'DAY_NOT_OPEN';
  end if;

  if not exists (
    select 1 from public.jornada_personal
    where jornada_id = new.jornada_id and persona_id = new.promotor_id
      and disponible
  ) then
    raise exception 'PERSON_NOT_AVAILABLE';
  end if;

  if not exists (
    select 1 from public.jornada_personal
    where jornada_id = new.jornada_id and persona_id = new.promotor_id
      and en_turno
  ) then
    raise exception 'PERSON_NOT_ON_SHIFT';
  end if;

  if not exists (
    select 1
    from public.jornada_personal jp
    where jp.jornada_id = new.jornada_id and jp.persona_id = new.promotor_id
      and jp.vende_hoy
      and exists (
        select 1
        from public.current_personal_team_snapshot() as team
        where team.persona_id = jp.persona_id
          and team.is_active and team.estado_laboral = 'activo' and team.puede_vender
      )
  ) then
    raise exception 'PERSON_NOT_ALLOWED_TO_SELL';
  end if;

  return new;
end;
$function$;

insert into public.app_sql_versions(version, name)
values (42, 'alinear_habilitacion_ventas')
on conflict (version) do nothing;

commit;
