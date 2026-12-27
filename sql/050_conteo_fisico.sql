-- AdminGes 050. Conteo físico independiente; no modifica el stock.
-- Ejecutar manualmente en un entorno de prueba, después de las migraciones aplicables anteriores.
begin;

create function public.inventory_count_location(p_location text)
returns text language sql immutable security invoker set search_path = public, pg_temp
as $$
  select case translate(lower(trim(p_location)), 'áéíóú', 'aeiou')
    when 'stock' then 'stock'
    when 'devolucion' then 'devoluciones'
    when 'devoluciones' then 'devoluciones'
    when 'exhibicion' then 'exhibiciones'
    when 'exhibiciones' then 'exhibiciones'
    else null end;
$$;

create table public.inventory_physical_counts (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null default auth.uid(),
  snapshot_id uuid not null references public.inventory_snapshots(id) on delete restrict,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  status text not null default 'open' check (status in ('open','closed')),
  baseline jsonb not null check (jsonb_typeof(baseline) = 'array'),
  scans jsonb not null default '[]'::jsonb check (jsonb_typeof(scans) = 'array'),
  check ((status = 'closed') = (closed_at is not null))
);
create unique index inventory_physical_counts_one_open
  on public.inventory_physical_counts(created_by) where status = 'open';
create index inventory_physical_counts_history
  on public.inventory_physical_counts(created_by, created_at desc);

alter table public.inventory_physical_counts enable row level security;
revoke all on public.inventory_physical_counts from public, anon, authenticated;
grant select, insert on public.inventory_physical_counts to authenticated;
grant update (scans, status, closed_at) on public.inventory_physical_counts to authenticated;
create policy inventory_physical_counts_read on public.inventory_physical_counts
  for select to authenticated using (created_by = (select auth.uid()));
create policy inventory_physical_counts_create on public.inventory_physical_counts
  for insert to authenticated with check (
    created_by = (select auth.uid()) and status = 'open' and closed_at is null
    and scans = '[]'::jsonb
  );
create policy inventory_physical_counts_update on public.inventory_physical_counts
  for update to authenticated using (created_by = (select auth.uid()) and status = 'open')
  with check (created_by = (select auth.uid()));

-- La referencia usa físico (no disponible), excluye las salidas por venta
-- posteriores al snapshot y reincorpora las anulaciones pertinentes.
-- Seriales de inventario_stock ya excluyen las ventas y contemplan reversas.
create function public.start_inventory_physical_count()
returns uuid language plpgsql security invoker set search_path = public, pg_temp
as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  with current_snapshot as (
    select id, applied_at from public.inventory_snapshots
    where status = 'applied' order by applied_at desc nulls last limit 1
  ), nonserial_changes as (
    select i.producto_id, public.inventory_count_location(i.ubicacion) as location,
      i.cantidad_fisica::bigint as qty
    from public.inventory_snapshot_items i
    join current_snapshot cs on cs.id = i.snapshot_id
    where i.serial is null and lower(trim(i.almacen)) = 'kiosko mall iquitos - kio37'
    union all
    select vd.producto_id, public.inventory_count_location(vd.ubicacion),
      case when v.estado = 'confirmada' then -vd.cantidad::bigint else vd.cantidad::bigint end
    from public.venta_detalles vd
    join public.ventas v on v.id = vd.venta_id
    cross join current_snapshot cs
    where vd.serial is null and lower(trim(vd.almacen)) = 'kiosko mall iquitos - kio37'
      and ((v.estado = 'confirmada' and v.fecha > cs.applied_at)
        or (v.estado = 'anulada' and v.anulada_at > cs.applied_at and v.fecha <= cs.applied_at))
  ), nonserial as (
    select upper(trim(p.sku)) as code, upper(trim(p.sku)) as sku, p.nombre as name,
      'sku'::text as kind, n.location, greatest(sum(n.qty),0)::bigint as expected
    from nonserial_changes n join public.productos p on p.id = n.producto_id
    where n.location is not null
      and not exists (select 1 from public.sc_plus_planes cp where cp.producto_id = p.id)
    group by p.sku,p.nombre,n.location
  ), serials as (
    select distinct upper(trim(s.code)) as code, upper(trim(i.sku)) as sku, i.nombre as name,
      'imei'::text as kind, public.inventory_count_location(i.ubicacion) as location,
      1::bigint as expected
    from public.inventario_stock i cross join lateral unnest(i.serials) as s(code)
    where lower(trim(i.almacen)) = 'kiosko mall iquitos - kio37'
      and public.inventory_count_location(i.ubicacion) is not null
  ), entries as (
    select * from nonserial union all select * from serials
  )
  insert into public.inventory_physical_counts(snapshot_id,baseline)
    select cs.id, coalesce((select jsonb_agg(to_jsonb(e) order by e.location,e.sku,e.code)
      from entries e), '[]'::jsonb) from current_snapshot cs
  returning id into v_id;
  if v_id is null then raise exception 'NO_SNAPSHOT'; end if;
  return v_id;
end;
$$;

