-- AdminGes V1 para un proyecto Supabase nuevo.
-- Generado con node scripts/build-v1-schema.mjs.
-- Después, crear la cuenta Auth y ejecutar BOOTSTRAP_FIRST_OWNER.sql.
begin;
do $$
begin
  perform pg_advisory_xact_lock(hashtext('adminges_v1_install'));
  if to_regclass('public.app_sql_versions') is not null then
    raise exception 'AdminGes ya está instalado. Usa migraciones incrementales.';
  end if;
end
$$;

-- 001_reset_nucleo.sql
create table public.app_sql_versions (
  version integer primary key,
  name text not null,
  applied_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 3. Personal
-- -----------------------------------------------------------------------------
create table public.puestos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.puestos (nombre)
values ('Promotor');

create table public.personas (
  id uuid primary key default gen_random_uuid(),
  puesto_id uuid not null references public.puestos(id) on delete restrict,
  nombres text not null,
  apellidos text not null,
  documento text unique,
  telefono text,
  email text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index personas_puesto_idx on public.personas(puesto_id);
create index personas_nombre_idx on public.personas(apellidos, nombres);

-- -----------------------------------------------------------------------------
-- 4. Inventario
-- -----------------------------------------------------------------------------
create table public.productos (
  id uuid primary key default gen_random_uuid(),
  sku text not null unique,
  nombre text not null,
  marca text,
  categoria text,
  costo numeric(12,2) not null default 0 check (costo >= 0),
  precio numeric(12,2) not null default 0 check (precio >= 0),
  stock_minimo integer not null default 0 check (stock_minimo >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index productos_nombre_idx on public.productos(nombre);
create index productos_categoria_idx on public.productos(categoria);

create table public.inventario_movimientos (
  id bigint generated always as identity primary key,
  producto_id uuid not null references public.productos(id) on delete restrict,
  tipo text not null check (
    tipo in ('carga', 'ajuste_entrada', 'ajuste_salida', 'venta', 'anulacion_venta')
  ),
  cantidad integer not null check (cantidad > 0),
  costo_unitario numeric(12,2) check (costo_unitario is null or costo_unitario >= 0),
  referencia text,
  nota text,
  fecha timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index inventario_movimientos_producto_fecha_idx
  on public.inventario_movimientos(producto_id, fecha desc);
create index inventario_movimientos_tipo_fecha_idx
  on public.inventario_movimientos(tipo, fecha desc);

create view public.inventario_stock
with (security_invoker = true)
as
select
  p.id,
  p.sku,
  p.nombre,
  p.marca,
  p.categoria,
  p.costo,
  p.precio,
  p.stock_minimo,
  p.is_active,
  coalesce(
    sum(
      case
        when im.tipo in ('carga', 'ajuste_entrada', 'anulacion_venta') then im.cantidad
        when im.tipo in ('ajuste_salida', 'venta') then -im.cantidad
        else 0
      end
    ),
    0
  )::bigint as stock_actual,
  (
    coalesce(
      sum(
        case
          when im.tipo in ('carga', 'ajuste_entrada', 'anulacion_venta') then im.cantidad
          when im.tipo in ('ajuste_salida', 'venta') then -im.cantidad
          else 0
        end
      ),
      0
    ) * p.costo
  )::numeric(14,2) as valor_stock
from public.productos p
left join public.inventario_movimientos im on im.producto_id = p.id
group by
  p.id, p.sku, p.nombre, p.marca, p.categoria,
  p.costo, p.precio, p.stock_minimo, p.is_active;

-- -----------------------------------------------------------------------------
-- 5. Ventas
-- -----------------------------------------------------------------------------
create table public.ventas (
  id uuid primary key default gen_random_uuid(),
  promotor_id uuid not null references public.personas(id) on delete restrict,
  fecha timestamptz not null default now(),
  total numeric(12,2) not null default 0 check (total >= 0),
  observacion text,
  created_at timestamptz not null default now()
);

create index ventas_promotor_fecha_idx on public.ventas(promotor_id, fecha desc);

create table public.venta_detalles (
  id bigint generated always as identity primary key,
  venta_id uuid not null references public.ventas(id) on delete cascade,
  producto_id uuid not null references public.productos(id) on delete restrict,
  cantidad integer not null check (cantidad > 0),
  precio_unitario numeric(12,2) not null check (precio_unitario >= 0),
  subtotal numeric(12,2) generated always as (cantidad * precio_unitario) stored
);

create index venta_detalles_venta_idx on public.venta_detalles(venta_id);
create index venta_detalles_producto_idx on public.venta_detalles(producto_id);

-- -----------------------------------------------------------------------------
-- 6. Cuotas
-- -----------------------------------------------------------------------------
create table public.cuotas_diarias (
  id uuid primary key default gen_random_uuid(),
  promotor_id uuid not null references public.personas(id) on delete cascade,
  fecha date not null,
  monto numeric(12,2) not null check (monto >= 0),
  created_at timestamptz not null default now(),
  unique (promotor_id, fecha)
);

create table public.cuotas_mensuales (
  id uuid primary key default gen_random_uuid(),
  promotor_id uuid not null references public.personas(id) on delete cascade,
  mes date not null,
  monto numeric(12,2) not null check (monto >= 0),
  created_at timestamptz not null default now(),
  unique (promotor_id, mes),
  check (mes = date_trunc('month', mes)::date)
);

create index cuotas_diarias_fecha_idx on public.cuotas_diarias(fecha);
create index cuotas_mensuales_mes_idx on public.cuotas_mensuales(mes);

-- -----------------------------------------------------------------------------
-- 7. Seguridad simple: solo usuarios autenticados.
-- Este núcleo está diseñado para mantener UN único usuario en Supabase Auth.
-- -----------------------------------------------------------------------------
alter table public.app_sql_versions enable row level security;
alter table public.puestos enable row level security;
alter table public.personas enable row level security;
alter table public.productos enable row level security;
alter table public.inventario_movimientos enable row level security;
alter table public.ventas enable row level security;
alter table public.venta_detalles enable row level security;
alter table public.cuotas_diarias enable row level security;
alter table public.cuotas_mensuales enable row level security;

create policy puestos_authenticated_all
on public.puestos for all to authenticated
using (true) with check (true);

create policy personas_authenticated_all
on public.personas for all to authenticated
using (true) with check (true);

create policy productos_authenticated_all
on public.productos for all to authenticated
using (true) with check (true);

create policy inventario_movimientos_authenticated_all
on public.inventario_movimientos for all to authenticated
using (true) with check (true);

create policy ventas_authenticated_all
on public.ventas for all to authenticated
using (true) with check (true);

create policy venta_detalles_authenticated_all
on public.venta_detalles for all to authenticated
using (true) with check (true);

create policy cuotas_diarias_authenticated_all
on public.cuotas_diarias for all to authenticated
using (true) with check (true);

create policy cuotas_mensuales_authenticated_all
on public.cuotas_mensuales for all to authenticated
using (true) with check (true);

revoke all on public.app_sql_versions from anon, authenticated;

grant select, insert, update, delete on public.puestos to authenticated;
grant select, insert, update, delete on public.personas to authenticated;
grant select, insert, update, delete on public.productos to authenticated;
grant select, insert, update, delete on public.inventario_movimientos to authenticated;
grant select, insert, update, delete on public.ventas to authenticated;
grant select, insert, update, delete on public.venta_detalles to authenticated;
grant select, insert, update, delete on public.cuotas_diarias to authenticated;
grant select, insert, update, delete on public.cuotas_mensuales to authenticated;
grant select on public.inventario_stock to authenticated;
grant usage, select on all sequences in schema public to authenticated;

insert into public.app_sql_versions(version, name)
values (1, 'reset_nucleo');



-- Después de ejecutar:
-- 1) Supabase > Authentication > Users > Add user.
-- 2) Crea UN solo usuario con correo y contraseña.
-- 3) Inicia sesión en AdminGes.

-- 002_inventario_snapshots_kardex.sql
-- AdminGes - INVENTARIO POR SNAPSHOTS + KARDEX
-- Requiere: 001_reset_nucleo.sql
-- Ejecutar manualmente en Supabase > SQL Editor.
-- No usa Supabase Migrations.



do $$
begin
  if not exists (
    select 1 from public.app_sql_versions where version = 1
  ) then
    raise exception 'Primero ejecuta 001_reset_nucleo.sql';
  end if;

  if exists (
    select 1 from public.app_sql_versions where version = 2
  ) then
    raise exception 'La version 002 ya fue aplicada';
  end if;
end
$$;

alter table public.productos
  add column if not exists descripcion_original text,
  add column if not exists categoria_original text,
  add column if not exists categoria_principal text,
  add column if not exists categoria_venta text,
  add column if not exists familia text,
  add column if not exists variante text;

create index if not exists productos_categoria_principal_idx
  on public.productos(categoria_principal);
create index if not exists productos_categoria_venta_idx
  on public.productos(categoria_venta);

create table public.inventory_snapshots (
  id uuid primary key default gen_random_uuid(),
  snapshot_date date not null,
  file_name text not null,
  storage_path text not null,
  mime_type text,
  file_size bigint not null default 0 check (file_size >= 0),
  status text not null check (
    status in ('uploaded', 'validated', 'applied', 'error', 'superseded')
  ),
  sku_count integer not null default 0 check (sku_count >= 0),
  unit_count integer not null default 0 check (unit_count >= 0),
  series_count integer not null default 0 check (series_count >= 0),
  new_sku_count integer not null default 0 check (new_sku_count >= 0),
  exhausted_sku_count integer not null default 0 check (exhausted_sku_count >= 0),
  previous_sku_count integer not null default 0 check (previous_sku_count >= 0),
  previous_unit_count integer not null default 0 check (previous_unit_count >= 0),
  sku_difference integer not null default 0,
  unit_difference integer not null default 0,
  location_summary jsonb not null default '[]'::jsonb,
  validation_errors jsonb not null default '[]'::jsonb,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  applied_at timestamptz
);

create index inventory_snapshots_date_idx
  on public.inventory_snapshots(snapshot_date desc, created_at desc);
create index inventory_snapshots_status_idx
  on public.inventory_snapshots(status, created_at desc);
create unique index inventory_snapshots_single_applied_idx
  on public.inventory_snapshots ((status))
  where status = 'applied';

create table public.inventory_snapshot_items (
  id bigint generated always as identity primary key,
  snapshot_id uuid not null
    references public.inventory_snapshots(id) on delete cascade,
  row_number integer not null check (row_number > 0),
  producto_id uuid references public.productos(id) on delete restrict,
  sku text not null,
  serial text,
  descripcion_original text,
  descripcion text not null,
  cantidad_fisica integer not null check (cantidad_fisica >= 0),
  cantidad_disponible integer not null check (cantidad_disponible >= 0),
  cantidad_operativa integer not null check (cantidad_operativa >= 0),
  almacen text not null,
  ubicacion text not null,
  categoria_original text,
  categoria_principal text,
  categoria_venta text,
  familia text,
  variante text,
  created_at timestamptz not null default now(),
  unique (snapshot_id, row_number)
);

create unique index inventory_snapshot_items_serial_unique_idx
  on public.inventory_snapshot_items(snapshot_id, serial)
  where serial is not null;

create index inventory_snapshot_items_snapshot_sku_idx
  on public.inventory_snapshot_items(snapshot_id, sku);
create index inventory_snapshot_items_product_idx
  on public.inventory_snapshot_items(producto_id);
create index inventory_snapshot_items_serial_idx
  on public.inventory_snapshot_items(serial)
  where serial is not null;

create table public.inventory_serial_registry (
  serial text primary key,
  sku text not null,
  producto_id uuid not null references public.productos(id) on delete restrict,
  first_snapshot_id uuid not null
    references public.inventory_snapshots(id) on delete restrict,
  last_snapshot_id uuid not null
    references public.inventory_snapshots(id) on delete restrict,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index inventory_serial_registry_product_idx
  on public.inventory_serial_registry(producto_id);

-- Snapshot = estado canónico. Kardex = explicación histórica del cambio.
create table public.inventario_kardex (
  id bigint generated always as identity primary key,
  producto_id uuid not null references public.productos(id) on delete restrict,
  snapshot_id uuid not null
    references public.inventory_snapshots(id) on delete restrict,
  venta_id uuid references public.ventas(id) on delete set null,
  serial text,
  direccion text not null check (
    direccion in ('entrada', 'salida', 'traslado')
  ),
  tipo text not null check (
    tipo in ('snapshot_inicial', 'reconciliacion', 'traslado', 'venta')
  ),
  clasificacion text not null default 'confirmado' check (
    clasificacion in ('confirmado', 'pendiente_venta')
  ),
  cantidad integer not null check (cantidad > 0),
  almacen_origen text,
  ubicacion_origen text,
  almacen_destino text,
  ubicacion_destino text,
  fecha date not null,
  detalle text,
  created_at timestamptz not null default now()
);

create index inventario_kardex_producto_fecha_idx
  on public.inventario_kardex(producto_id, fecha desc, id desc);
create index inventario_kardex_serial_fecha_idx
  on public.inventario_kardex(serial, fecha desc)
  where serial is not null;
create index inventario_kardex_snapshot_idx
  on public.inventario_kardex(snapshot_id);
create index inventario_kardex_tipo_fecha_idx
  on public.inventario_kardex(tipo, fecha desc);

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'inventory-snapshots',
  'inventory-snapshots',
  false,
  10485760,
  array[
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'text/csv',
    'application/csv',
    'application/octet-stream'
  ]
)
on conflict (id) do update
set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

alter table public.inventory_snapshots enable row level security;
alter table public.inventory_snapshot_items enable row level security;
alter table public.inventory_serial_registry enable row level security;
alter table public.inventario_kardex enable row level security;

create policy inventory_snapshots_authenticated_all
on public.inventory_snapshots for all to authenticated
using (true) with check (true);

create policy inventory_snapshot_items_authenticated_all
on public.inventory_snapshot_items for all to authenticated
using (true) with check (true);

create policy inventory_serial_registry_authenticated_all
on public.inventory_serial_registry for all to authenticated
using (true) with check (true);

create policy inventario_kardex_authenticated_select
on public.inventario_kardex for select to authenticated
using (true);

create policy inventario_kardex_authenticated_insert
on public.inventario_kardex for insert to authenticated
with check (true);

grant select, insert, update, delete
on public.inventory_snapshots to authenticated;
grant select, insert, update, delete
on public.inventory_snapshot_items to authenticated;
grant select, insert, update, delete
on public.inventory_serial_registry to authenticated;
grant select, insert
on public.inventario_kardex to authenticated;
grant usage, select on all sequences in schema public to authenticated;

drop policy if exists inventory_snapshots_storage_select on storage.objects;
drop policy if exists inventory_snapshots_storage_insert on storage.objects;
drop policy if exists inventory_snapshots_storage_update on storage.objects;
drop policy if exists inventory_snapshots_storage_delete on storage.objects;

create policy inventory_snapshots_storage_select
on storage.objects for select to authenticated
using (bucket_id = 'inventory-snapshots');

create policy inventory_snapshots_storage_insert
on storage.objects for insert to authenticated
with check (bucket_id = 'inventory-snapshots');

create policy inventory_snapshots_storage_update
on storage.objects for update to authenticated
using (bucket_id = 'inventory-snapshots')
with check (bucket_id = 'inventory-snapshots');

create policy inventory_snapshots_storage_delete
on storage.objects for delete to authenticated
using (bucket_id = 'inventory-snapshots');

create or replace function public.apply_inventory_snapshot(p_snapshot_id uuid)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_previous_snapshot_id uuid;
  v_snapshot_date date;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  select snapshot_date
  into v_snapshot_date
  from public.inventory_snapshots
  where id = p_snapshot_id
    and status = 'validated'
  for update;

  if not found then
    raise exception 'SNAPSHOT_NOT_VALIDATED';
  end if;

  select id
  into v_previous_snapshot_id
  from public.inventory_snapshots
  where status = 'applied'
    and id <> p_snapshot_id
  order by applied_at desc nulls last, created_at desc
  limit 1
  for update;

  insert into public.productos (
    sku,
    nombre,
    categoria,
    descripcion_original,
    categoria_original,
    categoria_principal,
    categoria_venta,
    familia,
    variante,
    is_active
  )
  select distinct on (i.sku)
    i.sku,
    i.descripcion,
    i.categoria_principal,
    i.descripcion_original,
    i.categoria_original,
    i.categoria_principal,
    i.categoria_venta,
    i.familia,
    i.variante,
    true
  from public.inventory_snapshot_items i
  where i.snapshot_id = p_snapshot_id
  order by i.sku, i.row_number
  on conflict (sku) do update
  set
    nombre = excluded.nombre,
    categoria = excluded.categoria,
    descripcion_original = excluded.descripcion_original,
    categoria_original = excluded.categoria_original,
    categoria_principal = excluded.categoria_principal,
    categoria_venta = excluded.categoria_venta,
    familia = excluded.familia,
    variante = excluded.variante,
    is_active = true,
    updated_at = now();

  update public.inventory_snapshot_items i
  set producto_id = p.id
  from public.productos p
  where i.snapshot_id = p_snapshot_id
    and p.sku = i.sku;

  if exists (
    select 1
    from public.inventory_snapshot_items i
    join public.inventory_serial_registry r on r.serial = i.serial
    where i.snapshot_id = p_snapshot_id
      and i.serial is not null
      and r.sku <> i.sku
  ) then
    raise exception 'SERIAL_SKU_CONFLICT';
  end if;

  if v_previous_snapshot_id is null then
    insert into public.inventario_kardex (
      producto_id, snapshot_id, serial, direccion, tipo, clasificacion,
      cantidad, almacen_destino, ubicacion_destino, fecha, detalle
    )
    select
      i.producto_id, p_snapshot_id, i.serial, 'entrada', 'snapshot_inicial',
      'confirmado', 1, i.almacen, i.ubicacion, v_snapshot_date,
      'Serie incorporada en snapshot inicial'
    from public.inventory_snapshot_items i
    where i.snapshot_id = p_snapshot_id
      and i.serial is not null;

    insert into public.inventario_kardex (
      producto_id, snapshot_id, direccion, tipo, clasificacion,
      cantidad, almacen_destino, ubicacion_destino, fecha, detalle
    )
    select
      i.producto_id, p_snapshot_id, 'entrada', 'snapshot_inicial',
      'confirmado', sum(i.cantidad_fisica)::integer,
      max(i.almacen), max(i.ubicacion), v_snapshot_date,
      'Cantidad incorporada en snapshot inicial'
    from public.inventory_snapshot_items i
    where i.snapshot_id = p_snapshot_id
      and i.serial is null
    group by i.producto_id, i.sku
    having sum(i.cantidad_fisica) > 0;
  else
    insert into public.inventario_kardex (
      producto_id, snapshot_id, serial, direccion, tipo, clasificacion,
      cantidad, almacen_destino, ubicacion_destino, fecha, detalle
    )
    select
      c.producto_id, p_snapshot_id, c.serial, 'entrada', 'reconciliacion',
      'confirmado', 1, c.almacen, c.ubicacion, v_snapshot_date,
      'Serie nueva detectada por reconciliación'
    from public.inventory_snapshot_items c
    left join public.inventory_snapshot_items p
      on p.snapshot_id = v_previous_snapshot_id
     and p.serial = c.serial
    where c.snapshot_id = p_snapshot_id
      and c.serial is not null
      and p.id is null;

    insert into public.inventario_kardex (
      producto_id, snapshot_id, serial, direccion, tipo, clasificacion,
      cantidad, almacen_origen, ubicacion_origen,
      almacen_destino, ubicacion_destino, fecha, detalle
    )
    select
      c.producto_id, p_snapshot_id, c.serial, 'traslado', 'traslado',
      'confirmado', 1, p.almacen, p.ubicacion, c.almacen, c.ubicacion,
      v_snapshot_date, 'Cambio de ubicación detectado por reconciliación'
    from public.inventory_snapshot_items c
    join public.inventory_snapshot_items p
      on p.snapshot_id = v_previous_snapshot_id
     and p.serial = c.serial
    where c.snapshot_id = p_snapshot_id
      and c.serial is not null
      and (
        lower(trim(c.almacen)) <> lower(trim(p.almacen))
        or lower(trim(c.ubicacion)) <> lower(trim(p.ubicacion))
      );

    insert into public.inventario_kardex (
      producto_id, snapshot_id, serial, direccion, tipo, clasificacion,
      cantidad, almacen_origen, ubicacion_origen, fecha, detalle
    )
    select
      p.producto_id, p_snapshot_id, p.serial, 'salida', 'reconciliacion',
      'pendiente_venta', 1, p.almacen, p.ubicacion, v_snapshot_date,
      'Serie ausente del nuevo snapshot; pendiente de validar contra ventas'
    from public.inventory_snapshot_items p
    left join public.inventory_snapshot_items c
      on c.snapshot_id = p_snapshot_id
     and c.serial = p.serial
    where p.snapshot_id = v_previous_snapshot_id
      and p.serial is not null
      and c.id is null;

    with prev as (
      select
        producto_id, sku, max(almacen) almacen, max(ubicacion) ubicacion,
        sum(cantidad_fisica)::integer qty
      from public.inventory_snapshot_items
      where snapshot_id = v_previous_snapshot_id and serial is null
      group by producto_id, sku
    ),
    cand as (
      select
        producto_id, sku, max(almacen) almacen, max(ubicacion) ubicacion,
        sum(cantidad_fisica)::integer qty
      from public.inventory_snapshot_items
      where snapshot_id = p_snapshot_id and serial is null
      group by producto_id, sku
    ),
    diff as (
      select
        coalesce(c.producto_id, p.producto_id) producto_id,
        p.almacen prev_almacen,
        p.ubicacion prev_ubicacion,
        c.almacen cand_almacen,
        c.ubicacion cand_ubicacion,
        coalesce(p.qty, 0) prev_qty,
        coalesce(c.qty, 0) cand_qty
      from prev p
      full join cand c on c.sku = p.sku
    )
    insert into public.inventario_kardex (
      producto_id, snapshot_id, direccion, tipo, clasificacion,
      cantidad, almacen_origen, ubicacion_origen,
      almacen_destino, ubicacion_destino, fecha, detalle
    )
    select
      d.producto_id, p_snapshot_id, 'traslado', 'traslado', 'confirmado',
      least(d.prev_qty, d.cand_qty), d.prev_almacen, d.prev_ubicacion,
      d.cand_almacen, d.cand_ubicacion, v_snapshot_date,
      'Traslado de producto no serializado detectado por reconciliación'
    from diff d
    where d.prev_qty > 0
      and d.cand_qty > 0
      and (
        lower(trim(d.prev_almacen)) <> lower(trim(d.cand_almacen))
        or lower(trim(d.prev_ubicacion)) <> lower(trim(d.cand_ubicacion))
      )
      and least(d.prev_qty, d.cand_qty) > 0;

    with prev as (
      select
        producto_id, sku, max(almacen) almacen, max(ubicacion) ubicacion,
        sum(cantidad_fisica)::integer qty
      from public.inventory_snapshot_items
      where snapshot_id = v_previous_snapshot_id and serial is null
      group by producto_id, sku
    ),
    cand as (
      select
        producto_id, sku, max(almacen) almacen, max(ubicacion) ubicacion,
        sum(cantidad_fisica)::integer qty
      from public.inventory_snapshot_items
      where snapshot_id = p_snapshot_id and serial is null
      group by producto_id, sku
    ),
    diff as (
      select
        coalesce(c.producto_id, p.producto_id) producto_id,
        c.almacen cand_almacen,
        c.ubicacion cand_ubicacion,
        coalesce(p.qty, 0) prev_qty,
        coalesce(c.qty, 0) cand_qty
      from prev p
      full join cand c on c.sku = p.sku
    )
    insert into public.inventario_kardex (
      producto_id, snapshot_id, direccion, tipo, clasificacion,
      cantidad, almacen_destino, ubicacion_destino, fecha, detalle
    )
    select
      d.producto_id, p_snapshot_id, 'entrada', 'reconciliacion',
      'confirmado', d.cand_qty - d.prev_qty,
      d.cand_almacen, d.cand_ubicacion, v_snapshot_date,
      'Incremento neto detectado por reconciliación'
    from diff d
    where d.cand_qty > d.prev_qty;

    with prev as (
      select
        producto_id, sku, max(almacen) almacen, max(ubicacion) ubicacion,
        sum(cantidad_fisica)::integer qty
      from public.inventory_snapshot_items
      where snapshot_id = v_previous_snapshot_id and serial is null
      group by producto_id, sku
    ),
    cand as (
      select
        producto_id, sku, max(almacen) almacen, max(ubicacion) ubicacion,
        sum(cantidad_fisica)::integer qty
      from public.inventory_snapshot_items
      where snapshot_id = p_snapshot_id and serial is null
      group by producto_id, sku
    ),
    diff as (
      select
        coalesce(c.producto_id, p.producto_id) producto_id,
        p.almacen prev_almacen,
        p.ubicacion prev_ubicacion,
        coalesce(p.qty, 0) prev_qty,
        coalesce(c.qty, 0) cand_qty
      from prev p
      full join cand c on c.sku = p.sku
    )
    insert into public.inventario_kardex (
      producto_id, snapshot_id, direccion, tipo, clasificacion,
      cantidad, almacen_origen, ubicacion_origen, fecha, detalle
    )
    select
      d.producto_id, p_snapshot_id, 'salida', 'reconciliacion',
      'pendiente_venta', d.prev_qty - d.cand_qty,
      d.prev_almacen, d.prev_ubicacion, v_snapshot_date,
      'Reducción neta detectada; pendiente de validar contra ventas'
    from diff d
    where d.prev_qty > d.cand_qty;
  end if;

  insert into public.inventory_serial_registry (
    serial, sku, producto_id, first_snapshot_id, last_snapshot_id,
    first_seen_at, last_seen_at
  )
  select distinct
    i.serial, i.sku, i.producto_id, p_snapshot_id, p_snapshot_id, now(), now()
  from public.inventory_snapshot_items i
  where i.snapshot_id = p_snapshot_id
    and i.serial is not null
  on conflict (serial) do update
  set
    last_snapshot_id = excluded.last_snapshot_id,
    last_seen_at = now();

  if v_previous_snapshot_id is not null then
    update public.inventory_snapshots
    set status = 'superseded'
    where id = v_previous_snapshot_id;
  end if;

  update public.inventory_snapshots
  set status = 'applied', applied_at = now()
  where id = p_snapshot_id;
end;
$function$;

revoke all on function public.apply_inventory_snapshot(uuid) from public;
grant execute on function public.apply_inventory_snapshot(uuid) to authenticated;

drop view if exists public.inventario_stock;

create view public.inventario_stock
with (security_invoker = true)
as
with current_snapshot as (
  select id
  from public.inventory_snapshots
  where status = 'applied'
  order by applied_at desc
  limit 1
)
select
  p.id,
  p.sku,
  p.nombre,
  p.marca,
  coalesce(p.categoria_principal, p.categoria) as categoria,
  p.categoria_principal,
  p.categoria_venta,
  p.familia,
  p.variante,
  p.costo,
  p.precio,
  p.stock_minimo,
  p.is_active,
  max(i.almacen) as almacen,
  max(i.ubicacion) as ubicacion,
  coalesce(sum(i.cantidad_fisica), 0)::bigint as cantidad_fisica,
  coalesce(sum(i.cantidad_disponible), 0)::bigint as cantidad_disponible,
  coalesce(sum(i.cantidad_operativa), 0)::bigint as stock_actual,
  (
    coalesce(sum(i.cantidad_operativa), 0) * p.costo
  )::numeric(14,2) as valor_stock
from public.productos p
left join current_snapshot cs on true
left join public.inventory_snapshot_items i
  on i.snapshot_id = cs.id
 and i.producto_id = p.id
group by
  p.id, p.sku, p.nombre, p.marca, p.categoria,
  p.categoria_principal, p.categoria_venta, p.familia, p.variante,
  p.costo, p.precio, p.stock_minimo, p.is_active;

grant select on public.inventario_stock to authenticated;

insert into public.app_sql_versions(version, name)
values (2, 'inventario_snapshots_kardex');

-- 003_inventario_multiubicacion.sql
-- AdminGes - INVENTARIO MULTIUBICACION
-- Requiere: 001_reset_nucleo.sql + 002_inventario_snapshots_kardex.sql
-- Ejecutar manualmente en Supabase > SQL Editor.
-- No usa Supabase Migrations.



do $$
begin
  if not exists (
    select 1 from public.app_sql_versions where version = 2
  ) then
    raise exception 'Primero ejecuta 002_inventario_snapshots_kardex.sql';
  end if;

  if exists (
    select 1 from public.app_sql_versions where version = 3
  ) then
    raise exception 'La version 003 ya fue aplicada';
  end if;
end
$$;

-- Un SKU puede coexistir en Stock, Exhibición, Devoluciones y Tránsito.
-- La serie/IMEI continúa siendo única dentro de cada snapshot.
-- Para no serializados, la unidad de comparación es SKU + almacén + ubicación.

create index if not exists inventory_snapshot_items_location_idx
  on public.inventory_snapshot_items(snapshot_id, sku, almacen, ubicacion);

create or replace function public.apply_inventory_snapshot(p_snapshot_id uuid)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_previous_snapshot_id uuid;
  v_snapshot_date date;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  select snapshot_date
  into v_snapshot_date
  from public.inventory_snapshots
  where id = p_snapshot_id
    and status = 'validated'
  for update;

  if not found then
    raise exception 'SNAPSHOT_NOT_VALIDATED';
  end if;

  select id
  into v_previous_snapshot_id
  from public.inventory_snapshots
  where status = 'applied'
    and id <> p_snapshot_id
  order by applied_at desc nulls last, created_at desc
  limit 1
  for update;

  insert into public.productos (
    sku,
    nombre,
    categoria,
    descripcion_original,
    categoria_original,
    categoria_principal,
    categoria_venta,
    familia,
    variante,
    is_active
  )
  select distinct on (i.sku)
    i.sku,
    i.descripcion,
    i.categoria_principal,
    i.descripcion_original,
    i.categoria_original,
    i.categoria_principal,
    i.categoria_venta,
    i.familia,
    i.variante,
    true
  from public.inventory_snapshot_items i
  where i.snapshot_id = p_snapshot_id
  order by i.sku, i.row_number
  on conflict (sku) do update
  set
    nombre = excluded.nombre,
    categoria = excluded.categoria,
    descripcion_original = excluded.descripcion_original,
    categoria_original = excluded.categoria_original,
    categoria_principal = excluded.categoria_principal,
    categoria_venta = excluded.categoria_venta,
    familia = excluded.familia,
    variante = excluded.variante,
    is_active = true,
    updated_at = now();

  update public.inventory_snapshot_items i
  set producto_id = p.id
  from public.productos p
  where i.snapshot_id = p_snapshot_id
    and p.sku = i.sku;

  if exists (
    select 1
    from public.inventory_snapshot_items i
    join public.inventory_serial_registry r on r.serial = i.serial
    where i.snapshot_id = p_snapshot_id
      and i.serial is not null
      and r.sku <> i.sku
  ) then
    raise exception 'SERIAL_SKU_CONFLICT';
  end if;

  if v_previous_snapshot_id is null then
    insert into public.inventario_kardex (
      producto_id, snapshot_id, serial, direccion, tipo, clasificacion,
      cantidad, almacen_destino, ubicacion_destino, fecha, detalle
    )
    select
      i.producto_id,
      p_snapshot_id,
      i.serial,
      'entrada',
      'snapshot_inicial',
      'confirmado',
      1,
      i.almacen,
      i.ubicacion,
      v_snapshot_date,
      'Serie incorporada en snapshot inicial'
    from public.inventory_snapshot_items i
    where i.snapshot_id = p_snapshot_id
      and i.serial is not null;

    insert into public.inventario_kardex (
      producto_id, snapshot_id, direccion, tipo, clasificacion,
      cantidad, almacen_destino, ubicacion_destino, fecha, detalle
    )
    select
      i.producto_id,
      p_snapshot_id,
      'entrada',
      'snapshot_inicial',
      'confirmado',
      sum(i.cantidad_fisica)::integer,
      i.almacen,
      i.ubicacion,
      v_snapshot_date,
      'Cantidad incorporada en snapshot inicial'
    from public.inventory_snapshot_items i
    where i.snapshot_id = p_snapshot_id
      and i.serial is null
    group by i.producto_id, i.sku, i.almacen, i.ubicacion
    having sum(i.cantidad_fisica) > 0;
  else
    -- Serializados: la misma serie puede cambiar de ubicación y eso es traslado.
    insert into public.inventario_kardex (
      producto_id, snapshot_id, serial, direccion, tipo, clasificacion,
      cantidad, almacen_destino, ubicacion_destino, fecha, detalle
    )
    select
      c.producto_id,
      p_snapshot_id,
      c.serial,
      'entrada',
      'reconciliacion',
      'confirmado',
      1,
      c.almacen,
      c.ubicacion,
      v_snapshot_date,
      'Serie nueva detectada por reconciliación'
    from public.inventory_snapshot_items c
    left join public.inventory_snapshot_items p
      on p.snapshot_id = v_previous_snapshot_id
     and p.serial = c.serial
    where c.snapshot_id = p_snapshot_id
      and c.serial is not null
      and p.id is null;

    insert into public.inventario_kardex (
      producto_id, snapshot_id, serial, direccion, tipo, clasificacion,
      cantidad,
      almacen_origen, ubicacion_origen,
      almacen_destino, ubicacion_destino,
      fecha, detalle
    )
    select
      c.producto_id,
      p_snapshot_id,
      c.serial,
      'traslado',
      'traslado',
      'confirmado',
      1,
      p.almacen,
      p.ubicacion,
      c.almacen,
      c.ubicacion,
      v_snapshot_date,
      'Cambio de ubicación detectado por reconciliación'
    from public.inventory_snapshot_items c
    join public.inventory_snapshot_items p
      on p.snapshot_id = v_previous_snapshot_id
     and p.serial = c.serial
    where c.snapshot_id = p_snapshot_id
      and c.serial is not null
      and (
        lower(trim(c.almacen)) <> lower(trim(p.almacen))
        or lower(trim(c.ubicacion)) <> lower(trim(p.ubicacion))
      );

    insert into public.inventario_kardex (
      producto_id, snapshot_id, serial, direccion, tipo, clasificacion,
      cantidad, almacen_origen, ubicacion_origen, fecha, detalle
    )
    select
      p.producto_id,
      p_snapshot_id,
      p.serial,
      'salida',
      'reconciliacion',
      'pendiente_venta',
      1,
      p.almacen,
      p.ubicacion,
      v_snapshot_date,
      'Serie ausente del nuevo snapshot; pendiente de validar contra ventas'
    from public.inventory_snapshot_items p
    left join public.inventory_snapshot_items c
      on c.snapshot_id = p_snapshot_id
     and c.serial = p.serial
    where p.snapshot_id = v_previous_snapshot_id
      and p.serial is not null
      and c.id is null;

    -- No serializados:
    -- 1) comparar por SKU + almacén + ubicación;
    -- 2) emparejar reducciones con incrementos del mismo SKU como traslados;
    -- 3) el saldo positivo es entrada y el saldo negativo queda pendiente de venta.
    with prev as (
      select
        producto_id,
        sku,
        lower(regexp_replace(trim(almacen), '\s+', ' ', 'g')) as almacen_key,
        lower(regexp_replace(trim(ubicacion), '\s+', ' ', 'g')) as ubicacion_key,
        max(almacen) as almacen,
        max(ubicacion) as ubicacion,
        sum(cantidad_fisica)::integer as qty
      from public.inventory_snapshot_items
      where snapshot_id = v_previous_snapshot_id
        and serial is null
      group by
        producto_id,
        sku,
        lower(regexp_replace(trim(almacen), '\s+', ' ', 'g')),
        lower(regexp_replace(trim(ubicacion), '\s+', ' ', 'g'))
    ),
    cand as (
      select
        producto_id,
        sku,
        lower(regexp_replace(trim(almacen), '\s+', ' ', 'g')) as almacen_key,
        lower(regexp_replace(trim(ubicacion), '\s+', ' ', 'g')) as ubicacion_key,
        max(almacen) as almacen,
        max(ubicacion) as ubicacion,
        sum(cantidad_fisica)::integer as qty
      from public.inventory_snapshot_items
      where snapshot_id = p_snapshot_id
        and serial is null
      group by
        producto_id,
        sku,
        lower(regexp_replace(trim(almacen), '\s+', ' ', 'g')),
        lower(regexp_replace(trim(ubicacion), '\s+', ' ', 'g'))
    ),
    loc_diff as (
      select
        coalesce(c.producto_id, p.producto_id) as producto_id,
        coalesce(c.sku, p.sku) as sku,
        p.almacen_key as prev_almacen_key,
        p.ubicacion_key as prev_ubicacion_key,
        p.almacen as prev_almacen,
        p.ubicacion as prev_ubicacion,
        c.almacen_key as cand_almacen_key,
        c.ubicacion_key as cand_ubicacion_key,
        c.almacen as cand_almacen,
        c.ubicacion as cand_ubicacion,
        coalesce(p.qty, 0) as prev_qty,
        coalesce(c.qty, 0) as cand_qty
      from prev p
      full join cand c
        on c.sku = p.sku
       and c.almacen_key = p.almacen_key
       and c.ubicacion_key = p.ubicacion_key
    ),
    sources as (
      select
        producto_id,
        sku,
        prev_almacen_key,
        prev_ubicacion_key,
        prev_almacen,
        prev_ubicacion,
        (prev_qty - cand_qty)::integer as qty_out
      from loc_diff
      where prev_qty > cand_qty
    ),
    destinations as (
      select
        producto_id,
        sku,
        cand_almacen_key,
        cand_ubicacion_key,
        cand_almacen,
        cand_ubicacion,
        (cand_qty - prev_qty)::integer as qty_in
      from loc_diff
      where cand_qty > prev_qty
    ),
    source_ranges as (
      select
        s.*,
        (
          sum(qty_out) over (
            partition by sku
            order by prev_almacen_key, prev_ubicacion_key
            rows between unbounded preceding and current row
          ) - qty_out
        )::integer as range_start,
        sum(qty_out) over (
          partition by sku
          order by prev_almacen_key, prev_ubicacion_key
          rows between unbounded preceding and current row
        )::integer as range_end
      from sources s
    ),
    destination_ranges as (
      select
        d.*,
        (
          sum(qty_in) over (
            partition by sku
            order by cand_almacen_key, cand_ubicacion_key
            rows between unbounded preceding and current row
          ) - qty_in
        )::integer as range_start,
        sum(qty_in) over (
          partition by sku
          order by cand_almacen_key, cand_ubicacion_key
          rows between unbounded preceding and current row
        )::integer as range_end
      from destinations d
    ),
    transfers as (
      select
        coalesce(d.producto_id, s.producto_id) as producto_id,
        s.sku,
        s.prev_almacen_key,
        s.prev_ubicacion_key,
        s.prev_almacen,
        s.prev_ubicacion,
        d.cand_almacen_key,
        d.cand_ubicacion_key,
        d.cand_almacen,
        d.cand_ubicacion,
        (
          least(s.range_end, d.range_end) -
          greatest(s.range_start, d.range_start)
        )::integer as qty
      from source_ranges s
      join destination_ranges d on d.sku = s.sku
      where
        least(s.range_end, d.range_end) >
        greatest(s.range_start, d.range_start)
    )
    insert into public.inventario_kardex (
      producto_id, snapshot_id, direccion, tipo, clasificacion,
      cantidad,
      almacen_origen, ubicacion_origen,
      almacen_destino, ubicacion_destino,
      fecha, detalle
    )
    select
      t.producto_id,
      p_snapshot_id,
      'traslado',
      'traslado',
      'confirmado',
      t.qty,
      t.prev_almacen,
      t.prev_ubicacion,
      t.cand_almacen,
      t.cand_ubicacion,
      v_snapshot_date,
      'Traslado de producto no serializado detectado por reconciliación'
    from transfers t
    where t.qty > 0;

    with prev as (
      select
        producto_id,
        sku,
        lower(regexp_replace(trim(almacen), '\s+', ' ', 'g')) as almacen_key,
        lower(regexp_replace(trim(ubicacion), '\s+', ' ', 'g')) as ubicacion_key,
        max(almacen) as almacen,
        max(ubicacion) as ubicacion,
        sum(cantidad_fisica)::integer as qty
      from public.inventory_snapshot_items
      where snapshot_id = v_previous_snapshot_id
        and serial is null
      group by
        producto_id,
        sku,
        lower(regexp_replace(trim(almacen), '\s+', ' ', 'g')),
        lower(regexp_replace(trim(ubicacion), '\s+', ' ', 'g'))
    ),
    cand as (
      select
        producto_id,
        sku,
        lower(regexp_replace(trim(almacen), '\s+', ' ', 'g')) as almacen_key,
        lower(regexp_replace(trim(ubicacion), '\s+', ' ', 'g')) as ubicacion_key,
        max(almacen) as almacen,
        max(ubicacion) as ubicacion,
        sum(cantidad_fisica)::integer as qty
      from public.inventory_snapshot_items
      where snapshot_id = p_snapshot_id
        and serial is null
      group by
        producto_id,
        sku,
        lower(regexp_replace(trim(almacen), '\s+', ' ', 'g')),
        lower(regexp_replace(trim(ubicacion), '\s+', ' ', 'g'))
    ),
    loc_diff as (
      select
        coalesce(c.producto_id, p.producto_id) as producto_id,
        coalesce(c.sku, p.sku) as sku,
        p.almacen_key as prev_almacen_key,
        p.ubicacion_key as prev_ubicacion_key,
        p.almacen as prev_almacen,
        p.ubicacion as prev_ubicacion,
        c.almacen_key as cand_almacen_key,
        c.ubicacion_key as cand_ubicacion_key,
        c.almacen as cand_almacen,
        c.ubicacion as cand_ubicacion,
        coalesce(p.qty, 0) as prev_qty,
        coalesce(c.qty, 0) as cand_qty
      from prev p
      full join cand c
        on c.sku = p.sku
       and c.almacen_key = p.almacen_key
       and c.ubicacion_key = p.ubicacion_key
    ),
    sources as (
      select
        producto_id,
        sku,
        prev_almacen_key,
        prev_ubicacion_key,
        prev_almacen,
        prev_ubicacion,
        (prev_qty - cand_qty)::integer as qty_out
      from loc_diff
      where prev_qty > cand_qty
    ),
    destinations as (
      select
        producto_id,
        sku,
        cand_almacen_key,
        cand_ubicacion_key,
        cand_almacen,
        cand_ubicacion,
        (cand_qty - prev_qty)::integer as qty_in
      from loc_diff
      where cand_qty > prev_qty
    ),
    source_ranges as (
      select
        s.*,
        (
          sum(qty_out) over (
            partition by sku
            order by prev_almacen_key, prev_ubicacion_key
            rows between unbounded preceding and current row
          ) - qty_out
        )::integer as range_start,
        sum(qty_out) over (
          partition by sku
          order by prev_almacen_key, prev_ubicacion_key
          rows between unbounded preceding and current row
        )::integer as range_end
      from sources s
    ),
    destination_ranges as (
      select
        d.*,
        (
          sum(qty_in) over (
            partition by sku
            order by cand_almacen_key, cand_ubicacion_key
            rows between unbounded preceding and current row
          ) - qty_in
        )::integer as range_start,
        sum(qty_in) over (
          partition by sku
          order by cand_almacen_key, cand_ubicacion_key
          rows between unbounded preceding and current row
        )::integer as range_end
      from destinations d
    ),
    transfers as (
      select
        s.sku,
        s.prev_almacen_key,
        s.prev_ubicacion_key,
        d.cand_almacen_key,
        d.cand_ubicacion_key,
        (
          least(s.range_end, d.range_end) -
          greatest(s.range_start, d.range_start)
        )::integer as qty
      from source_ranges s
      join destination_ranges d on d.sku = s.sku
      where
        least(s.range_end, d.range_end) >
        greatest(s.range_start, d.range_start)
    ),
    transferred_in as (
      select
        sku,
        cand_almacen_key,
        cand_ubicacion_key,
        sum(qty)::integer as qty
      from transfers
      group by sku, cand_almacen_key, cand_ubicacion_key
    )
    insert into public.inventario_kardex (
      producto_id, snapshot_id, direccion, tipo, clasificacion,
      cantidad, almacen_destino, ubicacion_destino, fecha, detalle
    )
    select
      d.producto_id,
      p_snapshot_id,
      'entrada',
      'reconciliacion',
      'confirmado',
      d.qty_in - coalesce(t.qty, 0),
      d.cand_almacen,
      d.cand_ubicacion,
      v_snapshot_date,
      'Incremento neto detectado por reconciliación'
    from destinations d
    left join transferred_in t
      on t.sku = d.sku
     and t.cand_almacen_key = d.cand_almacen_key
     and t.cand_ubicacion_key = d.cand_ubicacion_key
    where d.qty_in - coalesce(t.qty, 0) > 0;

    with prev as (
      select
        producto_id,
        sku,
        lower(regexp_replace(trim(almacen), '\s+', ' ', 'g')) as almacen_key,
        lower(regexp_replace(trim(ubicacion), '\s+', ' ', 'g')) as ubicacion_key,
        max(almacen) as almacen,
        max(ubicacion) as ubicacion,
        sum(cantidad_fisica)::integer as qty
      from public.inventory_snapshot_items
      where snapshot_id = v_previous_snapshot_id
        and serial is null
      group by
        producto_id,
        sku,
        lower(regexp_replace(trim(almacen), '\s+', ' ', 'g')),
        lower(regexp_replace(trim(ubicacion), '\s+', ' ', 'g'))
    ),
    cand as (
      select
        producto_id,
        sku,
        lower(regexp_replace(trim(almacen), '\s+', ' ', 'g')) as almacen_key,
        lower(regexp_replace(trim(ubicacion), '\s+', ' ', 'g')) as ubicacion_key,
        max(almacen) as almacen,
        max(ubicacion) as ubicacion,
        sum(cantidad_fisica)::integer as qty
      from public.inventory_snapshot_items
      where snapshot_id = p_snapshot_id
        and serial is null
      group by
        producto_id,
        sku,
        lower(regexp_replace(trim(almacen), '\s+', ' ', 'g')),
        lower(regexp_replace(trim(ubicacion), '\s+', ' ', 'g'))
    ),
    loc_diff as (
      select
        coalesce(c.producto_id, p.producto_id) as producto_id,
        coalesce(c.sku, p.sku) as sku,
        p.almacen_key as prev_almacen_key,
        p.ubicacion_key as prev_ubicacion_key,
        p.almacen as prev_almacen,
        p.ubicacion as prev_ubicacion,
        c.almacen_key as cand_almacen_key,
        c.ubicacion_key as cand_ubicacion_key,
        coalesce(p.qty, 0) as prev_qty,
        coalesce(c.qty, 0) as cand_qty
      from prev p
      full join cand c
        on c.sku = p.sku
       and c.almacen_key = p.almacen_key
       and c.ubicacion_key = p.ubicacion_key
    ),
    sources as (
      select
        producto_id,
        sku,
        prev_almacen_key,
        prev_ubicacion_key,
        prev_almacen,
        prev_ubicacion,
        (prev_qty - cand_qty)::integer as qty_out
      from loc_diff
      where prev_qty > cand_qty
    ),
    destinations as (
      select
        sku,
        cand_almacen_key,
        cand_ubicacion_key,
        (cand_qty - prev_qty)::integer as qty_in
      from loc_diff
      where cand_qty > prev_qty
    ),
    source_ranges as (
      select
        s.*,
        (
          sum(qty_out) over (
            partition by sku
            order by prev_almacen_key, prev_ubicacion_key
            rows between unbounded preceding and current row
          ) - qty_out
        )::integer as range_start,
        sum(qty_out) over (
          partition by sku
          order by prev_almacen_key, prev_ubicacion_key
          rows between unbounded preceding and current row
        )::integer as range_end
      from sources s
    ),
    destination_ranges as (
      select
        d.*,
        (
          sum(qty_in) over (
            partition by sku
            order by cand_almacen_key, cand_ubicacion_key
            rows between unbounded preceding and current row
          ) - qty_in
        )::integer as range_start,
        sum(qty_in) over (
          partition by sku
          order by cand_almacen_key, cand_ubicacion_key
          rows between unbounded preceding and current row
        )::integer as range_end
      from destinations d
    ),
    transfers as (
      select
        s.sku,
        s.prev_almacen_key,
        s.prev_ubicacion_key,
        (
          least(s.range_end, d.range_end) -
          greatest(s.range_start, d.range_start)
        )::integer as qty
      from source_ranges s
      join destination_ranges d on d.sku = s.sku
      where
        least(s.range_end, d.range_end) >
        greatest(s.range_start, d.range_start)
    ),
    transferred_out as (
      select
        sku,
        prev_almacen_key,
        prev_ubicacion_key,
        sum(qty)::integer as qty
      from transfers
      group by sku, prev_almacen_key, prev_ubicacion_key
    )
    insert into public.inventario_kardex (
      producto_id, snapshot_id, direccion, tipo, clasificacion,
      cantidad, almacen_origen, ubicacion_origen, fecha, detalle
    )
    select
      s.producto_id,
      p_snapshot_id,
      'salida',
      'reconciliacion',
      'pendiente_venta',
      s.qty_out - coalesce(t.qty, 0),
      s.prev_almacen,
      s.prev_ubicacion,
      v_snapshot_date,
      'Reducción neta detectada; pendiente de validar contra ventas'
    from sources s
    left join transferred_out t
      on t.sku = s.sku
     and t.prev_almacen_key = s.prev_almacen_key
     and t.prev_ubicacion_key = s.prev_ubicacion_key
    where s.qty_out - coalesce(t.qty, 0) > 0;
  end if;

  insert into public.inventory_serial_registry (
    serial,
    sku,
    producto_id,
    first_snapshot_id,
    last_snapshot_id,
    first_seen_at,
    last_seen_at
  )
  select distinct
    i.serial,
    i.sku,
    i.producto_id,
    p_snapshot_id,
    p_snapshot_id,
    now(),
    now()
  from public.inventory_snapshot_items i
  where i.snapshot_id = p_snapshot_id
    and i.serial is not null
  on conflict (serial) do update
  set
    last_snapshot_id = excluded.last_snapshot_id,
    last_seen_at = now();

  if v_previous_snapshot_id is not null then
    update public.inventory_snapshots
    set status = 'superseded'
    where id = v_previous_snapshot_id;
  end if;

  update public.inventory_snapshots
  set
    status = 'applied',
    applied_at = now()
  where id = p_snapshot_id;
