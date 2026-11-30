import { readFileSync, readdirSync, writeFileSync } from "node:fs";

const directory = new URL("../sql/", import.meta.url);
const versions = Array.from({ length: 44 }, (_, index) => index + 1)
  .filter((version) => ![20, 21, 35, 36, 37, 38, 39].includes(version));
const files = readdirSync(directory);
let dailyQuotaTrigger;
const sections = versions.map((version) => {
  const prefix = String(version).padStart(3, "0") + "_";
  const matches = files.filter((file) => file.startsWith(prefix) && file.endsWith(".sql"));
  if (matches.length !== 1) throw new Error(`Se esperaba un archivo SQL para la versión ${version}`);
  const [file] = matches;
  let sql = readFileSync(new URL(file, directory), "utf8").replace(/\r\n/g, "\n");
  if (version === 1) {
    // Solo la creación inicial. El reset original se conserva en el historial.
    const schema = sql.indexOf("create table public.app_sql_versions");
    if (schema < 0) throw new Error("No se encontró el inicio del esquema base");
    sql = sql.slice(schema);
  }
  if (version === 11) {
    // El trigger depende del tipo de cuota_laminas que cambia en la versión 013.
    const trigger = /create trigger jornadas_venta_sync_daily_quota[\s\S]*?execute function public\.sync_store_daily_quota_from_journey\(\);/;
    dailyQuotaTrigger = sql.match(trigger)?.[0];
    if (!dailyQuotaTrigger) throw new Error("No se encontró el trigger de cuota diaria");
    sql = sql.replace(trigger, "");
  }
  if (version === 13) sql += "\n" + dailyQuotaTrigger;
  return `-- ${file}\n${sql.replace(/^(begin|commit);[ \t]*$/gim, "").trim()}`;
});

const sql = `-- AdminGes V1 para un proyecto Supabase nuevo.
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

${sections.join("\n\n")}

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
`;

const output = new URL("ADMINGES_V1_SCHEMA.sql", directory);
if (process.argv.includes("--check")) {
  if (readFileSync(output, "utf8").replace(/\r\n/g, "\n") !== sql) {
    throw new Error("El SQL V1 no coincide con las migraciones de origen");
  }
} else {
  writeFileSync(output, sql, "utf8");
}
