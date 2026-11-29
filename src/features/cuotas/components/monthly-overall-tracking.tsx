import type { MonthlyCycleDetail } from "@/features/cuotas/domain/monthly-types";

function money(value: number) {
  return new Intl.NumberFormat("es-PE", {
    style: "currency",
    currency: "PEN",
  }).format(value);
}

function units(value: number) {
  return new Intl.NumberFormat("es-PE").format(value);
}

function pct(value: number | null) {
  return value === null ? "—" : value.toFixed(2) + "%";
}

/** Color según cumplimiento: <50 rojo · 50–79 ámbar · 80–99 verde · ≥100 verde oscuro. */
function tone(progress: number, hasTarget: boolean, neutral = false) {
  if (neutral || !hasTarget)
    return {
      bar: "bg-indigo-600",
      text: "text-slate-600",
      ring: "ring-indigo-300",
    };
  if (progress >= 100)
    return {
      bar: "bg-emerald-700",
      text: "text-emerald-700",
      ring: "ring-emerald-500",
    };
  if (progress >= 80)
    return {
      bar: "bg-emerald-500",
      text: "text-emerald-600",
      ring: "ring-emerald-400",
    };
  if (progress >= 50)
    return {
      bar: "bg-amber-600",
      text: "text-amber-700",
      ring: "ring-amber-400",
    };
  return { bar: "bg-rose-600", text: "text-rose-600", ring: "ring-rose-400" };
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] font-medium text-slate-500">
      {[
        ["bg-rose-600", "< 50%"],
        ["bg-amber-600", "50–79%"],
        ["bg-emerald-500", "80–99%"],
        ["bg-emerald-700", "≥ 100%"],
      ].map(([color, text]) => (
        <span key={text} className="inline-flex items-center gap-1">
          <span className={`size-2 rounded-full ${color}`} />
          {text}
        </span>
      ))}
    </div>
  );
}

/** Lo que falta (o lo que se superó) respecto a la cuota. */
function gap(actual: number, target: number, format: (value: number) => string) {
  if (target <= 0) return { text: "Sin cuota definida", done: false };
  const diff = target - actual;
  return diff > 0
    ? { text: "Faltan " + format(diff), done: false }
    : { text: "Cuota superada en " + format(Math.abs(diff)), done: true };
}

export function MonthlyOverallTracking({
  cycle,
}: {
  cycle: MonthlyCycleDetail;
}) {
  const components = [
    { label: "HHP FP", target: cycle.targets.hhpFp, actual: cycle.actuals.hhpFp },
    { label: "HHP MASS", target: cycle.targets.hhpMass, actual: cycle.actuals.hhpMass },
    { label: "TABS", target: cycle.targets.tabs, actual: cycle.actuals.tabs },
    { label: "ACC", target: cycle.targets.acc, actual: cycle.actuals.acc },
  ];

  return (
    <div className="space-y-4">
      {cycle.status === "activo" && cycle.suggestedDaily ? (
        <section className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-indigo-900">
                Ritmo sugerido para completar el ciclo
              </p>
              <p className="mt-0.5 text-xs text-indigo-600">
                Quedan {cycle.daysRemaining}{" "}
                {cycle.daysRemaining === 1 ? "día" : "días"},{" "}
                {cycle.todayClosed ? "desde mañana" : "contando hoy"}.
              </p>
            </div>
            <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold tabular-nums text-indigo-700">
              {cycle.daysRemaining} días restantes
            </span>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ["AMT", cycle.suggestedDaily.amt],
              ["HHP FP", cycle.suggestedDaily.hhpFp],
              ["HHP MASS", cycle.suggestedDaily.hhpMass],
              ["TABS", cycle.suggestedDaily.tabs],
              ["ACC", cycle.suggestedDaily.acc],
              ["SC+", cycle.suggestedDaily.scPlus],
              ["Láminas", cycle.suggestedDaily.laminas],
            ].map(([label, value]) => (
              <div
                key={String(label)}
                className="rounded-lg border border-indigo-100 bg-white px-3 py-2.5"
              >
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  {label} / día
                </p>
                <p className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
                  {money(Number(value))}
                </p>
              </div>
            ))}

            <div className="rounded-lg border border-indigo-100 bg-white px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Metas de ratio
              </p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-slate-900">
                AR {cycle.targets.arPct.toFixed(2)}%
                <span className="mx-1.5 text-slate-300">·</span>
                ECO {cycle.targets.ecoPct.toFixed(2)}%
              </p>
            </div>
          </div>
        </section>
      ) : null}

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="AMT" target={cycle.targets.amt} actual={cycle.actuals.amt} moneyValue />
        <MetricCard label="SC+" target={cycle.targets.scPlus} actual={cycle.actuals.scPlus} moneyValue />
        <MetricCard label="Láminas" target={cycle.targets.laminas} actual={cycle.actuals.laminas} moneyValue />
        <MetricCard label="Trade-in · und. HHP FP" target={cycle.targets.tradeInUnits} actual={cycle.actuals.tradeInUnits} />
      </section>

      <section className="grid gap-4 xl:grid-cols-[1.4fr_0.6fr]">
        <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
            <div>
              <p className="text-sm font-semibold text-slate-900">Composición AMT</p>
              <p className="mt-0.5 text-xs text-slate-400">
                HHP FP = Serie S + Z · HHP MASS = Serie A
              </p>
            </div>
            <Legend />
          </div>

          <div className="flex flex-1 flex-col divide-y divide-slate-100">
            {components.map((item) => (
              <ProgressRow key={item.label} {...item} />
            ))}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-1">
          <PenetrationCard
            rate={cycle.actuals.tradeInRate}
            tradeIn={cycle.actuals.tradeInUnits}
            total={cycle.actuals.hhpFpUnits}
          />
          <RatioCard
            label="AR"
            value={cycle.actuals.arPct}
            target={cycle.targets.arPct}
            numerator={cycle.actuals.hhpTabsUnits}
            denominator={cycle.actuals.accNonWeaUnits}
            denominatorLabel="ACC sin WEA"
          />
          <RatioCard
            label="ECO"
            value={cycle.actuals.ecoPct}
            target={cycle.targets.ecoPct}
            numerator={cycle.actuals.hhpTabsUnits}
            denominator={cycle.actuals.weaUnits}
            denominatorLabel="WEA"
          />
        </div>
      </section>
    </div>
  );
}

