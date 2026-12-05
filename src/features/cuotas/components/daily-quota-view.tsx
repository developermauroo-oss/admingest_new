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
import { useState } from "react";
import { SalesProgressBar } from "@/features/ventas/components/sales-progress";
import type { DailyQuotaPageData } from "@/features/cuotas/domain/types";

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

export function DailyQuotaView({ data }: { data: DailyQuotaPageData }) {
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
  const [today] = useState(() =>
    new Date().toLocaleDateString("en-CA", { timeZone: "America/Lima" }),
  );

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

  async function save() {
    if (saving) return;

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

      setMessage("Cuota diaria guardada.");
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
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <form
          method="get"
          className="flex flex-col gap-2 sm:flex-row sm:items-end"
        >
          <label className="w-full sm:w-52">
            <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Fecha
            </span>
            <input
              type="date"
              name="fecha"
              defaultValue={data.date}
              className="control-input h-10"
            />
          </label>
          <button
            type="submit"
            className="h-10 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-600"
          >
            Ver fecha
          </button>
          <Link
            href="/ventas/dia"
            className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-600 sm:ml-auto"
          >
            Día de venta
          </Link>
        </form>
      </section>

      {/* Cuota (1/3) + avance de la fecha (2/3) */}
      <div className="grid gap-4 lg:grid-cols-3">
        <section className={`${cardClass} flex flex-col`}>
          <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Cuota del {formatDate(data.date)}
              </p>
              <p className="mt-0.5 text-xs text-slate-400">
                {data.quota?.journeyStatus === "cerrada"
                  ? "Puedes editar la cuota. El reporte conserva la meta del cierre."
                  : data.quota
                    ? "La cuota se puede actualizar aunque la jornada esté abierta."
                    : "Todavía no hay una cuota registrada para esta fecha."}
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
                disabled={saving}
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
                disabled={saving}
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
                disabled={saving}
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
              disabled={saving}
              onClick={save}
              className="h-10 min-w-0 flex-1 whitespace-nowrap rounded-lg bg-slate-900 px-5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400"
            >
              {saving
                ? "Guardando..."
                : data.quota
                  ? "Actualizar cuota"
                  : "Guardar cuota"}
            </button>

            {data.suggestion ? (
              <button
                type="button"
                disabled={saving}
                onClick={applySuggestion}
                className="inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border border-indigo-200 bg-indigo-50 px-4 text-sm font-medium text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-40"
              >
                <FontAwesomeIcon icon={faLightbulb} className="text-xs" />
                Usar sugerencia
              </button>
            ) : null}
          </div>

          {data.suggestion ? (
            <div className="mt-4 rounded-lg border border-indigo-100 bg-indigo-50/40 p-3">
              <p className="text-xs font-semibold text-indigo-800">
                Cuota sugerida · mes comercial
              </p>
              <p className="mt-0.5 text-[11px] text-indigo-500">
                {data.suggestion.label}. No se aplica automáticamente.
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