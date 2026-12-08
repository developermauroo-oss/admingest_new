import Link from "next/link";
import { MonthlyOverallTracking } from "@/features/cuotas/components/monthly-overall-tracking";
import { MonthlySellerTracking } from "@/features/cuotas/components/monthly-seller-tracking";
import type {
  MonthlyCycleSummary,
  MonthlyTrackingData,
} from "@/features/cuotas/domain/monthly-types";

const DAY_MS = 86_400_000;

const fieldClass =
  "h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100";
const ghostBtn =
  "inline-flex h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50";
const primaryBtn =
  "h-10 shrink-0 whitespace-nowrap rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white transition hover:bg-slate-800";

function dateLabel(value: string) {
  const parts = value.split("-");
  return parts.length === 3
    ? parts[2] + "/" + parts[1] + "/" + parts[0]
    : value;
}

function cycleLabel(cycle: MonthlyCycleSummary) {
  return (
    dateLabel(cycle.startDate) +
    " - " +
    dateLabel(cycle.endDate) +
    " · " +
    cycle.commercialDays +
    " días"
  );
}

function toUtc(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return Date.UTC(year, (month || 1) - 1, day || 1);
}

function addDays(value: string, amount: number) {
  return new Date(toUtc(value) + amount * DAY_MS).toISOString().slice(0, 10);
}

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/** Días del ciclo por mes y el mes con más días (en empate gana el más reciente). */
function cycleMonths(start: string, end: string) {
  const first = toUtc(start);
  const last = toUtc(end);
  const months = new Map<
    number,
    { name: string; short: string; year: number; days: number }
  >();

  if (!Number.isFinite(first) || !Number.isFinite(last)) return null;

  const long = new Intl.DateTimeFormat("es-PE", {
    month: "long",
    timeZone: "UTC",
  });
  const short = new Intl.DateTimeFormat("es-PE", {
    month: "short",
    timeZone: "UTC",
  });

  for (let t = first, guard = 0; t <= last && guard < 400; t += DAY_MS, guard++) {
    const date = new Date(t);
    const key = date.getUTCFullYear() * 100 + date.getUTCMonth();
    const current = months.get(key);
    if (current) current.days += 1;
    else
      months.set(key, {
        name: capitalize(long.format(date)),
        short: capitalize(short.format(date).replace(".", "")),
        year: date.getUTCFullYear(),
        days: 1,
      });
  }

  const list = [...months.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, value]) => value);
  if (list.length === 0) return null;

  const main = list.reduce((best, item) => (item.days >= best.days ? item : best));
  return { list, main };
}

