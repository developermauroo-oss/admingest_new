import { buildSummaryRow, totalSalesProgress } from "@/features/ventas/domain/sales-day-metrics";
import type { SalesDayData, SalesMetricProgress } from "@/features/ventas/domain/types";

const money = new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN" });
const number = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 1 });
const components = [
  { key: "amt", label: "AMT" },
  { key: "laminas", label: "Láminas" },
  { key: "scPlus", label: "SC+" },
] as const;

function percent(value: number | null) {
  return value === null ? "—" : number.format(value) + "%";
}

/** Mismos rangos de cumplimiento que el seguimiento mensual. */
function tone(percentValue: number, target: number) {
  if (target <= 0) return { bar: "bg-slate-300", text: "text-slate-500" };
  if (percentValue >= 100) return { bar: "bg-emerald-700", text: "text-emerald-700" };
  if (percentValue >= 80) return { bar: "bg-emerald-500", text: "text-emerald-600" };
  if (percentValue >= 50) return { bar: "bg-amber-500", text: "text-amber-600" };
  return { bar: "bg-rose-500", text: "text-rose-600" };
}

function QuotaMetric({
  label,
  progress,
  total = false,
}: {
  label: string;
  progress: SalesMetricProgress;
  total?: boolean;
}) {
  const hasTarget = progress.target > 0;
  const raw = hasTarget ? progress.percent : 0;
  const width = Math.max(0, Math.min(raw, 100));
  const styles = tone(raw, progress.target);
  const remaining = progress.target - progress.actual;
  const label2 = hasTarget ? percent(progress.percent) : "Sin meta";

  return (
    <div className={`min-w-0 px-4 py-3.5 ${total ? "bg-slate-50" : "bg-white"}`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</h2>
        <span className={`text-sm font-bold tabular-nums ${styles.text}`}>{hasTarget ? label2 : "—"}</span>
      </div>

      <p className="mt-1 text-2xl font-semibold tabular-nums leading-tight text-slate-950">
        {money.format(progress.actual)}
      </p>

      <div
        role="progressbar"
        aria-label={`Cumplimiento de la meta de ${label}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={hasTarget ? Math.round(width) : undefined}
        aria-valuetext={label2}
        className="relative mt-2.5 h-5 overflow-hidden rounded-full bg-slate-100"
      >
        {width > 0 ? (
          <div
            className={`h-full rounded-full transition-[width] motion-reduce:transition-none ${styles.bar}`}
            style={{ width: width + "%" }}
          />
        ) : null}
        <span
          className={`absolute inset-0 grid place-items-center text-[11px] font-semibold tabular-nums ${width >= 55 ? "text-white" : "text-slate-600"
            }`}
        >
          {label2}
        </span>
      </div>

      <dl className="mt-2 flex items-center justify-between gap-2 text-xs tabular-nums">
        <div className="min-w-0">
          <dt className="sr-only">Meta</dt>
          <dd className="truncate text-slate-500">
            Meta <span className="font-semibold text-slate-700">{money.format(progress.target)}</span>
          </dd>
        </div>
        {hasTarget ? (
          <div className="shrink-0">
            <dt className="sr-only">{remaining > 0 ? "Falta" : "Excedente"}</dt>
            <dd className={remaining > 0 ? "font-medium text-slate-500" : "font-semibold text-emerald-700"}>
              {remaining > 0 ? "Falta " + money.format(remaining) : "+" + money.format(Math.abs(remaining))}
            </dd>
          </div>
        ) : null}
      </dl>
    </div>
  );
}

export function SalesPosSummary({ data }: { data: SalesDayData }) {
  const indicators = [
    { label: "TX", value: number.format(data.totals.sales), detail: "Ventas confirmadas" },
    { label: "AR", value: percent(data.ar), detail: "Accesorios por HHP o tablet" },
    { label: "ECO", value: percent(data.eco), detail: "Wearables por HHP o tablet" },
  ];

  return (
    <section
      aria-label="Resumen del punto de venta"
      className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
    >
      <div
        role="group"
        aria-label="Ventas y metas de la jornada"
        className="grid gap-px bg-slate-200 min-[560px]:grid-cols-2 lg:grid-cols-4"
      >
        <QuotaMetric label="Meta total" progress={totalSalesProgress(data.teamProgress)} total />
        {components.map(({ key, label }) => (
          <QuotaMetric key={key} label={label} progress={data.teamProgress[key]} />
        ))}
      </div>

      <dl className="grid grid-cols-3 divide-x divide-slate-200 border-t border-slate-200 bg-white">
        {indicators.map(({ label, value, detail }) => (
          <div key={label} className="flex min-w-0 flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:items-baseline sm:gap-3">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums leading-tight text-slate-900">{value}</dd>
            <dd className="hidden truncate text-xs text-slate-400 lg:block">{detail}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * Barra flotante fija en la parte inferior. Incluye un espaciador para que
 * no tape el final del contenido.
 */
export function SalesPosAmounts({ data }: { data: SalesDayData }) {
  const { net } = buildSummaryRow(data.teamProgress, data.totals, data.ar, data.eco);

  return (
    <>
      <div aria-hidden="true" className="h-20" />
      <section
        aria-label="Importes de la jornada"
        className="fixed bottom-3 left-1/2 z-30 flex w-[calc(100%-1.5rem)] max-w-5xl -translate-x-1/2 flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-xl border border-slate-700 bg-slate-900/95 px-4 py-2.5 text-white shadow-lg backdrop-blur"
      >
        <dl className="flex flex-wrap items-center gap-x-5 gap-y-1">
          {components.map(({ key, label }) => (
            <div key={key} className="flex items-baseline gap-1.5 text-xs">
              <dt className="font-medium text-slate-400">{label}</dt>
              <dd className="text-sm font-semibold tabular-nums">{money.format(data.teamProgress[key].actual)}</dd>
            </div>
          ))}
        </dl>
        <dl className="flex items-baseline gap-3 border-l border-slate-700 pl-5">
          <dt className="text-xs font-medium text-emerald-300">AMT + Láminas sin IGV</dt>
          <dd className="text-xl font-semibold tabular-nums">{money.format(net)}</dd>
        </dl>
      </section>
    </>
  );
}