begin;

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
commit;
