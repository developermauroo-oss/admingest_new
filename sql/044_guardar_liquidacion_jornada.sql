begin;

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
commit;
