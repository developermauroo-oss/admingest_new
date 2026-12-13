"use client";

import { requestErrorMessage, requestSignal } from "@/lib/request-feedback";

import {
  faCalendarDay,
  faChartPie,
  faClockRotateLeft,
  faCreditCard,
  faArrowUpRightFromSquare,
  faFilePdf,
  faLock,
  faPowerOff,
  faTriangleExclamation,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { DailyQuotaForDate } from "@/features/cuotas/domain/types";
import { SalesDayCloseModal } from "@/features/ventas/components/sales-day-close-modal";
import { SalesDaySummaryModal } from "@/features/ventas/components/sales-day-summary-modal";
import { SalesDaySettlementModal } from "@/features/ventas/components/sales-day-settlement-modal";
import { SalesDayReportModal } from "@/features/ventas/components/sales-day-report-modal";
import { SaleModal } from "@/features/ventas/components/sale-modal";
import { SalesDayOpeningModal } from "@/features/ventas/components/sales-day-opening-modal";
import { SalesDayOverview } from "@/features/ventas/components/sales-day-overview";
import { SalesPosAmounts, SalesPosSummary } from "@/features/ventas/components/sales-pos";
import type {
  PaymentMethodOption,
  SalesClosureReport,
  SalesDayData,
  SalesStaffMember,
} from "@/features/ventas/domain/types";

function money(value: number) {
  return new Intl.NumberFormat("es-PE", {
    style: "currency",
    currency: "PEN",
  }).format(value);
}

function formatDate(value: string) {
  const [year, month, day] = value.split("-");
  return day && month && year ? day + "/" + month + "/" + year : value;
}

async function postJson(path: string, body: unknown) {
  const response = await fetch(path, {
    signal: requestSignal(),
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = (await response.json()) as { message?: string };

  if (!response.ok) {
    throw new Error(payload.message ?? "No se pudo completar la operación.");
  }
}

export function SalesDayView({
  data,
  paymentMethods,
  dailyQuota,
  mode,
}: {
  data: SalesDayData;
  paymentMethods: PaymentMethodOption[];
} & ({ mode?: "day"; dailyQuota: DailyQuotaForDate } | { mode: "pos"; dailyQuota?: never })) {
  const router = useRouter();
  const [opening, setOpening] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [settlementOpen, setSettlementOpen] = useState(false);
  const [closedReport, setClosedReport] =
    useState<SalesClosureReport | null>(null);
  const [selectedStaff, setSelectedStaff] = useState<SalesStaffMember | null>(
    null,
  );
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function mutate(label: string, path: string, body: unknown) {
    setBusy(label);
    setError("");

    try {
      await postJson(path, body);
      router.refresh();
    } catch (mutationError) {
      setError(
        requestErrorMessage(mutationError, "No se pudo completar la operación.",
          "No se recibió confirmación. Recarga la jornada para comprobar el resultado."),
      );
    } finally {
      setBusy("");
    }
  }

  async function closeJourney(journeyId: string) {
    await mutate("Cerrando día...", "/api/ventas/jornada/cerrar", {
      journeyId,
    });
  }

  if (!data.schemaReady) {
    return (
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">
        {data.schemaMessage}
      </section>
    );
  }

  const journeyOpen =
    data.journey?.status === "abierta" && data.journey.configured;
  const journeyClosed = data.journey?.status === "cerrada";
  const canSettle = journeyClosed && data.journey?.configured;
  const isPos = mode === "pos";

  return (
    <div className={isPos
      ? "flex flex-col gap-4 pb-40 sm:pb-32 lg:pb-24"
      : "flex w-full min-w-0 flex-col gap-4 pb-[calc(10rem+env(safe-area-inset-bottom))] sm:pb-32 lg:pb-24"}>
      {error ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {error}
        </div>
      ) : null}

      {data.previousOpenDay ? (
        <section className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <FontAwesomeIcon
              icon={faTriangleExclamation}
              className="mt-0.5 text-amber-600"
            />
            <div>
              <p className="text-sm font-semibold text-amber-900">
                Hay un cierre pendiente
              </p>
              <p className="mt-1 text-xs text-amber-700">
                Jornada del {formatDate(data.previousOpenDay.date)}.
              </p>
            </div>
          </div>

          <div className="flex gap-2">
            <Link
              href={"/ventas/dias/" + data.previousOpenDay.id}
              className="inline-flex h-9 items-center rounded-lg border border-amber-200 bg-white px-3 text-xs font-semibold text-amber-800"
            >
              {data.previousOpenDay.configured ? "Completar cierre" : "Ver día"}
            </Link>
            {!data.previousOpenDay.configured ? (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => closeJourney(data.previousOpenDay!.id)}
                className="h-9 rounded-lg bg-amber-700 px-3 text-xs font-semibold text-white disabled:opacity-50"
              >
                Cerrar día anterior
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {isPos ? (
        data.journey?.configured ? (
          <>
            <SalesPosSummary data={data} />
            <SalesDayOverview
              data={data}
              variant="pos"
              allowOperations={journeyOpen}
              busy={Boolean(busy)}
              onRegisterSale={setSelectedStaff}
            />
            <SalesPosAmounts data={data} />
          </>
        ) : (
          <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            Configura la jornada para registrar ventas.
          </section>
        )
      ) : data.journey ? (
        <>
          <div className="flex flex-wrap justify-end gap-2">
            <Link
              href={`/cuotas/diaria?fecha=${data.date}`}
              className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Editar cuota del día
            </Link>
            <Link
              href={`/ventas/historial?desde=${data.date}&hasta=${data.date}&estado=confirmada`}
              className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Ver ventas del día
            </Link>
            {data.journey.configured ? (
              <a
                href={`/ventas/pos?jornada=${data.journey.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                <FontAwesomeIcon icon={faArrowUpRightFromSquare} aria-hidden="true" />
                Abrir POS en otra ventana
              </a>
            ) : null}
            {data.journey.configured ? (
              <Link
                href={`/ventas/monitor/${data.journey.id}`}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Ver avance
              </Link>
            ) : null}
          </div>
          <SalesDayOverview
            data={data}
            carousel
            allowOperations={journeyOpen}
            busy={Boolean(busy)}
            onRegisterSale={setSelectedStaff}
          />
        </>
      ) : (
        <section className="rounded-xl border border-dashed border-slate-200 bg-white px-5 py-14 text-center text-sm text-slate-400">
          Abre el día para definir cuotas, equipo y horario de ingreso.
        </section>
      )}

      {/* Barra flotante inferior */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
        <section className="pointer-events-auto mx-auto flex w-full max-w-5xl flex-wrap items-center gap-3 rounded-2xl border border-slate-200/80 bg-white/90 p-2.5 shadow-[0_8px_30px_rgb(15_23_42/0.14)] backdrop-blur-md sm:gap-4 sm:p-3">
          {/* Estado + fecha */}
          <div className="flex min-w-0 items-center gap-3">
            <div
              className={
                "relative grid size-11 shrink-0 place-items-center rounded-xl " +
                (journeyOpen
                  ? "bg-emerald-50 text-emerald-600"
                  : journeyClosed
                    ? "bg-slate-100 text-slate-500"
                    : "bg-indigo-50 text-indigo-600")
              }
            >
              <FontAwesomeIcon
                icon={journeyClosed ? faLock : faCalendarDay}
              />
              {journeyOpen ? (
                <span className="absolute -right-0.5 -top-0.5 flex size-2.5">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:animate-none" />
                  <span className="relative inline-flex size-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
                </span>
              ) : null}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-sm font-semibold text-slate-900">
                  {formatDate(data.date)}
                </span>
                <span
                  className={
                    "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] " +
                    (journeyOpen
                      ? "bg-emerald-50 text-emerald-700"
                      : journeyClosed
                        ? "bg-slate-100 text-slate-500"
                        : "bg-indigo-50 text-indigo-700")
                  }
                >
                  {journeyOpen
                    ? "Día en curso"
                    : journeyClosed
                      ? "Día cerrado"
                      : "Sin abrir"}
                </span>
              </div>

              <p className="mt-0.5 truncate text-xs text-slate-500">
                {busy
                  ? busy
                  : data.journey
                    ? data.totals.sales +
                      " ventas · " +
                      data.totals.units +
                      " uds · " +
                      money(data.totals.amount)
                    : "Día de venta"}
              </p>
            </div>
          </div>

          {/* Acciones */}
          <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
            {data.journey ? (
              <button
                type="button"
                onClick={() => setSummaryOpen(true)}
                aria-label="Ver resumen del día"
                title="Ver resumen del día"
                className="inline-flex size-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 lg:w-auto lg:gap-2 lg:px-3.5 lg:text-sm lg:font-medium"
              >
                <FontAwesomeIcon icon={faChartPie} className="text-sm" />
                <span className="hidden lg:inline">Resumen</span>
              </button>
            ) : null}

            {data.journey?.configured ? (
              <button
                type="button"
                disabled={!canSettle}
                onClick={() => setSettlementOpen(true)}
                aria-label="Liquidación"
                title={canSettle ? "Liquidación" : "Disponible al cerrar la jornada"}
                className="inline-flex size-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-not-allowed disabled:opacity-50 lg:w-auto lg:gap-2 lg:px-3.5 lg:text-sm lg:font-medium"
              >
                <FontAwesomeIcon icon={faFilePdf} className="text-sm" aria-hidden="true" />
                <span className="hidden lg:inline">Liquidación</span>
              </button>
            ) : null}

            <Link
              href="/configuraciones/pagos"
              aria-label="Configurar métodos de pago"
              title="Configurar métodos de pago"
              className="inline-flex size-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 lg:w-auto lg:gap-2 lg:px-3.5 lg:text-sm lg:font-medium"
            >
              <FontAwesomeIcon icon={faCreditCard} className="text-sm" />
              <span className="hidden lg:inline">Métodos de pago</span>
            </Link>

            <Link
              href={isPos ? "/ventas/pos/historial" : "/ventas/dias"}
              aria-label={isPos ? "Historial de ventas" : "Histórico de días"}
              title={isPos ? "Historial de ventas" : "Histórico de días"}
              className="inline-flex size-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 lg:w-auto lg:gap-2 lg:px-3.5 lg:text-sm lg:font-medium"
            >
              <FontAwesomeIcon icon={faClockRotateLeft} className="text-sm" />
              <span className="hidden lg:inline">Histórico</span>
            </Link>

            {!journeyOpen && !journeyClosed ? (
              <button
                type="button"
                onClick={() => isPos ? router.push("/ventas/dia") : setOpening(true)}
                className="h-10 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                {data.journey ? "Configurar día" : "Abrir día"}
              </button>
            ) : journeyOpen ? (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => setCloseOpen(true)}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-slate-900 px-3 text-sm font-semibold text-white transition-colors hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 disabled:opacity-50 sm:px-5"
              >
                <FontAwesomeIcon icon={faPowerOff} className="text-xs" />
                Cerrar día
              </button>
            ) : data.closureReport ? (
              <button
                type="button"
                onClick={() => setReportOpen(true)}
                className="h-10 rounded-xl bg-slate-900 px-5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
              >
                Ver reporte
              </button>
            ) : null}
          </div>
        </section>
      </div>

      {dailyQuota ? <SalesDayOpeningModal
        key={
          data.date +
          ":" +
          (dailyQuota.quota?.updatedAt ?? "no-quota")
        }
        open={opening}
        date={data.date}
        people={data.people}
        initialQuota={dailyQuota.quota?.values ?? null}
        suggestion={dailyQuota.suggestion}
        onClose={() => setOpening(false)}
        onSaved={() => {
          setOpening(false);
          router.refresh();
        }}
      /> : null}

      {selectedStaff && data.journey ? (
        <SaleModal
          staff={selectedStaff}
          journeyId={data.journey.id}
          date={data.date}
          catalog={data.catalog}
          paymentMethods={paymentMethods.filter((method) => method.active)}
          onClose={() => setSelectedStaff(null)}
          onSaved={() => {
            setSelectedStaff(null);
            router.refresh();
          }}
        />
      ) : null}

      {data.journey ? (
        <SalesDayCloseModal
          open={closeOpen}
          journeyId={data.journey.id}
          groupUnits={data.groupUnits}
          quotas={data.journey.quotas}
          sales={{
            amt: data.teamProgress.amt.actual,
            laminas: data.teamProgress.laminas.actual,
            scPlus: data.teamProgress.scPlus.actual,
          }}
          onClose={() => setCloseOpen(false)}
          onClosed={(report) => {
            setCloseOpen(false);
            setClosedReport(report);
            setReportOpen(true);
            router.refresh();
          }}
        />
      ) : null}

      <SalesDaySummaryModal
        open={summaryOpen}
        data={data}
        onClose={() => setSummaryOpen(false)}
      />

      {settlementOpen && canSettle && data.journey ? (
        <SalesDaySettlementModal
          key={data.journey.id}
          journeyId={data.journey.id}
          promoters={data.staff.map((person) => person.name)}
          onClose={() => setSettlementOpen(false)}
        />
      ) : null}

      <SalesDayReportModal
        open={reportOpen}
        report={closedReport ?? data.closureReport}
        onClose={() => setReportOpen(false)}
      />
    </div>
  );
}
