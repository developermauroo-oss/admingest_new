-- 051: ubicación de referencia automática; no modifica inventario.
begin;
create function public.scan_inventory_physical_count_auto(p_id uuid,p_code text,p_mode text,p_request uuid)
returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  c public.inventory_physical_counts%rowtype;
  v_index integer;
  v_scan jsonb;
  v_location text;
  v_locations integer;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into c from public.inventory_physical_counts
    where id=p_id and created_by=auth.uid() and status='open' for update;
  if not found then raise exception 'COUNT_NOT_OPEN'; end if;
  if exists(select 1 from jsonb_array_elements(c.scans) e where e->>'id'=p_request::text) then return; end if;
  -- Reutilizar validaciones existentes; la ubicación provisional no sale de esta transacción.
  perform public.scan_inventory_physical_count(p_id,'stock',p_code,p_mode,p_request);
  select * into c from public.inventory_physical_counts where id=p_id;
  v_index:=jsonb_array_length(c.scans)-1;
  v_scan:=c.scans->v_index;
  select count(distinct e->>'location'),min(e->>'location')
    into v_locations,v_location from jsonb_array_elements(c.baseline) e
    where e->>'kind'=v_scan->>'kind' and e->>'code'=v_scan->>'code'
      and (e->>'expected')::bigint>0;
  -- Nunca inventar una ubicación si no es única en el inventario de referencia.
  if v_locations<>1 then v_location:='sin_ubicacion'; end if;
  update public.inventory_physical_counts
    set scans=jsonb_set(scans,array[v_index::text,'location'],to_jsonb(v_location))
    where id=p_id;
end;
$$;
revoke execute on function public.scan_inventory_physical_count_auto(uuid,text,text,uuid) from public,anon;
grant execute on function public.scan_inventory_physical_count_auto(uuid,text,text,uuid) to authenticated;
insert into public.app_sql_versions(version,name) values(51,'conteo_fisico_ubicacion_automatica');
commit;
