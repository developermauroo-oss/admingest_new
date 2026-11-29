-- Tarifas SC+ en soles, por cobertura, vigencia y escala (0 a 7).
begin;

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
commit;
