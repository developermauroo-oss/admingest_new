"use client";

import { requestErrorMessage, requestSignal } from "@/lib/request-feedback";

import {
  faCoins,
  faLayerGroup,
  faLightbulb,
  faShieldHalved,
} from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { SalesProgressBar } from "@/features/ventas/components/sales-progress";
import type { DailyQuotaPageData } from "@/features/cuotas/domain/types";
import { isDailyQuotaDate, quotaDateOffset, quotaWeekDates } from "@/features/cuotas/domain/daily-quota-dates";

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

const cardClass =
  "rounded-xl border border-slate-200 bg-white p-4 shadow-sm";
const inputClass =
  "control-input h-10 disabled:bg-slate-50 disabled:text-slate-400";

export function DailyQuotaView({ data, today }: { data: DailyQuotaPageData; today: string }) {
  const router = useRouter();
  const [amt, setAmt] = useState(
    data.quota ? String(data.quota.values.amt) : "",
  );
  const [laminas, setLaminas] = useState(
    data.quota ? String(data.quota.values.laminas) : "",
  );
  const [scPlus, setScPlus] = useState(
    data.quota ? String(data.quota.values.scPlus) : "",
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [dateDraft, setDateDraft] = useState(data.date);
  const [navigating, setNavigating] = useState(false);
  const busy = saving || navigating;
  const canSave = !busy && dateDraft === data.date;
  const tomorrow = quotaDateOffset(today, 1);
  const week = quotaWeekDates(data.date);
  const weekRef = useRef<HTMLDivElement>(null);
  const weeklyValues = new Map(data.weekQuotas.map(row => [row.date, row.values]));
  useEffect(() => {
    const track = weekRef.current;
    const selected = track?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (track && selected && track.scrollWidth > track.clientWidth) {
      track.scrollLeft = selected.offsetLeft - track.offsetLeft - (track.clientWidth - selected.offsetWidth) / 2;
    }
  }, [data.date]);
  const weekdayLabels = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
  const future = data.date > today;
  const dateButtonClass = "min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50";

  function goToDate(date: string) {
    if (busy || !isDailyQuotaDate(date)) return;
    if (date === data.date) { setDateDraft(date); return; }
    setNavigating(true);
    window.location.assign("/cuotas/diaria?fecha=" + encodeURIComponent(date));
  }

  if (!data.schemaReady) {
    return (
      <section className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">
        {data.schemaMessage}
      </section>
    );
  }


  function applySuggestion() {
    if (!data.suggestion) return;

    setAmt(String(data.suggestion.values.amt));
    setLaminas(String(data.suggestion.values.laminas));
    setScPlus(String(data.suggestion.values.scPlus));
    setMessage("Sugerencia cargada. Revisa los valores antes de guardar.");
  }

  async function save(nextDay = false) {
    if (!canSave) return;

    if (amt.trim() === "" || laminas.trim() === "" || scPlus.trim() === "") {
      setMessage("Ingresa AMT, Láminas y SC+.");
      return;
    }

    const parsedAmt = Number(amt);
    const parsedLaminas = Number(laminas);
    const parsedScPlus = Number(scPlus);

    if (
      !Number.isFinite(parsedAmt) ||
      !Number.isFinite(parsedLaminas) ||
      !Number.isFinite(parsedScPlus) ||
      parsedAmt < 0 ||
      parsedLaminas < 0 ||
      parsedScPlus < 0
    ) {
      setMessage("Revisa los valores de la cuota.");
      return;
    }

    setSaving(true);
    setMessage("");

    try {
      const response = await fetch("/api/cuotas/diaria", {
        signal: requestSignal(),
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          date: data.date,
          amt: parsedAmt,
          laminas: parsedLaminas,
          scPlus: parsedScPlus,
        }),
      });

      const payload = (await response.json()) as { message?: string };

      if (!response.ok) {
        throw new Error(payload.message ?? "No se pudo guardar la cuota.");
      }

      if (nextDay) {
        setNavigating(true);
        window.location.assign("/cuotas/diaria?fecha=" + quotaDateOffset(data.date, 1));
        return;
      }
      setMessage(future ? "Cuota diaria programada." : "Cuota diaria guardada.");
      router.refresh();
    } catch (error) {
      setMessage(
        requestErrorMessage(error, "No se pudo guardar la cuota diaria.",
          "No se recibió confirmación. Recarga la vista para comprobar si se guardó el cambio."),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="w-full min-w-0 space-y-4">
      <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <form
          method="get"
          onSubmit={(event) => { event.preventDefault(); goToDate(dateDraft); }}
          className="flex flex-wrap items-end gap-2"
        >
          <label className="w-full sm:w-52">
            <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Fecha de la cuota
            </span>
            <input
              type="date"
              name="fecha"
              value={dateDraft}
              required
              disabled={busy}
              onChange={(event) => setDateDraft(event.target.value)}
              className="control-input h-10 min-w-0"
            />
          </label>
          <button
            type="submit"
            disabled={busy || !isDailyQuotaDate(dateDraft)}
            className={dateButtonClass + " h-10"}
          >
            Ver fecha
          </button>
          <button type="button" disabled={busy} onClick={() => goToDate(today)} className={dateButtonClass + " h-10"}>Hoy</button>
          <button type="button" disabled={busy} onClick={() => goToDate(tomorrow)} className={dateButtonClass + " h-10"}>Mañana</button>
          <Link
            href="/ventas/dia"
            className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-600 sm:ml-auto"
          >
            Día de venta
          </Link>
        </form>
        {dateDraft !== data.date ? <p className="mt-2 text-xs font-medium text-amber-700">Pulsa «Ver fecha» para cargar y editar la cuota del día elegido.</p> : null}
        <div className="mt-4 border-t border-slate-100 pt-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <button type="button" aria-label="Semana anterior" disabled={busy} onClick={() => goToDate(quotaDateOffset(data.date,-7))} className={dateButtonClass}>‹</button>
            <p className="min-w-0 text-center text-xs font-semibold text-slate-600">{formatDate(week[0])} – {formatDate(week[6])}</p>
            <button type="button" aria-label="Semana siguiente" disabled={busy} onClick={() => goToDate(quotaDateOffset(data.date,7))} className={dateButtonClass}>›</button>
          </div>
          <div ref={weekRef} className="relative flex min-w-0 max-w-full snap-x snap-proximity gap-2 overflow-x-auto overscroll-x-contain pb-2 lg:grid lg:grid-cols-7" role="group" aria-label="Cuotas de los días de la semana">
            {week.map((date,index) => {
              const selected = date === data.date;
              const values = selected ? data.quota?.values : weeklyValues.get(date);
              const registered = Boolean(values);
              return (
                <button key={date} type="button" disabled={busy} aria-pressed={selected}
                  aria-label={weekdayLabels[index]+" "+formatDate(date)+(values?" · AMT "+money(values.amt)+" · Láminas "+money(values.laminas)+" · SC+ "+money(values.scPlus):" · Sin cuota")+(date===today?" · Hoy":"")}
                  onClick={() => goToDate(date)}
                  className={`flex w-[132px] min-w-0 shrink-0 snap-start flex-col rounded-lg border p-2 text-left transition disabled:opacity-50 lg:w-auto lg:p-2 ${selected ? "border-indigo-500 bg-indigo-50" : "border-slate-200 bg-white hover:border-indigo-300"}`}>
                  <span className="flex min-w-0 items-center justify-between gap-1">
                    <span className="text-[10px] font-semibold text-slate-500">{weekdayLabels[index]}</span>
                    <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${registered ? "bg-emerald-500" : "bg-slate-200"}`} />
                  </span>
                  <span className="mt-0.5 flex items-baseline gap-1">
                    <span className={`text-lg font-bold tabular-nums ${selected ? "text-indigo-800" : "text-slate-800"}`}>{date.slice(8,10)}</span>
                    {date===today ? <span className="text-[9px] font-semibold text-indigo-600">Hoy</span> : null}
                  </span>
                  <span className="mt-1.5 flex w-full flex-1 flex-col gap-1 border-t border-slate-200/80 pt-1.5">
                    {values ? ([
                      ["AMT",values.amt,"text-indigo-700"],
                      ["Láminas",values.laminas,"text-slate-700"],
                      ["SC+",values.scPlus,"text-slate-700"],
                    ] as const).map(([label,amount,color]) => (
                      <span key={label} className="block min-w-0">
                        <span className="block text-[10px] font-medium leading-tight text-slate-500">{label}</span>
                        <span className={`block break-words text-xs font-bold leading-tight tabular-nums ${color}`}>{money(amount)}</span>
                      </span>
                    )) : <span className="flex flex-1 items-center justify-center py-4 text-center text-[11px] font-medium text-slate-400">Sin cuota asignada</span>}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="mt-1 text-[11px] text-slate-500">Importes en soles · Selecciona un día para crear o editar su cuota. <span className="lg:hidden">Desliza para ver toda la semana.</span></p>
        </div>
      </section>

      {/* Cuota (1/3) + avance de la fecha (2/3) */}
      <div className="grid gap-4 lg:grid-cols-3">
        <section className={`${cardClass} flex flex-col`}>
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Cuota del {formatDate(data.date)}
                {future ? <span className="ml-2 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">Futura</span> : null}
              </p>
              <p className="mt-0.5 text-xs text-slate-400">
                {data.quota?.journeyStatus === "cerrada"
                  ? "Puedes editar la cuota. El reporte conserva la meta del cierre."
                  : data.quota
                    ? "La cuota se puede actualizar aunque la jornada esté abierta."
                    : future ? "Programa la cuota antes de abrir la jornada de venta." : "Todavía no hay una cuota registrada para esta fecha."}
              </p>
            </div>

            {data.quota?.journeyId ? (
              <Link href={"/ventas/dias/" + data.quota.journeyId} className="text-xs font-semibold text-indigo-700 hover:underline">
                Ver jornada
              </Link>
            ) : null}
          </div>

          {message ? (
            <div
              role="status"
              className="mb-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600"
            >
              {message}
            </div>
          ) : null}

          <div className="space-y-3">
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-600">
                Cuota AMT
              </span>
              <input
                type="number"
                min="0"
                step="0.01"
                disabled={!canSave}
                value={amt}
                onChange={(event) => setAmt(event.target.value)}
                placeholder="S/ 0.00"
                className={inputClass}
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-600">
                Cuota Láminas
              </span>
              <input
                type="number"
                min="0"
                step="0.01"
                disabled={!canSave}
                value={laminas}
                onChange={(event) => setLaminas(event.target.value)}
                placeholder="S/ 0.00"
                className={inputClass}
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-medium text-slate-600">
                Cuota SC+
              </span>
              <input
                type="number"
                min="0"
                step="0.01"
                disabled={!canSave}
                value={scPlus}
                onChange={(event) => setScPlus(event.target.value)}
                placeholder="S/ 0.00"
                className={inputClass}
              />
            </label>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!canSave}
              onClick={() => void save()}
              className="h-10 min-w-0 flex-1 whitespace-nowrap rounded-lg bg-slate-900 px-5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400"
            >
              {saving
                ? "Guardando..."
                : data.quota
                  ? "Actualizar cuota"
                  : future ? "Programar cuota" : "Guardar cuota"}
            </button>

            {data.suggestion ? (
              <button
                type="button"
                disabled={!canSave}
                onClick={applySuggestion}
                className="inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-indigo-200 bg-indigo-50 px-4 text-sm font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-40"
              >
                <FontAwesomeIcon icon={faLightbulb} className="text-xs" />
                Usar sugerencia
              </button>
            ) : null}
          </div>

          <button type="button" disabled={!canSave} onClick={() => void save(true)} className="mt-2 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Guardar y siguiente día</button>

          {data.suggestion ? (
            <div className="mt-4 rounded-lg border border-indigo-100 bg-indigo-50/40 p-3">
              <p className="text-xs font-semibold text-indigo-800">
                Cuota sugerida · mes comercial
              </p>
              <p className="mt-0.5 text-[11px] text-indigo-500">
                {data.suggestion.label}. No se aplica automáticamente. {future ? "La sugerencia futura es provisional: las ventas aún no realizadas pueden cambiar el saldo." : ""}
              </p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {[
                  ["AMT", data.suggestion.values.amt],
                  ["Láminas", data.suggestion.values.laminas],
                  ["SC+", data.suggestion.values.scPlus],
                ].map(([label, value]) => (
                  <div
                    key={String(label)}
                    className="rounded-md bg-white px-2 py-1.5"
                  >
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                      {label}
                    </p>
                    <p className="mt-0.5 text-xs font-bold tabular-nums text-slate-800">
                      {money(Number(value))}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="mt-3 text-xs text-amber-700">
              No existe una sugerencia para esta fecha. Verifica que esté
              dentro de un mes comercial con su cuota mensual registrada.
            </p>
          )}
        </section>

        <section className={`${cardClass} flex flex-col lg:col-span-2`}>
          <div className="mb-3">
            <p className="text-sm font-semibold text-slate-900">
              Avance de la fecha
            </p>
            <p className="mt-0.5 text-xs text-slate-400">
              Se actualiza con las ventas confirmadas de la jornada.
            </p>
          </div>

          <div className="flex flex-1 flex-col justify-evenly gap-5">
            <SalesProgressBar
              label="AMT"
              icon={faCoins}
              progress={data.progress.amt}
              kind="money"
            />

            <div className="grid gap-5 md:grid-cols-2">
              <SalesProgressBar
                label="Láminas"
                icon={faLayerGroup}
                progress={data.progress.laminas}
                kind="money"
              />
              <SalesProgressBar
                label="SC+"
                icon={faShieldHalved}
                progress={data.progress.scPlus}
                kind="money"
              />
            </div>
          </div>
        </section>
      </div>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <p className="text-sm font-semibold text-slate-900">
            Cuotas registradas
          </p>
          <p className="text-[11px] text-slate-400">
            Selecciona una fecha para editar su cuota.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="bg-slate-50/70 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              <tr>
                <th className="border-b border-slate-200 px-4 py-3">Fecha</th>
                <th className="border-b border-slate-200 px-4 py-3 text-right">
                  AMT
                </th>
                <th className="border-b border-slate-200 px-4 py-3 text-right">
                  Láminas
                </th>
                <th className="border-b border-slate-200 px-4 py-3 text-right">
                  SC+
                </th>
                <th className="border-b border-slate-200 px-4 py-3">Origen</th>
                <th className="border-b border-slate-200 px-4 py-3">Estado</th>
                <th className="border-b border-slate-200 px-4 py-3 text-right">
                  Acción
                </th>
              </tr>
            </thead>
            <tbody>
              {data.history.map((row) => {
                const selected = row.date === data.date;

                return (
                  <tr
                    key={row.id}
                    className={selected ? "bg-indigo-50/40" : "hover:bg-slate-50/70"}
                  >
                    <td className="border-b border-slate-200 px-4 py-3.5 font-medium text-slate-800">
                      {formatDate(row.date)}
                      {row.date === today ? (
                        <span className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold uppercase text-emerald-700">
                          Hoy
                        </span>
                      ) : null}
                    </td>
                    <td className="border-b border-slate-200 px-4 py-3.5 text-right tabular-nums">
                      {money(row.values.amt)}
                    </td>
                    <td className="border-b border-slate-200 px-4 py-3.5 text-right tabular-nums">
                      {money(row.values.laminas)}
                    </td>
                    <td className="border-b border-slate-200 px-4 py-3.5 text-right tabular-nums">
                      {money(row.values.scPlus)}
                    </td>
                    <td className="border-b border-slate-200 px-4 py-3.5 text-xs text-slate-500">
                      {row.origin === "manual" ? "Manual" : "Apertura"}
                    </td>
                    <td className="border-b border-slate-200 px-4 py-3.5">
                      <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600">
                        {row.journeyStatus === "cerrada" ? "Día cerrado" : row.journeyStatus === "abierta" ? "Día abierto" : "Programada"}
                      </span>
                    </td>
                    <td className="border-b border-slate-200 px-4 py-3.5 text-right">
                      <Link
                        href={"/cuotas/diaria?fecha=" + row.date}
                        onClick={(event) => { if (busy) event.preventDefault(); }}
                        className="inline-flex h-8 items-center rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                      >
                        Editar
                      </Link>
                    </td>
                  </tr>
                );
              })}

              {data.history.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-4 py-12 text-center text-sm text-slate-400"
                  >
                    Todavía no hay cuotas diarias registradas.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}