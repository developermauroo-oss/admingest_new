-- Feriados de cierre independientes del descanso individual.
begin;
alter table public.horarios_semanales add column if not exists feriados date[] not null default '{}';
alter table public.horarios_semanales_detalles drop constraint if exists horarios_semanales_detalles_tipo_check;
alter table public.horarios_semanales_detalles add constraint horarios_semanales_detalles_tipo_check check (tipo in ('A','C','AC','D','P','VAC','LIC','F'));
alter table public.horarios_semanales_detalles drop constraint if exists horarios_semanales_detalles_check;
alter table public.horarios_semanales_detalles add constraint horarios_semanales_detalles_check check ((tipo in ('A','C','AC','P') and hora_ingreso is not null and hora_salida is not null) or (tipo in ('D','VAC','LIC','F') and hora_ingreso is null and hora_salida is null));
notify pgrst, 'reload schema';
commit;