end;
$function$;

revoke all on function public.apply_inventory_snapshot(uuid) from public;
grant execute on function public.apply_inventory_snapshot(uuid) to authenticated;

-- Una fila por SKU + almacén + ubicación. Así Stock, Exhibición y Tránsito
-- permanecen visibles simultáneamente.
drop view if exists public.inventario_stock;

create view public.inventario_stock
with (security_invoker = true)
as
with current_snapshot as (
  select id
  from public.inventory_snapshots
  where status = 'applied'
  order by applied_at desc
  limit 1
),
location_stock as (
  select
    i.producto_id,
    max(i.almacen) as almacen,
    max(i.ubicacion) as ubicacion,
    sum(i.cantidad_fisica)::bigint as cantidad_fisica,
    sum(i.cantidad_disponible)::bigint as cantidad_disponible,
    sum(i.cantidad_operativa)::bigint as stock_actual,
    count(i.serial) filter (where i.serial is not null)::bigint as series_count
  from public.inventory_snapshot_items i
  join current_snapshot cs on cs.id = i.snapshot_id
  group by
    i.producto_id,
    lower(regexp_replace(trim(i.almacen), '\\s+', ' ', 'g')),
    lower(regexp_replace(trim(i.ubicacion), '\\s+', ' ', 'g'))
)
select
  (
    p.id::text || ':' ||
    md5(coalesce(ls.almacen, '') || '|' || coalesce(ls.ubicacion, ''))
  ) as row_key,
  p.id,
  p.sku,
  p.nombre,
  p.marca,
  coalesce(p.categoria_principal, p.categoria) as categoria,
  p.categoria_principal,
  p.categoria_venta,
  p.familia,
  p.variante,
  p.costo,
  p.precio,
  p.stock_minimo,
  p.is_active,
  ls.almacen,
  ls.ubicacion,
  coalesce(ls.cantidad_fisica, 0)::bigint as cantidad_fisica,
  coalesce(ls.cantidad_disponible, 0)::bigint as cantidad_disponible,
  coalesce(ls.stock_actual, 0)::bigint as stock_actual,
  coalesce(ls.series_count, 0)::bigint as series_count,
  (
    coalesce(ls.stock_actual, 0) * p.costo
  )::numeric(14,2) as valor_stock
from public.productos p
join location_stock ls on ls.producto_id = p.id;

grant select on public.inventario_stock to authenticated;

insert into public.app_sql_versions(version, name)
values (3, 'inventario_multiubicacion');

-- 004_inventario_stock_filtros_series.sql
-- AdminGes - STOCK FILTERABLE CON SERIES
-- Requiere: 003_inventario_multiubicacion.sql
-- Ejecutar manualmente en Supabase > SQL Editor.
-- No usa Supabase Migrations.



do $$
begin
  if not exists (
    select 1 from public.app_sql_versions where version = 3
  ) then
    raise exception 'Primero ejecuta 003_inventario_multiubicacion.sql';
  end if;

  if exists (
    select 1 from public.app_sql_versions where version = 4
  ) then
    raise exception 'La version 004 ya fue aplicada';
  end if;
end
$$;

drop view if exists public.inventario_stock;

create view public.inventario_stock
with (security_invoker = true)
as
with current_snapshot as (
  select id
  from public.inventory_snapshots
  where status = 'applied'
  order by applied_at desc
  limit 1
),
location_stock as (
  select
    i.producto_id,
    max(i.almacen) as almacen,
    max(i.ubicacion) as ubicacion,
    sum(i.cantidad_fisica)::bigint as cantidad_fisica,
    sum(i.cantidad_disponible)::bigint as cantidad_disponible,
    sum(i.cantidad_operativa)::bigint as stock_actual,
    count(i.serial) filter (where i.serial is not null)::bigint as series_count,
    coalesce(
      array_agg(distinct i.serial order by i.serial)
        filter (where i.serial is not null),
      array[]::text[]
    ) as serials
  from public.inventory_snapshot_items i
  join current_snapshot cs on cs.id = i.snapshot_id
  group by
    i.producto_id,
    lower(regexp_replace(trim(i.almacen), '\s+', ' ', 'g')),
    lower(regexp_replace(trim(i.ubicacion), '\s+', ' ', 'g'))
)
select
  (
    p.id::text || ':' ||
    md5(coalesce(ls.almacen, '') || '|' || coalesce(ls.ubicacion, ''))
  ) as row_key,
  p.id,
  p.sku,
  p.nombre,
  p.marca,
  coalesce(p.categoria_principal, p.categoria) as categoria,
  p.categoria_principal,
  p.categoria_venta,
  p.familia,
  p.variante,
  p.costo,
  p.precio,
  p.stock_minimo,
  p.is_active,
  ls.almacen,
  ls.ubicacion,
  coalesce(ls.cantidad_fisica, 0)::bigint as cantidad_fisica,
  coalesce(ls.cantidad_disponible, 0)::bigint as cantidad_disponible,
  coalesce(ls.stock_actual, 0)::bigint as stock_actual,
  coalesce(ls.series_count, 0)::bigint as series_count,
  coalesce(ls.serials, array[]::text[]) as serials,
  (
    coalesce(ls.stock_actual, 0) * p.costo
  )::numeric(14,2) as valor_stock
from public.productos p
join location_stock ls on ls.producto_id = p.id;

grant select on public.inventario_stock to authenticated;

insert into public.app_sql_versions(version, name)
values (4, 'inventario_stock_filtros_series');

-- 005_registro_ventas_jornada.sql
-- AdminGes - JORNADA Y REGISTRO DE VENTAS
-- Requiere: 004_inventario_stock_filtros_series.sql
-- Ejecutar manualmente en Supabase > SQL Editor.
-- No usa Supabase Migrations.



do $$
begin
  if not exists (
    select 1 from public.app_sql_versions where version = 4
  ) then
    raise exception 'Primero ejecuta 004_inventario_stock_filtros_series.sql';
  end if;

  if exists (
    select 1 from public.app_sql_versions where version = 5
  ) then
    raise exception 'La version 005 ya fue aplicada';
  end if;
end
$$;

-- -----------------------------------------------------------------------------
-- 1. Jornada diaria y equipo en turno
-- -----------------------------------------------------------------------------
create table public.jornadas_venta (
  id uuid primary key default gen_random_uuid(),
  fecha date not null unique,
  estado text not null default 'abierta'
    check (estado in ('abierta', 'cerrada')),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);

create unique index jornadas_venta_single_open_idx
  on public.jornadas_venta ((estado))
  where estado = 'abierta';

create table public.jornada_personal (
  jornada_id uuid not null
    references public.jornadas_venta(id) on delete cascade,
  persona_id uuid not null
    references public.personas(id) on delete restrict,
  en_turno boolean not null default false,
  inicio_turno timestamptz,
  fin_turno timestamptz,
  updated_at timestamptz not null default now(),
  primary key (jornada_id, persona_id)
);

create index jornada_personal_persona_idx
  on public.jornada_personal(persona_id, jornada_id);

-- -----------------------------------------------------------------------------
-- 2. Extender ventas existentes
-- -----------------------------------------------------------------------------
alter table public.ventas
  add column if not exists jornada_id uuid
    references public.jornadas_venta(id) on delete restrict,
  add column if not exists estado text not null default 'confirmada'
    check (estado in ('confirmada', 'anulada')),
  add column if not exists anulada_at timestamptz,
  add column if not exists anulada_motivo text,
  add column if not exists created_by uuid default auth.uid();

create index if not exists ventas_jornada_fecha_idx
  on public.ventas(jornada_id, fecha desc);
create index if not exists ventas_estado_fecha_idx
  on public.ventas(estado, fecha desc);

alter table public.venta_detalles
  add column if not exists sku text,
  add column if not exists descripcion text,
  add column if not exists serial text,
  add column if not exists almacen text,
  add column if not exists ubicacion text;

create index if not exists venta_detalles_serial_idx
  on public.venta_detalles(serial)
  where serial is not null;

create table public.venta_pagos (
  id bigint generated always as identity primary key,
  venta_id uuid not null references public.ventas(id) on delete cascade,
  metodo text not null check (
    metodo in ('efectivo', 'tarjeta', 'yape', 'plin', 'transferencia')
  ),
  monto numeric(12,2) not null check (monto > 0),
  referencia text,
  created_at timestamptz not null default now()
);

create index venta_pagos_venta_idx on public.venta_pagos(venta_id);
create index venta_pagos_metodo_idx on public.venta_pagos(metodo, created_at desc);

-- -----------------------------------------------------------------------------
-- 3. Seguridad / Data API
-- -----------------------------------------------------------------------------
alter table public.jornadas_venta enable row level security;
alter table public.jornada_personal enable row level security;
alter table public.venta_pagos enable row level security;

create policy jornadas_venta_authenticated_all
on public.jornadas_venta for all to authenticated
using (true) with check (true);

create policy jornada_personal_authenticated_all
on public.jornada_personal for all to authenticated
using (true) with check (true);

create policy venta_pagos_authenticated_all
on public.venta_pagos for all to authenticated
using (true) with check (true);

grant select, insert, update, delete
on public.jornadas_venta to authenticated;
grant select, insert, update, delete
on public.jornada_personal to authenticated;
grant select, insert, update, delete
on public.venta_pagos to authenticated;

grant select, insert, update, delete on public.ventas to authenticated;
grant select, insert, update, delete on public.venta_detalles to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Abrir jornada
-- -----------------------------------------------------------------------------
create or replace function public.open_sales_day(p_fecha date)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_jornada_id uuid;
  v_existing_state text;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if p_fecha <> (timezone('America/Lima', now()))::date then
    raise exception 'ONLY_CURRENT_DAY';
  end if;

  select id, estado
  into v_jornada_id, v_existing_state
  from public.jornadas_venta
  where fecha = p_fecha
  limit 1;

  if v_jornada_id is not null then
    if v_existing_state = 'cerrada' then
      raise exception 'DAY_ALREADY_CLOSED';
    end if;

    return v_jornada_id;
  end if;

  if exists (
    select 1
    from public.jornadas_venta
    where estado = 'abierta'
  ) then
    raise exception 'ANOTHER_DAY_OPEN';
  end if;

  insert into public.jornadas_venta(fecha, estado)
  values (p_fecha, 'abierta')
  returning id into v_jornada_id;

  insert into public.jornada_personal(jornada_id, persona_id, en_turno)
  select v_jornada_id, p.id, false
  from public.personas p
  where p.is_active = true
  on conflict (jornada_id, persona_id) do nothing;

  return v_jornada_id;
end;
$function$;

