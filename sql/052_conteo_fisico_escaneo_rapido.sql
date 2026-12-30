-- 052: sincronización de escaneos por lotes, manteniendo validaciones e idempotencia.
begin;
create function public.sync_inventory_physical_scans(p_id uuid,p_items jsonb)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  item jsonb; request_id uuid; saved jsonb; results jsonb:='[]'::jsonb;
  err text;
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'INVALID_SCAN'; end if;
  if jsonb_array_length(p_items) not between 1 and 50 then raise exception 'INVALID_SCAN'; end if;
  perform 1 from public.inventory_physical_counts
    where id=p_id and created_by=auth.uid() and status='open' for update;
  if not found then raise exception 'COUNT_NOT_OPEN'; end if;
  for item in select value from jsonb_array_elements(p_items) loop
    request_id:=(item->>'id')::uuid;
    if request_id is null then raise exception 'INVALID_SCAN'; end if;
    begin
      perform public.scan_inventory_physical_count_auto(p_id,item->>'code',item->>'mode',request_id);
      select e into saved from public.inventory_physical_counts c
        cross join lateral jsonb_array_elements(c.scans) e
        where c.id=p_id and e->>'id'=request_id::text limit 1;
      if saved is null then raise exception 'MISSING_SCAN_RESULT'; end if;
      results:=results||jsonb_build_array(jsonb_build_object('id',request_id,'scan',saved));
    exception when raise_exception then
      get stacked diagnostics err=message_text;
      if err not in ('DUPLICATE_IMEI','SERIAL_REQUIRED','USE_IMEI','USE_SKU','CHOOSE_CODE_TYPE','INTANGIBLE','INVALID_SCAN') then raise; end if;
      results:=results||jsonb_build_array(jsonb_build_object('id',request_id,'error',err));
    end;
  end loop;
  return results;
end;
$$;
revoke execute on function public.sync_inventory_physical_scans(uuid,jsonb) from public,anon;
grant execute on function public.sync_inventory_physical_scans(uuid,jsonb) to authenticated;
insert into public.app_sql_versions(version,name) values(52,'conteo_fisico_escaneo_rapido');
commit;