create function public.scan_inventory_physical_count(
  p_id uuid, p_location text, p_code text, p_mode text, p_request uuid
) returns void language plpgsql security invoker set search_path = public, pg_temp
as $$
declare
  c public.inventory_physical_counts%rowtype;
  v_code text := upper(trim(p_code));
  v_location text := public.inventory_count_location(p_location);
  v_kind text;
  v_match jsonb;
  v_sku text;
  v_name text;
  v_known boolean := false;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if v_location is null or p_mode is null or p_mode not in ('auto','imei','sku')
    or v_code is null or length(v_code) not between 1 and 128 or p_request is null then
    raise exception 'INVALID_SCAN';
  end if;
  select * into c from public.inventory_physical_counts
    where id = p_id and created_by = auth.uid() and status = 'open' for update;
  if not found then raise exception 'COUNT_NOT_OPEN'; end if;
  if exists(select 1 from jsonb_array_elements(c.scans) e where e->>'id' = p_request::text) then return; end if;

  select e into v_match from jsonb_array_elements(c.baseline) e
    where e->>'kind' = 'imei' and e->>'code' = v_code limit 1;
  if v_match is not null then
    if p_mode = 'sku' then raise exception 'USE_IMEI'; end if;
    v_kind := 'imei'; v_sku := v_match->>'sku'; v_name := v_match->>'name'; v_known := true;
  else
    -- Una serie registrada fuera del alcance (o vendida) sigue siendo identificable.
    select r.sku,p.nombre into v_sku,v_name from public.inventory_serial_registry r
      join public.productos p on p.id = r.producto_id
      where upper(r.serial) = v_code limit 1;
    if found then
      if p_mode = 'sku' then raise exception 'USE_IMEI'; end if;
      v_kind := 'imei'; v_known := true;
    else
      select e into v_match from jsonb_array_elements(c.baseline) e
        where e->>'kind' = 'sku' and e->>'code' = v_code limit 1;
      if v_match is not null then
        if p_mode = 'imei' then raise exception 'USE_SKU'; end if;
        v_kind := 'sku'; v_sku := v_match->>'sku'; v_name := v_match->>'name'; v_known := true;
      else
        select p.sku,p.nombre into v_sku,v_name from public.productos p
          where upper(p.sku) = v_code
            and not exists(select 1 from public.sc_plus_planes cp where cp.producto_id = p.id)
          limit 1;
        if found then
          if exists(select 1 from public.inventory_serial_registry r where upper(r.sku) = v_code)
            or exists(select 1 from jsonb_array_elements(c.baseline) e
              where e->>'kind' = 'imei' and e->>'sku' = v_code) then
            raise exception 'SERIAL_REQUIRED';
          end if;
          if p_mode = 'imei' then raise exception 'USE_SKU'; end if;
          v_kind := 'sku'; v_known := true;
        else
          if exists(select 1 from public.productos p join public.sc_plus_planes cp on cp.producto_id = p.id
            where upper(p.sku) = v_code) then raise exception 'INTANGIBLE'; end if;
          if p_mode = 'auto' then raise exception 'CHOOSE_CODE_TYPE'; end if;
          v_kind := p_mode;
          v_sku := case when p_mode = 'sku' then v_code else null end;
          v_name := 'Código no identificado';
        end if;
      end if;
    end if;
  end if;

  if v_kind = 'imei' and exists(select 1 from jsonb_array_elements(c.scans) e
    where e->>'kind' = 'imei' and e->>'code' = v_code and e->>'voidedAt' is null) then
    raise exception 'DUPLICATE_IMEI';
  end if;
  update public.inventory_physical_counts set scans = scans || jsonb_build_array(
    jsonb_build_object('id',p_request,'code',v_code,'sku',v_sku,'name',v_name,
      'kind',v_kind,'location',v_location,'known',v_known,'at',clock_timestamp())
  ) where id = p_id;
end;
$$;

create function public.undo_inventory_physical_scan(p_id uuid)
returns void language plpgsql security invoker set search_path = public, pg_temp
as $$
declare c public.inventory_physical_counts%rowtype; v_index integer;
begin
  select * into c from public.inventory_physical_counts
    where id = p_id and created_by = auth.uid() and status = 'open' for update;
  if not found then raise exception 'COUNT_NOT_OPEN'; end if;
  select (ordinality - 1)::integer into v_index
    from jsonb_array_elements(c.scans) with ordinality e(value,ordinality)
    where value->>'voidedAt' is null order by ordinality desc limit 1;
  if v_index is null then raise exception 'NO_SCAN'; end if;
  update public.inventory_physical_counts
    set scans = jsonb_set(scans,array[v_index::text,'voidedAt'],to_jsonb(clock_timestamp()))
    where id = p_id;
end;
$$;

create function public.close_inventory_physical_count(p_id uuid)
returns void language plpgsql security invoker set search_path = public, pg_temp
as $$
begin
  update public.inventory_physical_counts set status = 'closed', closed_at = clock_timestamp()
    where id = p_id and created_by = auth.uid() and status = 'open';
  if not found then raise exception 'COUNT_NOT_OPEN'; end if;
end;
$$;

revoke execute on function public.inventory_count_location(text) from public, anon;
revoke execute on function public.start_inventory_physical_count() from public, anon;
revoke execute on function public.scan_inventory_physical_count(uuid,text,text,text,uuid) from public, anon;
revoke execute on function public.undo_inventory_physical_scan(uuid) from public, anon;
revoke execute on function public.close_inventory_physical_count(uuid) from public, anon;
grant execute on function public.inventory_count_location(text),
  public.start_inventory_physical_count(),public.scan_inventory_physical_count(uuid,text,text,text,uuid),
  public.undo_inventory_physical_scan(uuid),public.close_inventory_physical_count(uuid) to authenticated;

insert into public.app_sql_versions(version,name) values (50,'conteo_fisico');
commit;
