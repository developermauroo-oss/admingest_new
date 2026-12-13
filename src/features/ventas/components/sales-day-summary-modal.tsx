"use client";

import { faChartPie, faCheck, faCopy, faTrophy, faXmark } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useState } from "react";
import { ModalCloseConfirmation, useModalDismiss } from "@/components/ui/modal";
import {
  overallPercent,
  progressTone,
  toneStyles,
} from "@/features/ventas/components/sales-progress";
import { buildSummaryRow, personSummaryRow } from "@/features/ventas/domain/sales-day-metrics";
import type { SalesDayData, SalesMetricProgress } from "@/features/ventas/domain/types";

// Un color por promotor: une el segmento de la barra de aporte con su card.
const SEGMENTS = [
  "bg-indigo-500",
  "bg-sky-500",
  "bg-emerald-500",
  "bg-amber-500",
  "bg-violet-500",
  "bg-rose-500",
  "bg-teal-500",
  "bg-slate-500",
];

function money(value: number) {
  return new Intl.NumberFormat("es-PE", {
    style: "currency",
    currency: "PEN",
  }).format(value);
}


function clamp(percent: number) {
  return Math.min(100, Math.max(0, percent));
}

/**
 * Barra por cumplimiento: el contenedor usa el estilo "soft" del tono (fondo claro + color de texto)
 * y el relleno usa `bg-current`, así hereda el color del tono sin depender de otras claves.
 */
function ToneBar({
  label,
  percent,
  toneClass,
  height = "h-2",
}: {
  label: string;
  percent: number;
  toneClass: string;
  height?: string;
}) {
  return (
    <div
      className={"overflow-hidden rounded-full " + height + " " + toneClass}
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(clamp(percent))}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="h-full rounded-full bg-current transition-[width] duration-700 motion-reduce:transition-none"
        style={{ width: clamp(percent) + "%" }}
      />
    </div>
  );
}

function QuotaRow({
  label,
  progress,
  onDark = false,
}: {
  label: string;
  progress: SalesMetricProgress;
  onDark?: boolean;
}) {
  const { actual, percent, target } = progress;
  const style = toneStyles[progressTone(percent, target)];

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className={onDark ? "font-medium text-slate-200" : "font-medium text-slate-700"}>{label}</span>
        <span className={"rounded-full px-2 font-semibold tabular-nums " + style.soft}>
          {target > 0 ? percent.toFixed(0) + "%" : "Sin cuota"}
        </span>
      </div>
      <ToneBar label={label} percent={percent} toneClass={style.soft} height="h-1.5" />
      <div className={onDark
        ? "grid text-[10px] leading-tight tabular-nums text-slate-300"
        : "flex flex-wrap justify-between gap-x-2 text-[10px] tabular-nums text-slate-500"}>
        <span>Avance {money(actual)}</span>
        <span>Cuota {target > 0 ? money(target) : "—"}</span>
      </div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 px-2 text-center">
      <p className="truncate text-xs font-semibold tabular-nums text-slate-800">
        {value}
      </p>
      <p className="truncate text-[10px] text-slate-400">{label}</p>
    </div>
  );
}