export function MonthlyTrackingView({
  data,
  weeks = [],
}: {
  data: MonthlyTrackingData;
  /** Semanas del ciclo a mostrar. Un arreglo vacío representa el ciclo completo. */
  weeks?: number[];
}) {
  if (!data.schemaReady) {
    return (
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
        {data.schemaMessage}
      </section>
    );
  }

  const cycle = data.selectedCycle;

  const weekRanges = cycle
    ? Array.from({ length: Math.max(1, Math.round(cycle.weeks)) }, (_, i) => {
      const to = addDays(cycle.startDate, i * 7 + 6);
      return {
        number: i + 1,
        from: addDays(cycle.startDate, i * 7),
        to: to > cycle.endDate ? cycle.endDate : to,
      };
    })
    : [];
  const activeWeeks = weeks.filter(
    (week, index, all) =>
      week >= 1 && week <= weekRanges.length && all.indexOf(week) === index,
  );
  const activeRanges = activeWeeks.map((week) => weekRanges[week - 1]);

  function trackingHref(selected: number[]) {
    const query = new URLSearchParams({ ciclo: cycle?.id ?? "" });
    if (selected.length > 0) query.set("semana", selected.join(","));
    return "?" + query.toString();
  }

  function toggleWeek(week: number) {
    return activeWeeks.includes(week)
      ? activeWeeks.filter((item) => item !== week)
      : [...activeWeeks, week].sort((a, b) => a - b);
  }

  const info = (() => {
    if (!cycle) return null;
    const total = Math.max(
      1,
      Math.round((toUtc(cycle.endDate) - toUtc(cycle.startDate)) / DAY_MS) + 1,
    );
    const elapsed = Math.round(
      (toUtc(data.today) - toUtc(cycle.startDate)) / DAY_MS,
    );
    const upcoming = data.today < cycle.startDate;
    const finished = data.today > cycle.endDate;
    const day = upcoming ? 0 : finished ? total : Math.min(total, elapsed + 1);

    return {
      total,
      day,
      remaining: Math.max(0, total - day),
      percent: Math.round((day / total) * 100),
      status: upcoming
        ? { text: "Próximo", className: "bg-sky-50 text-sky-700", bar: "bg-sky-500" }
        : finished
          ? { text: "Finalizado", className: "bg-slate-100 text-slate-600", bar: "bg-slate-400" }
          : { text: "En curso", className: "bg-emerald-50 text-emerald-700", bar: "bg-emerald-500" },
      untilStart: upcoming ? Math.abs(elapsed) : 0,
      months: cycleMonths(cycle.startDate, cycle.endDate),
    };
  })();

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <form method="get" className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Ciclo comercial"
            name="ciclo"
            key={cycle?.id ?? "no-cycle"}
            defaultValue={cycle?.id ?? ""}
            className={`${fieldClass} min-w-[14rem] flex-1 sm:max-w-md`}
          >
            {!cycle && data.cycles.length > 0 ? <option value="">Selecciona un ciclo</option> : null}
            {data.cycles.map((item) => (
              <option key={item.id} value={item.id}>
                {cycleLabel(item)}
              </option>
            ))}
          </select>

          {cycle ? (
            <nav
              aria-label="Vista del seguimiento"
              className="inline-flex h-10 shrink-0 items-center rounded-lg bg-slate-100 p-1 text-sm font-semibold"
            >
              <Link
                href={trackingHref([])}
                title="Ciclo completo"
                aria-current={activeWeeks.length === 0 ? "page" : undefined}
                className={`inline-flex h-8 items-center whitespace-nowrap rounded-md px-3 transition ${
                  activeWeeks.length === 0
                    ? "bg-white text-indigo-700 shadow-sm"
                    : "text-slate-500 hover:text-slate-700"
                }`}
              >
                Ciclo
              </Link>
              {weekRanges.map((range) => {
                const active = activeWeeks.includes(range.number);
                return (
                  <Link
                    key={range.number}
                    href={trackingHref(toggleWeek(range.number))}
                    title={`Semana ${range.number}: ${dateLabel(range.from)} → ${dateLabel(range.to)}`}
                    aria-label={`Semana ${range.number}${active ? ", seleccionada" : ""}`}
                    className={`inline-flex h-8 items-center whitespace-nowrap rounded-md px-3 transition ${
                      active
                        ? "bg-white text-indigo-700 shadow-sm"
                        : "text-slate-500 hover:text-slate-700"
                    }`}
                  >
                    S{range.number}
                  </Link>
                );
              })}
            </nav>
          ) : null}

          <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">
            {cycle ? (
              <Link
                href={"/cuotas/mensual?ciclo=" + cycle.id}
                className={ghostBtn}
              >
                Editar cuota
              </Link>
            ) : null}
            <button type="submit" className={primaryBtn}>
              Ver seguimiento
            </button>
          </div>
        </form>

        {cycle && info ? (
          <div className="mt-3 grid gap-4 border-t border-slate-100 pt-3 md:grid-cols-[minmax(0,1.3fr)_auto_minmax(0,1fr)] md:items-center">
            {/* Mes principal y fechas */}
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Ciclo de
              </p>
              <p className="truncate text-2xl font-bold leading-tight text-slate-900">
                {info.months
                  ? `${info.months.main.name} ${info.months.main.year}`
                  : "—"}
              </p>
              <p className="mt-0.5 text-xs tabular-nums text-slate-500">
                {dateLabel(cycle.startDate)} → {dateLabel(cycle.endDate)}
                {info.months && info.months.list.length > 1
                  ? " · " +
                  info.months.list
                    .map((month) => `${month.short} ${month.days} d`)
                    .join(" · ")
                  : ""}
              </p>
              <p className="mt-1 text-xs text-slate-500">Cuota actualizada: {new Intl.DateTimeFormat("es-PE", { dateStyle: "short", timeStyle: "short", timeZone: "America/Lima" }).format(new Date(cycle.updatedAt))}</p>
              {activeRanges.length > 0 ? (
                <p className="mt-1.5 inline-flex items-center rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-semibold tabular-nums text-indigo-700">
                  {activeRanges.length === 1 ? "Semana" : "Semanas"}{" "}
                  {activeRanges.map((range) => range.number).join(", ")} ·{" "}
                  {dateLabel(activeRanges[0].from)} →{" "}
                  {dateLabel(activeRanges.at(-1)?.to ?? activeRanges[0].to)}
                </p>
              ) : null}
            </div>

            {/* Duración y jornadas */}
            <dl className="flex gap-6 md:border-x md:border-slate-100 md:px-6">
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Duración
                </dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">
                  {cycle.weeks} sem · {cycle.commercialDays} días
                </dd>
              </div>
              <div>
                <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Jornadas
                </dt>
                <dd className="mt-0.5 text-sm font-semibold tabular-nums text-slate-900">
                  {cycle.totalPersonDays}
                </dd>
              </div>
            </dl>

            {/* Avance del ciclo */}
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${info.status.className}`}
                >
                  {info.status.text}
                </span>
                <span className="text-xs tabular-nums text-slate-500">
                  {info.status.text === "Próximo"
                    ? `Inicia en ${info.untilStart} d`
                    : info.status.text === "Finalizado"
                      ? "Ciclo cerrado"
                      : `Día ${info.day} de ${info.total} · ${info.remaining} restantes`}
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all ${info.status.bar}`}
                  style={{ width: `${info.percent}%` }}
                />
              </div>
            </div>
          </div>
        ) : null}
      </section>

      {!cycle ? (
        <section className="rounded-xl border border-dashed border-slate-200 bg-white px-5 py-14 text-center text-sm text-slate-400">
          {data.cycles.length ? "El ciclo solicitado ya no existe. Selecciona otro para ver su seguimiento." : "Todavía no hay ciclos comerciales para mostrar."}
        </section>
      ) : (
        <>
          <MonthlyOverallTracking cycle={cycle} />
          <MonthlySellerTracking cycle={cycle} />
        </>
      )}
    </div>
  );
}
