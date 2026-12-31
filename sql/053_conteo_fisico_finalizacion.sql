-- 053: finalización administrativa independiente del cierre físico.
begin;
create table public.inventory_physical_count_finalizations (
  count_id uuid primary key references public.inventory_physical_counts(id) on delete restrict,
  responsible_name text not null check (char_length(responsible_name) between 1 and 160 and responsible_name ~ '[^[:space:]]'),
  supervisor_name text not null check (char_length(supervisor_name) between 1 and 160 and supervisor_name ~ '[^[:space:]]'),
  observations text not null check (char_length(observations) between 1 and 8000 and observations ~ '[^[:space:]]'),
  finalized_at timestamptz not null default clock_timestamp(),
  finalized_by uuid not null default auth.uid()
);
alter table public.inventory_physical_count_finalizations enable row level security;
revoke all on public.inventory_physical_count_finalizations from public,anon,authenticated;
grant select on public.inventory_physical_count_finalizations to authenticated;
grant insert(count_id,responsible_name,supervisor_name,observations) on public.inventory_physical_count_finalizations to authenticated;
create policy physical_finalization_read on public.inventory_physical_count_finalizations for select to authenticated
using (exists(select 1 from public.inventory_physical_counts c where c.id=count_id and c.created_by=(select auth.uid())));
create policy physical_finalization_insert on public.inventory_physical_count_finalizations for insert to authenticated
with check (finalized_by=(select auth.uid()) and exists(select 1 from public.inventory_physical_counts c where c.id=count_id and c.created_by=(select auth.uid()) and c.status='closed' and c.closed_at is not null));
insert into public.app_sql_versions(version,name) values(53,'conteo_fisico_finalizacion');
commit;