export function SalesDaySummaryModal({
  open,
  data,
  onClose,
}: {
  open: boolean;
  data: SalesDayData;
  onClose: () => void;
}) {
  const [copyResult, setCopyResult] = useState("");
  function closeSummary() {
    setCopyResult("");
    onClose();
  }
  const { layerRef, requestClose, confirmation } = useModalDismiss(open, closeSummary, true, false);

  if (!open) return null;

  const general = buildSummaryRow(data.teamProgress, data.totals, data.ar, data.eco);
  const { amt, scPlus, laminas } = data.teamProgress;
  const teamActual = amt.actual + scPlus.actual + laminas.actual;
  const teamTarget = amt.target + scPlus.target + laminas.target;
  const teamPercent = teamTarget > 0 ? (teamActual / teamTarget) * 100 : 0;
  const teamStyle = toneStyles[progressTone(teamPercent, teamTarget)];

  const display = (value: number | null) =>
    value === null ? "—" : value.toFixed(2) + "%";

  const ranked = data.staff
    .filter((person) => person.sellsToday || person.salesCount > 0)
    .map((person) => ({ person, row: personSummaryRow(person) }))
    .sort((a, b) => b.row.gross - a.row.gross);
  async function copyTotals() {
    try {
      await navigator.clipboard.writeText([
        "Venta total con IGV: " + money(general.gross),
        "Venta total sin IGV (solo AMT y Láminas): " + money(general.net),
      ].join("\n"));
      setCopyResult("Importes copiados.");
    } catch {
      setCopyResult("No se pudieron copiar los importes.");
    }
  }

  const kpis = [
    { label: "Tickets", value: String(general.tickets) },
    { label: "Unidades", value: String(general.units) },
    { label: "TK promedio sin IGV", value: money(general.avgTicket) },
    { label: "AR", value: display(general.ar) },
    { label: "ECO", value: display(general.eco) },
  ];

  return (
    <>
    <div
      ref={layerRef}
      data-modal-layer
      inert={confirmation.open}
      className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) event.preventDefault();
      }}
      onClick={requestClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Resumen del día"
        onClick={(event) => event.stopPropagation()}
        className="relative flex max-h-[calc(100dvh-2rem)] w-full max-w-6xl flex-col gap-3 overflow-y-auto rounded-3xl bg-slate-100 p-4 shadow-2xl sm:p-5 lg:overflow-hidden"
      >
        {/* Resumen general */}
        <section className="shrink-0 overflow-hidden rounded-2xl bg-slate-900 text-white">
          <div className="grid gap-4 px-5 py-3 pr-12 lg:grid-cols-[1fr_1fr] lg:items-center">
            <div className="flex items-start gap-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white/10 text-white/80">
                <FontAwesomeIcon icon={faChartPie} />
              </span>
              <div className="min-w-0">
                <p className="text-xs text-slate-300">Venta total con IGV</p>
                <p className="mt-0.5 truncate text-3xl font-semibold tabular-nums tracking-tight">
                  {money(general.gross)}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-300">
                  <span>Sin IGV (solo AMT y Láminas)</span>
                  <strong className="tabular-nums text-white">{money(general.net)}</strong>
                  <button
                    type="button"
                    onClick={copyTotals}
                    aria-label="Copiar importes con y sin IGV"
                    title={copyResult || "Copiar importes con y sin IGV"}
                    className="inline-grid size-6 place-items-center rounded hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
                  >
                    <FontAwesomeIcon icon={copyResult === "Importes copiados." ? faCheck : faCopy} aria-hidden="true" />
                  </button>
                  <span role="status" className="sr-only">{copyResult}</span>
                </div>
              </div>
            </div>

            <section aria-label="Cumplimiento del equipo" className="min-w-0 space-y-2">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs">
                  <h3 className="font-medium text-slate-200">Cumplimiento del equipo</h3>
                  <span className={"rounded-full px-2 text-[11px] font-semibold tabular-nums " + teamStyle.soft}>
                    {teamTarget > 0 ? teamPercent.toFixed(0) + "%" : "Sin cuota"}
                  </span>
                </div>
                <ToneBar label="Total del equipo" percent={teamPercent} toneClass={teamStyle.soft} height="h-1.5" />
                <div className="flex flex-wrap justify-between gap-x-2 text-[10px] leading-tight tabular-nums text-slate-300">
                  <span>Avance total <strong className="text-white">{money(teamActual)}</strong></span>
                  <span>Cuota general <strong className="text-white">{teamTarget > 0 ? money(teamTarget) : "—"}</strong></span>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-x-2 sm:gap-x-3">
                <QuotaRow label="AMT" progress={amt} onDark />
                <QuotaRow label="SC+" progress={scPlus} onDark />
                <QuotaRow label="Láminas" progress={laminas} onDark />
              </div>
            </section>
          </div>

          <div className="grid grid-cols-3 divide-x divide-white/10 border-t border-white/10 sm:grid-cols-5">
            {kpis.map((kpi) => (
              <div key={kpi.label} className="min-w-0 px-4 py-3">
                <p className="truncate text-[11px] text-slate-400">
                  {kpi.label}
                </p>
                <p className="mt-0.5 truncate text-base font-semibold tabular-nums">
                  {kpi.value}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Cards por promotor */}
        <section className="lg:min-h-0 lg:flex-1">
          <div className="grid content-start gap-3 sm:grid-cols-2 lg:h-full lg:grid-cols-4 lg:overflow-y-auto">
            {ranked.map(({ person, row }, index) => {
              const overall = person.sellsToday
                ? overallPercent([
                    person.progress.amt,
                    person.progress.laminas,
                    person.progress.scPlus,
                  ])
                : { percent: 0, target: 0 };
              const style = toneStyles[progressTone(overall.percent, overall.target)];
              const first = index === 0 && row.gross > 0;
              const segment = SEGMENTS[index % SEGMENTS.length];

              return (
                <article
                  key={person.id}
                  className={
                    "relative flex min-h-0 min-w-0 flex-col justify-between gap-3 rounded-2xl border bg-white p-3.5 " +
                    (first
                      ? "border-slate-900/15 shadow-[0_10px_30px_-14px_rgba(15,23,42,0.35)]"
                      : "border-slate-200")
                  }
                >
                  <span
                    className={
                      "absolute inset-x-4 top-0 h-0.5 rounded-b-full " + segment
                    }
                  />

                  <div className="flex min-w-0 items-center gap-2.5">
                    <div
                      className={
                        "grid size-10 shrink-0 place-items-center rounded-full bg-slate-50 text-xs font-semibold text-slate-700 ring-2 " +
                        style.ring
                      }
                    >
                      {person.initials}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {person.name}
                      </p>
                      <p className="flex items-center gap-1 truncate text-[11px] text-slate-400">
                        {first ? (
                          <FontAwesomeIcon
                            icon={faTrophy}
                            className="text-[9px] text-amber-500"
                          />
                        ) : null}
                        Puesto {index + 1}
                      </p>
                    </div>
                    {person.sellsToday ? (
                      <span
                        className={
                          "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums " +
                          style.soft
                        }
                      >
                        {overall.percent.toFixed(0)}%
                      </span>
                    ) : null}
                  </div>

                  <div>
                    <div className="flex items-end justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] text-slate-500">Venta total con IGV</p>
                        <p className="truncate text-lg font-semibold tabular-nums leading-tight text-slate-900">
                          {money(row.gross)}
                        </p>
                      </div>
                      <p className="shrink-0 text-[11px] font-medium tabular-nums text-slate-500">
                        {overall.target > 0 ? overall.percent.toFixed(0) + "% de cuota" : "Sin cuota"}
                      </p>
                    </div>
                    <p className="mt-1 text-[11px] tabular-nums text-slate-500">
                      Sin IGV · {money(row.net)}
                    </p>
                    <div className="mt-2">
                      <ToneBar
                        label="Avance total de cuota"
                        percent={overall.percent}
                        toneClass={style.soft}
                        height="h-1.5"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 divide-x divide-slate-100 rounded-xl bg-slate-50 py-2">
                    <Metric label="Tickets" value={String(row.tickets)} />
                    <Metric label="Unid." value={String(row.units)} />
                    <Metric label="TK sin IGV" value={money(row.avgTicket)} />
                  </div>

                  {person.sellsToday ? (
                    <div className="space-y-1.5">
                      <QuotaRow label="AMT" progress={person.progress.amt} />
                      <QuotaRow
                        label="Láminas"
                        progress={person.progress.laminas}
                      />
                      <QuotaRow label="SC+" progress={person.progress.scPlus} />
                    </div>
                  ) : null}

                  <p className="truncate text-[11px] tabular-nums text-slate-400">
                    AR {display(row.ar)} · ECO{" "}
                    {display(row.eco)}
                  </p>
                </article>
              );
            })}

            {ranked.length === 0 ? (
              <p className="col-span-full grid place-items-center rounded-2xl border border-dashed border-slate-300 bg-white py-12 text-sm text-slate-400">
                Todavía no hay promotores con ventas este día.
              </p>
            ) : null}
          </div>
        </section>

        <button
          type="button"
          onClick={closeSummary}
          aria-label="Cerrar resumen"
          className="absolute right-6 top-6 grid size-8 place-items-center rounded-lg bg-white/10 text-white/70 transition-colors hover:bg-white/20 hover:text-white"
        >
          <FontAwesomeIcon icon={faXmark} />
        </button>
      </div>
    </div>
    <ModalCloseConfirmation {...confirmation} />
    </>
  );
}