revoke all on function public.open_sales_day(date) from public;
grant execute on function public.open_sales_day(date) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Turnos simples
-- -----------------------------------------------------------------------------
create or replace function public.set_sales_shift(
  p_jornada_id uuid,
  p_persona_id uuid,
  p_en_turno boolean
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not exists (
    select 1
    from public.jornadas_venta
    where id = p_jornada_id
      and estado = 'abierta'
  ) then
    raise exception 'DAY_NOT_OPEN';
  end if;

  if not exists (
    select 1
    from public.personas
    where id = p_persona_id
      and is_active = true
  ) then
    raise exception 'PERSON_NOT_ACTIVE';
  end if;

  insert into public.jornada_personal(
    jornada_id,
    persona_id,
    en_turno,
    inicio_turno,
    fin_turno,
    updated_at
  )
  values (
    p_jornada_id,
    p_persona_id,
    p_en_turno,
    case when p_en_turno then now() else null end,
    case when p_en_turno then null else now() end,
    now()
  )
  on conflict (jornada_id, persona_id) do update
  set
    en_turno = excluded.en_turno,
    inicio_turno = case
      when excluded.en_turno and public.jornada_personal.inicio_turno is null
        then now()
      else public.jornada_personal.inicio_turno
    end,
    fin_turno = case
      when excluded.en_turno then null
      else now()
    end,
    updated_at = now();
end;
$function$;

revoke all on function public.set_sales_shift(uuid, uuid, boolean) from public;
grant execute on function public.set_sales_shift(uuid, uuid, boolean)
to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Cerrar jornada
-- -----------------------------------------------------------------------------
create or replace function public.close_sales_day(p_jornada_id uuid)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  update public.jornadas_venta
  set
    estado = 'cerrada',
    closed_at = now()
  where id = p_jornada_id
    and estado = 'abierta';

  if not found then
    raise exception 'DAY_NOT_OPEN';
  end if;

  update public.jornada_personal
  set
    en_turno = false,
    fin_turno = coalesce(fin_turno, now()),
    updated_at = now()
  where jornada_id = p_jornada_id
    and en_turno = true;
end;
$function$;

revoke all on function public.close_sales_day(uuid) from public;
grant execute on function public.close_sales_day(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 7. Registrar venta de forma atómica
-- p_items:
-- [{ producto_id, serial?, cantidad, precio_unitario }]
--
-- p_pagos:
-- [{ metodo, monto, referencia? }]
-- -----------------------------------------------------------------------------
create or replace function public.register_sale(
  p_jornada_id uuid,
  p_promotor_id uuid,
  p_items jsonb,
  p_pagos jsonb,
  p_observacion text default null
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_jornada_fecha date;
  v_venta_id uuid;
  v_snapshot_id uuid;
  v_snapshot_applied_at timestamptz;
  v_item jsonb;
  v_pago jsonb;
  v_producto_id uuid;
  v_producto_sku text;
  v_producto_nombre text;
  v_serial text;
  v_cantidad integer;
  v_precio numeric(12,2);
  v_total numeric(12,2) := 0;
  v_total_pagos numeric(12,2) := 0;
  v_snapshot_stock integer;
  v_sold_since_snapshot integer;
  v_available integer;
  v_almacen text;
  v_ubicacion text;
  v_seen_serials text[] := array[]::text[];
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'SALE_ITEMS_REQUIRED';
  end if;

  if jsonb_typeof(p_pagos) <> 'array' or jsonb_array_length(p_pagos) = 0 then
    raise exception 'SALE_PAYMENTS_REQUIRED';
  end if;

  select fecha
  into v_jornada_fecha
  from public.jornadas_venta
  where id = p_jornada_id
    and estado = 'abierta'
  for update;

  if not found then
    raise exception 'DAY_NOT_OPEN';
  end if;

  if v_jornada_fecha <> (timezone('America/Lima', now()))::date then
    raise exception 'ONLY_CURRENT_DAY';
  end if;

  if not exists (
    select 1
    from public.jornada_personal
    where jornada_id = p_jornada_id
      and persona_id = p_promotor_id
      and en_turno = true
  ) then
    raise exception 'PERSON_NOT_ON_SHIFT';
  end if;

  select id, applied_at
  into v_snapshot_id, v_snapshot_applied_at
  from public.inventory_snapshots
  where status = 'applied'
  order by applied_at desc nulls last, created_at desc
  limit 1;

  if v_snapshot_id is null then
    raise exception 'NO_APPLIED_SNAPSHOT';
  end if;

  -- Validar items, bloquear recursos y calcular total.
  for v_item in
    select value from jsonb_array_elements(p_items)
  loop
    begin
      v_producto_id := (v_item->>'producto_id')::uuid;
      v_cantidad := (v_item->>'cantidad')::integer;
      v_precio := round((v_item->>'precio_unitario')::numeric, 2);
    exception
      when others then
        raise exception 'INVALID_SALE_ITEM';
    end;

    v_serial := nullif(upper(regexp_replace(coalesce(v_item->>'serial', ''), '\s+', '', 'g')), '');

    if v_cantidad is null or v_cantidad <= 0 then
      raise exception 'INVALID_QUANTITY';
    end if;

    if v_precio is null or v_precio < 0 then
      raise exception 'INVALID_PRICE';
    end if;

    select sku, nombre
    into v_producto_sku, v_producto_nombre
    from public.productos
    where id = v_producto_id
      and is_active = true;

    if not found then
      raise exception 'PRODUCT_NOT_FOUND';
    end if;

    if v_serial is not null then
      if v_cantidad <> 1 then
        raise exception 'SERIAL_QUANTITY_MUST_BE_ONE';
      end if;

      if v_serial = any(v_seen_serials) then
        raise exception 'DUPLICATE_SERIAL_IN_SALE';
      end if;

      v_seen_serials := array_append(v_seen_serials, v_serial);

      perform pg_advisory_xact_lock(
        hashtextextended('sale-serial:' || v_serial, 0)
      );

      select i.almacen, i.ubicacion
      into v_almacen, v_ubicacion
      from public.inventory_snapshot_items i
      where i.snapshot_id = v_snapshot_id
        and i.producto_id = v_producto_id
        and upper(i.serial) = v_serial
        and lower(trim(i.almacen)) = lower('KIOSKO MALL IQUITOS - KIO37')
        and lower(trim(i.ubicacion)) = 'stock'
        and i.cantidad_disponible > 0
      limit 1;

      if not found then
        raise exception 'SERIAL_NOT_AVAILABLE';
      end if;

      if exists (
        select 1
        from public.venta_detalles vd
        join public.ventas v on v.id = vd.venta_id
        where upper(vd.serial) = v_serial
          and v.estado = 'confirmada'
          and v.fecha > v_snapshot_applied_at
      ) then
        raise exception 'SERIAL_ALREADY_SOLD';
      end if;
    else
      perform pg_advisory_xact_lock(
        hashtextextended('sale-product:' || v_producto_id::text, 0)
      );

      select
        coalesce(sum(i.cantidad_operativa), 0)::integer,
        max(i.almacen),
        max(i.ubicacion)
      into v_snapshot_stock, v_almacen, v_ubicacion
      from public.inventory_snapshot_items i
      where i.snapshot_id = v_snapshot_id
        and i.producto_id = v_producto_id
        and i.serial is null
        and lower(trim(i.almacen)) = lower('KIOSKO MALL IQUITOS - KIO37')
        and lower(trim(i.ubicacion)) = 'stock';

      select coalesce(sum(vd.cantidad), 0)::integer
      into v_sold_since_snapshot
      from public.venta_detalles vd
      join public.ventas v on v.id = vd.venta_id
      where vd.producto_id = v_producto_id
        and vd.serial is null
        and v.estado = 'confirmada'
        and v.fecha > v_snapshot_applied_at
        and lower(trim(coalesce(vd.almacen, ''))) =
          lower('KIOSKO MALL IQUITOS - KIO37')
        and lower(trim(coalesce(vd.ubicacion, ''))) = 'stock';

      v_available := greatest(
        coalesce(v_snapshot_stock, 0) - coalesce(v_sold_since_snapshot, 0),
        0
      );

      if v_cantidad > v_available then
        raise exception 'INSUFFICIENT_STOCK';
      end if;
    end if;

    v_total := v_total + (v_cantidad * v_precio);
  end loop;

  v_total := round(v_total, 2);

  for v_pago in
    select value from jsonb_array_elements(p_pagos)
  loop
    if coalesce(v_pago->>'metodo', '') not in (
      'efectivo', 'tarjeta', 'yape', 'plin', 'transferencia'
    ) then
      raise exception 'INVALID_PAYMENT_METHOD';
    end if;

    begin
      v_total_pagos := v_total_pagos +
        round((v_pago->>'monto')::numeric, 2);
    exception
      when others then
        raise exception 'INVALID_PAYMENT_AMOUNT';
    end;
  end loop;

  v_total_pagos := round(v_total_pagos, 2);

  if v_total_pagos <> v_total then
    raise exception 'PAYMENT_TOTAL_MISMATCH';
  end if;

  insert into public.ventas(
    promotor_id,
    jornada_id,
    fecha,
    total,
    observacion,
    estado,
    created_by
  )
  values (
    p_promotor_id,
    p_jornada_id,
    now(),
    v_total,
    nullif(trim(coalesce(p_observacion, '')), ''),
    'confirmada',
    auth.uid()
  )
  returning id into v_venta_id;

  -- Persistir detalles y salida de Kardex.
  for v_item in
    select value from jsonb_array_elements(p_items)
  loop
    v_producto_id := (v_item->>'producto_id')::uuid;
    v_cantidad := (v_item->>'cantidad')::integer;
    v_precio := round((v_item->>'precio_unitario')::numeric, 2);
    v_serial := nullif(upper(regexp_replace(coalesce(v_item->>'serial', ''), '\s+', '', 'g')), '');

    select sku, nombre
    into v_producto_sku, v_producto_nombre
    from public.productos
    where id = v_producto_id;

    if v_serial is not null then
      select i.almacen, i.ubicacion
      into v_almacen, v_ubicacion
      from public.inventory_snapshot_items i
      where i.snapshot_id = v_snapshot_id
        and i.producto_id = v_producto_id
        and upper(i.serial) = v_serial
      limit 1;
    else
      v_almacen := 'KIOSKO MALL IQUITOS - KIO37';
      v_ubicacion := 'Stock';
    end if;

    insert into public.venta_detalles(
      venta_id,
      producto_id,
      cantidad,
      precio_unitario,
      sku,
      descripcion,
      serial,
      almacen,
      ubicacion
    )
    values (
      v_venta_id,
      v_producto_id,
      v_cantidad,
      v_precio,
      v_producto_sku,
      v_producto_nombre,
      v_serial,
      v_almacen,
      v_ubicacion
    );

    insert into public.inventario_kardex(
      producto_id,
      snapshot_id,
      venta_id,
      serial,
      direccion,
      tipo,
      clasificacion,
      cantidad,
      almacen_origen,
      ubicacion_origen,
      fecha,
      detalle
    )
    values (
      v_producto_id,
      v_snapshot_id,
      v_venta_id,
      v_serial,
      'salida',
      'venta',
      'confirmado',
      v_cantidad,
      v_almacen,
      v_ubicacion,
      v_jornada_fecha,
      'Venta registrada en AdminGes'
    );
  end loop;

  insert into public.venta_pagos(
    venta_id,
    metodo,
    monto,
    referencia
  )
  select
    v_venta_id,
    value->>'metodo',
    round((value->>'monto')::numeric, 2),
    nullif(trim(coalesce(value->>'referencia', '')), '')
  from jsonb_array_elements(p_pagos);

  return v_venta_id;
end;
$function$;

revoke all on function public.register_sale(
  uuid, uuid, jsonb, jsonb, text
) from public;
grant execute on function public.register_sale(
  uuid, uuid, jsonb, jsonb, text
) to authenticated;

-- -----------------------------------------------------------------------------
-- 8. Evitar salidas pendientes duplicadas al reconciliar un snapshot.
-- Las ventas ya generan su propia salida en inventario_kardex.
-- -----------------------------------------------------------------------------
create or replace function public.filter_known_sales_from_reconciliation()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_previous_applied_at timestamptz;
  v_known_sales integer := 0;
begin
  if not (
    new.tipo = 'reconciliacion'
    and new.direccion = 'salida'
    and new.clasificacion = 'pendiente_venta'
  ) then
    return new;
  end if;

  select applied_at
  into v_previous_applied_at
  from public.inventory_snapshots
  where status = 'applied'
    and id <> new.snapshot_id
  order by applied_at desc nulls last, created_at desc
  limit 1;

  if new.serial is not null then
    if exists (
      select 1
      from public.venta_detalles vd
      join public.ventas v on v.id = vd.venta_id
      where upper(vd.serial) = upper(new.serial)
        and v.estado = 'confirmada'
        and (
          v_previous_applied_at is null
          or v.fecha > v_previous_applied_at
        )
    ) then
      return null;
    end if;

    return new;
  end if;

  select coalesce(sum(vd.cantidad), 0)::integer
  into v_known_sales
  from public.venta_detalles vd
  join public.ventas v on v.id = vd.venta_id
  where vd.producto_id = new.producto_id
    and vd.serial is null
    and v.estado = 'confirmada'
    and (
      v_previous_applied_at is null
      or v.fecha > v_previous_applied_at
    )
    and lower(trim(coalesce(vd.almacen, ''))) =
      lower(trim(coalesce(new.almacen_origen, '')))
    and lower(trim(coalesce(vd.ubicacion, ''))) =
      lower(trim(coalesce(new.ubicacion_origen, '')));

  new.cantidad := greatest(new.cantidad - v_known_sales, 0);

  if new.cantidad = 0 then
    return null;
  end if;

  return new;
end;
$function$;

drop trigger if exists inventario_kardex_filter_known_sales
on public.inventario_kardex;

create trigger inventario_kardex_filter_known_sales
before insert on public.inventario_kardex
for each row
execute function public.filter_known_sales_from_reconciliation();

-- -----------------------------------------------------------------------------
-- 9. Stock operativo = snapshot vigente - ventas confirmadas posteriores.
-- El físico continúa siendo el snapshot.
-- -----------------------------------------------------------------------------
drop view if exists public.inventario_stock;

create view public.inventario_stock
with (security_invoker = true)
as
with current_snapshot as (
  select id, applied_at
  from public.inventory_snapshots
  where status = 'applied'
  order by applied_at desc nulls last, created_at desc
  limit 1
),
sold_serials as (
  select distinct upper(vd.serial) as serial
  from public.venta_detalles vd
  join public.ventas v on v.id = vd.venta_id
  join current_snapshot cs on true
  where vd.serial is not null
    and v.estado = 'confirmada'
    and v.fecha > cs.applied_at
),
sold_nonserial as (
  select
    vd.producto_id,
    lower(regexp_replace(trim(coalesce(vd.almacen, '')), '\s+', ' ', 'g'))
      as almacen_key,
    lower(regexp_replace(trim(coalesce(vd.ubicacion, '')), '\s+', ' ', 'g'))
      as ubicacion_key,
    sum(vd.cantidad)::bigint as cantidad
  from public.venta_detalles vd
  join public.ventas v on v.id = vd.venta_id
  join current_snapshot cs on true
  where vd.serial is null
    and v.estado = 'confirmada'
    and v.fecha > cs.applied_at
  group by
    vd.producto_id,
    lower(regexp_replace(trim(coalesce(vd.almacen, '')), '\s+', ' ', 'g')),
    lower(regexp_replace(trim(coalesce(vd.ubicacion, '')), '\s+', ' ', 'g'))
),
location_base as (
  select
    i.producto_id,
    lower(regexp_replace(trim(i.almacen), '\s+', ' ', 'g')) as almacen_key,
    lower(regexp_replace(trim(i.ubicacion), '\s+', ' ', 'g')) as ubicacion_key,
    max(i.almacen) as almacen,
    max(i.ubicacion) as ubicacion,
    sum(i.cantidad_fisica)::bigint as cantidad_fisica,
    sum(
      case
        when i.serial is not null and ss.serial is not null then 0
        else i.cantidad_disponible
      end
    )::bigint as cantidad_disponible_base,
    sum(
      case
        when i.serial is not null and ss.serial is not null then 0
        else i.cantidad_operativa
      end
    )::bigint as stock_actual_base,
    count(i.serial) filter (
      where i.serial is not null and ss.serial is null
    )::bigint as series_count,
    coalesce(
      array_agg(distinct i.serial order by i.serial) filter (
        where i.serial is not null and ss.serial is null
      ),
      array[]::text[]
    ) as serials
  from public.inventory_snapshot_items i
  join current_snapshot cs on cs.id = i.snapshot_id
  left join sold_serials ss on ss.serial = upper(i.serial)
  group by
    i.producto_id,
    lower(regexp_replace(trim(i.almacen), '\s+', ' ', 'g')),
    lower(regexp_replace(trim(i.ubicacion), '\s+', ' ', 'g'))
),
location_stock as (
  select
    lb.*,
    greatest(
      lb.cantidad_disponible_base - coalesce(sn.cantidad, 0),
      0
    )::bigint as cantidad_disponible,
    greatest(
      lb.stock_actual_base - coalesce(sn.cantidad, 0),
      0
    )::bigint as stock_actual
  from location_base lb
  left join sold_nonserial sn
    on sn.producto_id = lb.producto_id
   and sn.almacen_key = lb.almacen_key
   and sn.ubicacion_key = lb.ubicacion_key
)
select
  (
    p.id::text || ':' ||
    md5(coalesce(ls.almacen, '') || '|' || coalesce(ls.ubicacion, ''))
  ) as row_key,
  p.id,
  p.sku,
  p.nombre,
  p.marca,
  coalesce(p.categoria_principal, p.categoria) as categoria,
  p.categoria_principal,
  p.categoria_venta,
  p.familia,
  p.variante,
  p.costo,
  p.precio,
  p.stock_minimo,
  p.is_active,
  ls.almacen,
  ls.ubicacion,
  coalesce(ls.cantidad_fisica, 0)::bigint as cantidad_fisica,
  coalesce(ls.cantidad_disponible, 0)::bigint as cantidad_disponible,
  coalesce(ls.stock_actual, 0)::bigint as stock_actual,
  coalesce(ls.series_count, 0)::bigint as series_count,
  coalesce(ls.serials, array[]::text[]) as serials,
  (
    coalesce(ls.stock_actual, 0) * p.costo
  )::numeric(14,2) as valor_stock
from public.productos p
join location_stock ls on ls.producto_id = p.id;

grant select on public.inventario_stock to authenticated;

insert into public.app_sql_versions(version, name)
values (5, 'registro_ventas_jornada');

-- 006_ventas_cuotas_equipo_diario.sql
-- AdminGes - CONFIGURACION DIARIA DE EQUIPO Y CUOTAS
-- Requiere: 005_registro_ventas_jornada.sql
-- Ejecutar manualmente en Supabase > SQL Editor.
-- No usa Supabase Migrations.



do $$
begin
  if not exists (
    select 1 from public.app_sql_versions where version = 5
  ) then
    raise exception 'Primero ejecuta 005_registro_ventas_jornada.sql';
  end if;

  if exists (
    select 1 from public.app_sql_versions where version = 6
  ) then
    raise exception 'La version 006 ya fue aplicada';
  end if;
end
$$;

-- -----------------------------------------------------------------------------
-- 1. Personal: capacidad de venta y estado laboral.
-- is_active indica si la persona sigue activa en la organización.
-- estado_laboral permite excluir temporalmente vacaciones sin desactivarla.
-- -----------------------------------------------------------------------------
alter table public.personas
  add column if not exists puede_vender boolean not null default false,
  add column if not exists estado_laboral text not null default 'activo'
    check (estado_laboral in ('activo', 'vacaciones'));

insert into public.puestos(nombre)
values ('Supervisor')
on conflict (nombre) do nothing;

update public.personas p
set puede_vender = true
from public.puestos pu
where pu.id = p.puesto_id
  and lower(trim(pu.nombre)) = 'promotor';

-- -----------------------------------------------------------------------------
-- 2. Jornada: cuotas y configuración de apertura.
-- AMT y SC+ son monetarios; Láminas se mide en unidades.
-- -----------------------------------------------------------------------------
alter table public.jornadas_venta
  add column if not exists configurada boolean not null default false,
  add column if not exists cuota_amt numeric(12,2) not null default 0
    check (cuota_amt >= 0),
  add column if not exists cuota_laminas integer not null default 0
    check (cuota_laminas >= 0),
  add column if not exists cuota_sc_plus numeric(12,2) not null default 0
    check (cuota_sc_plus >= 0);

alter table public.jornada_personal
  add column if not exists disponible boolean not null default false,
  add column if not exists vende_hoy boolean not null default false,
  add column if not exists hora_ingreso_programada time;

create index if not exists jornada_personal_disponible_idx
  on public.jornada_personal(jornada_id, disponible, vende_hoy);

-- -----------------------------------------------------------------------------
-- 3. Apertura/configuración del día.
-- p_equipo:
-- [
--   {
--     "persona_id": "uuid",
--     "hora_ingreso": "09:00",
--     "vende_hoy": true
--   }
-- ]
-- -----------------------------------------------------------------------------
drop function if exists public.open_sales_day(date);

create function public.open_sales_day(
  p_fecha date,
  p_cuota_amt numeric,
  p_cuota_laminas integer,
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
  v_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if p_fecha <> (timezone('America/Lima', now()))::date then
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

  if jsonb_typeof(p_equipo) <> 'array'
    or jsonb_array_length(p_equipo) = 0
  then
    raise exception 'DAILY_TEAM_REQUIRED';
  end if;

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

    if v_hora < time '09:00'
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
    from public.personas
    where id = v_persona_id;

    if not found or not v_is_active then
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
    cuota_amt = round(p_cuota_amt, 2),
    cuota_laminas = p_cuota_laminas,
    cuota_sc_plus = round(p_cuota_sc_plus, 2)
  where id = v_jornada_id;

  return v_jornada_id;
end;
$function$;

revoke all on function public.open_sales_day(
  date, numeric, integer, numeric, jsonb
) from public;
grant execute on function public.open_sales_day(
  date, numeric, integer, numeric, jsonb
) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Inicio/fin de turno: solo personal programado y disponible.
-- -----------------------------------------------------------------------------
create or replace function public.set_sales_shift(
  p_jornada_id uuid,
  p_persona_id uuid,
  p_en_turno boolean
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if not exists (
    select 1
    from public.jornadas_venta
    where id = p_jornada_id
      and estado = 'abierta'
      and configurada = true
  ) then
    raise exception 'DAY_NOT_OPEN';
  end if;

  if not exists (
    select 1
    from public.jornada_personal jp
    join public.personas p on p.id = jp.persona_id
    where jp.jornada_id = p_jornada_id
      and jp.persona_id = p_persona_id
      and jp.disponible = true
      and p.is_active = true
      and p.estado_laboral = 'activo'
  ) then
    raise exception 'PERSON_NOT_AVAILABLE';
  end if;

  update public.jornada_personal
  set
    en_turno = p_en_turno,
    inicio_turno = case
      when p_en_turno and inicio_turno is null then now()
      else inicio_turno
    end,
    fin_turno = case
      when p_en_turno then null
      else now()
    end,
    updated_at = now()
  where jornada_id = p_jornada_id
    and persona_id = p_persona_id;
end;
$function$;

revoke all on function public.set_sales_shift(uuid, uuid, boolean) from public;
grant execute on function public.set_sales_shift(uuid, uuid, boolean)
to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Validación adicional para ventas.
-- Protege también inserciones directas que intenten saltar la UI.
-- -----------------------------------------------------------------------------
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

  if not exists (
    select 1
    from public.jornada_personal jp
    join public.jornadas_venta j on j.id = jp.jornada_id
    join public.personas p on p.id = jp.persona_id
    where jp.jornada_id = new.jornada_id
      and jp.persona_id = new.promotor_id
      and jp.disponible = true
      and jp.vende_hoy = true
      and jp.en_turno = true
      and j.estado = 'abierta'
      and j.configurada = true
      and p.is_active = true
      and p.estado_laboral = 'activo'
      and p.puede_vender = true
  ) then
    raise exception 'PERSON_NOT_ALLOWED_TO_SELL';
  end if;

  return new;
end;
$function$;

drop trigger if exists ventas_validate_seller
on public.ventas;

create trigger ventas_validate_seller
before insert or update of promotor_id, jornada_id, estado
on public.ventas
for each row
execute function public.validate_sale_seller();

-- -----------------------------------------------------------------------------
-- 6. Cierre: la jornada debe haber sido configurada con cuotas/equipo.
-- -----------------------------------------------------------------------------
create or replace function public.close_sales_day(p_jornada_id uuid)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  update public.jornadas_venta
  set
    estado = 'cerrada',
    closed_at = now()
  where id = p_jornada_id
    and estado = 'abierta'
    and configurada = true;

  if not found then
    raise exception 'DAY_NOT_OPEN';
  end if;

  update public.jornada_personal
  set
    en_turno = false,
    fin_turno = coalesce(fin_turno, now()),
    updated_at = now()
  where jornada_id = p_jornada_id
    and en_turno = true;
end;
$function$;

revoke all on function public.close_sales_day(uuid) from public;
grant execute on function public.close_sales_day(uuid) to authenticated;

insert into public.app_sql_versions(version, name)
values (6, 'ventas_cuotas_equipo_diario');

-- 007_cerrar_jornadas_pendientes.sql
-- AdminGes - CIERRE DE JORNADAS PENDIENTES
-- Requiere: 006_ventas_cuotas_equipo_diario.sql
-- Ejecutar manualmente en Supabase > SQL Editor.
-- No usa Supabase Migrations.



do $$
begin
  if not exists (
    select 1 from public.app_sql_versions where version = 6
  ) then
    raise exception 'Primero ejecuta 006_ventas_cuotas_equipo_diario.sql';
  end if;

  if exists (
    select 1 from public.app_sql_versions where version = 7
  ) then
    raise exception 'La version 007 ya fue aplicada';
  end if;
end
$$;

-- Permite cerrar cualquier jornada que siga abierta, incluso jornadas
-- antiguas creadas antes de la configuracion de cuotas/equipo de SQL 006.
create or replace function public.close_sales_day(p_jornada_id uuid)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  update public.jornadas_venta
  set
    estado = 'cerrada',
    closed_at = coalesce(closed_at, now())
  where id = p_jornada_id
    and estado = 'abierta';

  if not found then
    raise exception 'DAY_NOT_OPEN';
  end if;

  update public.jornada_personal
  set
    en_turno = false,
    fin_turno = coalesce(fin_turno, now()),
    updated_at = now()
  where jornada_id = p_jornada_id
    and en_turno = true;
end;
$function$;

revoke all on function public.close_sales_day(uuid) from public;
grant execute on function public.close_sales_day(uuid) to authenticated;

insert into public.app_sql_versions(version, name)
values (7, 'cerrar_jornadas_pendientes');

-- 008_metodos_pago_configurables.sql
-- AdminGes - METODOS DE PAGO CONFIGURABLES
-- Requiere: 007_cerrar_jornadas_pendientes.sql
-- Ejecutar manualmente en Supabase > SQL Editor.
-- No usa Supabase Migrations.



do $$
begin
  if not exists (
    select 1 from public.app_sql_versions where version = 7
  ) then
    raise exception 'Primero ejecuta 007_cerrar_jornadas_pendientes.sql';
  end if;

  if exists (
    select 1 from public.app_sql_versions where version = 8
  ) then
    raise exception 'La version 008 ya fue aplicada';
  end if;
end
$$;

-- -----------------------------------------------------------------------------
-- 1. Catalogo configurable de medios de pago.
-- Se conserva el codigo histórico aunque una opción se desactive.
-- -----------------------------------------------------------------------------
create table public.metodos_pago (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique
    check (codigo ~ '^[a-z0-9][a-z0-9_-]{1,39}$'),
  nombre text not null,
  is_active boolean not null default true,
  requiere_referencia boolean not null default false,
  sort_order integer not null default 100,
  is_system boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index metodos_pago_nombre_key
  on public.metodos_pago (lower(trim(nombre)));

insert into public.metodos_pago(
  codigo,
  nombre,
  is_active,
  requiere_referencia,
  sort_order,
  is_system
)
values
  ('efectivo', 'Efectivo', true, false, 10, true),
  ('tarjeta', 'Tarjeta', true, true, 20, true),
  ('yape', 'Yape', true, true, 30, true),
  ('plin', 'Plin', true, true, 40, true),
  ('transferencia', 'Transferencia', true, true, 50, true)
on conflict (codigo) do update
set
  nombre = excluded.nombre,
  requiere_referencia = excluded.requiere_referencia,
  sort_order = excluded.sort_order,
  is_system = true,
  updated_at = now();

alter table public.metodos_pago enable row level security;

create policy metodos_pago_authenticated_all
on public.metodos_pago for all to authenticated
using (true) with check (true);

grant select, insert, update, delete
on public.metodos_pago to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Venta pagos deja de usar una lista fija y referencia el catálogo.
-- -----------------------------------------------------------------------------
alter table public.venta_pagos
  drop constraint if exists venta_pagos_metodo_check;

alter table public.venta_pagos
  add constraint venta_pagos_metodo_fkey
  foreign key (metodo)
  references public.metodos_pago(codigo)
  on update cascade
  on delete restrict;

-- -----------------------------------------------------------------------------
-- 3. Registrar venta valida únicamente métodos activos.
-- -----------------------------------------------------------------------------
create or replace function public.register_sale(
  p_jornada_id uuid,
  p_promotor_id uuid,
  p_items jsonb,
  p_pagos jsonb,
  p_observacion text default null
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_jornada_fecha date;
  v_venta_id uuid;
  v_snapshot_id uuid;
  v_snapshot_applied_at timestamptz;
  v_item jsonb;
  v_pago jsonb;
  v_producto_id uuid;
  v_producto_sku text;
  v_producto_nombre text;
  v_serial text;
  v_cantidad integer;
  v_precio numeric(12,2);
  v_total numeric(12,2) := 0;
  v_total_pagos numeric(12,2) := 0;
  v_snapshot_stock integer;
  v_sold_since_snapshot integer;
  v_available integer;
  v_almacen text;
  v_ubicacion text;
  v_seen_serials text[] := array[]::text[];
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'SALE_ITEMS_REQUIRED';
  end if;

  if jsonb_typeof(p_pagos) <> 'array' or jsonb_array_length(p_pagos) = 0 then
    raise exception 'SALE_PAYMENTS_REQUIRED';
  end if;

  select fecha
  into v_jornada_fecha
  from public.jornadas_venta
  where id = p_jornada_id
    and estado = 'abierta'
  for update;

  if not found then
    raise exception 'DAY_NOT_OPEN';
  end if;

  if v_jornada_fecha <> (timezone('America/Lima', now()))::date then
    raise exception 'ONLY_CURRENT_DAY';
  end if;

  if not exists (
    select 1
    from public.jornada_personal
    where jornada_id = p_jornada_id
      and persona_id = p_promotor_id
      and en_turno = true
  ) then
    raise exception 'PERSON_NOT_ON_SHIFT';
  end if;

  select id, applied_at
  into v_snapshot_id, v_snapshot_applied_at
  from public.inventory_snapshots
  where status = 'applied'
  order by applied_at desc nulls last, created_at desc
  limit 1;

  if v_snapshot_id is null then
    raise exception 'NO_APPLIED_SNAPSHOT';
  end if;

  -- Validar items, bloquear recursos y calcular total.
  for v_item in
    select value from jsonb_array_elements(p_items)
  loop
    begin
      v_producto_id := (v_item->>'producto_id')::uuid;
      v_cantidad := (v_item->>'cantidad')::integer;
      v_precio := round((v_item->>'precio_unitario')::numeric, 2);
    exception
      when others then
        raise exception 'INVALID_SALE_ITEM';
    end;

    v_serial := nullif(upper(regexp_replace(coalesce(v_item->>'serial', ''), '\s+', '', 'g')), '');

    if v_cantidad is null or v_cantidad <= 0 then
      raise exception 'INVALID_QUANTITY';
    end if;

    if v_precio is null or v_precio < 0 then
      raise exception 'INVALID_PRICE';
    end if;

    select sku, nombre
    into v_producto_sku, v_producto_nombre
    from public.productos
    where id = v_producto_id
      and is_active = true;

    if not found then
      raise exception 'PRODUCT_NOT_FOUND';
    end if;

    if v_serial is not null then
      if v_cantidad <> 1 then
        raise exception 'SERIAL_QUANTITY_MUST_BE_ONE';
      end if;

      if v_serial = any(v_seen_serials) then
        raise exception 'DUPLICATE_SERIAL_IN_SALE';
      end if;

      v_seen_serials := array_append(v_seen_serials, v_serial);

      perform pg_advisory_xact_lock(
        hashtextextended('sale-serial:' || v_serial, 0)
      );

      select i.almacen, i.ubicacion
      into v_almacen, v_ubicacion
      from public.inventory_snapshot_items i
      where i.snapshot_id = v_snapshot_id
        and i.producto_id = v_producto_id
        and upper(i.serial) = v_serial
        and lower(trim(i.almacen)) = lower('KIOSKO MALL IQUITOS - KIO37')
        and lower(trim(i.ubicacion)) = 'stock'
        and i.cantidad_disponible > 0
      limit 1;

      if not found then
        raise exception 'SERIAL_NOT_AVAILABLE';
      end if;

      if exists (
        select 1
        from public.venta_detalles vd
        join public.ventas v on v.id = vd.venta_id
        where upper(vd.serial) = v_serial
          and v.estado = 'confirmada'
          and v.fecha > v_snapshot_applied_at
      ) then
        raise exception 'SERIAL_ALREADY_SOLD';
      end if;
    else
      perform pg_advisory_xact_lock(
        hashtextextended('sale-product:' || v_producto_id::text, 0)
      );

      select
        coalesce(sum(i.cantidad_operativa), 0)::integer,
        max(i.almacen),
        max(i.ubicacion)
      into v_snapshot_stock, v_almacen, v_ubicacion
      from public.inventory_snapshot_items i
      where i.snapshot_id = v_snapshot_id
        and i.producto_id = v_producto_id
        and i.serial is null
        and lower(trim(i.almacen)) = lower('KIOSKO MALL IQUITOS - KIO37')
        and lower(trim(i.ubicacion)) = 'stock';

      select coalesce(sum(vd.cantidad), 0)::integer
      into v_sold_since_snapshot
      from public.venta_detalles vd
      join public.ventas v on v.id = vd.venta_id
      where vd.producto_id = v_producto_id
        and vd.serial is null
        and v.estado = 'confirmada'
        and v.fecha > v_snapshot_applied_at
        and lower(trim(coalesce(vd.almacen, ''))) =
          lower('KIOSKO MALL IQUITOS - KIO37')
        and lower(trim(coalesce(vd.ubicacion, ''))) = 'stock';

      v_available := greatest(
        coalesce(v_snapshot_stock, 0) - coalesce(v_sold_since_snapshot, 0),
        0
      );

      if v_cantidad > v_available then
        raise exception 'INSUFFICIENT_STOCK';
      end if;
    end if;

    v_total := v_total + (v_cantidad * v_precio);
  end loop;

  v_total := round(v_total, 2);

  for v_pago in
    select value from jsonb_array_elements(p_pagos)
  loop
    if not exists (
      select 1
      from public.metodos_pago mp
      where mp.codigo = lower(trim(coalesce(v_pago->>'metodo', '')))
        and mp.is_active = true
    ) then
      raise exception 'INVALID_PAYMENT_METHOD';
    end if;

    begin
      v_total_pagos := v_total_pagos +
        round((v_pago->>'monto')::numeric, 2);
    exception
      when others then
        raise exception 'INVALID_PAYMENT_AMOUNT';
    end;
  end loop;

  v_total_pagos := round(v_total_pagos, 2);

  if v_total_pagos <> v_total then
    raise exception 'PAYMENT_TOTAL_MISMATCH';
  end if;

  insert into public.ventas(
    promotor_id,
    jornada_id,
    fecha,
    total,
    observacion,
    estado,
    created_by
  )
  values (
    p_promotor_id,
    p_jornada_id,
    now(),
    v_total,
    nullif(trim(coalesce(p_observacion, '')), ''),
    'confirmada',
    auth.uid()
  )
  returning id into v_venta_id;

  -- Persistir detalles y salida de Kardex.
  for v_item in
    select value from jsonb_array_elements(p_items)
  loop
    v_producto_id := (v_item->>'producto_id')::uuid;
    v_cantidad := (v_item->>'cantidad')::integer;
    v_precio := round((v_item->>'precio_unitario')::numeric, 2);
    v_serial := nullif(upper(regexp_replace(coalesce(v_item->>'serial', ''), '\s+', '', 'g')), '');

    select sku, nombre
    into v_producto_sku, v_producto_nombre
    from public.productos
    where id = v_producto_id;

    if v_serial is not null then
      select i.almacen, i.ubicacion
      into v_almacen, v_ubicacion
      from public.inventory_snapshot_items i
      where i.snapshot_id = v_snapshot_id
        and i.producto_id = v_producto_id
        and upper(i.serial) = v_serial
      limit 1;
    else
      v_almacen := 'KIOSKO MALL IQUITOS - KIO37';
      v_ubicacion := 'Stock';
    end if;

    insert into public.venta_detalles(
      venta_id,
      producto_id,
      cantidad,
      precio_unitario,
      sku,
      descripcion,
      serial,
      almacen,
      ubicacion
    )
    values (
      v_venta_id,
      v_producto_id,
      v_cantidad,
      v_precio,
      v_producto_sku,
      v_producto_nombre,
      v_serial,
      v_almacen,
      v_ubicacion
    );

    insert into public.inventario_kardex(
      producto_id,
      snapshot_id,
      venta_id,
      serial,
      direccion,
      tipo,
      clasificacion,
      cantidad,
      almacen_origen,
      ubicacion_origen,
      fecha,
      detalle
    )
    values (
      v_producto_id,
      v_snapshot_id,
      v_venta_id,
      v_serial,
      'salida',
      'venta',
      'confirmado',
      v_cantidad,
      v_almacen,
      v_ubicacion,
      v_jornada_fecha,
      'Venta registrada en AdminGes'
    );
  end loop;

  insert into public.venta_pagos(
    venta_id,
    metodo,
    monto,
    referencia
  )
  select
    v_venta_id,
    lower(trim(value->>'metodo')),
    round((value->>'monto')::numeric, 2),
    nullif(trim(coalesce(value->>'referencia', '')), '')
  from jsonb_array_elements(p_pagos);

  return v_venta_id;
end;
$function$;

revoke all on function public.register_sale(
  uuid, uuid, jsonb, jsonb, text
) from public;
grant execute on function public.register_sale(
  uuid, uuid, jsonb, jsonb, text
) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Mantener updated_at sin depender del cliente.
-- -----------------------------------------------------------------------------
create or replace function public.touch_metodos_pago_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

drop trigger if exists metodos_pago_touch_updated_at
on public.metodos_pago;

create trigger metodos_pago_touch_updated_at
before update on public.metodos_pago
for each row
execute function public.touch_metodos_pago_updated_at();

insert into public.app_sql_versions(version, name)
values (8, 'metodos_pago_configurables');

-- 009_ventas_historial_reversa_ultimo_precio.sql
-- AdminGes - HISTORICO DE VENTAS, ULTIMO PRECIO Y REVERSA
-- Requiere: 008_metodos_pago_configurables.sql
-- Ejecutar manualmente en Supabase > SQL Editor.
-- No usa Supabase Migrations.



do $$
begin
  if not exists (
    select 1 from public.app_sql_versions where version = 8
  ) then
    raise exception 'Primero ejecuta 008_metodos_pago_configurables.sql';
  end if;

  if exists (
    select 1 from public.app_sql_versions where version = 9
  ) then
    raise exception 'La version 009 ya fue aplicada';
  end if;
end
$$;

-- -----------------------------------------------------------------------------
-- 1. Auditoria de anulacion.
-- -----------------------------------------------------------------------------
alter table public.ventas
  add column if not exists anulada_by uuid;

create index if not exists ventas_anulada_at_idx
  on public.ventas(anulada_at desc)
  where anulada_at is not null;

-- Kardex debe distinguir una devolución operativa producida por reversa.
alter table public.inventario_kardex
  drop constraint if exists inventario_kardex_tipo_check;

alter table public.inventario_kardex
  add constraint inventario_kardex_tipo_check check (
    tipo in (
      'snapshot_inicial',
      'reconciliacion',
      'traslado',
      'venta',
      'anulacion_venta'
    )
  );

-- -----------------------------------------------------------------------------
-- 2. Ultimo precio usado por producto.
-- Solo considera ventas que continúan confirmadas.
-- -----------------------------------------------------------------------------
drop view if exists public.ultimo_precio_venta;

create view public.ultimo_precio_venta
with (security_invoker = true)
as
select distinct on (vd.producto_id)
  vd.producto_id,
  vd.precio_unitario,
  v.id as venta_id,
  v.fecha
from public.venta_detalles vd
join public.ventas v on v.id = vd.venta_id
where v.estado = 'confirmada'
order by
  vd.producto_id,
  v.fecha desc,
  vd.id desc;

grant select on public.ultimo_precio_venta to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Resumen consultable para histórico de ventas.
-- Los agregados laterales evitan multiplicar detalles por medios de pago.
-- -----------------------------------------------------------------------------
drop view if exists public.ventas_historial_resumen;

create view public.ventas_historial_resumen
with (security_invoker = true)
as
select
  v.id,
  v.jornada_id,
  v.fecha,
  v.estado,
  v.total,
  v.observacion,
  v.anulada_at,
  v.anulada_motivo,
  v.promotor_id,
  trim(concat_ws(' ', pe.nombres, pe.apellidos)) as promotor_nombre,
  coalesce(d.unidades, 0)::bigint as unidades,
  coalesce(d.lineas, 0)::bigint as lineas,
  coalesce(d.categorias, array[]::text[]) as categorias,
  coalesce(d.tipos, array[]::text[]) as tipos,
  coalesce(pay.metodos_pago, array[]::text[]) as metodos_pago,
  lower(
    concat_ws(
      ' ',
      v.id::text,
      trim(concat_ws(' ', pe.nombres, pe.apellidos)),
      coalesce(d.busqueda, '')
    )
  ) as busqueda
from public.ventas v
join public.personas pe on pe.id = v.promotor_id
left join lateral (
  select
    sum(vd.cantidad)::bigint as unidades,
    count(*)::bigint as lineas,
    array_agg(distinct coalesce(p.categoria_principal, p.categoria))
      filter (
        where coalesce(p.categoria_principal, p.categoria) is not null
      ) as categorias,
    array_agg(distinct p.categoria_venta)
      filter (where p.categoria_venta is not null) as tipos,
    string_agg(
      distinct concat_ws(
        ' ',
        vd.sku,
        vd.descripcion,
        vd.serial,
        p.nombre,
        p.categoria_principal,
        p.categoria_venta,
        p.familia,
        p.variante
      ),
      ' '
    ) as busqueda
  from public.venta_detalles vd
  join public.productos p on p.id = vd.producto_id
  where vd.venta_id = v.id
) d on true
left join lateral (
  select
    array_agg(distinct vp.metodo)
      filter (where vp.metodo is not null) as metodos_pago
  from public.venta_pagos vp
  where vp.venta_id = v.id
) pay on true;

grant select on public.ventas_historial_resumen to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Reversa atomica.
-- No elimina datos: cambia estado, registra auditoria y genera entrada Kardex.
-- -----------------------------------------------------------------------------
create or replace function public.reverse_sale(
  p_venta_id uuid,
  p_motivo text
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_estado text;
  v_fecha timestamptz;
  v_snapshot_id uuid;
  v_motivo text;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  v_motivo := nullif(trim(coalesce(p_motivo, '')), '');

  if v_motivo is null or length(v_motivo) < 3 then
    raise exception 'REVERSAL_REASON_REQUIRED';
  end if;

  select estado, fecha
  into v_estado, v_fecha
  from public.ventas
  where id = p_venta_id
  for update;

  if not found then
    raise exception 'SALE_NOT_FOUND';
  end if;

  if v_estado = 'anulada' then
    raise exception 'SALE_ALREADY_REVERSED';
  end if;

  if v_estado <> 'confirmada' then
    raise exception 'SALE_NOT_REVERSIBLE';
  end if;

  select id
  into v_snapshot_id
  from public.inventory_snapshots
  where status = 'applied'
  order by applied_at desc nulls last, created_at desc
  limit 1;

  if v_snapshot_id is null then
    raise exception 'NO_APPLIED_SNAPSHOT';
  end if;

  update public.ventas
  set
    estado = 'anulada',
    anulada_at = now(),
    anulada_motivo = v_motivo,
    anulada_by = auth.uid()
  where id = p_venta_id;

  insert into public.inventario_kardex(
    producto_id,
    snapshot_id,
    venta_id,
    serial,
    direccion,
    tipo,
    clasificacion,
    cantidad,
    almacen_destino,
    ubicacion_destino,
    fecha,
    detalle
  )
  select
    vd.producto_id,
    coalesce(k.snapshot_id, v_snapshot_id),
    p_venta_id,
    vd.serial,
    'entrada',
    'anulacion_venta',
    'confirmado',
    vd.cantidad,
    coalesce(vd.almacen, 'KIOSKO MALL IQUITOS - KIO37'),
    coalesce(vd.ubicacion, 'Stock'),
    (timezone('America/Lima', now()))::date,
    'Reversa de venta: ' || v_motivo
  from public.venta_detalles vd
  left join lateral (
    select ik.snapshot_id
    from public.inventario_kardex ik
    where ik.venta_id = p_venta_id
      and ik.producto_id = vd.producto_id
      and ik.tipo = 'venta'
      and (
        (vd.serial is null and ik.serial is null)
        or upper(coalesce(ik.serial, '')) = upper(coalesce(vd.serial, ''))
      )
    order by ik.id desc
    limit 1
  ) k on true
  where vd.venta_id = p_venta_id;
end;
$function$;

revoke all on function public.reverse_sale(uuid, text) from public;
grant execute on function public.reverse_sale(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 5. Stock operativo: snapshot + ventas posteriores + reversas posteriores.
-- Una reversa de una venta anterior al snapshot debe reincorporar stock.
-- Una venta posterior al snapshot anulada ya se restaura al dejar de contarse
-- como venta confirmada, por lo que no se suma dos veces.
-- -----------------------------------------------------------------------------
drop view if exists public.inventario_stock;

create view public.inventario_stock
with (security_invoker = true)
as
with current_snapshot as (
  select id, applied_at
  from public.inventory_snapshots
  where status = 'applied'
  order by applied_at desc nulls last, created_at desc
  limit 1
),
sold_serials as (
  select distinct upper(vd.serial) as serial
  from public.venta_detalles vd
  join public.ventas v on v.id = vd.venta_id
  join current_snapshot cs on true
  where vd.serial is not null
    and v.estado = 'confirmada'
    and v.fecha > cs.applied_at
),
sold_nonserial as (
  select
    vd.producto_id,
    lower(regexp_replace(trim(coalesce(vd.almacen, '')), '\s+', ' ', 'g'))
      as almacen_key,
    lower(regexp_replace(trim(coalesce(vd.ubicacion, '')), '\s+', ' ', 'g'))
      as ubicacion_key,
    sum(vd.cantidad)::bigint as cantidad
  from public.venta_detalles vd
  join public.ventas v on v.id = vd.venta_id
  join current_snapshot cs on true
  where vd.serial is null
    and v.estado = 'confirmada'
    and v.fecha > cs.applied_at
  group by
    vd.producto_id,
    lower(regexp_replace(trim(coalesce(vd.almacen, '')), '\s+', ' ', 'g')),
    lower(regexp_replace(trim(coalesce(vd.ubicacion, '')), '\s+', ' ', 'g'))
),
returned_nonserial as (
  select
    vd.producto_id,
    lower(regexp_replace(trim(coalesce(vd.almacen, '')), '\s+', ' ', 'g'))
      as almacen_key,
    lower(regexp_replace(trim(coalesce(vd.ubicacion, '')), '\s+', ' ', 'g'))
      as ubicacion_key,
    max(coalesce(vd.almacen, 'KIOSKO MALL IQUITOS - KIO37')) as almacen,
    max(coalesce(vd.ubicacion, 'Stock')) as ubicacion,
    sum(vd.cantidad)::bigint as cantidad
  from public.venta_detalles vd
  join public.ventas v on v.id = vd.venta_id
  join current_snapshot cs on true
  where vd.serial is null
    and v.estado = 'anulada'
    and v.anulada_at > cs.applied_at
    and v.fecha <= cs.applied_at
  group by
    vd.producto_id,
    lower(regexp_replace(trim(coalesce(vd.almacen, '')), '\s+', ' ', 'g')),
    lower(regexp_replace(trim(coalesce(vd.ubicacion, '')), '\s+', ' ', 'g'))
),
returned_serials as (
  select
    vd.producto_id,
    lower(regexp_replace(trim(coalesce(vd.almacen, '')), '\s+', ' ', 'g'))
      as almacen_key,
    lower(regexp_replace(trim(coalesce(vd.ubicacion, '')), '\s+', ' ', 'g'))
      as ubicacion_key,
    max(coalesce(vd.almacen, 'KIOSKO MALL IQUITOS - KIO37')) as almacen,
    max(coalesce(vd.ubicacion, 'Stock')) as ubicacion,
    count(distinct upper(vd.serial))::bigint as series_count,
    array_agg(distinct upper(vd.serial) order by upper(vd.serial)) as serials
  from public.venta_detalles vd
  join public.ventas v on v.id = vd.venta_id
  join current_snapshot cs on true
  where vd.serial is not null
    and v.estado = 'anulada'
    and v.anulada_at > cs.applied_at
    and v.fecha <= cs.applied_at
    and not exists (
      select 1
      from public.inventory_snapshot_items si
      where si.snapshot_id = cs.id
        and upper(si.serial) = upper(vd.serial)
    )
  group by
    vd.producto_id,
    lower(regexp_replace(trim(coalesce(vd.almacen, '')), '\s+', ' ', 'g')),
    lower(regexp_replace(trim(coalesce(vd.ubicacion, '')), '\s+', ' ', 'g'))
),
location_base as (
  select
    i.producto_id,
    lower(regexp_replace(trim(i.almacen), '\s+', ' ', 'g')) as almacen_key,
    lower(regexp_replace(trim(i.ubicacion), '\s+', ' ', 'g')) as ubicacion_key,
    max(i.almacen) as almacen,
    max(i.ubicacion) as ubicacion,
    sum(i.cantidad_fisica)::bigint as cantidad_fisica,
    sum(
      case
        when i.serial is not null and ss.serial is not null then 0
        else i.cantidad_disponible
      end
    )::bigint as cantidad_disponible_base,
    sum(
      case
        when i.serial is not null and ss.serial is not null then 0
        else i.cantidad_operativa
      end
    )::bigint as stock_actual_base,
    count(i.serial) filter (
      where i.serial is not null and ss.serial is null
    )::bigint as series_count,
    coalesce(
      array_agg(distinct i.serial order by i.serial) filter (
        where i.serial is not null and ss.serial is null
      ),
      array[]::text[]
    ) as serials
  from public.inventory_snapshot_items i
  join current_snapshot cs on cs.id = i.snapshot_id
  left join sold_serials ss on ss.serial = upper(i.serial)
  group by
    i.producto_id,
    lower(regexp_replace(trim(i.almacen), '\s+', ' ', 'g')),
    lower(regexp_replace(trim(i.ubicacion), '\s+', ' ', 'g'))
),
location_keys as (
  select producto_id, almacen_key, ubicacion_key, almacen, ubicacion
  from location_base
  union
  select producto_id, almacen_key, ubicacion_key, almacen, ubicacion
  from returned_nonserial
  union
  select producto_id, almacen_key, ubicacion_key, almacen, ubicacion
  from returned_serials
),
location_stock as (
  select
    lk.producto_id,
    lk.almacen_key,
    lk.ubicacion_key,
    coalesce(lb.almacen, rn.almacen, rs.almacen, lk.almacen) as almacen,
    coalesce(lb.ubicacion, rn.ubicacion, rs.ubicacion, lk.ubicacion) as ubicacion,
    coalesce(lb.cantidad_fisica, 0)::bigint as cantidad_fisica,
    greatest(
      coalesce(lb.cantidad_disponible_base, 0)
      - coalesce(sn.cantidad, 0)
      + coalesce(rn.cantidad, 0)
      + coalesce(rs.series_count, 0),
      0
    )::bigint as cantidad_disponible,
    greatest(
      coalesce(lb.stock_actual_base, 0)
      - coalesce(sn.cantidad, 0)
      + coalesce(rn.cantidad, 0)
      + coalesce(rs.series_count, 0),
      0
    )::bigint as stock_actual,
    (
      coalesce(lb.series_count, 0) + coalesce(rs.series_count, 0)
    )::bigint as series_count,
    array(
      select distinct value
      from unnest(
        coalesce(lb.serials, array[]::text[])
        || coalesce(rs.serials, array[]::text[])
      ) as value
      order by value
    ) as serials
  from location_keys lk
  left join location_base lb
    on lb.producto_id = lk.producto_id
   and lb.almacen_key = lk.almacen_key
   and lb.ubicacion_key = lk.ubicacion_key
  left join sold_nonserial sn
    on sn.producto_id = lk.producto_id
   and sn.almacen_key = lk.almacen_key
   and sn.ubicacion_key = lk.ubicacion_key
  left join returned_nonserial rn
    on rn.producto_id = lk.producto_id
   and rn.almacen_key = lk.almacen_key
   and rn.ubicacion_key = lk.ubicacion_key
  left join returned_serials rs
    on rs.producto_id = lk.producto_id
   and rs.almacen_key = lk.almacen_key
   and rs.ubicacion_key = lk.ubicacion_key
)
select
  (
    p.id::text || ':' ||
    md5(coalesce(ls.almacen, '') || '|' || coalesce(ls.ubicacion, ''))
  ) as row_key,
  p.id,
  p.sku,
  p.nombre,
  p.marca,
  coalesce(p.categoria_principal, p.categoria) as categoria,
  p.categoria_principal,
  p.categoria_venta,
  p.familia,
  p.variante,
  p.costo,
  p.precio,
  p.stock_minimo,
  p.is_active,
  ls.almacen,
  ls.ubicacion,
  coalesce(ls.cantidad_fisica, 0)::bigint as cantidad_fisica,
  coalesce(ls.cantidad_disponible, 0)::bigint as cantidad_disponible,
  coalesce(ls.stock_actual, 0)::bigint as stock_actual,
  coalesce(ls.series_count, 0)::bigint as series_count,
  coalesce(ls.serials, array[]::text[]) as serials,
  (
    coalesce(ls.stock_actual, 0) * p.costo
  )::numeric(14,2) as valor_stock
from public.productos p
join location_stock ls on ls.producto_id = p.id;

grant select on public.inventario_stock to authenticated;

insert into public.app_sql_versions(version, name)
values (9, 'ventas_historial_reversa_ultimo_precio');

-- 010_cierre_formal_reporte_dia_venta.sql
-- AdminGes - CIERRE FORMAL Y REPORTE DEL DIA DE VENTA
-- Requiere: 009_ventas_historial_reversa_ultimo_precio.sql
-- Ejecutar manualmente en Supabase > SQL Editor.
-- No usa Supabase Migrations.



do $$
begin
  if not exists (
    select 1 from public.app_sql_versions where version = 9
  ) then
    raise exception 'Primero ejecuta 009_ventas_historial_reversa_ultimo_precio.sql';
  end if;

  if exists (
    select 1 from public.app_sql_versions where version = 10
  ) then
    raise exception 'La version 010 ya fue aplicada';
  end if;
end
$$;

-- -----------------------------------------------------------------------------
-- 1. Snapshot del reporte de cierre.
-- Se persisten cuota y venta para que un histórico nunca cambie después.
-- -----------------------------------------------------------------------------
create table public.jornada_cierre_reportes (
  jornada_id uuid primary key
    references public.jornadas_venta(id) on delete cascade,
  cuota_amt numeric(12,2) not null check (cuota_amt >= 0),
  venta_amt numeric(12,2) not null check (venta_amt >= 0),
  cuota_laminas integer not null check (cuota_laminas >= 0),
  venta_laminas integer not null check (venta_laminas >= 0),
  cuota_sc_plus numeric(12,2) not null check (cuota_sc_plus >= 0),
  venta_sc_plus numeric(12,2) not null check (venta_sc_plus >= 0),
  comentarios text,
  closed_by uuid not null,
  created_at timestamptz not null default now()
);

create table public.jornada_cierre_quiebres (
  id bigint generated always as identity primary key,
  jornada_id uuid not null
    references public.jornada_cierre_reportes(jornada_id) on delete cascade,
  grupo text not null check (
    grupo in (
      'HHP_SERIE_S',
      'HHP_SERIE_A',
      'HHP_SERIE_Z',
      'TABLETS',
      'WEA',
      'LAMINAS'
    )
  ),
  venta_unid integer not null default 0 check (venta_unid >= 0),
  quiebre boolean not null default false,
  detalle text,
  unique (jornada_id, grupo)
);

create index jornada_cierre_reportes_created_idx
  on public.jornada_cierre_reportes(created_at desc);

alter table public.jornada_cierre_reportes enable row level security;
alter table public.jornada_cierre_quiebres enable row level security;

create policy jornada_cierre_reportes_authenticated_all
on public.jornada_cierre_reportes for all to authenticated
using (true) with check (true);

create policy jornada_cierre_quiebres_authenticated_all
on public.jornada_cierre_quiebres for all to authenticated
using (true) with check (true);

grant select, insert, update, delete
on public.jornada_cierre_reportes to authenticated;

grant select, insert, update, delete
on public.jornada_cierre_quiebres to authenticated;

grant usage, select on all sequences in schema public to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Clasificación de cierre en PostgreSQL.
-- La categoría principal manda: ACC nunca se transforma en celular solo por
-- contener "Galaxy A/S/Z" en el nombre (ej. CASE GALAXY A57).
-- -----------------------------------------------------------------------------
create or replace function public.sales_report_group(
  p_sku text,
  p_nombre text,
  p_categoria_principal text,
  p_categoria_venta text,
  p_familia text,
  p_variante text
)
returns text
language plpgsql
immutable
as $function$
declare
  v_sku text := upper(trim(coalesce(p_sku, '')));
  v_nombre text := upper(trim(coalesce(p_nombre, '')));
  v_principal text := upper(trim(coalesce(p_categoria_principal, '')));
  v_venta text := upper(trim(coalesce(p_categoria_venta, '')));
  v_familia text := upper(trim(coalesce(p_familia, '')));
  v_variante text := upper(trim(coalesce(p_variante, '')));
  v_modelo text;
begin
  if (
    v_principal like '%MARCAS PROPIAS%'
    and (v_venta like '%LAMINA%' or v_familia like '%LAMINA%')
  ) or v_venta like '%LAMINA%'
    or v_familia like '%LAMINA%'
  then
    return 'LAMINAS';
  end if;

  if v_principal ~ '(^|[ /])ACC([ /]|$)'
    or v_principal like '%ACCESORIO%'
    or v_principal like '%ACCESSOR%'
  then
    if v_venta like '%WEARABLE%'
      or v_venta ~ '(^|[ /])WEA([ /]|$)'
      or v_sku like 'WEA%'
      or v_nombre like 'WEA %'
      or v_nombre like '%GALAXY BUDS%'
      or v_nombre ~ '(^|[ /])BUDS([ /]|$)'
    then
      return 'WEA';
    end if;

    return 'ACCESORIOS';
  end if;

  if v_principal ~ '(^|[ /])WEA([ /]|$)'
    or v_principal like '%WEARABLE%'
  then
    return 'WEA';
  end if;

  if v_principal ~ '(^|[ /])TAB([ /]|$)'
    or v_principal like '%TABLET%'
    or v_principal like '%EXHIBICIONES TAB%'
  then
    return 'TABLETS';
  end if;

  if v_principal ~ '(^|[ /])HHP([ /]|$)'
    or v_principal like '%EXHIBICIONES HHP%'
  then
    v_modelo := concat_ws(' ', v_familia, v_variante, v_nombre);

    if v_modelo ~ '\mGALAXY[[:space:]]+A[0-9]' then
      return 'HHP_SERIE_A';
    end if;

    if v_modelo ~ '\mGALAXY[[:space:]]+S[0-9]' then
      return 'HHP_SERIE_S';
    end if;

    if v_modelo ~ '\mGALAXY[[:space:]]+Z\M' then
      return 'HHP_SERIE_Z';
    end if;

    return 'OTROS';
  end if;

  if v_principal = '' then
    v_modelo := concat_ws(
      ' ',
      v_venta,
      v_familia,
      v_variante,
      v_nombre,
      v_sku
    );

    if v_modelo like '%GALAXY TAB%' then
      return 'TABLETS';
    end if;

    if v_sku like 'WEA%'
      or v_modelo like '%GALAXY BUDS%'
      or v_modelo ~ '(^|[ /])BUDS([ /]|$)'
      or v_modelo like '%GALAXY WATCH%'
    then
      return 'WEA';
    end if;

    if v_modelo ~ '\mGALAXY[[:space:]]+A[0-9]' then
      return 'HHP_SERIE_A';
    end if;

    if v_modelo ~ '\mGALAXY[[:space:]]+S[0-9]' then
      return 'HHP_SERIE_S';
    end if;

    if v_modelo ~ '\mGALAXY[[:space:]]+Z\M' then
      return 'HHP_SERIE_Z';
    end if;
  end if;

  return 'OTROS';
end;
$function$;

-- -----------------------------------------------------------------------------
-- 3. Cierre formal del día.
-- Los valores de venta se calculan desde ventas confirmadas; el cliente solo
-- envía quiebres/detalles y comentarios.
-- -----------------------------------------------------------------------------
create or replace function public.close_sales_day_with_report(
  p_jornada_id uuid,
  p_quiebres jsonb,
  p_comentarios text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_jornada public.jornadas_venta%rowtype;
  v_venta_amt numeric(12,2) := 0;
  v_venta_laminas integer := 0;
  v_venta_sc_plus numeric(12,2) := 0;
  v_item jsonb;
  v_group text;
  v_quiebre boolean;
  v_detalle text;
  v_seen text[] := array[]::text[];
  v_units integer;
  v_expected_groups text[] := array[
    'HHP_SERIE_S',
    'HHP_SERIE_A',
    'HHP_SERIE_Z',
    'TABLETS',
    'WEA',
    'LAMINAS'
  ];
  v_group_item text;
  v_report jsonb;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  select *
  into v_jornada
  from public.jornadas_venta
  where id = p_jornada_id
  for update;

  if not found then
    raise exception 'DAY_NOT_FOUND';
  end if;

  if v_jornada.estado <> 'abierta' then
    raise exception 'DAY_NOT_OPEN';
  end if;

  if not v_jornada.configurada then
    raise exception 'DAY_NOT_CONFIGURED';
  end if;

  if exists (
    select 1
    from public.jornada_cierre_reportes
    where jornada_id = p_jornada_id
  ) then
    raise exception 'DAY_REPORT_ALREADY_EXISTS';
  end if;

  if jsonb_typeof(p_quiebres) <> 'array' then
    raise exception 'BREAKAGE_DATA_REQUIRED';
  end if;

  select coalesce(sum(v.total), 0)::numeric(12,2)
  into v_venta_amt
  from public.ventas v
  where v.jornada_id = p_jornada_id
    and v.estado = 'confirmada';

  select
    coalesce(sum(vd.cantidad) filter (
      where public.sales_report_group(
        p.sku,
        p.nombre,
        coalesce(p.categoria_principal, p.categoria),
        p.categoria_venta,
        p.familia,
        p.variante
      ) = 'LAMINAS'
    ), 0)::integer,
    coalesce(sum(vd.subtotal) filter (
      where upper(
        concat_ws(
          ' ',
          p.categoria_principal,
          p.categoria,
          p.categoria_venta,
          p.familia,
          p.variante,
          p.nombre
        )
      ) like '%SC+%'
      or upper(
        concat_ws(
          ' ',
          p.categoria_principal,
          p.categoria,
          p.categoria_venta,
          p.familia,
          p.variante,
          p.nombre
        )
      ) like '%SC PLUS%'
      or upper(
        concat_ws(
          ' ',
          p.categoria_principal,
          p.categoria,
          p.categoria_venta,
          p.familia,
          p.variante,
          p.nombre
        )
      ) like '%SAMSUNG CARE%'
    ), 0)::numeric(12,2)
  into v_venta_laminas, v_venta_sc_plus
  from public.venta_detalles vd
  join public.ventas v on v.id = vd.venta_id
  join public.productos p on p.id = vd.producto_id
  where v.jornada_id = p_jornada_id
    and v.estado = 'confirmada';

  insert into public.jornada_cierre_reportes(
    jornada_id,
    cuota_amt,
    venta_amt,
    cuota_laminas,
    venta_laminas,
    cuota_sc_plus,
    venta_sc_plus,
    comentarios,
    closed_by
  )
  values (
    p_jornada_id,
    v_jornada.cuota_amt,
    v_venta_amt,
    v_jornada.cuota_laminas,
    v_venta_laminas,
    v_jornada.cuota_sc_plus,
    v_venta_sc_plus,
    nullif(trim(coalesce(p_comentarios, '')), ''),
    auth.uid()
  );

  for v_item in
    select value from jsonb_array_elements(p_quiebres)
  loop
    v_group := upper(trim(coalesce(v_item->>'grupo', '')));

    if not (v_group = any(v_expected_groups)) then
      raise exception 'INVALID_BREAKAGE_GROUP';
    end if;

    if v_group = any(v_seen) then
      raise exception 'DUPLICATE_BREAKAGE_GROUP';
    end if;

    v_seen := array_append(v_seen, v_group);

    begin
      v_quiebre := coalesce((v_item->>'quiebre')::boolean, false);
    exception
      when others then
        raise exception 'INVALID_BREAKAGE_DATA';
    end;

    v_detalle := nullif(trim(coalesce(v_item->>'detalle', '')), '');

    if v_quiebre and v_detalle is null then
      raise exception 'BREAKAGE_DETAIL_REQUIRED';
    end if;

    select coalesce(sum(vd.cantidad), 0)::integer
    into v_units
    from public.venta_detalles vd
    join public.ventas v on v.id = vd.venta_id
    join public.productos p on p.id = vd.producto_id
    where v.jornada_id = p_jornada_id
      and v.estado = 'confirmada'
      and public.sales_report_group(
        p.sku,
        p.nombre,
        coalesce(p.categoria_principal, p.categoria),
        p.categoria_venta,
        p.familia,
        p.variante
      ) = v_group;

    insert into public.jornada_cierre_quiebres(
      jornada_id,
      grupo,
      venta_unid,
      quiebre,
      detalle
    )
    values (
      p_jornada_id,
      v_group,
      v_units,
      v_quiebre,
      v_detalle
    );
  end loop;

  foreach v_group_item in array v_expected_groups
  loop
    if not (v_group_item = any(v_seen)) then
      select coalesce(sum(vd.cantidad), 0)::integer
      into v_units
      from public.venta_detalles vd
      join public.ventas v on v.id = vd.venta_id
      join public.productos p on p.id = vd.producto_id
      where v.jornada_id = p_jornada_id
        and v.estado = 'confirmada'
        and public.sales_report_group(
          p.sku,
          p.nombre,
          coalesce(p.categoria_principal, p.categoria),
          p.categoria_venta,
          p.familia,
          p.variante
        ) = v_group_item;

      insert into public.jornada_cierre_quiebres(
        jornada_id,
        grupo,
        venta_unid,
        quiebre,
        detalle
      )
      values (
        p_jornada_id,
        v_group_item,
        v_units,
        false,
        null
      );
    end if;
  end loop;

  update public.jornadas_venta
  set
    estado = 'cerrada',
    closed_at = now()
  where id = p_jornada_id;

  update public.jornada_personal
  set
    en_turno = false,
    fin_turno = coalesce(fin_turno, now()),
    updated_at = now()
  where jornada_id = p_jornada_id
    and en_turno = true;

  select jsonb_build_object(
    'jornada_id', r.jornada_id,
    'cuota_amt', r.cuota_amt,
    'venta_amt', r.venta_amt,
    'cuota_laminas', r.cuota_laminas,
    'venta_laminas', r.venta_laminas,
    'cuota_sc_plus', r.cuota_sc_plus,
    'venta_sc_plus', r.venta_sc_plus,
    'comentarios', r.comentarios,
    'created_at', r.created_at,
    'quiebres', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'grupo', q.grupo,
            'venta_unid', q.venta_unid,
            'quiebre', q.quiebre,
            'detalle', q.detalle
          )
          order by case q.grupo
            when 'HHP_SERIE_S' then 1
            when 'HHP_SERIE_A' then 2
            when 'HHP_SERIE_Z' then 3
            when 'TABLETS' then 4
            when 'WEA' then 5
            when 'LAMINAS' then 6
            else 99
          end
        )
        from public.jornada_cierre_quiebres q
        where q.jornada_id = r.jornada_id
      ),
      '[]'::jsonb
    )
  )
  into v_report
  from public.jornada_cierre_reportes r
  where r.jornada_id = p_jornada_id;

  return v_report;
end;
$function$;

revoke all on function public.close_sales_day_with_report(
  uuid, jsonb, text
) from public;

grant execute on function public.close_sales_day_with_report(
  uuid, jsonb, text
) to authenticated;

insert into public.app_sql_versions(version, name)
values (10, 'cierre_formal_reporte_dia_venta');

-- 011_cuota_diaria_tienda.sql
-- AdminGes - CUOTA DIARIA DE TIENDA
-- Requiere: 010_cierre_formal_reporte_dia_venta.sql
-- Ejecutar manualmente en Supabase > SQL Editor.
-- No usa Supabase Migrations.



do $$
begin
  if not exists (
    select 1 from public.app_sql_versions where version = 10
  ) then
    raise exception 'Primero ejecuta 010_cierre_formal_reporte_dia_venta.sql';
  end if;

  if exists (
    select 1 from public.app_sql_versions where version = 11
  ) then
    raise exception 'La version 011 ya fue aplicada';
  end if;
end
$$;

-- -----------------------------------------------------------------------------
-- 1. Cuota diaria única de tienda.
-- La jornada guarda su propio snapshot cuando se abre.
-- -----------------------------------------------------------------------------
create table public.cuotas_tienda_diarias (
  id uuid primary key default gen_random_uuid(),
  fecha date not null unique,
  cuota_amt numeric(12,2) not null check (cuota_amt >= 0),
  cuota_laminas integer not null check (cuota_laminas >= 0),
  cuota_sc_plus numeric(12,2) not null check (cuota_sc_plus >= 0),
  origen text not null default 'manual'
    check (origen in ('manual', 'apertura')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index cuotas_tienda_diarias_fecha_idx
  on public.cuotas_tienda_diarias(fecha desc);

alter table public.cuotas_tienda_diarias enable row level security;

create policy cuotas_tienda_diarias_authenticated_all
on public.cuotas_tienda_diarias
for all
to authenticated
using ((select auth.uid()) is not null)
with check ((select auth.uid()) is not null);

grant select, insert, update, delete
on public.cuotas_tienda_diarias to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Backfill de jornadas ya configuradas.
-- -----------------------------------------------------------------------------
insert into public.cuotas_tienda_diarias(
  fecha,
  cuota_amt,
  cuota_laminas,
  cuota_sc_plus,
  origen
)
select
  j.fecha,
  j.cuota_amt,
  j.cuota_laminas,
  j.cuota_sc_plus,
  'apertura'
from public.jornadas_venta j
where j.configurada = true
on conflict (fecha) do nothing;

-- -----------------------------------------------------------------------------
-- 3. Guardado manual seguro.
-- Una cuota deja de ser editable cuando ya fue aplicada a una jornada.
-- -----------------------------------------------------------------------------
create or replace function public.save_daily_store_quota(
  p_fecha date,
  p_cuota_amt numeric,
  p_cuota_laminas integer,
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
    p_cuota_laminas,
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

revoke all on function public.save_daily_store_quota(
  date, numeric, integer, numeric
) from public;

grant execute on function public.save_daily_store_quota(
  date, numeric, integer, numeric
) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Toda apertura/configuración sincroniza la cuota central.
-- Esto cubre también una cuota digitada directamente en el modal de apertura.
-- -----------------------------------------------------------------------------
create or replace function public.sync_store_daily_quota_from_journey()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
begin
  if new.configurada = true then
    insert into public.cuotas_tienda_diarias(
      fecha,
      cuota_amt,
      cuota_laminas,
      cuota_sc_plus,
      origen,
      updated_at
    )
    values (
      new.fecha,
      new.cuota_amt,
      new.cuota_laminas,
      new.cuota_sc_plus,
      'apertura',
      now()
    )
    on conflict (fecha) do update
    set
      cuota_amt = excluded.cuota_amt,
      cuota_laminas = excluded.cuota_laminas,
      cuota_sc_plus = excluded.cuota_sc_plus,
      origen = case
        when public.cuotas_tienda_diarias.origen = 'manual'
          then 'manual'
        else 'apertura'
      end,
      updated_at = now();
  end if;

  return new;
end;
$function$;

drop trigger if exists jornadas_venta_sync_daily_quota
on public.jornadas_venta;



insert into public.app_sql_versions(version, name)
values (11, 'cuota_diaria_tienda');

-- 012_cuota_mensual_ciclo_comercial.sql
-- AdminGes - CUOTA MENSUAL POR CICLO COMERCIAL
-- Requiere: 011_cuota_diaria_tienda.sql
-- Ejecutar manualmente en Supabase > SQL Editor.
-- No usa Supabase Migrations.



do $$
begin
  if not exists (
    select 1 from public.app_sql_versions where version = 11
  ) then
    raise exception 'Primero ejecuta 011_cuota_diaria_tienda.sql';
  end if;

  if exists (
    select 1 from public.app_sql_versions where version = 12
  ) then
    raise exception 'La version 012 ya fue aplicada';
  end if;
end
$$;

create table public.cuotas_ciclos_comerciales (
  id uuid primary key default gen_random_uuid(),
  fecha_inicio date not null,
  fecha_fin date not null,
  semanas smallint not null check (semanas in (4, 5)),
  dias_comerciales smallint not null check (dias_comerciales in (28, 35)),
  cuota_hhp_fp numeric(14,2) not null default 0 check (cuota_hhp_fp >= 0),
  cuota_hhp_mass numeric(14,2) not null default 0 check (cuota_hhp_mass >= 0),
  cuota_tabs numeric(14,2) not null default 0 check (cuota_tabs >= 0),
  cuota_acc numeric(14,2) not null default 0 check (cuota_acc >= 0),
  cuota_amt numeric(14,2) generated always as (
    cuota_hhp_fp + cuota_hhp_mass + cuota_tabs + cuota_acc
  ) stored,
  cuota_sc_plus numeric(14,2) not null default 0 check (cuota_sc_plus >= 0),
  cuota_laminas integer not null default 0 check (cuota_laminas >= 0),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (fecha_fin = fecha_inicio + (dias_comerciales - 1))
);

create index cuotas_ciclos_comerciales_fechas_idx
  on public.cuotas_ciclos_comerciales(fecha_inicio desc, fecha_fin desc);

create table public.cuotas_ciclo_personal (
  ciclo_id uuid not null
    references public.cuotas_ciclos_comerciales(id) on delete cascade,
  persona_id uuid not null
    references public.personas(id) on delete restrict,
  dias_planificados smallint not null check (dias_planificados >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (ciclo_id, persona_id)
);

create index cuotas_ciclo_personal_persona_idx
  on public.cuotas_ciclo_personal(persona_id, ciclo_id);

alter table public.cuotas_ciclos_comerciales enable row level security;
alter table public.cuotas_ciclo_personal enable row level security;

revoke all on table public.cuotas_ciclos_comerciales from anon, authenticated;
revoke all on table public.cuotas_ciclo_personal from anon, authenticated;

grant select, insert, update, delete
on public.cuotas_ciclos_comerciales to authenticated;

grant select, insert, update, delete
on public.cuotas_ciclo_personal to authenticated;

create policy cuotas_ciclos_select
on public.cuotas_ciclos_comerciales
for select to authenticated
using ((select auth.uid()) is not null);

create policy cuotas_ciclos_insert
on public.cuotas_ciclos_comerciales
for insert to authenticated
with check ((select auth.uid()) is not null);

create policy cuotas_ciclos_update
on public.cuotas_ciclos_comerciales
for update to authenticated
using ((select auth.uid()) is not null)
with check ((select auth.uid()) is not null);

create policy cuotas_ciclos_delete
on public.cuotas_ciclos_comerciales
for delete to authenticated
using ((select auth.uid()) is not null);

create policy cuotas_ciclo_personal_select
on public.cuotas_ciclo_personal
for select to authenticated
using ((select auth.uid()) is not null);

create policy cuotas_ciclo_personal_insert
on public.cuotas_ciclo_personal
for insert to authenticated
with check ((select auth.uid()) is not null);

create policy cuotas_ciclo_personal_update
on public.cuotas_ciclo_personal
for update to authenticated
using ((select auth.uid()) is not null)
with check ((select auth.uid()) is not null);

create policy cuotas_ciclo_personal_delete
on public.cuotas_ciclo_personal
for delete to authenticated
using ((select auth.uid()) is not null);

create or replace function public.save_monthly_commercial_cycle(
  p_ciclo_id uuid,
  p_fecha_inicio date,
  p_semanas integer,
  p_cuota_hhp_fp numeric,
  p_cuota_hhp_mass numeric,
  p_cuota_tabs numeric,
  p_cuota_acc numeric,
  p_cuota_sc_plus numeric,
  p_cuota_laminas integer,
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

  if p_fecha_inicio is null or p_semanas not in (4, 5) then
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
    or p_cuota_hhp_fp < 0
    or p_cuota_hhp_mass < 0
    or p_cuota_tabs < 0
    or p_cuota_acc < 0
    or p_cuota_sc_plus < 0
    or p_cuota_laminas < 0
  then
    raise exception 'INVALID_MONTHLY_TARGETS';
  end if;

  if jsonb_typeof(p_personal) <> 'array'
    or jsonb_array_length(p_personal) = 0
  then
    raise exception 'MONTHLY_TEAM_REQUIRED';
  end if;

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
      p_cuota_laminas,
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
      cuota_laminas = p_cuota_laminas,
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

    if not exists (
      select 1
      from public.personas p
      where p.id = v_persona_id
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

revoke all on function public.save_monthly_commercial_cycle(
  uuid, date, integer, numeric, numeric, numeric, numeric, numeric, integer, jsonb
) from public;

grant execute on function public.save_monthly_commercial_cycle(
  uuid, date, integer, numeric, numeric, numeric, numeric, numeric, integer, jsonb
) to authenticated;

create or replace view public.ventas_metricas_comerciales
with (security_invoker = true)
as
with classified as (
  select
    v.id as venta_id,
    v.promotor_id,
    (v.fecha at time zone 'America/Lima')::date as fecha,
    vd.producto_id,
    vd.cantidad::integer as cantidad,
    vd.subtotal::numeric(14,2) as subtotal,
    public.sales_report_group(
      p.sku,
      p.nombre,
      coalesce(p.categoria_principal, p.categoria),
      p.categoria_venta,
      p.familia,
      p.variante
    ) as grupo_reporte,
    upper(
      concat_ws(
        ' ',
        p.categoria_principal,
        p.categoria,
        p.categoria_venta,
        p.familia,
        p.variante,
        p.nombre
      )
    ) as texto_clasificacion
  from public.venta_detalles vd
  join public.ventas v on v.id = vd.venta_id
  join public.productos p on p.id = vd.producto_id
  where v.estado = 'confirmada'
)
select
  venta_id,
  promotor_id,
  fecha,
  producto_id,
  cantidad,
  subtotal,
  grupo_reporte,
  case
    when grupo_reporte in ('HHP_SERIE_S', 'HHP_SERIE_Z') then 'HHP_FP'
    when grupo_reporte = 'HHP_SERIE_A' then 'HHP_MASS'
    when grupo_reporte = 'TABLETS' then 'TABS'
    when grupo_reporte in ('ACCESORIOS', 'WEA') then 'ACC'
    else 'OTROS'
  end as componente_amt,
  (
    texto_clasificacion like '%SC+%'
    or texto_clasificacion like '%SC PLUS%'
    or texto_clasificacion like '%SAMSUNG CARE%'
  ) as es_sc_plus,
  (grupo_reporte = 'LAMINAS') as es_lamina,
  (
    grupo_reporte in (
      'HHP_SERIE_A',
      'HHP_SERIE_S',
      'HHP_SERIE_Z',
      'TABLETS'
    )
  ) as es_hhp_tabs,
  (grupo_reporte = 'ACCESORIOS') as es_acc_sin_wea,
  (grupo_reporte = 'WEA') as es_wea
from classified;

grant select on public.ventas_metricas_comerciales to authenticated;

insert into public.app_sql_versions(version, name)
values (12, 'cuota_mensual_ciclo_comercial');

-- 013_cuotas_ar_eco_pct_laminas_monto.sql
-- AdminGes - CORRECCION DE CUOTAS: AR/ECO PORCENTAJE Y LAMINAS EN SOLES
-- Requiere: 012_cuota_mensual_ciclo_comercial.sql
-- Ejecutar manualmente en Supabase > SQL Editor.
-- No usa Supabase Migrations.



do $$
begin
  if not exists (
    select 1 from public.app_sql_versions where version = 12
  ) then
    raise exception 'Primero ejecuta 012_cuota_mensual_ciclo_comercial.sql';
  end if;

  if exists (
    select 1 from public.app_sql_versions where version = 13
  ) then
    raise exception 'La version 013 ya fue aplicada';
  end if;
end
$$;

-- Láminas es monetaria en todo el flujo de cuotas.
alter table public.jornadas_venta
  alter column cuota_laminas type numeric(12,2)
  using cuota_laminas::numeric(12,2);

alter table public.jornada_cierre_reportes
  alter column cuota_laminas type numeric(12,2)
  using cuota_laminas::numeric(12,2),
  alter column venta_laminas type numeric(12,2)
  using venta_laminas::numeric(12,2);

alter table public.cuotas_tienda_diarias
  alter column cuota_laminas type numeric(12,2)
  using cuota_laminas::numeric(12,2);

alter table public.cuotas_ciclos_comerciales
  alter column cuota_laminas type numeric(14,2)
  using cuota_laminas::numeric(14,2),
  add column cuota_ar_pct numeric(5,2) not null default 0
    check (cuota_ar_pct >= 0 and cuota_ar_pct <= 100),
  add column cuota_eco_pct numeric(5,2) not null default 0
    check (cuota_eco_pct >= 0 and cuota_eco_pct <= 100);

-- Reemplazar firmas antiguas para que PostgREST no vea sobrecargas ambiguas.
drop function if exists public.open_sales_day(
  date, numeric, integer, numeric, jsonb
);

create function public.open_sales_day(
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
  v_count integer := 0;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if p_fecha <> (timezone('America/Lima', now()))::date then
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

  if jsonb_typeof(p_equipo) <> 'array'
    or jsonb_array_length(p_equipo) = 0
  then
    raise exception 'DAILY_TEAM_REQUIRED';
  end if;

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

    if v_hora < time '09:00'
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
    from public.personas
    where id = v_persona_id;

    if not found or not v_is_active then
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
    cuota_amt = round(p_cuota_amt, 2),
    cuota_laminas = round(p_cuota_laminas, 2),
    cuota_sc_plus = round(p_cuota_sc_plus, 2)
  where id = v_jornada_id;

  return v_jornada_id;
end;
$function$;

revoke all on function public.open_sales_day(
  date, numeric, numeric, numeric, jsonb
) from public;
grant execute on function public.open_sales_day(
  date, numeric, numeric, numeric, jsonb
) to authenticated;

drop function if exists public.save_daily_store_quota(
  date, numeric, integer, numeric
);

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

revoke all on function public.save_daily_store_quota(
  date, numeric, numeric, numeric
) from public;

grant execute on function public.save_daily_store_quota(
  date, numeric, numeric, numeric
) to authenticated;

drop function if exists public.save_monthly_commercial_cycle(
  uuid, date, integer, numeric, numeric, numeric, numeric, numeric, integer, jsonb
);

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

  if p_fecha_inicio is null or p_semanas not in (4, 5) then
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

    if not exists (
      select 1
      from public.personas p
      where p.id = v_persona_id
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

revoke all on function public.save_monthly_commercial_cycle(
  uuid, date, integer, numeric, numeric, numeric, numeric, numeric, numeric, numeric, numeric, jsonb
) from public;

grant execute on function public.save_monthly_commercial_cycle(
  uuid, date, integer, numeric, numeric, numeric, numeric, numeric, numeric, numeric, numeric, jsonb
) to authenticated;

-- El cierre diario calcula Láminas por subtotal vendido, no por unidades.
create or replace function public.close_sales_day_with_report(
  p_jornada_id uuid,
  p_quiebres jsonb,
  p_comentarios text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_jornada public.jornadas_venta%rowtype;
  v_venta_amt numeric(12,2) := 0;
  v_venta_laminas numeric(12,2) := 0;
  v_venta_sc_plus numeric(12,2) := 0;
  v_item jsonb;
  v_group text;
  v_quiebre boolean;
  v_detalle text;
  v_seen text[] := array[]::text[];
  v_units integer;
  v_expected_groups text[] := array[
    'HHP_SERIE_S',
    'HHP_SERIE_A',
    'HHP_SERIE_Z',
    'TABLETS',
    'WEA',
    'LAMINAS'
  ];
  v_group_item text;
  v_report jsonb;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  select *
  into v_jornada
  from public.jornadas_venta
  where id = p_jornada_id
  for update;

  if not found then
    raise exception 'DAY_NOT_FOUND';
  end if;

  if v_jornada.estado <> 'abierta' then
    raise exception 'DAY_NOT_OPEN';
  end if;

  if not v_jornada.configurada then
    raise exception 'DAY_NOT_CONFIGURED';
  end if;

  if exists (
    select 1
    from public.jornada_cierre_reportes
    where jornada_id = p_jornada_id
  ) then
    raise exception 'DAY_REPORT_ALREADY_EXISTS';
  end if;

  if jsonb_typeof(p_quiebres) <> 'array' then
    raise exception 'BREAKAGE_DATA_REQUIRED';
  end if;

  select coalesce(sum(v.total), 0)::numeric(12,2)
  into v_venta_amt
  from public.ventas v
  where v.jornada_id = p_jornada_id
    and v.estado = 'confirmada';

  select
    coalesce(sum(vd.subtotal) filter (
      where public.sales_report_group(
        p.sku,
        p.nombre,
        coalesce(p.categoria_principal, p.categoria),
        p.categoria_venta,
        p.familia,
        p.variante
      ) = 'LAMINAS'
    ), 0)::numeric(12,2),
    coalesce(sum(vd.subtotal) filter (
      where upper(
        concat_ws(
          ' ',
          p.categoria_principal,
          p.categoria,
          p.categoria_venta,
          p.familia,
          p.variante,
          p.nombre
        )
      ) like '%SC+%'
      or upper(
        concat_ws(
          ' ',
          p.categoria_principal,
          p.categoria,
          p.categoria_venta,
          p.familia,
          p.variante,
          p.nombre
        )
      ) like '%SC PLUS%'
      or upper(
        concat_ws(
          ' ',
          p.categoria_principal,
          p.categoria,
          p.categoria_venta,
          p.familia,
          p.variante,
          p.nombre
        )
      ) like '%SAMSUNG CARE%'
    ), 0)::numeric(12,2)
  into v_venta_laminas, v_venta_sc_plus
  from public.venta_detalles vd
  join public.ventas v on v.id = vd.venta_id
  join public.productos p on p.id = vd.producto_id
  where v.jornada_id = p_jornada_id
    and v.estado = 'confirmada';

  insert into public.jornada_cierre_reportes(
    jornada_id,
    cuota_amt,
    venta_amt,
    cuota_laminas,
    venta_laminas,
    cuota_sc_plus,
    venta_sc_plus,
    comentarios,
    closed_by
  )
  values (
    p_jornada_id,
    v_jornada.cuota_amt,
    v_venta_amt,
    v_jornada.cuota_laminas,
    v_venta_laminas,
    v_jornada.cuota_sc_plus,
    v_venta_sc_plus,
    nullif(trim(coalesce(p_comentarios, '')), ''),
    auth.uid()
  );

  for v_item in
    select value from jsonb_array_elements(p_quiebres)
  loop
    v_group := upper(trim(coalesce(v_item->>'grupo', '')));

    if not (v_group = any(v_expected_groups)) then
      raise exception 'INVALID_BREAKAGE_GROUP';
    end if;

    if v_group = any(v_seen) then
      raise exception 'DUPLICATE_BREAKAGE_GROUP';
    end if;

    v_seen := array_append(v_seen, v_group);

    begin
      v_quiebre := coalesce((v_item->>'quiebre')::boolean, false);
    exception
      when others then
        raise exception 'INVALID_BREAKAGE_DATA';
    end;

    v_detalle := nullif(trim(coalesce(v_item->>'detalle', '')), '');

    if v_quiebre and v_detalle is null then
      raise exception 'BREAKAGE_DETAIL_REQUIRED';
    end if;

    select coalesce(sum(vd.cantidad), 0)::integer
    into v_units
    from public.venta_detalles vd
    join public.ventas v on v.id = vd.venta_id
    join public.productos p on p.id = vd.producto_id
    where v.jornada_id = p_jornada_id
      and v.estado = 'confirmada'
      and public.sales_report_group(
        p.sku,
        p.nombre,
        coalesce(p.categoria_principal, p.categoria),
        p.categoria_venta,
        p.familia,
        p.variante
      ) = v_group;

    insert into public.jornada_cierre_quiebres(
      jornada_id,
      grupo,
      venta_unid,
      quiebre,
      detalle
    )
    values (
      p_jornada_id,
      v_group,
      v_units,
      v_quiebre,
      v_detalle
    );
  end loop;

  foreach v_group_item in array v_expected_groups
  loop
    if not (v_group_item = any(v_seen)) then
      select coalesce(sum(vd.cantidad), 0)::integer
      into v_units
      from public.venta_detalles vd
      join public.ventas v on v.id = vd.venta_id
      join public.productos p on p.id = vd.producto_id
      where v.jornada_id = p_jornada_id
        and v.estado = 'confirmada'
        and public.sales_report_group(
          p.sku,
          p.nombre,
          coalesce(p.categoria_principal, p.categoria),
          p.categoria_venta,
          p.familia,
          p.variante
        ) = v_group_item;

      insert into public.jornada_cierre_quiebres(
        jornada_id,
        grupo,
        venta_unid,
        quiebre,
        detalle
      )
      values (
        p_jornada_id,
        v_group_item,
        v_units,
        false,
        null
      );
    end if;
  end loop;

  update public.jornadas_venta
  set
    estado = 'cerrada',
    closed_at = now()
  where id = p_jornada_id;

  update public.jornada_personal
  set
    en_turno = false,
    fin_turno = coalesce(fin_turno, now()),
    updated_at = now()
  where jornada_id = p_jornada_id
    and en_turno = true;

  select jsonb_build_object(
    'jornada_id', r.jornada_id,
    'cuota_amt', r.cuota_amt,
    'venta_amt', r.venta_amt,
    'cuota_laminas', r.cuota_laminas,
    'venta_laminas', r.venta_laminas,
    'cuota_sc_plus', r.cuota_sc_plus,
    'venta_sc_plus', r.venta_sc_plus,
    'comentarios', r.comentarios,
    'created_at', r.created_at,
    'quiebres', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'grupo', q.grupo,
            'venta_unid', q.venta_unid,
            'quiebre', q.quiebre,
            'detalle', q.detalle
          )
          order by case q.grupo
            when 'HHP_SERIE_S' then 1
            when 'HHP_SERIE_A' then 2
            when 'HHP_SERIE_Z' then 3
            when 'TABLETS' then 4
            when 'WEA' then 5
            when 'LAMINAS' then 6
            else 99
          end
        )
        from public.jornada_cierre_quiebres q
        where q.jornada_id = r.jornada_id
      ),
      '[]'::jsonb
    )
  )
  into v_report
  from public.jornada_cierre_reportes r
  where r.jornada_id = p_jornada_id;

  return v_report;
end;
$function$;

revoke all on function public.close_sales_day_with_report(
  uuid, jsonb, text
) from public;

grant execute on function public.close_sales_day_with_report(
  uuid, jsonb, text
) to authenticated;

insert into public.app_sql_versions(version, name)
values (13, 'cuotas_ar_eco_pct_laminas_monto');



create trigger jornadas_venta_sync_daily_quota
after insert or update of configurada, cuota_amt, cuota_laminas, cuota_sc_plus
on public.jornadas_venta
for each row
execute function public.sync_store_daily_quota_from_journey();

-- 014_inicio_automatico_equipo_jornada.sql
-- AdminGes - INICIO AUTOMATICO DEL EQUIPO AL APERTURAR LA JORNADA
-- Requiere: 013_cuotas_ar_eco_pct_laminas_monto.sql
-- Ejecutar manualmente en Supabase > SQL Editor.
-- No usa Supabase Migrations.



do $$
begin
  if not exists (
    select 1 from public.app_sql_versions where version = 13
  ) then
    raise exception 'Primero ejecuta 013_cuotas_ar_eco_pct_laminas_monto.sql';
  end if;

  if exists (
    select 1 from public.app_sql_versions where version = 14
  ) then
    raise exception 'La version 014 ya fue aplicada';
  end if;
end
$$;

-- La apertura/configuracion de la jornada es el unico inicio de turno.
-- El RPC open_sales_day primero inserta el equipo y despues configura la jornada.
-- Este trigger inicia atomicamente a TODOS los integrantes disponibles,
-- incluidos supervisores que no venden (vende_hoy = false).
create or replace function public.activate_sales_day_team()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
begin
  update public.jornada_personal
  set
    en_turno = true,
    inicio_turno = coalesce(inicio_turno, now()),
    fin_turno = null,
    updated_at = now()
  where jornada_id = new.id
    and disponible = true;

  return new;
end;
$function$;

-- La funcion de trigger no se expone a acceso anonimo.
revoke all on function public.activate_sales_day_team() from public;
grant execute on function public.activate_sales_day_team() to authenticated;

drop trigger if exists jornadas_venta_activate_team
  on public.jornadas_venta;

create trigger jornadas_venta_activate_team
after update of configurada on public.jornadas_venta
for each row
when (
  old.configurada is distinct from new.configurada
  and new.configurada = true
  and new.estado = 'abierta'
)
execute function public.activate_sales_day_team();

-- Regularizar jornadas abiertas y configuradas antes de aplicar el cambio.
-- No reabrir turnos de jornadas cerradas ni modificar su historico.
update public.jornada_personal jp
set
  en_turno = true,
  inicio_turno = coalesce(jp.inicio_turno, j.opened_at, now()),
  fin_turno = null,
  updated_at = now()
from public.jornadas_venta j
where jp.jornada_id = j.id
  and j.estado = 'abierta'
  and j.configurada = true
  and jp.disponible = true
  and (
    jp.en_turno = false
    or jp.inicio_turno is null
    or jp.fin_turno is not null
  );

-- Se elimina la operacion individual: no debe poder finalizarse un turno
-- mientras la jornada permanece abierta. El cierre general sigue igual.
revoke execute on function public.set_sales_shift(uuid, uuid, boolean)
  from authenticated;

insert into public.app_sql_versions(version, name)
values (14, 'inicio_automatico_equipo_jornada');

-- 015_trade_in_comisiones_metodos_pago.sql
-- AdminGes · Trade-in por unidades, configuración de métodos y cuota mensual
-- Requiere 013_cuotas_ar_eco_pct_laminas_monto.sql.
-- Ejecutar manualmente una sola vez desde Supabase SQL Editor.


do $$
begin
  if not exists (select 1 from public.app_sql_versions where version = 13) then
    raise exception 'Primero ejecuta 013_cuotas_ar_eco_pct_laminas_monto.sql';
  end if;
  if exists (select 1 from public.app_sql_versions where version = 15) then
    raise exception 'La version 015 ya fue aplicada';
  end if;
end $$;

-- Conserva IDs, códigos, estado activo y pagos históricos de todos los métodos.
alter table public.metodos_pago
  add column es_trade_in boolean not null default false;

-- Si ya existe Trade in como método personalizado, se reutiliza.
update public.metodos_pago
set es_trade_in = true
where id = (
  select id
  from public.metodos_pago
  where codigo in ('trade_in', 'tradein', 'trade-in')
     or lower(regexp_replace(trim(nombre), '[^a-zA-Z0-9]', '', 'g')) = 'tradein'
  order by case when codigo = 'trade_in' then 0 else 1 end, created_at
  limit 1
);

-- Si no existe aún, se añade sin afectar las formas de pago preexistentes.
insert into public.metodos_pago(
  codigo, nombre, is_active, requiere_referencia, sort_order, is_system,
  es_trade_in
)
select
  'trade_in', 'Trade In', true, true,
  coalesce((select max(sort_order) + 10 from public.metodos_pago), 60),
  true, true
where not exists (
  select 1 from public.metodos_pago where es_trade_in = true
);

create unique index metodos_pago_unico_trade_in
on public.metodos_pago(es_trade_in)
where es_trade_in = true;

-- La cuota de Trade-in es una meta ENTERA de unidades HHP FP con ese medio.
alter table public.cuotas_ciclos_comerciales
  add column cuota_trade_in_unds integer not null default 0
  check (cuota_trade_in_unds >= 0);

-- Envoltura ATÓMICA: conserva el RPC original para compatibilidad.
-- La actualización de cuota en unidades se revierte si falla el guardado.
create function public.save_monthly_commercial_cycle_with_trade_in(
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
  p_cuota_trade_in_unds integer,
  p_personal jsonb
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
  if p_cuota_trade_in_unds is null or p_cuota_trade_in_unds < 0 then
    raise exception 'INVALID_TRADE_IN_TARGET';
  end if;

  v_id := public.save_monthly_commercial_cycle(
    p_ciclo_id,
    p_fecha_inicio, p_semanas,
    p_cuota_hhp_fp, p_cuota_hhp_mass, p_cuota_tabs, p_cuota_acc,
    p_cuota_sc_plus, p_cuota_laminas,
    p_cuota_ar_pct, p_cuota_eco_pct, p_personal
  );

  update public.cuotas_ciclos_comerciales
    set cuota_trade_in_unds = p_cuota_trade_in_unds
  where id = v_id;

  if not found then
    raise exception 'COMMERCIAL_CYCLE_NOT_FOUND';
  end if;
  return v_id;
end;
$function$;

revoke all on function public.save_monthly_commercial_cycle_with_trade_in(
  uuid, date, integer, numeric, numeric, numeric, numeric, numeric, numeric,
  numeric, numeric, integer, jsonb
) from public;

grant execute on function public.save_monthly_commercial_cycle_with_trade_in(
  uuid, date, integer, numeric, numeric, numeric, numeric, numeric, numeric,
  numeric, numeric, integer, jsonb
) to authenticated;

insert into public.app_sql_versions(version, name)
values (15, 'trade_in_comisiones_metodos_pago');

-- 016_regalos_acc_wea_precio_cero.sql
-- AdminGes 016 · Regalos ACC / WEA con precio unitario S/ 0.00.
-- Aplicar después de SQL 015, desde Supabase SQL Editor.
-- Preserva todos los registros, stock, salidas de Kardex y pagos previos.


do $$
begin
  if not exists (
    select 1 from public.app_sql_versions where version = 15
  ) then
    raise exception 'Primero ejecuta sql/015_trade_in_comisiones_metodos_pago.sql';
  end if;
  if exists (
    select 1 from public.app_sql_versions where version = 16
  ) then
    raise exception 'La version 016 ya fue aplicada';
  end if;
end
$$;

-- El último precio SUGERIDO es el último importe positivo registrado;
-- un regalo no debe reemplazar el precio de venta sugerido.
create or replace view public.ultimo_precio_venta
with (security_invoker = true)
as
select distinct on (vd.producto_id)
  vd.producto_id,
  vd.precio_unitario,
  v.id as venta_id,
  v.fecha
from public.venta_detalles vd
join public.ventas v on v.id = vd.venta_id
where v.estado = 'confirmada'
  and vd.precio_unitario > 0
order by vd.producto_id, v.fecha desc, vd.id desc;

grant select on public.ultimo_precio_venta to authenticated;

-- Mantener firma RPC original. Actualizar validación de cero por grupo
-- y venta con pagos vacíos solo si TODOS los conceptos suman S/ 0.00.
create or replace function public.register_sale(
  p_jornada_id uuid,
  p_promotor_id uuid,
  p_items jsonb,
  p_pagos jsonb,
  p_observacion text default null
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_jornada_fecha date;
  v_venta_id uuid;
  v_snapshot_id uuid;
  v_snapshot_applied_at timestamptz;
  v_item jsonb;
  v_pago jsonb;
  v_producto_id uuid;
  v_producto_sku text;
  v_producto_nombre text;
  v_report_group text;
  v_serial text;
  v_cantidad integer;
  v_precio numeric(12,2);
  v_total numeric(12,2) := 0;
  v_total_pagos numeric(12,2) := 0;
  v_snapshot_stock integer;
  v_sold_since_snapshot integer;
  v_available integer;
  v_almacen text;
  v_ubicacion text;
  v_seen_serials text[] := array[]::text[];
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'SALE_ITEMS_REQUIRED';
  end if;

  if coalesce(jsonb_typeof(p_pagos), '') <> 'array' then
    raise exception 'INVALID_PAYMENT_DATA';
  end if;

  select fecha
  into v_jornada_fecha
  from public.jornadas_venta
  where id = p_jornada_id
    and estado = 'abierta'
  for update;

  if not found then
    raise exception 'DAY_NOT_OPEN';
  end if;

  if v_jornada_fecha <> (timezone('America/Lima', now()))::date then
    raise exception 'ONLY_CURRENT_DAY';
  end if;

  if not exists (
    select 1
    from public.jornada_personal
    where jornada_id = p_jornada_id
      and persona_id = p_promotor_id
      and en_turno = true
  ) then
    raise exception 'PERSON_NOT_ON_SHIFT';
  end if;

  select id, applied_at
  into v_snapshot_id, v_snapshot_applied_at
  from public.inventory_snapshots
  where status = 'applied'
  order by applied_at desc nulls last, created_at desc
  limit 1;

  if v_snapshot_id is null then
    raise exception 'NO_APPLIED_SNAPSHOT';
  end if;

  -- Validar items, bloquear recursos y calcular total.
  for v_item in
    select value from jsonb_array_elements(p_items)
  loop
    begin
      v_producto_id := (v_item->>'producto_id')::uuid;
      v_cantidad := (v_item->>'cantidad')::integer;
      v_precio := round((v_item->>'precio_unitario')::numeric, 2);
    exception
      when others then
        raise exception 'INVALID_SALE_ITEM';
    end;

    v_serial := nullif(upper(regexp_replace(coalesce(v_item->>'serial', ''), '\s+', '', 'g')), '');

    if v_cantidad is null or v_cantidad <= 0 then
      raise exception 'INVALID_QUANTITY';
    end if;

    if v_precio is null or v_precio < 0 then
      raise exception 'INVALID_PRICE';
    end if;

    select p.sku, p.nombre,
      public.sales_report_group(
        p.sku, p.nombre,
        coalesce(p.categoria_principal, p.categoria),
        p.categoria_venta, p.familia, p.variante
      )
    into v_producto_sku, v_producto_nombre, v_report_group
    from public.productos p
    where p.id = v_producto_id
      and p.is_active = true;

    if not found then
      raise exception 'PRODUCT_NOT_FOUND';
    end if;

    -- Solo ACC y WEA pueden entregarse como regalo (costo S/ 0).
    -- El grupo lo determina Supabase, nunca el cliente.
    if v_precio = 0
      and v_report_group not in ('ACCESORIOS', 'WEA')
    then
      raise exception 'ZERO_PRICE_RESTRICTED';
    end if;

    if v_serial is not null then
      if v_cantidad <> 1 then
        raise exception 'SERIAL_QUANTITY_MUST_BE_ONE';
      end if;

      if v_serial = any(v_seen_serials) then
        raise exception 'DUPLICATE_SERIAL_IN_SALE';
      end if;

      v_seen_serials := array_append(v_seen_serials, v_serial);

      perform pg_advisory_xact_lock(
        hashtextextended('sale-serial:' || v_serial, 0)
      );

      select i.almacen, i.ubicacion
      into v_almacen, v_ubicacion
      from public.inventory_snapshot_items i
      where i.snapshot_id = v_snapshot_id
        and i.producto_id = v_producto_id
        and upper(i.serial) = v_serial
        and lower(trim(i.almacen)) = lower('KIOSKO MALL IQUITOS - KIO37')
        and lower(trim(i.ubicacion)) = 'stock'
        and i.cantidad_disponible > 0
      limit 1;

      if not found then
        raise exception 'SERIAL_NOT_AVAILABLE';
      end if;

      if exists (
        select 1
        from public.venta_detalles vd
        join public.ventas v on v.id = vd.venta_id
        where upper(vd.serial) = v_serial
          and v.estado = 'confirmada'
          and v.fecha > v_snapshot_applied_at
      ) then
        raise exception 'SERIAL_ALREADY_SOLD';
      end if;
    else
      perform pg_advisory_xact_lock(
        hashtextextended('sale-product:' || v_producto_id::text, 0)
      );

      select
        coalesce(sum(i.cantidad_operativa), 0)::integer,
        max(i.almacen),
        max(i.ubicacion)
      into v_snapshot_stock, v_almacen, v_ubicacion
      from public.inventory_snapshot_items i
      where i.snapshot_id = v_snapshot_id
        and i.producto_id = v_producto_id
        and i.serial is null
        and lower(trim(i.almacen)) = lower('KIOSKO MALL IQUITOS - KIO37')
        and lower(trim(i.ubicacion)) = 'stock';

      select coalesce(sum(vd.cantidad), 0)::integer
      into v_sold_since_snapshot
      from public.venta_detalles vd
      join public.ventas v on v.id = vd.venta_id
      where vd.producto_id = v_producto_id
        and vd.serial is null
        and v.estado = 'confirmada'
        and v.fecha > v_snapshot_applied_at
        and lower(trim(coalesce(vd.almacen, ''))) =
          lower('KIOSKO MALL IQUITOS - KIO37')
        and lower(trim(coalesce(vd.ubicacion, ''))) = 'stock';

      v_available := greatest(
        coalesce(v_snapshot_stock, 0) - coalesce(v_sold_since_snapshot, 0),
        0
      );

      if v_cantidad > v_available then
        raise exception 'INSUFFICIENT_STOCK';
      end if;
    end if;

    v_total := v_total + (v_cantidad * v_precio);
  end loop;

  v_total := round(v_total, 2);

  -- Regalo puro: venta válida de S/ 0 sin método de pago inexistente.
  -- Venta con importe: continúa requiriendo cobro real.
  if v_total > 0 and jsonb_array_length(p_pagos) = 0 then
    raise exception 'SALE_PAYMENTS_REQUIRED';
  end if;
  if v_total = 0 and jsonb_array_length(p_pagos) > 0 then
    raise exception 'FREE_SALE_NO_PAYMENT';
  end if;

  for v_pago in
    select value from jsonb_array_elements(p_pagos)
  loop
    if not exists (
      select 1
      from public.metodos_pago mp
      where mp.codigo = lower(trim(coalesce(v_pago->>'metodo', '')))
        and mp.is_active = true
    ) then
      raise exception 'INVALID_PAYMENT_METHOD';
    end if;

    begin
      v_total_pagos := v_total_pagos +
        round((v_pago->>'monto')::numeric, 2);
    exception
      when others then
        raise exception 'INVALID_PAYMENT_AMOUNT';
    end;
  end loop;

  v_total_pagos := round(v_total_pagos, 2);

  if v_total_pagos <> v_total then
    raise exception 'PAYMENT_TOTAL_MISMATCH';
  end if;

  insert into public.ventas(
    promotor_id,
    jornada_id,
    fecha,
    total,
    observacion,
    estado,
    created_by
  )
  values (
    p_promotor_id,
    p_jornada_id,
    now(),
    v_total,
    nullif(trim(coalesce(p_observacion, '')), ''),
    'confirmada',
    auth.uid()
  )
  returning id into v_venta_id;

  -- Persistir detalles y salida de Kardex.
  for v_item in
    select value from jsonb_array_elements(p_items)
  loop
    v_producto_id := (v_item->>'producto_id')::uuid;
    v_cantidad := (v_item->>'cantidad')::integer;
    v_precio := round((v_item->>'precio_unitario')::numeric, 2);
    v_serial := nullif(upper(regexp_replace(coalesce(v_item->>'serial', ''), '\s+', '', 'g')), '');

    select sku, nombre
    into v_producto_sku, v_producto_nombre
    from public.productos
    where id = v_producto_id;

    if v_serial is not null then
      select i.almacen, i.ubicacion
      into v_almacen, v_ubicacion
      from public.inventory_snapshot_items i
      where i.snapshot_id = v_snapshot_id
        and i.producto_id = v_producto_id
        and upper(i.serial) = v_serial
      limit 1;
    else
      v_almacen := 'KIOSKO MALL IQUITOS - KIO37';
      v_ubicacion := 'Stock';
    end if;

    insert into public.venta_detalles(
      venta_id,
      producto_id,
      cantidad,
      precio_unitario,
      sku,
      descripcion,
      serial,
      almacen,
      ubicacion
    )
    values (
      v_venta_id,
      v_producto_id,
      v_cantidad,
      v_precio,
      v_producto_sku,
      v_producto_nombre,
      v_serial,
      v_almacen,
      v_ubicacion
    );

    insert into public.inventario_kardex(
      producto_id,
      snapshot_id,
      venta_id,
      serial,
      direccion,
      tipo,
      clasificacion,
      cantidad,
      almacen_origen,
      ubicacion_origen,
      fecha,
      detalle
    )
    values (
      v_producto_id,
      v_snapshot_id,
      v_venta_id,
      v_serial,
      'salida',
      'venta',
      'confirmado',
      v_cantidad,
      v_almacen,
      v_ubicacion,
      v_jornada_fecha,
      'Venta registrada en AdminGes'
    );
  end loop;

  insert into public.venta_pagos(
    venta_id,
    metodo,
    monto,
    referencia
  )
  select
    v_venta_id,
    lower(trim(value->>'metodo')),
    round((value->>'monto')::numeric, 2),
    nullif(trim(coalesce(value->>'referencia', '')), '')
  from jsonb_array_elements(p_pagos);

  return v_venta_id;
end;
$function$;


revoke all on function public.register_sale(uuid, uuid, jsonb, jsonb, text)
  from public;
grant execute on function public.register_sale(uuid, uuid, jsonb, jsonb, text)
  to authenticated;

insert into public.app_sql_versions(version, name)
values (16, 'regalos_acc_wea_precio_cero');

-- 017_sc_plus_intangible.sql
-- AdminGes 017: 64 SKU SC+ intangibles, cuatro coberturas, 8 escalas, 1 y 2 años.
-- Requiere SQL 016. Ejecutar en Supabase SQL Editor.

do $$
begin
 if not exists(select 1 from public.app_sql_versions where version=16)
 then raise exception 'Primero ejecuta SQL 016'; end if;
 if exists(select 1 from public.app_sql_versions where version=17)
 then raise exception 'SQL 017 ya fue ejecutado'; end if;
end $$;

create table public.sc_plus_planes (
 producto_id uuid primary key references public.productos(id) on delete restrict,
 sku text not null unique,
 cobertura text not null check(cobertura in ('TR','ROBO','PANTALLA','DANOS')),
 escala smallint not null check(escala between 0 and 7),
 min_etiqueta numeric(12,2) not null,
 max_etiqueta numeric(12,2) not null,
 vigencia_anios smallint not null check(vigencia_anios in (1,2)),
 is_active boolean not null default true,
 unique(cobertura,escala,vigencia_anios)
);
alter table public.sc_plus_planes enable row level security;
create policy sc_plus_read on public.sc_plus_planes
 for select to authenticated using ((select auth.uid()) is not null);
grant select on public.sc_plus_planes to authenticated;

-- Los SKU originales se generan exactamente según la hoja proporcionada.
create temporary table sc_plus_seed on commit drop as
with tiers(escala, min_etiqueta, max_etiqueta) as (
 values (0,400,1000),(1,1001,2000),(2,2001,3000),(3,3001,4000),
        (4,4001,5000),(5,5001,6000),(6,6001,7000),(7,7001,10000)
), coverages(cobertura, codigo, nombre) as (
 values ('TR','DA_ROBO','Todo riesgo'),('ROBO','ROBO','Robo'),
        ('PANTALLA','PANTALLA','Daño de pantalla'),
        ('DANOS','DA','Pantalla e ingreso de líquidos')
)
select c.cobertura,c.nombre,c.codigo,t.escala,
 t.min_etiqueta,t.max_etiqueta,y.vigencia_anios,
 (case when y.vigencia_anios=2 then 'BA_' else '' end) ||
 'SSC+' || c.codigo || t.escala::text as sku
from tiers t cross join coverages c
cross join (values(1),(2)) y(vigencia_anios);

insert into public.productos (
 sku,nombre,marca,categoria,categoria_principal,categoria_venta,
 familia,variante,precio,costo,is_active
)
select sku,'SC+ '||nombre||' · '||vigencia_anios||' año(s) · Escala '||escala,
 'Samsung','SERVICIOS','SERVICIOS','SC+','SC+',nombre,0,0,true
from sc_plus_seed
on conflict(sku) do nothing;

do $$
begin
 if exists(
  select 1 from sc_plus_seed s join public.productos p using(sku)
  where upper(coalesce(p.categoria_venta,''))<>'SC+'
 ) then
  raise exception 'Colisión: un SKU SC+ pertenece a un producto físico';
 end if;
end $$;

insert into public.sc_plus_planes(
 producto_id,sku,cobertura,escala,min_etiqueta,max_etiqueta,vigencia_anios
)
select p.id,s.sku,s.cobertura,s.escala,s.min_etiqueta,s.max_etiqueta,s.vigencia_anios
from sc_plus_seed s join public.productos p using(sku);

alter table public.venta_detalles
 add column sc_plus_precio_etiqueta numeric(12,2)
   check(sc_plus_precio_etiqueta is null or sc_plus_precio_etiqueta>0),
 add column sc_plus_equipo_producto_id uuid
   references public.productos(id) on delete restrict;

-- SC+ siempre queda excluido del stock operativo, incluso ante
-- reversas de ventas antiguas o importaciones anteriores.
create or replace view public.inventario_stock
with (security_invoker = true)
as
with current_snapshot as (
  select id, applied_at
  from public.inventory_snapshots
  where status = 'applied'
  order by applied_at desc nulls last, created_at desc
  limit 1
),
sold_serials as (
  select distinct upper(vd.serial) as serial
  from public.venta_detalles vd
  join public.ventas v on v.id = vd.venta_id
  join current_snapshot cs on true
  where vd.serial is not null
    and v.estado = 'confirmada'
    and v.fecha > cs.applied_at
),
sold_nonserial as (
  select
    vd.producto_id,
    lower(regexp_replace(trim(coalesce(vd.almacen, '')), '\s+', ' ', 'g'))
      as almacen_key,
    lower(regexp_replace(trim(coalesce(vd.ubicacion, '')), '\s+', ' ', 'g'))
      as ubicacion_key,
    sum(vd.cantidad)::bigint as cantidad
  from public.venta_detalles vd
  join public.ventas v on v.id = vd.venta_id
  join current_snapshot cs on true
  where vd.serial is null
    and v.estado = 'confirmada'
    and v.fecha > cs.applied_at
  group by
    vd.producto_id,
    lower(regexp_replace(trim(coalesce(vd.almacen, '')), '\s+', ' ', 'g')),
    lower(regexp_replace(trim(coalesce(vd.ubicacion, '')), '\s+', ' ', 'g'))
),
returned_nonserial as (
  select
    vd.producto_id,
    lower(regexp_replace(trim(coalesce(vd.almacen, '')), '\s+', ' ', 'g'))
      as almacen_key,
    lower(regexp_replace(trim(coalesce(vd.ubicacion, '')), '\s+', ' ', 'g'))
      as ubicacion_key,
    max(coalesce(vd.almacen, 'KIOSKO MALL IQUITOS - KIO37')) as almacen,
    max(coalesce(vd.ubicacion, 'Stock')) as ubicacion,
    sum(vd.cantidad)::bigint as cantidad
  from public.venta_detalles vd
  join public.ventas v on v.id = vd.venta_id
  join current_snapshot cs on true
  where vd.serial is null
    and v.estado = 'anulada'
    and v.anulada_at > cs.applied_at
    and v.fecha <= cs.applied_at
  group by
    vd.producto_id,
    lower(regexp_replace(trim(coalesce(vd.almacen, '')), '\s+', ' ', 'g')),
    lower(regexp_replace(trim(coalesce(vd.ubicacion, '')), '\s+', ' ', 'g'))
),
returned_serials as (
  select
    vd.producto_id,
    lower(regexp_replace(trim(coalesce(vd.almacen, '')), '\s+', ' ', 'g'))
      as almacen_key,
    lower(regexp_replace(trim(coalesce(vd.ubicacion, '')), '\s+', ' ', 'g'))
      as ubicacion_key,
    max(coalesce(vd.almacen, 'KIOSKO MALL IQUITOS - KIO37')) as almacen,
    max(coalesce(vd.ubicacion, 'Stock')) as ubicacion,
    count(distinct upper(vd.serial))::bigint as series_count,
    array_agg(distinct upper(vd.serial) order by upper(vd.serial)) as serials
  from public.venta_detalles vd
  join public.ventas v on v.id = vd.venta_id
  join current_snapshot cs on true
  where vd.serial is not null
    and v.estado = 'anulada'
    and v.anulada_at > cs.applied_at
    and v.fecha <= cs.applied_at
    and not exists (
      select 1
      from public.inventory_snapshot_items si
      where si.snapshot_id = cs.id
        and upper(si.serial) = upper(vd.serial)
    )
  group by
    vd.producto_id,
    lower(regexp_replace(trim(coalesce(vd.almacen, '')), '\s+', ' ', 'g')),
    lower(regexp_replace(trim(coalesce(vd.ubicacion, '')), '\s+', ' ', 'g'))
),
location_base as (
  select
    i.producto_id,
    lower(regexp_replace(trim(i.almacen), '\s+', ' ', 'g')) as almacen_key,
    lower(regexp_replace(trim(i.ubicacion), '\s+', ' ', 'g')) as ubicacion_key,
    max(i.almacen) as almacen,
    max(i.ubicacion) as ubicacion,
    sum(i.cantidad_fisica)::bigint as cantidad_fisica,
    sum(
      case
        when i.serial is not null and ss.serial is not null then 0
        else i.cantidad_disponible
      end
    )::bigint as cantidad_disponible_base,
    sum(
      case
        when i.serial is not null and ss.serial is not null then 0
        else i.cantidad_operativa
      end
    )::bigint as stock_actual_base,
    count(i.serial) filter (
      where i.serial is not null and ss.serial is null
    )::bigint as series_count,
    coalesce(
      array_agg(distinct i.serial order by i.serial) filter (
        where i.serial is not null and ss.serial is null
      ),
      array[]::text[]
    ) as serials
  from public.inventory_snapshot_items i
  join current_snapshot cs on cs.id = i.snapshot_id
  left join sold_serials ss on ss.serial = upper(i.serial)
  group by
    i.producto_id,
    lower(regexp_replace(trim(i.almacen), '\s+', ' ', 'g')),
    lower(regexp_replace(trim(i.ubicacion), '\s+', ' ', 'g'))
),
location_keys as (
  select producto_id, almacen_key, ubicacion_key, almacen, ubicacion
  from location_base
  union
  select producto_id, almacen_key, ubicacion_key, almacen, ubicacion
  from returned_nonserial
  union
  select producto_id, almacen_key, ubicacion_key, almacen, ubicacion
  from returned_serials
),
location_stock as (
  select
    lk.producto_id,
    lk.almacen_key,
    lk.ubicacion_key,
    coalesce(lb.almacen, rn.almacen, rs.almacen, lk.almacen) as almacen,
    coalesce(lb.ubicacion, rn.ubicacion, rs.ubicacion, lk.ubicacion) as ubicacion,
    coalesce(lb.cantidad_fisica, 0)::bigint as cantidad_fisica,
    greatest(
      coalesce(lb.cantidad_disponible_base, 0)
      - coalesce(sn.cantidad, 0)
      + coalesce(rn.cantidad, 0)
      + coalesce(rs.series_count, 0),
      0
    )::bigint as cantidad_disponible,
    greatest(
      coalesce(lb.stock_actual_base, 0)
      - coalesce(sn.cantidad, 0)
      + coalesce(rn.cantidad, 0)
      + coalesce(rs.series_count, 0),
      0
    )::bigint as stock_actual,
    (
      coalesce(lb.series_count, 0) + coalesce(rs.series_count, 0)
    )::bigint as series_count,
    array(
      select distinct value
      from unnest(
        coalesce(lb.serials, array[]::text[])
        || coalesce(rs.serials, array[]::text[])
      ) as value
      order by value
    ) as serials
  from location_keys lk
  left join location_base lb
    on lb.producto_id = lk.producto_id
   and lb.almacen_key = lk.almacen_key
   and lb.ubicacion_key = lk.ubicacion_key
  left join sold_nonserial sn
    on sn.producto_id = lk.producto_id
   and sn.almacen_key = lk.almacen_key
   and sn.ubicacion_key = lk.ubicacion_key
  left join returned_nonserial rn
    on rn.producto_id = lk.producto_id
   and rn.almacen_key = lk.almacen_key
   and rn.ubicacion_key = lk.ubicacion_key
  left join returned_serials rs
    on rs.producto_id = lk.producto_id
   and rs.almacen_key = lk.almacen_key
   and rs.ubicacion_key = lk.ubicacion_key
)
select
  (
    p.id::text || ':' ||
    md5(coalesce(ls.almacen, '') || '|' || coalesce(ls.ubicacion, ''))
  ) as row_key,
  p.id,
  p.sku,
  p.nombre,
  p.marca,
  coalesce(p.categoria_principal, p.categoria) as categoria,
  p.categoria_principal,
  p.categoria_venta,
  p.familia,
  p.variante,
  p.costo,
  p.precio,
  p.stock_minimo,
  p.is_active,
  ls.almacen,
  ls.ubicacion,
  coalesce(ls.cantidad_fisica, 0)::bigint as cantidad_fisica,
  coalesce(ls.cantidad_disponible, 0)::bigint as cantidad_disponible,
  coalesce(ls.stock_actual, 0)::bigint as stock_actual,
  coalesce(ls.series_count, 0)::bigint as series_count,
  coalesce(ls.serials, array[]::text[]) as serials,
  (
    coalesce(ls.stock_actual, 0) * p.costo
  )::numeric(14,2) as valor_stock
from public.productos p
join location_stock ls on ls.producto_id = p.id
where not exists (
  select 1 from public.sc_plus_planes cp where cp.producto_id = p.id
);
grant select on public.inventario_stock to authenticated;

-- Datos de etiqueta se validan en DB, SC+ no consume inventario.
create or replace function public.register_sale(
  p_jornada_id uuid,
  p_promotor_id uuid,
  p_items jsonb,
  p_pagos jsonb,
  p_observacion text default null
)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_jornada_fecha date;
  v_venta_id uuid;
  v_snapshot_id uuid;
  v_snapshot_applied_at timestamptz;
  v_item jsonb;
  v_pago jsonb;
  v_producto_id uuid;
  v_producto_sku text;
  v_producto_nombre text;
  v_report_group text;
  v_intangible boolean;
  v_label numeric(12,2);
  v_related_device uuid;
  v_min_label numeric(12,2);
  v_max_label numeric(12,2);
  v_serial text;
  v_cantidad integer;
  v_precio numeric(12,2);
  v_total numeric(12,2) := 0;
  v_total_pagos numeric(12,2) := 0;
  v_snapshot_stock integer;
  v_sold_since_snapshot integer;
  v_available integer;
  v_almacen text;
  v_ubicacion text;
  v_seen_serials text[] := array[]::text[];
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'SALE_ITEMS_REQUIRED';
  end if;

  if coalesce(jsonb_typeof(p_pagos), '') <> 'array' then
    raise exception 'INVALID_PAYMENT_DATA';
  end if;

  select fecha
  into v_jornada_fecha
  from public.jornadas_venta
  where id = p_jornada_id
    and estado = 'abierta'
  for update;

  if not found then
    raise exception 'DAY_NOT_OPEN';
  end if;

  if v_jornada_fecha <> (timezone('America/Lima', now()))::date then
    raise exception 'ONLY_CURRENT_DAY';
  end if;

  if not exists (
    select 1
    from public.jornada_personal
    where jornada_id = p_jornada_id
      and persona_id = p_promotor_id
      and en_turno = true
  ) then
    raise exception 'PERSON_NOT_ON_SHIFT';
  end if;

  select id, applied_at
  into v_snapshot_id, v_snapshot_applied_at
  from public.inventory_snapshots
  where status = 'applied'
  order by applied_at desc nulls last, created_at desc
  limit 1;

  -- Solo los productos físicos requieren snapshot aplicado.

  -- Validar items, bloquear recursos y calcular total.
  for v_item in
    select value from jsonb_array_elements(p_items)
  loop
    begin
      v_producto_id := (v_item->>'producto_id')::uuid;
      v_cantidad := (v_item->>'cantidad')::integer;
      v_precio := round((v_item->>'precio_unitario')::numeric, 2);
    exception
      when others then
        raise exception 'INVALID_SALE_ITEM';
    end;

    v_serial := nullif(upper(regexp_replace(coalesce(v_item->>'serial', ''), '\s+', '', 'g')), '');

    if v_cantidad is null or v_cantidad <= 0 then
      raise exception 'INVALID_QUANTITY';
    end if;

    if v_precio is null or v_precio < 0 then
      raise exception 'INVALID_PRICE';
    end if;

    select p.sku, p.nombre,
      public.sales_report_group(
        p.sku, p.nombre,
        coalesce(p.categoria_principal, p.categoria),
        p.categoria_venta, p.familia, p.variante
      )
    into v_producto_sku, v_producto_nombre, v_report_group
    from public.productos p
    where p.id = v_producto_id
      and p.is_active = true;

    if not found then
      raise exception 'PRODUCT_NOT_FOUND';
    end if;

    select min_etiqueta, max_etiqueta
    into v_min_label, v_max_label
    from public.sc_plus_planes
    where producto_id = v_producto_id and is_active = true;
    v_intangible := found;

    if v_intangible then
      begin
        v_label := (v_item->>'precio_equipo_etiqueta')::numeric(12,2);
        v_related_device := nullif(v_item->>'equipo_producto_id', '')::uuid;
      exception when others then
        raise exception 'SC_PLUS_LABEL_PRICE_REQUIRED';
      end;
      if v_label is null or ceil(v_label) < v_min_label or ceil(v_label) > v_max_label then
        raise exception 'SC_PLUS_LABEL_PRICE_OUT_OF_RANGE';
      end if;
      if v_precio <= 0 or v_cantidad <> 1 or v_serial is not null then
        raise exception 'INVALID_SC_PLUS_LINE';
      end if;
      if v_related_device is not null and not exists (
        select 1 from jsonb_array_elements(p_items) e
        join public.productos p on p.id = (e.value->>'producto_id')::uuid
        where p.id = v_related_device
          and public.sales_report_group(
            p.sku,p.nombre,coalesce(p.categoria_principal,p.categoria),
            p.categoria_venta,p.familia,p.variante
          ) in ('HHP_SERIE_S','HHP_SERIE_A','HHP_SERIE_Z','TABLETS')
      ) then
        raise exception 'SC_PLUS_DEVICE_NOT_IN_SALE';
      end if;
    elsif v_snapshot_id is null then
      raise exception 'NO_APPLIED_SNAPSHOT';
    end if;

    -- Solo ACC y WEA pueden entregarse como regalo (costo S/ 0).
    -- El grupo lo determina Supabase, nunca el cliente.
    if v_precio = 0
      and v_report_group not in ('ACCESORIOS', 'WEA')
    then
      raise exception 'ZERO_PRICE_RESTRICTED';
    end if;

    if v_intangible then
      null; -- SC+ no requiere stock o serie.
    elsif v_serial is not null then
      if v_cantidad <> 1 then
        raise exception 'SERIAL_QUANTITY_MUST_BE_ONE';
      end if;

      if v_serial = any(v_seen_serials) then
        raise exception 'DUPLICATE_SERIAL_IN_SALE';
      end if;

      v_seen_serials := array_append(v_seen_serials, v_serial);

      perform pg_advisory_xact_lock(
        hashtextextended('sale-serial:' || v_serial, 0)
      );

      select i.almacen, i.ubicacion
      into v_almacen, v_ubicacion
      from public.inventory_snapshot_items i
      where i.snapshot_id = v_snapshot_id
        and i.producto_id = v_producto_id
        and upper(i.serial) = v_serial
        and lower(trim(i.almacen)) = lower('KIOSKO MALL IQUITOS - KIO37')
        and lower(trim(i.ubicacion)) = 'stock'
        and i.cantidad_disponible > 0
      limit 1;

      if not found then
        raise exception 'SERIAL_NOT_AVAILABLE';
      end if;

      if exists (
        select 1
        from public.venta_detalles vd
        join public.ventas v on v.id = vd.venta_id
        where upper(vd.serial) = v_serial
          and v.estado = 'confirmada'
          and v.fecha > v_snapshot_applied_at
      ) then
        raise exception 'SERIAL_ALREADY_SOLD';
      end if;
    else
      perform pg_advisory_xact_lock(
        hashtextextended('sale-product:' || v_producto_id::text, 0)
      );

      select
        coalesce(sum(i.cantidad_operativa), 0)::integer,
        max(i.almacen),
        max(i.ubicacion)
      into v_snapshot_stock, v_almacen, v_ubicacion
      from public.inventory_snapshot_items i
      where i.snapshot_id = v_snapshot_id
        and i.producto_id = v_producto_id
        and i.serial is null
        and lower(trim(i.almacen)) = lower('KIOSKO MALL IQUITOS - KIO37')
        and lower(trim(i.ubicacion)) = 'stock';

      select coalesce(sum(vd.cantidad), 0)::integer
      into v_sold_since_snapshot
      from public.venta_detalles vd
      join public.ventas v on v.id = vd.venta_id
      where vd.producto_id = v_producto_id
        and vd.serial is null
        and v.estado = 'confirmada'
        and v.fecha > v_snapshot_applied_at
        and lower(trim(coalesce(vd.almacen, ''))) =
          lower('KIOSKO MALL IQUITOS - KIO37')
        and lower(trim(coalesce(vd.ubicacion, ''))) = 'stock';

      v_available := greatest(
        coalesce(v_snapshot_stock, 0) - coalesce(v_sold_since_snapshot, 0),
        0
      );

      if v_cantidad > v_available then
        raise exception 'INSUFFICIENT_STOCK';
      end if;
    end if;

    v_total := v_total + (v_cantidad * v_precio);
  end loop;

  v_total := round(v_total, 2);

  -- Regalo puro: venta válida de S/ 0 sin método de pago inexistente.
  -- Venta con importe: continúa requiriendo cobro real.
  if v_total > 0 and jsonb_array_length(p_pagos) = 0 then
    raise exception 'SALE_PAYMENTS_REQUIRED';
  end if;
  if v_total = 0 and jsonb_array_length(p_pagos) > 0 then
    raise exception 'FREE_SALE_NO_PAYMENT';
  end if;

  for v_pago in
    select value from jsonb_array_elements(p_pagos)
  loop
    if not exists (
      select 1
      from public.metodos_pago mp
      where mp.codigo = lower(trim(coalesce(v_pago->>'metodo', '')))
        and mp.is_active = true
    ) then
      raise exception 'INVALID_PAYMENT_METHOD';
    end if;

    begin
      v_total_pagos := v_total_pagos +
        round((v_pago->>'monto')::numeric, 2);
    exception
      when others then
        raise exception 'INVALID_PAYMENT_AMOUNT';
    end;
  end loop;

  v_total_pagos := round(v_total_pagos, 2);

  if v_total_pagos <> v_total then
    raise exception 'PAYMENT_TOTAL_MISMATCH';
  end if;

  insert into public.ventas(
    promotor_id,
    jornada_id,
    fecha,
    total,
    observacion,
    estado,
    created_by
  )
  values (
    p_promotor_id,
    p_jornada_id,
    now(),
    v_total,
    nullif(trim(coalesce(p_observacion, '')), ''),
    'confirmada',
    auth.uid()
  )
  returning id into v_venta_id;

  -- Persistir detalles y salida de Kardex.
  for v_item in
    select value from jsonb_array_elements(p_items)
  loop
    v_producto_id := (v_item->>'producto_id')::uuid;
    v_cantidad := (v_item->>'cantidad')::integer;
    v_precio := round((v_item->>'precio_unitario')::numeric, 2);
    v_serial := nullif(upper(regexp_replace(coalesce(v_item->>'serial', ''), '\s+', '', 'g')), '');

    select sku, nombre
    into v_producto_sku, v_producto_nombre
    from public.productos
    where id = v_producto_id;

    select exists (select 1 from public.sc_plus_planes where producto_id=v_producto_id)
    into v_intangible;
    if v_intangible then
      v_almacen := null;
      v_ubicacion := null;
      v_label := (v_item->>'precio_equipo_etiqueta')::numeric(12,2);
      v_related_device := nullif(v_item->>'equipo_producto_id','')::uuid;
    else
      v_label := null;
      v_related_device := null;
    end if;

    if v_intangible then
      null;
    elsif v_serial is not null then
      select i.almacen, i.ubicacion
      into v_almacen, v_ubicacion
      from public.inventory_snapshot_items i
      where i.snapshot_id = v_snapshot_id
        and i.producto_id = v_producto_id
        and upper(i.serial) = v_serial
      limit 1;
    else
      v_almacen := 'KIOSKO MALL IQUITOS - KIO37';
      v_ubicacion := 'Stock';
    end if;

    insert into public.venta_detalles(
      venta_id,
      producto_id,
      cantidad,
      precio_unitario,
      sku,
      descripcion,
      serial,
      almacen,
      ubicacion,
      sc_plus_precio_etiqueta,
      sc_plus_equipo_producto_id
    )
    values (
      v_venta_id,
      v_producto_id,
      v_cantidad,
      v_precio,
      v_producto_sku,
      v_producto_nombre,
      v_serial,
      v_almacen,
      v_ubicacion,
      v_label,
      v_related_device
    );

    if not v_intangible then
    insert into public.inventario_kardex(
      producto_id,
      snapshot_id,
      venta_id,
      serial,
      direccion,
      tipo,
      clasificacion,
      cantidad,
      almacen_origen,
      ubicacion_origen,
      fecha,
      detalle
    )
    values (
      v_producto_id,
      v_snapshot_id,
      v_venta_id,
      v_serial,
      'salida',
      'venta',
      'confirmado',
      v_cantidad,
      v_almacen,
      v_ubicacion,
      v_jornada_fecha,
      'Venta registrada en AdminGes'
    );
    end if;
  end loop;

  insert into public.venta_pagos(
    venta_id,
    metodo,
    monto,
    referencia
  )
  select
    v_venta_id,
    lower(trim(value->>'metodo')),
    round((value->>'monto')::numeric, 2),
    nullif(trim(coalesce(value->>'referencia', '')), '')
  from jsonb_array_elements(p_pagos);

  return v_venta_id;
end;
$function$;
revoke all on function public.register_sale(uuid,uuid,jsonb,jsonb,text) from public;
grant execute on function public.register_sale(uuid,uuid,jsonb,jsonb,text) to authenticated;

-- Reversa sin añadir entradas ficticias al Kardex.
create or replace function public.reverse_sale(
  p_venta_id uuid,
  p_motivo text
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_estado text;
  v_fecha timestamptz;
  v_snapshot_id uuid;
  v_motivo text;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  v_motivo := nullif(trim(coalesce(p_motivo, '')), '');

  if v_motivo is null or length(v_motivo) < 3 then
    raise exception 'REVERSAL_REASON_REQUIRED';
  end if;

  select estado, fecha
  into v_estado, v_fecha
  from public.ventas
  where id = p_venta_id
  for update;

  if not found then
    raise exception 'SALE_NOT_FOUND';
  end if;

  if v_estado = 'anulada' then
    raise exception 'SALE_ALREADY_REVERSED';
  end if;

  if v_estado <> 'confirmada' then
    raise exception 'SALE_NOT_REVERSIBLE';
  end if;

  select id
  into v_snapshot_id
  from public.inventory_snapshots
  where status = 'applied'
  order by applied_at desc nulls last, created_at desc
  limit 1;

  -- No exigir snapshot para una anulación compuesta solo por SC+.
  if v_snapshot_id is null and exists (
    select 1 from public.venta_detalles vd
    where vd.venta_id = p_venta_id
      and not exists (
        select 1 from public.sc_plus_planes cp where cp.producto_id = vd.producto_id
      )
  ) then
    raise exception 'NO_APPLIED_SNAPSHOT';
  end if;

  update public.ventas
  set
    estado = 'anulada',
    anulada_at = now(),
    anulada_motivo = v_motivo,
    anulada_by = auth.uid()
  where id = p_venta_id;

  insert into public.inventario_kardex(
    producto_id,
    snapshot_id,
    venta_id,
    serial,
    direccion,
    tipo,
    clasificacion,
    cantidad,
    almacen_destino,
    ubicacion_destino,
    fecha,
    detalle
  )
  select
    vd.producto_id,
    coalesce(k.snapshot_id, v_snapshot_id),
    p_venta_id,
    vd.serial,
    'entrada',
    'anulacion_venta',
    'confirmado',
    vd.cantidad,
    coalesce(vd.almacen, 'KIOSKO MALL IQUITOS - KIO37'),
    coalesce(vd.ubicacion, 'Stock'),
    (timezone('America/Lima', now()))::date,
    'Reversa de venta: ' || v_motivo
  from public.venta_detalles vd
  left join lateral (
    select ik.snapshot_id
    from public.inventario_kardex ik
    where ik.venta_id = p_venta_id
      and ik.producto_id = vd.producto_id
      and ik.tipo = 'venta'
      and (
        (vd.serial is null and ik.serial is null)
        or upper(coalesce(ik.serial, '')) = upper(coalesce(vd.serial, ''))
      )
    order by ik.id desc
    limit 1
  ) k on true
  where vd.venta_id = p_venta_id
    and not exists (select 1 from public.sc_plus_planes cp where cp.producto_id = vd.producto_id);
end;
$function$;
revoke all on function public.reverse_sale(uuid,text) from public;
grant execute on function public.reverse_sale(uuid,text) to authenticated;

create or replace function public.close_sales_day_with_report(
  p_jornada_id uuid,
  p_quiebres jsonb,
  p_comentarios text default null
)
returns jsonb
language plpgsql
security invoker
set search_path = public, pg_temp
as $function$
declare
  v_jornada public.jornadas_venta%rowtype;
  v_venta_amt numeric(12,2) := 0;
  v_venta_laminas numeric(12,2) := 0;
  v_venta_sc_plus numeric(12,2) := 0;
  v_item jsonb;
  v_group text;
  v_quiebre boolean;
  v_detalle text;
  v_seen text[] := array[]::text[];
  v_units integer;
  v_expected_groups text[] := array[
    'HHP_SERIE_S',
    'HHP_SERIE_A',
    'HHP_SERIE_Z',
    'TABLETS',
    'WEA',
    'LAMINAS'
  ];
  v_group_item text;
  v_report jsonb;
begin
  if auth.uid() is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  select *
  into v_jornada
  from public.jornadas_venta
  where id = p_jornada_id
  for update;

  if not found then
    raise exception 'DAY_NOT_FOUND';
  end if;

  if v_jornada.estado <> 'abierta' then
    raise exception 'DAY_NOT_OPEN';
  end if;

  if not v_jornada.configurada then
    raise exception 'DAY_NOT_CONFIGURED';
  end if;

  if exists (
    select 1
    from public.jornada_cierre_reportes
    where jornada_id = p_jornada_id
  ) then
    raise exception 'DAY_REPORT_ALREADY_EXISTS';
  end if;

  if jsonb_typeof(p_quiebres) <> 'array' then
    raise exception 'BREAKAGE_DATA_REQUIRED';
  end if;

  -- Cuota AMT: sin servicios SC+ ni Láminas.
  select coalesce(sum(vd.subtotal), 0)::numeric(12,2)
  into v_venta_amt
  from public.ventas v
  join public.venta_detalles vd on vd.venta_id = v.id
  join public.productos p on p.id = vd.producto_id
  where v.jornada_id = p_jornada_id
    and v.estado = 'confirmada'
    and public.sales_report_group(
      p.sku,p.nombre,coalesce(p.categoria_principal,p.categoria),
      p.categoria_venta,p.familia,p.variante
    ) in ('HHP_SERIE_S','HHP_SERIE_A','HHP_SERIE_Z','TABLETS','ACCESORIOS','WEA');

  select
    coalesce(sum(vd.subtotal) filter (
      where public.sales_report_group(
        p.sku,
        p.nombre,
        coalesce(p.categoria_principal, p.categoria),
        p.categoria_venta,
        p.familia,
        p.variante
      ) = 'LAMINAS'
    ), 0)::numeric(12,2),
    coalesce(sum(vd.subtotal) filter (
      where upper(
        concat_ws(
          ' ',
          p.categoria_principal,
          p.categoria,
          p.categoria_venta,
          p.familia,
          p.variante,
          p.nombre
        )
      ) like '%SC+%'
      or upper(
        concat_ws(
          ' ',
          p.categoria_principal,
          p.categoria,
          p.categoria_venta,
          p.familia,
          p.variante,
          p.nombre
        )
      ) like '%SC PLUS%'
      or upper(
        concat_ws(
          ' ',
          p.categoria_principal,
          p.categoria,
          p.categoria_venta,
          p.familia,
          p.variante,
          p.nombre
        )
      ) like '%SAMSUNG CARE%'
    ), 0)::numeric(12,2)
  into v_venta_laminas, v_venta_sc_plus
  from public.venta_detalles vd
  join public.ventas v on v.id = vd.venta_id
  join public.productos p on p.id = vd.producto_id
  where v.jornada_id = p_jornada_id
    and v.estado = 'confirmada';

  insert into public.jornada_cierre_reportes(
    jornada_id,
    cuota_amt,
    venta_amt,
    cuota_laminas,
    venta_laminas,
    cuota_sc_plus,
    venta_sc_plus,
    comentarios,
    closed_by
  )
  values (
    p_jornada_id,
    v_jornada.cuota_amt,
    v_venta_amt,
    v_jornada.cuota_laminas,
    v_venta_laminas,
    v_jornada.cuota_sc_plus,
    v_venta_sc_plus,
    nullif(trim(coalesce(p_comentarios, '')), ''),
    auth.uid()
  );

  for v_item in
    select value from jsonb_array_elements(p_quiebres)
  loop
    v_group := upper(trim(coalesce(v_item->>'grupo', '')));

    if not (v_group = any(v_expected_groups)) then
      raise exception 'INVALID_BREAKAGE_GROUP';
    end if;

    if v_group = any(v_seen) then
      raise exception 'DUPLICATE_BREAKAGE_GROUP';
    end if;

    v_seen := array_append(v_seen, v_group);

    begin
      v_quiebre := coalesce((v_item->>'quiebre')::boolean, false);
    exception
      when others then
        raise exception 'INVALID_BREAKAGE_DATA';
    end;

    v_detalle := nullif(trim(coalesce(v_item->>'detalle', '')), '');

    if v_quiebre and v_detalle is null then
      raise exception 'BREAKAGE_DETAIL_REQUIRED';
    end if;

    select coalesce(sum(vd.cantidad), 0)::integer
    into v_units
    from public.venta_detalles vd
    join public.ventas v on v.id = vd.venta_id
    join public.productos p on p.id = vd.producto_id
    where v.jornada_id = p_jornada_id
      and v.estado = 'confirmada'
      and public.sales_report_group(
        p.sku,
        p.nombre,
        coalesce(p.categoria_principal, p.categoria),
        p.categoria_venta,
        p.familia,
        p.variante
      ) = v_group;

    insert into public.jornada_cierre_quiebres(
      jornada_id,
      grupo,
      venta_unid,
      quiebre,
      detalle
    )
    values (
      p_jornada_id,
      v_group,
      v_units,
      v_quiebre,
      v_detalle
    );
  end loop;

  foreach v_group_item in array v_expected_groups
  loop
    if not (v_group_item = any(v_seen)) then
      select coalesce(sum(vd.cantidad), 0)::integer
      into v_units
      from public.venta_detalles vd
      join public.ventas v on v.id = vd.venta_id
      join public.productos p on p.id = vd.producto_id
      where v.jornada_id = p_jornada_id
        and v.estado = 'confirmada'
        and public.sales_report_group(
          p.sku,
          p.nombre,
          coalesce(p.categoria_principal, p.categoria),
          p.categoria_venta,
          p.familia,
          p.variante
        ) = v_group_item;

      insert into public.jornada_cierre_quiebres(
        jornada_id,
        grupo,
        venta_unid,
        quiebre,
        detalle
      )
      values (
        p_jornada_id,
        v_group_item,
        v_units,
        false,
        null
      );
    end if;
  end loop;

  update public.jornadas_venta
  set
    estado = 'cerrada',
    closed_at = now()
  where id = p_jornada_id;

  update public.jornada_personal
  set
    en_turno = false,
    fin_turno = coalesce(fin_turno, now()),
    updated_at = now()
  where jornada_id = p_jornada_id
    and en_turno = true;

  select jsonb_build_object(
    'jornada_id', r.jornada_id,
    'cuota_amt', r.cuota_amt,
    'venta_amt', r.venta_amt,
    'cuota_laminas', r.cuota_laminas,
    'venta_laminas', r.venta_laminas,
    'cuota_sc_plus', r.cuota_sc_plus,
    'venta_sc_plus', r.venta_sc_plus,
    'comentarios', r.comentarios,
    'created_at', r.created_at,
    'quiebres', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'grupo', q.grupo,
            'venta_unid', q.venta_unid,
            'quiebre', q.quiebre,
            'detalle', q.detalle
          )
          order by case q.grupo
            when 'HHP_SERIE_S' then 1
            when 'HHP_SERIE_A' then 2
            when 'HHP_SERIE_Z' then 3
            when 'TABLETS' then 4
            when 'WEA' then 5
            when 'LAMINAS' then 6
            else 99
          end
        )
        from public.jornada_cierre_quiebres q
        where q.jornada_id = r.jornada_id
      ),
      '[]'::jsonb
    )
  )
  into v_report
  from public.jornada_cierre_reportes r
  where r.jornada_id = p_jornada_id;

  return v_report;
end;
$function$;
revoke all on function public.close_sales_day_with_report(uuid,jsonb,text) from public;
grant execute on function public.close_sales_day_with_report(uuid,jsonb,text) to authenticated;

insert into public.app_sql_versions(version,name)
values(17,'sc_plus_intangible_64_skus');

-- 018_arquitectura_organizacional.sql
-- Ejecutar manualmente en Supabase SQL Editor después de 017. No destructivo.

do $$ begin if exists(select 1 from public.app_sql_versions where version=18) then raise exception 'SQL 018 already applied'; end if; end $$;
create table public.user_profiles (user_id uuid primary key references auth.users(id) on delete restrict, persona_id uuid not null unique references public.personas(id) on delete restrict, role text not null check(role in ('owner','zonal','supervisor')), is_active boolean not null default true, created_at timestamptz not null default now(), created_by uuid references auth.users(id));
create table public.zonas (id uuid primary key default gen_random_uuid(), codigo text not null unique, nombre text not null, descripcion text, is_active boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.tiendas (id uuid primary key default gen_random_uuid(), codigo text not null unique, nombre text not null, direccion text, email text, zona_id uuid not null references public.zonas(id) on delete restrict, latitude numeric(9,6), longitude numeric(9,6), radio_metros numeric(8,2) check(radio_metros > 0), is_active boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.zona_zonales (id uuid primary key default gen_random_uuid(), zona_id uuid not null references public.zonas(id), user_id uuid not null references auth.users(id), valid_from date not null default current_date, valid_to date, check(valid_to is null or valid_to >= valid_from));
create unique index zona_zonal_activo_unique on public.zona_zonales(zona_id,user_id) where valid_to is null;
create table public.tienda_supervisores (id uuid primary key default gen_random_uuid(), tienda_id uuid not null references public.tiendas(id), user_id uuid not null references auth.users(id), valid_from date not null default current_date, valid_to date, check(valid_to is null or valid_to >= valid_from));
create unique index tienda_supervisor_activo_unique on public.tienda_supervisores(tienda_id) where valid_to is null;
create table public.tienda_promotores (id uuid primary key default gen_random_uuid(), persona_id uuid not null references public.personas(id), tienda_id uuid not null references public.tiendas(id), valid_from date not null default current_date, valid_to date, motivo text, changed_by uuid references auth.users(id), check(valid_to is null or valid_to >= valid_from));
create unique index promotor_tienda_activa_unique on public.tienda_promotores(persona_id) where valid_to is null;
alter table public.user_profiles enable row level security; alter table public.zonas enable row level security; alter table public.tiendas enable row level security; alter table public.zona_zonales enable row level security; alter table public.tienda_supervisores enable row level security; alter table public.tienda_promotores enable row level security;
-- Las políticas comerciales existentes permanecen intactas en 018; 019 las sustituye tras inicializar Owner.
insert into public.app_sql_versions(version,name) values(18,'arquitectura_organizacional');

-- 019_roles_permisos_rls.sql
-- Ejecutar solo tras crear el primer Owner mediante SQL Editor con user_id verificado.

do $$ begin if not exists(select 1 from public.app_sql_versions where version=18) then raise exception 'Apply 018 first'; end if; if exists(select 1 from public.app_sql_versions where version=19) then raise exception 'SQL 019 already applied'; end if; end $$;
create or replace function public.is_owner() returns boolean language sql stable security definer set search_path=public as $$ select exists(select 1 from public.user_profiles where user_id=auth.uid() and role='owner' and is_active) $$;
revoke all on function public.is_owner() from public; grant execute on function public.is_owner() to authenticated;
create policy owner_profiles on public.user_profiles for all to authenticated using ((select public.is_owner()) or user_id=(select auth.uid())) with check ((select public.is_owner()));
create policy org_owner_read on public.zonas for select to authenticated using ((select public.is_owner()));
create policy org_owner_write on public.zonas for all to authenticated using ((select public.is_owner())) with check ((select public.is_owner()));
create policy stores_owner_read on public.tiendas for select to authenticated using ((select public.is_owner()));
create policy stores_owner_write on public.tiendas for all to authenticated using ((select public.is_owner())) with check ((select public.is_owner()));
insert into public.app_sql_versions(version,name) values(19,'roles_permisos_rls');

-- 022_administracion_owner.sql
-- Ejecutar manualmente después de 018, 019, 020 y 021. No ejecutar desde la aplicación.

do $$ begin
 if not exists(select 1 from public.app_sql_versions where version=18) then raise exception 'Apply 018 first'; end if;
 if exists(select 1 from public.app_sql_versions where version=22) then raise exception 'SQL 022 already applied'; end if;
end $$;

create table if not exists public.admin_audit_log (
 id uuid primary key default gen_random_uuid(), actor_id uuid references auth.users(id), action text not null, entity_type text not null,
 entity_id uuid, before_data jsonb, after_data jsonb, created_at timestamptz not null default now()
);
alter table public.admin_audit_log enable row level security;
create policy admin_audit_owner on public.admin_audit_log for select to authenticated using ((select public.is_owner()));

-- Incremental invariant: each zone has one current responsible zonal.
create unique index if not exists zona_single_active_zonal_unique on public.zona_zonales(zona_id) where valid_to is null;

-- Each operation closes its active relation before adding a new historical row.
create or replace function public.assign_zonal_to_zone(p_zona_id uuid,p_user_id uuid,p_effective_date date default current_date) returns void language plpgsql security definer set search_path=public as $$
begin
 if not public.is_owner() then raise exception 'owner required'; end if;
 if p_effective_date < current_date then raise exception 'effective date cannot be in the past'; end if;
 if not exists(select 1 from public.user_profiles where user_id=p_user_id and role='zonal' and is_active) then raise exception 'active zonal required'; end if;
 update public.zona_zonales set valid_to=p_effective_date-1 where zona_id=p_zona_id and valid_to is null;
 insert into public.zona_zonales(zona_id,user_id,valid_from) values(p_zona_id,p_user_id,p_effective_date);
 insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,after_data) values(auth.uid(),'assign','zona',p_zona_id,jsonb_build_object('user_id',p_user_id));
end $$;
create or replace function public.assign_supervisor_to_store(p_tienda_id uuid,p_user_id uuid,p_effective_date date default current_date) returns void language plpgsql security definer set search_path=public as $$
begin
 if not public.is_owner() then raise exception 'owner required'; end if;
 if p_effective_date < current_date then raise exception 'effective date cannot be in the past'; end if;
 if not exists(select 1 from public.user_profiles where user_id=p_user_id and role='supervisor' and is_active) then raise exception 'active supervisor required'; end if;
 update public.tienda_supervisores set valid_to=p_effective_date-1 where tienda_id=p_tienda_id and valid_to is null;
 insert into public.tienda_supervisores(tienda_id,user_id,valid_from) values(p_tienda_id,p_user_id,p_effective_date);
 insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,after_data) values(auth.uid(),'assign','tienda',p_tienda_id,jsonb_build_object('user_id',p_user_id));
end $$;
create or replace function public.assign_promoter_to_store(p_tienda_id uuid,p_persona_id uuid,p_effective_date date default current_date,p_motivo text default null) returns void language plpgsql security definer set search_path=public as $$
begin
 if not public.is_owner() then raise exception 'owner required'; end if;
 if p_effective_date < current_date then raise exception 'effective date cannot be in the past'; end if;
 update public.tienda_promotores set valid_to=p_effective_date-1 where persona_id=p_persona_id and valid_to is null;
 insert into public.tienda_promotores(tienda_id,persona_id,valid_from,motivo,changed_by) values(p_tienda_id,p_persona_id,p_effective_date,p_motivo,auth.uid());
 insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,after_data) values(auth.uid(),'transfer','persona',p_persona_id,jsonb_build_object('tienda_id',p_tienda_id));
end $$;
revoke all on function public.assign_zonal_to_zone(uuid,uuid,date) from public;
revoke all on function public.assign_supervisor_to_store(uuid,uuid,date) from public;
revoke all on function public.assign_promoter_to_store(uuid,uuid,date,text) from public;
grant execute on function public.assign_zonal_to_zone(uuid,uuid,date), public.assign_supervisor_to_store(uuid,uuid,date), public.assign_promoter_to_store(uuid,uuid,date,text) to authenticated;
insert into public.app_sql_versions(version,name) values(22,'administracion_owner');

-- 023_personal_tiendas_equipos.sql
-- Apply manually after 022. Adds store classification and an atomic Owner-only save RPC.

do $$ begin
 if not exists(select 1 from public.app_sql_versions where version=22) then raise exception 'Apply 022 first'; end if;
 if exists(select 1 from public.app_sql_versions where version=23) then raise exception 'SQL 023 already applied'; end if;
end $$;
alter table public.tiendas add column if not exists categoria text check (categoria in ('Oro','Plata','Bronce'));
alter table public.tiendas add column if not exists tipo text check (tipo in ('SES','KIOSKO'));
alter table public.tiendas alter column radio_metros set default 50;
alter table public.tiendas add column if not exists version integer not null default 1;
create index if not exists personas_documento_idx on public.personas(documento);
create index if not exists tienda_promotores_active_idx on public.tienda_promotores(tienda_id) where valid_to is null;
-- Category/type must be completed before enabling attendance geofencing for a new store.
create or replace function public.save_store_with_team(p_tienda_id uuid,p_codigo text,p_nombre text,p_direccion text,p_email text,p_zona_id uuid,p_latitude numeric,p_longitude numeric,p_radio_metros numeric,p_categoria text,p_tipo text,p_is_active boolean,p_supervisor_id uuid default null,p_promotores uuid[] default '{}') returns uuid language plpgsql security definer set search_path=public as $$
declare v_id uuid; v_promotor uuid; begin
 if not public.is_owner() then raise exception 'owner required'; end if;
 if p_latitude is not null and (p_latitude < -90 or p_latitude > 90) then raise exception 'invalid latitude'; end if;
 if p_longitude is not null and (p_longitude < -180 or p_longitude > 180) then raise exception 'invalid longitude'; end if;
 if p_radio_metros is not null and (p_radio_metros <= 0 or p_radio_metros > 10000) then raise exception 'invalid geofence radius'; end if;
 if p_categoria not in ('Oro','Plata','Bronce') or p_tipo not in ('SES','KIOSKO') then raise exception 'invalid category or type'; end if;
 insert into public.tiendas(id,codigo,nombre,direccion,email,zona_id,latitude,longitude,radio_metros,categoria,tipo,is_active) values(coalesce(p_tienda_id,gen_random_uuid()),p_codigo,p_nombre,p_direccion,p_email,p_zona_id,p_latitude,p_longitude,coalesce(p_radio_metros,50),p_categoria,p_tipo,p_is_active) on conflict(id) do update set codigo=excluded.codigo,nombre=excluded.nombre,direccion=excluded.direccion,email=excluded.email,zona_id=excluded.zona_id,latitude=excluded.latitude,longitude=excluded.longitude,radio_metros=excluded.radio_metros,categoria=excluded.categoria,tipo=excluded.tipo,is_active=excluded.is_active,version=public.tiendas.version+1,updated_at=now() returning id into v_id;
 if p_supervisor_id is not null then perform public.assign_supervisor_to_store(v_id,p_supervisor_id,current_date); end if;
 foreach v_promotor in array p_promotores loop perform public.assign_promoter_to_store(v_id,v_promotor,current_date,'Asignación desde tienda'); end loop;
 return v_id;
end $$;
revoke all on function public.save_store_with_team(uuid,text,text,text,text,uuid,numeric,numeric,numeric,text,text,boolean,uuid,uuid[]) from public;
grant execute on function public.save_store_with_team(uuid,text,text,text,text,uuid,numeric,numeric,numeric,text,text,boolean,uuid,uuid[]) to authenticated;
insert into public.app_sql_versions(version,name) values(23,'personal_tiendas_equipos');

-- 024_autoregistro_personas.sql
-- Apply manually after 023. Authorization is owned by Owner, never the public registration form.

create table public.access_authorizations (persona_id uuid primary key references public.personas(id) on delete restrict, role text not null check(role in ('zonal','supervisor')), is_active boolean not null default true, authorized_by uuid references auth.users(id), authorized_at timestamptz not null default now(), revoked_at timestamptz);
alter table public.access_authorizations enable row level security;
create policy access_authorizations_owner on public.access_authorizations for all to authenticated using ((select public.is_owner())) with check ((select public.is_owner()));
create or replace function public.registration_eligible(p_documento text,p_email text) returns boolean language sql security definer set search_path=public as $$ select exists(select 1 from public.personas p join public.access_authorizations a on a.persona_id=p.id and a.is_active and a.revoked_at is null where p.documento=p_documento and lower(p.email)=lower(p_email) and p.is_active) $$;
revoke all on function public.registration_eligible(text,text) from public; grant execute on function public.registration_eligible(text,text) to anon, authenticated;
create or replace function public.complete_self_registration() returns void language plpgsql security definer set search_path=public as $$
declare p_id uuid; r text; begin
 if auth.uid() is null then raise exception 'authentication required'; end if;
 select p.id,a.role into p_id,r from auth.users u join public.personas p on lower(p.email)=lower(u.email) join public.access_authorizations a on a.persona_id=p.id and a.is_active and a.revoked_at is null where u.id=auth.uid() and u.email_confirmed_at is not null and p.is_active;
 if p_id is null then raise exception 'registration not authorized'; end if;
 if exists(select 1 from public.user_profiles where persona_id=p_id or user_id=auth.uid()) then raise exception 'account already linked'; end if;
 insert into public.user_profiles(user_id,persona_id,role,is_active,created_by) values(auth.uid(),p_id,r,true,null);
end $$;
revoke all on function public.complete_self_registration() from public; grant execute on function public.complete_self_registration() to authenticated;
insert into public.app_sql_versions(version,name) values(24,'autoregistro_personas');

-- 025_personas_crud_busqueda.sql
-- Apply manually after 024. Non-destructive Persona CRUD support.

alter table public.personas add column if not exists tipo_documento text;
alter table public.personas add column if not exists celular_corporativo text;
alter table public.personas add constraint personas_tipo_documento_check check (tipo_documento is null or tipo_documento in ('DNI','CE','Pasaporte'));
alter table public.personas add constraint personas_dni_check check (tipo_documento is distinct from 'DNI' or documento ~ '^[0-9]{8}$');
create extension if not exists pg_trgm;
create index if not exists personas_nombre_trgm_idx on public.personas using gin ((nombres || ' ' || apellidos) gin_trgm_ops);
create index if not exists personas_contacto_idx on public.personas(telefono,celular_corporativo) where is_active;
create index if not exists personas_listado_idx on public.personas(is_active,puesto_id,estado_laboral,apellidos,nombres,id);
drop policy if exists personas_authenticated_all on public.personas;
create policy personas_owner_all on public.personas for all to authenticated using ((select public.is_owner())) with check ((select public.is_owner()));
insert into public.puestos(nombre) select 'Zonal' where not exists(select 1 from public.puestos where lower(nombre)='zonal');
insert into public.app_sql_versions(version,name) values(25,'personas_crud_busqueda');

-- 026_zonas_encargados.sql
-- AdminGes: Zonas (Codigo, Descripcion, Encargado Zonal).
-- Aplicar manualmente en Supabase SQL Editor DESPUES de 025.

DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.app_sql_versions WHERE version=25) THEN RAISE EXCEPTION 'SQL_025_REQUIRED'; END IF;
 IF EXISTS (SELECT 1 FROM public.app_sql_versions WHERE version=26) THEN RAISE EXCEPTION 'SQL_026_ALREADY_APPLIED'; END IF;
END $$;

-- Las asignaciones son de personas, incluso antes del autorregistro.
ALTER TABLE public.zona_zonales
 ADD COLUMN IF NOT EXISTS persona_id uuid REFERENCES public.personas(id) ON DELETE RESTRICT,
 ADD COLUMN IF NOT EXISTS ended_at timestamptz;
UPDATE public.zona_zonales zz SET persona_id=up.persona_id
FROM public.user_profiles up
WHERE zz.user_id=up.user_id AND zz.persona_id IS NULL;
ALTER TABLE public.zona_zonales ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.zona_zonales ADD CONSTRAINT zona_zonales_identidad_check
 CHECK (persona_id IS NOT NULL OR user_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS zona_zonales_persona_idx
 ON public.zona_zonales(persona_id, valid_from DESC);
CREATE UNIQUE INDEX IF NOT EXISTS zonas_codigo_normalizado_unique
 ON public.zonas ((upper(btrim(codigo))));
-- Impedir mutaciones directas que omitan encargado e historial.
REVOKE INSERT,UPDATE,DELETE ON public.zonas,public.zona_zonales FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.zonas,public.zona_zonales,public.access_authorizations TO authenticated;
CREATE POLICY zona_zonales_owner_select ON public.zona_zonales
 FOR SELECT TO authenticated USING ((SELECT public.is_owner()));

CREATE FUNCTION public.owner_save_zone(
 p_zona_id uuid, p_codigo text, p_descripcion text, p_encargado_persona_id uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE
 v_id uuid;
 v_previous jsonb;
 v_current_id uuid;
 v_current_persona uuid;
 v_new_user uuid;
BEGIN
 IF NOT public.is_owner() THEN RAISE EXCEPTION 'OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
 p_codigo := upper(btrim(coalesce(p_codigo,'')));
 p_descripcion := btrim(coalesce(p_descripcion,''));
 IF length(p_codigo)=0 OR length(p_codigo)>30 THEN RAISE EXCEPTION 'INVALID_ZONE_CODE'; END IF;
 IF length(p_descripcion)=0 OR length(p_descripcion)>500 THEN RAISE EXCEPTION 'INVALID_ZONE_DESCRIPTION'; END IF;
 IF p_encargado_persona_id IS NULL OR NOT EXISTS (
   SELECT 1 FROM public.personas p JOIN public.puestos pu ON pu.id=p.puesto_id
   WHERE p.id=p_encargado_persona_id AND p.is_active
    AND lower(btrim(pu.nombre))='zonal'
    AND (
      EXISTS (SELECT 1 FROM public.access_authorizations a
        WHERE a.persona_id=p.id AND a.role='zonal' AND a.is_active AND a.revoked_at IS NULL)
      OR EXISTS (SELECT 1 FROM public.user_profiles u
        WHERE u.persona_id=p.id AND u.role='zonal' AND u.is_active)
    )
 ) THEN RAISE EXCEPTION 'INVALID_ZONE_MANAGER'; END IF;

 IF p_zona_id IS NULL THEN
   INSERT INTO public.zonas(codigo,nombre,descripcion,is_active)
   VALUES(p_codigo,p_descripcion,p_descripcion,true) RETURNING id INTO v_id;
 ELSE
   SELECT to_jsonb(z) INTO v_previous FROM public.zonas z
   WHERE z.id=p_zona_id FOR UPDATE;
   IF v_previous IS NULL THEN RAISE EXCEPTION 'ZONE_NOT_FOUND'; END IF;
   UPDATE public.zonas
   SET codigo=p_codigo,nombre=p_descripcion,descripcion=p_descripcion,updated_at=now()
   WHERE id=p_zona_id RETURNING id INTO v_id;
 END IF;

 SELECT zz.id,coalesce(zz.persona_id,up.persona_id)
 INTO v_current_id,v_current_persona
 FROM public.zona_zonales zz
 LEFT JOIN public.user_profiles up ON up.user_id=zz.user_id
 WHERE zz.zona_id=v_id AND zz.valid_to IS NULL
 FOR UPDATE OF zz;

 SELECT up.user_id INTO v_new_user FROM public.user_profiles up
 WHERE up.persona_id=p_encargado_persona_id AND up.role='zonal' AND up.is_active LIMIT 1;

 IF v_current_id IS NULL OR v_current_persona IS DISTINCT FROM p_encargado_persona_id THEN
   -- El cierre durante el mismo dia conserva hora exacta en ended_at.
   UPDATE public.zona_zonales
   SET valid_to=greatest(valid_from,current_date),ended_at=clock_timestamp()
   WHERE zona_id=v_id AND valid_to IS NULL;
   INSERT INTO public.zona_zonales(zona_id,persona_id,user_id,valid_from)
   VALUES(v_id,p_encargado_persona_id,v_new_user,current_date);
 ELSIF v_new_user IS NOT NULL THEN
   UPDATE public.zona_zonales SET user_id=v_new_user,persona_id=p_encargado_persona_id
   WHERE id=v_current_id AND (user_id IS DISTINCT FROM v_new_user OR persona_id IS NULL);
 END IF;

 INSERT INTO public.admin_audit_log(actor_id,action,entity_type,entity_id,before_data,after_data)
 VALUES(auth.uid(),CASE WHEN p_zona_id IS NULL THEN 'create' ELSE 'update' END,
  'zona',v_id,v_previous,jsonb_build_object('codigo',p_codigo,
  'descripcion',p_descripcion,'encargado_persona_id',p_encargado_persona_id));
 RETURN v_id;
EXCEPTION WHEN unique_violation THEN
 RAISE EXCEPTION 'ZONE_CODE_DUPLICATE';
END;
$fn$;

CREATE FUNCTION public.owner_set_zone_active(p_zona_id uuid,p_active boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $fn$
DECLARE v_before jsonb;
BEGIN
 IF NOT public.is_owner() THEN RAISE EXCEPTION 'OWNER_REQUIRED' USING ERRCODE='42501'; END IF;
 IF p_active IS NULL THEN RAISE EXCEPTION 'INVALID_ZONE_STATUS'; END IF;
 SELECT to_jsonb(z) INTO v_before FROM public.zonas z WHERE z.id=p_zona_id FOR UPDATE;
 IF v_before IS NULL THEN RAISE EXCEPTION 'ZONE_NOT_FOUND'; END IF;
 IF NOT p_active AND EXISTS (
  SELECT 1 FROM public.tiendas t WHERE t.zona_id=p_zona_id AND t.is_active
 ) THEN RAISE EXCEPTION 'ZONE_HAS_ACTIVE_STORES'; END IF;
 IF p_active AND NOT EXISTS (
  SELECT 1 FROM public.zona_zonales zz WHERE zz.zona_id=p_zona_id AND zz.valid_to IS NULL
 ) THEN RAISE EXCEPTION 'ZONE_MANAGER_REQUIRED'; END IF;
 UPDATE public.zonas SET is_active=p_active,updated_at=now() WHERE id=p_zona_id;
 INSERT INTO public.admin_audit_log(actor_id,action,entity_type,entity_id,before_data,after_data)
 VALUES(auth.uid(),CASE WHEN p_active THEN 'reactivate' ELSE 'deactivate' END,
  'zona',p_zona_id,v_before,jsonb_build_object('is_active',p_active));
END;
$fn$;

REVOKE ALL ON FUNCTION public.owner_save_zone(uuid,text,text,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.owner_set_zone_active(uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.owner_save_zone(uuid,text,text,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.owner_set_zone_active(uuid,boolean) TO authenticated;

INSERT INTO public.app_sql_versions(version,name) VALUES(26,'zonas_encargados');

-- 027_personas_autorizaciones.sql
-- Apply manually after 026. Keeps Person and organizational authorization atomic.

create or replace function public.owner_save_person(p_persona_id uuid,p_puesto_id uuid,p_nombres text,p_apellidos text,p_documento text,p_telefono text,p_email text,p_puede_vender boolean,p_estado_laboral text,p_is_active boolean,p_role text default null) returns uuid language plpgsql security definer set search_path=public as $$ declare v_id uuid; v_puesto text; begin
 if not public.is_owner() then raise exception 'OWNER_REQUIRED'; end if;
 select lower(nombre) into v_puesto from public.puestos where id=p_puesto_id; if v_puesto is null then raise exception 'INVALID_POSITION'; end if;
 if p_role is not null and p_role not in ('zonal','supervisor') then raise exception 'INVALID_ROLE'; end if;
 if p_role is not null and p_role <> v_puesto then raise exception 'ROLE_POSITION_MISMATCH'; end if;
 insert into public.personas(id,puesto_id,nombres,apellidos,documento,telefono,email,puede_vender,estado_laboral,is_active) values(coalesce(p_persona_id,gen_random_uuid()),p_puesto_id,p_nombres,p_apellidos,nullif(p_documento,''),nullif(p_telefono,''),nullif(p_email,''),p_puede_vender,p_estado_laboral,p_is_active) on conflict(id) do update set puesto_id=excluded.puesto_id,nombres=excluded.nombres,apellidos=excluded.apellidos,documento=excluded.documento,telefono=excluded.telefono,email=excluded.email,puede_vender=excluded.puede_vender,estado_laboral=excluded.estado_laboral,is_active=excluded.is_active,updated_at=now() returning id into v_id;
 if p_role is null then update public.access_authorizations set is_active=false,revoked_at=now() where persona_id=v_id and is_active; else insert into public.access_authorizations(persona_id,role,is_active,authorized_by,authorized_at,revoked_at) values(v_id,p_role,p_is_active,auth.uid(),now(),case when p_is_active then null else now() end) on conflict(persona_id) do update set role=excluded.role,is_active=excluded.is_active,authorized_by=auth.uid(),authorized_at=now(),revoked_at=excluded.revoked_at; end if;
 return v_id; end $$;
revoke all on function public.owner_save_person(uuid,uuid,text,text,text,text,text,boolean,text,boolean,text) from public; grant execute on function public.owner_save_person(uuid,uuid,text,text,text,text,text,boolean,text,boolean,text) to authenticated;
insert into public.app_sql_versions(version,name) values(27,'personas_autorizaciones');

-- 028_reparar_rpc_zonas.sql
-- Repair only: apply when app_sql_versions says 26 but owner_save_zone is missing.

do $$ begin if not exists(select 1 from public.app_sql_versions where version=26) then raise exception 'SQL_026_REQUIRED'; end if; end $$;
create or replace function public.owner_save_zone(p_zona_id uuid,p_codigo text,p_descripcion text,p_encargado_persona_id uuid) returns uuid language plpgsql security definer set search_path='' as $$ declare v_id uuid; v_user uuid; begin
 if not public.is_owner() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
 p_codigo:=upper(btrim(coalesce(p_codigo,''))); p_descripcion:=btrim(coalesce(p_descripcion,''));
 if p_codigo='' or p_descripcion='' then raise exception 'INVALID_ZONE_DATA'; end if;
 if not exists(select 1 from public.personas p join public.puestos pu on pu.id=p.puesto_id where p.id=p_encargado_persona_id and p.is_active and lower(pu.nombre)='zonal' and (exists(select 1 from public.access_authorizations a where a.persona_id=p.id and a.role='zonal' and a.is_active and a.revoked_at is null) or exists(select 1 from public.user_profiles u where u.persona_id=p.id and u.role='zonal' and u.is_active))) then raise exception 'INVALID_ZONE_MANAGER'; end if;
 if p_zona_id is null then insert into public.zonas(codigo,nombre,descripcion,is_active) values(p_codigo,p_descripcion,p_descripcion,true) returning id into v_id; else update public.zonas set codigo=p_codigo,nombre=p_descripcion,descripcion=p_descripcion,updated_at=now() where id=p_zona_id returning id into v_id; if v_id is null then raise exception 'ZONE_NOT_FOUND'; end if; end if;
 update public.zona_zonales set valid_to=greatest(valid_from,current_date),ended_at=clock_timestamp() where zona_id=v_id and valid_to is null and persona_id is distinct from p_encargado_persona_id;
 select user_id into v_user from public.user_profiles where persona_id=p_encargado_persona_id and role='zonal' and is_active limit 1;
 if not exists(select 1 from public.zona_zonales where zona_id=v_id and persona_id=p_encargado_persona_id and valid_to is null) then insert into public.zona_zonales(zona_id,persona_id,user_id,valid_from) values(v_id,p_encargado_persona_id,v_user,current_date); end if;
 return v_id; exception when unique_violation then raise exception 'ZONE_CODE_DUPLICATE'; end $$;
create or replace function public.owner_set_zone_active(p_zona_id uuid,p_active boolean) returns void language plpgsql security definer set search_path='' as $$ begin if not public.is_owner() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if; update public.zonas set is_active=p_active,updated_at=now() where id=p_zona_id; if not found then raise exception 'ZONE_NOT_FOUND'; end if; end $$;
revoke all on function public.owner_save_zone(uuid,text,text,uuid),public.owner_set_zone_active(uuid,boolean) from public;
grant execute on function public.owner_save_zone(uuid,text,text,uuid),public.owner_set_zone_active(uuid,boolean) to authenticated;
insert into public.app_sql_versions(version,name) values(28,'reparar_rpc_zonas');
notify pgrst,'reload schema';

-- 029_reparar_zonas_completo.sql
-- Apply manually when 026/028 were partially applied. Additive repair only.

alter table public.zona_zonales add column if not exists persona_id uuid references public.personas(id) on delete restrict;
alter table public.zona_zonales alter column user_id drop not null;
update public.zona_zonales z set persona_id=p.persona_id from public.user_profiles p where z.persona_id is null and z.user_id=p.user_id;
create index if not exists zona_zonales_persona_idx on public.zona_zonales(persona_id,valid_from desc);
create or replace function public.owner_save_zone(p_zona_id uuid,p_codigo text,p_descripcion text,p_encargado_persona_id uuid) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$ declare v_id uuid; v_user uuid; begin
 if not public.is_owner() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
 p_codigo:=upper(btrim(coalesce(p_codigo,''))); p_descripcion:=btrim(coalesce(p_descripcion,''));
 if length(p_codigo)=0 or length(p_codigo)>30 or length(p_descripcion)=0 or length(p_descripcion)>500 then raise exception 'INVALID_ZONE_DATA'; end if;
 if not exists(select 1 from public.personas p join public.puestos pu on pu.id=p.puesto_id where p.id=p_encargado_persona_id and p.is_active and lower(btrim(pu.nombre))='zonal' and (exists(select 1 from public.access_authorizations a where a.persona_id=p.id and a.role='zonal' and a.is_active and a.revoked_at is null) or exists(select 1 from public.user_profiles u where u.persona_id=p.id and u.role='zonal' and u.is_active))) then raise exception 'INVALID_ZONE_MANAGER'; end if;
 if p_zona_id is null then insert into public.zonas(codigo,nombre,descripcion,is_active) values(p_codigo,p_descripcion,p_descripcion,true) returning id into v_id; else update public.zonas set codigo=p_codigo,nombre=p_descripcion,descripcion=p_descripcion,updated_at=now() where id=p_zona_id returning id into v_id; if v_id is null then raise exception 'ZONE_NOT_FOUND'; end if; end if;
 update public.zona_zonales set valid_to=current_date where zona_id=v_id and valid_to is null and persona_id is distinct from p_encargado_persona_id;
 select user_id into v_user from public.user_profiles where persona_id=p_encargado_persona_id and role='zonal' and is_active limit 1;
 if not exists(select 1 from public.zona_zonales where zona_id=v_id and persona_id=p_encargado_persona_id and valid_to is null) then insert into public.zona_zonales(zona_id,persona_id,user_id,valid_from) values(v_id,p_encargado_persona_id,v_user,current_date); end if;
 insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,after_data) values(auth.uid(),case when p_zona_id is null then 'create' else 'update' end,'zona',v_id,jsonb_build_object('codigo',p_codigo,'encargado_persona_id',p_encargado_persona_id));
 return v_id; exception when unique_violation then raise exception 'ZONE_CODE_DUPLICATE'; end $$;
revoke all on function public.owner_save_zone(uuid,text,text,uuid) from public;
grant execute on function public.owner_save_zone(uuid,text,text,uuid) to authenticated;
insert into public.app_sql_versions(version,name) values(29,'reparar_zonas_completo') on conflict (version) do nothing;
notify pgrst,'reload schema';

-- 030_tiendas_equipo_personas.sql
-- Ejecutar manualmente después de 029. No ejecutar desde la aplicación.
-- Modelo de equipo por persona_id; conserva las columnas user_id históricas.

do $$ begin
 if not exists(select 1 from public.app_sql_versions where version=29) then raise exception 'SQL_029_REQUIRED'; end if;
 if exists(select 1 from public.app_sql_versions where version=30) then raise exception 'SQL_030_ALREADY_APPLIED'; end if;
end $$;

alter table public.tienda_supervisores add column if not exists persona_id uuid references public.personas(id) on delete restrict;
alter table public.tienda_promotores add column if not exists ended_at timestamptz;
alter table public.tienda_supervisores alter column user_id drop not null;
update public.tienda_supervisores ts set persona_id=up.persona_id from public.user_profiles up where ts.persona_id is null and ts.user_id=up.user_id;
create index if not exists tienda_supervisores_persona_idx on public.tienda_supervisores(persona_id,valid_from desc);

create or replace function public.owner_save_store_team(
 p_tienda_id uuid,p_codigo text,p_nombre text,p_direccion text,p_email text,p_zona_id uuid,
 p_latitude numeric,p_longitude numeric,p_radio_metros numeric,p_categoria text,p_tipo text,
 p_is_active boolean,p_supervisor_persona_id uuid,p_promotores uuid[] default '{}'
) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare v_id uuid; v_persona uuid; begin
 if not public.is_owner() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
 if p_categoria not in ('Oro','Plata','Bronce') or p_tipo not in ('SES','KIOSKO') then raise exception 'INVALID_STORE_CLASSIFICATION'; end if;
 if p_latitude is not null and (p_latitude<-90 or p_latitude>90) then raise exception 'INVALID_LATITUDE'; end if;
 if p_longitude is not null and (p_longitude<-180 or p_longitude>180) then raise exception 'INVALID_LONGITUDE'; end if;
 if coalesce(p_radio_metros,50)<=0 or coalesce(p_radio_metros,50)>10000 then raise exception 'INVALID_GEOFENCE_RADIUS'; end if;
 if not exists(select 1 from public.zonas where id=p_zona_id and is_active) then raise exception 'INVALID_ZONE'; end if;
 if p_supervisor_persona_id is not null and not exists(select 1 from public.personas p join public.puestos pu on pu.id=p.puesto_id where p.id=p_supervisor_persona_id and p.is_active and lower(pu.nombre)='supervisor') then raise exception 'INVALID_SUPERVISOR'; end if;
 if exists(select 1 from unnest(coalesce(p_promotores,'{}'::uuid[])) x group by x having count(*)>1) then raise exception 'DUPLICATE_PROMOTER'; end if;
 if exists(select 1 from unnest(coalesce(p_promotores,'{}'::uuid[])) x join public.personas p on p.id=x join public.puestos pu on pu.id=p.puesto_id where not p.is_active or lower(pu.nombre)<>'promotor') then raise exception 'INVALID_PROMOTER'; end if;
 insert into public.tiendas(id,codigo,nombre,direccion,email,zona_id,latitude,longitude,radio_metros,categoria,tipo,is_active) values(coalesce(p_tienda_id,gen_random_uuid()),p_codigo,p_nombre,p_direccion,p_email,p_zona_id,p_latitude,p_longitude,coalesce(p_radio_metros,50),p_categoria,p_tipo,p_is_active) on conflict(id) do update set codigo=excluded.codigo,nombre=excluded.nombre,direccion=excluded.direccion,email=excluded.email,zona_id=excluded.zona_id,latitude=excluded.latitude,longitude=excluded.longitude,radio_metros=excluded.radio_metros,categoria=excluded.categoria,tipo=excluded.tipo,is_active=excluded.is_active,version=public.tiendas.version+1,updated_at=now() returning id into v_id;
 update public.tienda_supervisores set valid_to=current_date where tienda_id=v_id and valid_to is null and persona_id is distinct from p_supervisor_persona_id;
 if p_supervisor_persona_id is not null and not exists(select 1 from public.tienda_supervisores where tienda_id=v_id and persona_id=p_supervisor_persona_id and valid_to is null) then insert into public.tienda_supervisores(tienda_id,persona_id,valid_from) values(v_id,p_supervisor_persona_id,current_date); end if;
 update public.tienda_promotores set valid_to=current_date,ended_at=clock_timestamp() where tienda_id=v_id and valid_to is null and not(persona_id=any(coalesce(p_promotores,'{}'::uuid[])));
 foreach v_persona in array coalesce(p_promotores,'{}'::uuid[]) loop
  update public.tienda_promotores set valid_to=current_date,ended_at=clock_timestamp() where persona_id=v_persona and tienda_id<>v_id and valid_to is null;
  if not exists(select 1 from public.tienda_promotores where tienda_id=v_id and persona_id=v_persona and valid_to is null) then insert into public.tienda_promotores(tienda_id,persona_id,valid_from,motivo,changed_by) values(v_id,v_persona,current_date,'Asignación desde Tiendas',auth.uid()); end if;
 end loop;
 insert into public.admin_audit_log(actor_id,action,entity_type,entity_id,after_data) values(auth.uid(),case when p_tienda_id is null then 'create' else 'update' end,'tienda',v_id,jsonb_build_object('supervisor_persona_id',p_supervisor_persona_id,'promotores',p_promotores));
 return v_id; end $$;
revoke all on function public.owner_save_store_team(uuid,text,text,text,text,uuid,numeric,numeric,numeric,text,text,boolean,uuid,uuid[]) from public;
grant execute on function public.owner_save_store_team(uuid,text,text,text,text,uuid,numeric,numeric,numeric,text,text,boolean,uuid,uuid[]) to authenticated;
insert into public.app_sql_versions(version,name) values(30,'tiendas_equipo_personas');
notify pgrst,'reload schema';

-- 031_snapshot_asignaciones_owner.sql
-- Ejecutar manualmente en Supabase SQL Editor despues de SQL 030.
-- Fuente unica de lectura para las asignaciones administrativas activas.


do $$
begin
  if not exists (select 1 from public.app_sql_versions where version = 30) then
    raise exception 'SQL_030_REQUIRED';
  end if;
  if exists (select 1 from public.app_sql_versions where version = 31) then
    raise exception 'SQL_031_ALREADY_APPLIED';
  end if;
end $$;

-- Los historicos previos a persona_id se conservan y se enlazan cuando existe perfil.
update public.tienda_supervisores ts
set persona_id = up.persona_id
from public.user_profiles up
where ts.persona_id is null
  and ts.user_id = up.user_id;

update public.zona_zonales zz
set persona_id = up.persona_id
from public.user_profiles up
where zz.persona_id is null
  and zz.user_id = up.user_id;

create index if not exists zona_zonales_active_zone_idx
  on public.zona_zonales(zona_id, persona_id)
  where valid_to is null;
create index if not exists tienda_supervisores_active_store_idx
  on public.tienda_supervisores(tienda_id, persona_id)
  where valid_to is null;
create index if not exists tienda_promotores_active_store_person_idx
  on public.tienda_promotores(tienda_id, persona_id)
  where valid_to is null;

-- SECURITY DEFINER se limita a Owner y no recibe identificadores del cliente.
-- Asi el servidor obtiene una fotografia coherente sin abrir estas tablas por RLS.
create or replace function public.owner_active_assignments_snapshot()
returns table(kind text, entity_id uuid, persona_id uuid)
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
  if not public.is_owner() then
    raise exception 'OWNER_REQUIRED' using errcode = '42501';
  end if;

  return query
    select 'zone_manager'::text, zz.zona_id, zz.persona_id
    from public.zona_zonales zz
    where zz.valid_to is null and zz.persona_id is not null
    union all
    select 'store_supervisor'::text, ts.tienda_id, ts.persona_id
    from public.tienda_supervisores ts
    where ts.valid_to is null and ts.persona_id is not null
    union all
    select 'store_promoter'::text, tp.tienda_id, tp.persona_id
    from public.tienda_promotores tp
    where tp.valid_to is null and tp.persona_id is not null;
end;
$fn$;

revoke all on function public.owner_active_assignments_snapshot() from public, anon, authenticated;
grant execute on function public.owner_active_assignments_snapshot() to authenticated;

insert into public.app_sql_versions(version, name)
values (31, 'snapshot_asignaciones_owner');
notify pgrst, 'reload schema';

-- 032_registro_autorizado.sql
-- Aplicar manualmente después de SQL 031. Nunca expone solicitudes a anon/authenticated.

do $$ begin
  if not exists (select 1 from public.app_sql_versions where version=31) then raise exception 'SQL_031_REQUIRED'; end if;
  if exists (select 1 from public.app_sql_versions where version=32) then raise exception 'SQL_032_ALREADY_APPLIED'; end if;
end $$;

create table public.registration_requests (
  id uuid primary key default gen_random_uuid(), persona_id uuid not null references public.personas(id) on delete restrict,
  email text not null, password_ciphertext text not null, status text not null default 'pending' check(status in ('pending','processing','approved','rejected','expired','failed')),
  created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '24 hours',
  decided_at timestamptz, decided_by uuid references auth.users(id), auth_user_id uuid references auth.users(id),
  source_hash text not null, failure_code text, processing_at timestamptz
);
create unique index registration_requests_one_open_person on public.registration_requests(persona_id) where status in ('pending','processing');
create index registration_requests_owner_queue_idx on public.registration_requests(status,created_at desc);
alter table public.registration_requests enable row level security;
revoke all on public.registration_requests from public, anon, authenticated;

create table public.registration_request_attempts (id uuid primary key default gen_random_uuid(), identity_hash text not null, source_hash text not null, created_at timestamptz not null default now());
create index registration_request_attempts_rate_idx on public.registration_request_attempts(identity_hash,source_hash,created_at desc);
alter table public.registration_request_attempts enable row level security;
revoke all on public.registration_request_attempts from public, anon, authenticated;

create or replace function public.owner_list_registration_requests()
returns table(id uuid,persona_id uuid,nombres text,apellidos text,documento text,email text,puesto text,role text,status text,created_at timestamptz,expires_at timestamptz)
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.is_owner() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
 return query select r.id,p.id,p.nombres,p.apellidos,p.documento,r.email,pu.nombre,a.role,r.status,r.created_at,r.expires_at
 from public.registration_requests r join public.personas p on p.id=r.persona_id join public.puestos pu on pu.id=p.puesto_id join public.access_authorizations a on a.persona_id=p.id
 order by r.created_at desc;
end $$;
create or replace function public.current_employee_authorization()
returns table(role text, persona_active boolean, authorization_active boolean)
language sql security definer set search_path=public,pg_temp as $$
 select up.role,p.is_active,case when up.role='owner' then true else coalesce(a.is_active and a.revoked_at is null,false) end
 from public.user_profiles up join public.personas p on p.id=up.persona_id
 left join public.access_authorizations a on a.persona_id=p.id and a.role=up.role
 where up.user_id=auth.uid() and up.is_active
$$;
create or replace function public.owner_begin_registration_approval(p_request_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.is_owner() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
 update public.registration_requests set status='expired',password_ciphertext='',decided_at=now(),decided_by=auth.uid() where id=p_request_id and status='pending' and expires_at<=now();
 update public.registration_requests set status='processing',processing_at=now(),decided_by=auth.uid() where id=p_request_id and status in ('pending','failed') and expires_at>now();
 if not found then raise exception 'REQUEST_NOT_APPROVABLE'; end if;
end $$;
create or replace function public.owner_reject_registration_request(p_request_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not public.is_owner() then raise exception 'OWNER_REQUIRED' using errcode='42501'; end if;
 update public.registration_requests set status='rejected',password_ciphertext='',decided_at=now(),decided_by=auth.uid() where id=p_request_id and status='pending';
 if not found then raise exception 'REQUEST_NOT_REJECTABLE'; end if;
end $$;
revoke all on function public.owner_list_registration_requests(),public.owner_begin_registration_approval(uuid),public.owner_reject_registration_request(uuid),public.current_employee_authorization() from public,anon,authenticated;
grant execute on function public.owner_list_registration_requests(),public.owner_begin_registration_approval(uuid),public.owner_reject_registration_request(uuid),public.current_employee_authorization() to authenticated;
insert into public.app_sql_versions(version,name) values(32,'registro_autorizado');
notify pgrst,'reload schema';

-- 033_contexto_usuario_y_equipo.sql
-- Ejecutar manualmente después de SQL 032.

do $$ begin
 if not exists(select 1 from public.app_sql_versions where version=32) then raise exception 'SQL_032_REQUIRED'; end if;
 if exists(select 1 from public.app_sql_versions where version=33) then raise exception 'SQL_033_ALREADY_APPLIED'; end if;
end $$;

create or replace function public.current_employee_context()
returns table(role text,nombres text,apellidos text,puesto text,tiendas jsonb)
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 return query select up.role,p.nombres,p.apellidos,pu.nombre,
 coalesce(jsonb_agg(jsonb_build_object('id',t.id,'nombre',t.nombre) order by t.nombre) filter(where t.id is not null),'[]'::jsonb)
 from public.current_employee_authorization() authz join public.user_profiles up on up.user_id=auth.uid() and up.role=authz.role join public.personas p on p.id=up.persona_id join public.puestos pu on pu.id=p.puesto_id
 left join public.tienda_supervisores ts on ts.valid_to is null and (ts.persona_id=p.id or ts.user_id=auth.uid())
 left join public.tiendas t on t.id=ts.tienda_id and t.is_active
 where authz.persona_active and authz.authorization_active
 group by up.role,p.nombres,p.apellidos,pu.nombre;
end $$;

create or replace function public.current_personal_team_snapshot()
returns table(persona_id uuid,nombres text,apellidos text,puesto text,tienda_id uuid,tienda_nombre text,is_active boolean,puede_vender boolean,estado_laboral text)
language plpgsql security definer set search_path=public,pg_temp as $$
declare current_role text; current_persona uuid;
begin
 select authz.role,up.persona_id into current_role,current_persona from public.current_employee_authorization() authz join public.user_profiles up on up.user_id=auth.uid() and up.role=authz.role where authz.persona_active and authz.authorization_active;
 if current_role is null then raise exception 'PERSONAL_ACCESS_REQUIRED' using errcode='42501'; end if;
 if current_role='owner' then
  return query with assignments as (select ts.persona_id,ts.tienda_id from public.tienda_supervisores ts where ts.valid_to is null and ts.persona_id is not null union select tp.persona_id,tp.tienda_id from public.tienda_promotores tp where tp.valid_to is null)
  select p.id,p.nombres,p.apellidos,pu.nombre,t.id,t.nombre,p.is_active,p.puede_vender,p.estado_laboral from public.personas p join public.puestos pu on pu.id=p.puesto_id left join assignments a on a.persona_id=p.id left join public.tiendas t on t.id=a.tienda_id order by p.apellidos,p.nombres,t.nombre;
  return;
 end if;
 if current_role<>'supervisor' then raise exception 'PERSONAL_ACCESS_REQUIRED' using errcode='42501'; end if;
 return query with assigned_stores as (select ts.tienda_id from public.tienda_supervisores ts where ts.valid_to is null and (ts.persona_id=current_persona or ts.user_id=auth.uid())), team as (select ts.persona_id,ts.tienda_id from public.tienda_supervisores ts join assigned_stores own on own.tienda_id=ts.tienda_id where ts.valid_to is null and ts.persona_id is not null union select tp.persona_id,tp.tienda_id from public.tienda_promotores tp join assigned_stores own on own.tienda_id=tp.tienda_id where tp.valid_to is null)
 select p.id,p.nombres,p.apellidos,pu.nombre,t.id,t.nombre,p.is_active,p.puede_vender,p.estado_laboral from team a join public.personas p on p.id=a.persona_id join public.puestos pu on pu.id=p.puesto_id join public.tiendas t on t.id=a.tienda_id order by p.apellidos,p.nombres,t.nombre;
end $$;

revoke all on function public.current_employee_context() from public,anon,authenticated;
revoke all on function public.current_personal_team_snapshot() from public,anon,authenticated;
grant execute on function public.current_employee_context() to authenticated;
grant execute on function public.current_personal_team_snapshot() to authenticated;
insert into public.app_sql_versions(version,name) values(33,'contexto_usuario_y_equipo');
notify pgrst,'reload schema';

-- 034_horarios_semanales.sql
-- Ejecutar manualmente después de SQL 033.

do $$ begin
 if not exists(select 1 from public.app_sql_versions where version=33) then raise exception 'SQL_033_REQUIRED'; end if;
 if exists(select 1 from public.app_sql_versions where version=34) then raise exception 'SQL_034_ALREADY_APPLIED'; end if;
end $$;

create table public.horarios_semanales (
 id uuid primary key default gen_random_uuid(),
 tienda_id uuid not null references public.tiendas(id) on delete restrict,
 semana_inicio date not null check (extract(isodow from semana_inicio)=1),
 tiene_capa boolean not null default false,
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(tienda_id,semana_inicio)
);
create table public.horarios_semanales_detalles (
 id uuid primary key default gen_random_uuid(),
 horario_id uuid not null references public.horarios_semanales(id) on delete cascade,
 persona_id uuid not null references public.personas(id) on delete restrict,
 fecha date not null,
 tipo text not null check(tipo in ('A','C','AC','D','P','VAC','LIC')),
 hora_ingreso time, hora_salida time, tiene_descanso boolean not null default false,
 horas_programadas numeric(4,2) not null check(horas_programadas>=0 and horas_programadas<=12),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(horario_id,persona_id,fecha),
 check((tipo in ('A','C','AC','P') and hora_ingreso is not null and hora_salida is not null) or (tipo in ('D','VAC','LIC') and hora_ingreso is null and hora_salida is null))
);
create index horarios_semanales_tienda_semana_idx on public.horarios_semanales(tienda_id,semana_inicio desc);
create index horarios_semanales_detalles_persona_idx on public.horarios_semanales_detalles(persona_id,fecha);
alter table public.horarios_semanales enable row level security;
alter table public.horarios_semanales_detalles enable row level security;
revoke all on public.horarios_semanales,public.horarios_semanales_detalles from anon,authenticated;
insert into public.app_sql_versions(version,name) values(34,'horarios_semanales');
notify pgrst,'reload schema';

-- 040_ventas_cuota_diaria_equipo.sql
-- Conserva la cuota registrada y valida el equipo con el alcance de la sesión.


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

-- 041_reparto_cuota_ventas_por_horas.sql
-- Guarda el peso del reparto con la jornada. NULL representa reparto equitativo.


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

-- 042_alinear_habilitacion_ventas.sql
-- Valida la venta con el mismo equipo autorizado que usa la apertura.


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

-- 043_tarifas_catalogo_sc_plus.sql
-- Tarifas SC+ en soles, por cobertura, vigencia y escala (0 a 7).


alter table public.sc_plus_planes
  add column if not exists precio_tarifa numeric(12,2)
    check (precio_tarifa > 0);

with tarifas(cobertura, vigencia_anios, precios) as (
  values
    ('ROBO', 1, array[99, 179, 299, 309, 379, 399, 439, 499]),
    ('PANTALLA', 1, array[159, 279, 439, 449, 559, 579, 669, 709]),
    ('DANOS', 1, array[169, 279, 449, 469, 599, 609, 719, 749]),
    ('TR', 1, array[239, 429, 749, 759, 889, 899, 1059, 1059]),
    ('ROBO', 2, array[159, 279, 479, 499, 599, 639, 709, 799]),
    ('PANTALLA', 2, array[259, 439, 709, 719, 899, 919, 1079, 1129]),
    ('DANOS', 2, array[269, 439, 719, 739, 949, 969, 1149, 1199]),
    ('TR', 2, array[429, 689, 1199, 1219, 1439, 1589, 1699, 1799])
)
update public.sc_plus_planes as plan
set precio_tarifa = tarifas.precios[plan.escala + 1]
from tarifas
where plan.cobertura = tarifas.cobertura
  and plan.vigencia_anios = tarifas.vigencia_anios;

do $$
begin
  if (select count(*) from public.sc_plus_planes where precio_tarifa is not null) <> 64 then
    raise exception 'SC_PLUS_TARIFAS_INCOMPLETAS';
  end if;
end;
$$;

alter table public.sc_plus_planes
  alter column precio_tarifa set not null;

insert into public.app_sql_versions(version, name)
values (43, 'tarifas_catalogo_sc_plus')
on conflict (version) do nothing;

notify pgrst, 'reload schema';

-- 044_guardar_liquidacion_jornada.sql
create table public.jornada_liquidaciones (
  jornada_id uuid primary key references public.jornadas_venta(id) on delete restrict,
  revision integer not null default 1 check (revision > 0),
  promotor text not null check (char_length(promotor) between 1 and 85),
  sustento text not null check (char_length(sustento) <= 1000),
  montos jsonb not null check (jsonb_typeof(montos) = 'object'),
  pdf_base64 text not null check (octet_length(pdf_base64) between 1 and 2097152),
  actualizado_por uuid not null,
  actualizado_en timestamptz not null default now()
);

alter table public.jornada_liquidaciones enable row level security;

revoke all on table public.jornada_liquidaciones from public, anon, authenticated, service_role;
grant select, insert, update on table public.jornada_liquidaciones to service_role;

insert into public.app_sql_versions(version, name)
values (44, 'guardar_liquidacion_jornada')
on conflict (version) do nothing;

notify pgrst, 'reload schema';

-- 045_cuota_mensual_equipo_autorizado.sql
-- Valida los vendedores con el alcance de la sesión, igual que la apertura de jornada.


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

  if p_fecha_inicio is null or p_semanas not in (4, 5) then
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

    if not exists (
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

insert into public.app_sql_versions(version, name) values (45, 'cuota_mensual_equipo_autorizado');
notify pgrst, 'reload schema';

-- 046_visibilidad_historial_ventas.sql
create or replace function public.sales_history_seller_name(p_seller_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $function$
  select trim(concat_ws(' ', p.nombres, p.apellidos))
  from public.personas p
  where p.id = p_seller_id
    and exists (
      select 1 from public.user_profiles u
      where u.user_id = auth.uid() and u.is_active
        and u.role in ('owner', 'zonal', 'supervisor')
    )
    and exists (
      select 1 from public.ventas v where v.promotor_id = p.id
    );
$function$;

revoke execute on function public.sales_history_seller_name(uuid) from public, anon;
grant execute on function public.sales_history_seller_name(uuid) to authenticated;

create or replace view public.ventas_historial_resumen
with (security_invoker = true)
as
select
  v.id,
  v.jornada_id,
  v.fecha,
  v.estado,
  v.total,
  v.observacion,
  v.anulada_at,
  v.anulada_motivo,
  v.promotor_id,
  coalesce(seller.nombre, '') as promotor_nombre,
  coalesce(d.unidades, 0)::bigint as unidades,
  coalesce(d.lineas, 0)::bigint as lineas,
  coalesce(d.categorias, array[]::text[]) as categorias,
  coalesce(d.tipos, array[]::text[]) as tipos,
  coalesce(pay.metodos_pago, array[]::text[]) as metodos_pago,
  lower(
    concat_ws(
      ' ',
      v.id::text,
      coalesce(seller.nombre, ''),
      coalesce(d.busqueda, '')
    )
  ) as busqueda
from public.ventas v
left join lateral (
  select public.sales_history_seller_name(v.promotor_id) as nombre
) seller on true
left join lateral (
  select
    sum(vd.cantidad)::bigint as unidades,
    count(*)::bigint as lineas,
    array_agg(distinct coalesce(p.categoria_principal, p.categoria))
      filter (
        where coalesce(p.categoria_principal, p.categoria) is not null
      ) as categorias,
    array_agg(distinct p.categoria_venta)
      filter (where p.categoria_venta is not null) as tipos,
    string_agg(
      distinct concat_ws(
        ' ',
        vd.sku,
        vd.descripcion,
        vd.serial,
        p.nombre,
        p.categoria_principal,
        p.categoria_venta,
        p.familia,
        p.variante
      ),
      ' '
    ) as busqueda
  from public.venta_detalles vd
  join public.productos p on p.id = vd.producto_id
  where vd.venta_id = v.id
) d on true
left join lateral (
  select
    array_agg(distinct vp.metodo)
      filter (where vp.metodo is not null) as metodos_pago
  from public.venta_pagos vp
  where vp.venta_id = v.id
) pay on true;

create or replace view public.ventas_historial_promotores
with (security_invoker = true)
as
select sellers.promotor_id, public.sales_history_seller_name(sellers.promotor_id) as promotor_nombre
from (select distinct promotor_id from public.ventas) sellers;

revoke all on public.ventas_historial_promotores from public, anon;
grant select on public.ventas_historial_promotores to authenticated;

insert into public.app_sql_versions(version, name) values (46, 'visibilidad_historial_ventas');
notify pgrst, 'reload schema';

-- 047_cuotas_editables_y_jornadas_independientes.sql
-- Quotas remain editable and pending closures are kept as separate journeys.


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

-- Acceso explícito para proyectos sin permisos automáticos de Data API.
grant select on public.user_profiles, public.tiendas, public.tienda_supervisores,
  public.tienda_promotores to authenticated;
grant select, insert, update on public.personas, public.user_profiles,
  public.registration_requests, public.registration_request_attempts to service_role;
grant select on public.puestos, public.zonas, public.tiendas, public.tienda_supervisores,
  public.tienda_promotores, public.access_authorizations to service_role;
grant select, insert, update, delete on public.horarios_semanales,
  public.horarios_semanales_detalles to service_role;
notify pgrst, 'reload schema';
commit;