/** Barra con el porcentaje de avance escrito dentro (o junto al relleno si es muy corto). */
function ProgressBar({
  actual,
  target,
  emptyLabel = "Sin cuota",
  neutral = false,
}: {
  actual: number;
  target: number;
  emptyLabel?: string;
  neutral?: boolean;
}) {
  const hasTarget = target > 0;
  const progress = hasTarget ? (actual / target) * 100 : 0;
  const width = Math.min(Math.max(progress, 0), 100);
  const color = tone(progress, hasTarget, neutral);
  const empty = width <= 0;
  const label = hasTarget ? progress.toFixed(1) + "%" : emptyLabel;
  const inside = hasTarget && width >= 16;

  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(width)}
      className="relative h-6 overflow-hidden rounded-full bg-slate-100"
    >
      <div
        className={`flex h-full items-center justify-end rounded-full transition-all ${
          inside ? "pr-2.5" : ""
        } ${empty ? "hidden" : ""} ${color.bar}`}
        style={{ width: width + "%" }}
      >
        {inside ? (
          <span className="text-xs font-bold tabular-nums text-white">
            {label}
          </span>
        ) : null}
      </div>
      {!inside ? (
        <span
          className={`absolute inset-y-0 flex items-center text-xs font-bold tabular-nums ${color.text}`}
          style={{ left: `calc(${width}% + 8px)` }}
        >
          {label}
        </span>
      ) : null}
    </div>
  );
}

function MetricCard({
  label,
  target,
  actual,
  moneyValue = false,
}: {
  label: string;
  target: number;
  actual: number;
  moneyValue?: boolean;
}) {
  const format = moneyValue ? money : units;
  const remaining = gap(actual, target, format);

  return (
    <article className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
        {label}
      </p>
      <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">
        {format(actual)}
      </p>
      <p className="mt-0.5 text-sm tabular-nums text-slate-500">
        de{" "}
        <span className="font-semibold text-slate-700">{format(target)}</span>
      </p>

      <div className="mt-4">
        <ProgressBar actual={actual} target={target} />
      </div>
      <p
        className={`mt-2 text-xs font-medium tabular-nums ${
          remaining.done ? "text-emerald-600" : "text-slate-500"
        }`}
      >
        {remaining.text}
      </p>
    </article>
  );
}

function ProgressRow({
  label,
  target,
  actual,
}: {
  label: string;
  target: number;
  actual: number;
}) {
  const remaining = gap(actual, target, money);

  return (
    <div className="flex flex-1 flex-col justify-center px-4 py-3">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <p className="text-sm font-semibold text-slate-800">{label}</p>
        <p className="text-right tabular-nums">
          <span className="text-xl font-bold text-slate-900">
            {money(actual)}
          </span>
          <span className="text-sm text-slate-400"> / {money(target)}</span>
        </p>
      </div>
      <div className="mt-2">
        <ProgressBar actual={actual} target={target} />
      </div>
      <p
        className={`mt-1.5 text-right text-xs font-medium tabular-nums ${
          remaining.done ? "text-emerald-600" : "text-slate-500"
        }`}
      >
        {remaining.text}
      </p>
    </div>
  );
}

function PenetrationCard({
  rate,
  tradeIn,
  total,
}: {
  rate: number | null;
  tradeIn: number;
  total: number;
}) {
  return (
    <article className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
        Penetración Trade-in
      </p>
      <p className="mt-2 text-3xl font-bold tabular-nums text-slate-900">
        {pct(rate)}
      </p>
      <div className="mt-3">
        <ProgressBar actual={rate ?? 0} target={100} neutral />
      </div>
      <p className="mt-2 text-xs tabular-nums text-slate-500">
        <b className="font-semibold text-slate-700">{units(tradeIn)}</b> und.
        HHP FP con Trade-in /{" "}
        <b className="font-semibold text-slate-700">{units(total)}</b> und.
        HHP FP totales
      </p>
    </article>
  );
}

function RatioCard({
  label,
  value,
  target,
  numerator,
  denominator,
  denominatorLabel,
}: {
  label: string;
  value: number | null;
  target: number;
  numerator: number;
  denominator: number;
  denominatorLabel: string;
}) {
  const compliance =
    value !== null && target > 0 ? (value / target) * 100 : null;
  const valueColor =
    compliance === null ? "text-slate-900" : tone(compliance, true).text;

  return (
    <article className="flex flex-col rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
          {label}
        </p>
        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-slate-600">
          Meta {target.toFixed(2)}%
        </span>
      </div>
      <p className={`mt-2 text-3xl font-bold tabular-nums ${valueColor}`}>
        {pct(value)}
      </p>
      <div className="mt-3">
        <ProgressBar
          actual={value ?? 0}
          target={target}
          emptyLabel="Sin meta"
        />
      </div>
      <p className="mt-2 text-xs tabular-nums text-slate-500">
        <b className="font-semibold text-slate-700">{units(numerator)}</b> und.
        HHP + TABS /{" "}
        <b className="font-semibold text-slate-700">{units(denominator)}</b>{" "}
        und. {denominatorLabel}
      </p>
    </article>
  );
}