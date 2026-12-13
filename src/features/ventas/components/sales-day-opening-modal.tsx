"use client";

import { requestErrorMessage, requestSignal } from "@/lib/request-feedback";

import { faLightbulb } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import type {
  DailyQuotaSuggestion,
  DailyQuotaValues,
} from "@/features/cuotas/domain/types";
import type { SalesPersonOption } from "@/features/ventas/domain/types";
import {
  distributeSalesQuotas,
  formatStoreTime,
  minutesInStore,
  PDV_CLOSE,
  PDV_OPEN,
} from "@/features/ventas/domain/daily-allocation";

type TeamSelection = {
  selected: boolean;
  sellsToday: boolean;
  scheduledTime: string;
  scheduledEnd: string;
};

const money = new Intl.NumberFormat("es-PE", { style: "currency", currency: "PEN" });

const times = Array.from({ length: 21 }, (_, index) => {
  const minutes = 9 * 60 + index * 30;
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return String(hour).padStart(2, "0") + ":" + String(minute).padStart(2, "0");
});

async function postJson(path: string, body: unknown) {
  const response = await fetch(path, {
    signal: requestSignal(),
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  const payload = (await response.json()) as { message?: string };

  if (!response.ok) {
    throw new Error(payload.message ?? "No se pudo abrir la jornada.");
  }
}

export function SalesDayOpeningModal({
  open,
  date,
  people,
  initialQuota,
  suggestion,
  onClose,
  onSaved,
}: {
  open: boolean;
  date: string;
  people: SalesPersonOption[];
  initialQuota: DailyQuotaValues | null;
  suggestion: DailyQuotaSuggestion | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [quotaAmt, setQuotaAmt] = useState(
    initialQuota ? String(initialQuota.amt) : "",
  );
  const [quotaLaminas, setQuotaLaminas] = useState(
    initialQuota ? String(initialQuota.laminas) : "",
  );
  const [quotaScPlus, setQuotaScPlus] = useState(
    initialQuota ? String(initialQuota.scPlus) : "",
  );
  const [team, setTeam] = useState<Record<string, TeamSelection>>({});
  const [byHours, setByHours] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  function selectionFor(person: SalesPersonOption) {
    return (
      team[person.id] ?? {
        selected: false,
        sellsToday: person.canSell,
        scheduledTime: person.plannedStart ?? PDV_OPEN,
        scheduledEnd: person.plannedEnd ?? "",
      }
    );
  }

  const selected = people
    .map((person) => ({ person, selection: selectionFor(person) }))
    .filter(({ selection }) => selection.selected);
  const sellers = selected.filter(({ person, selection }) => person.canSell && selection.sellsToday);
  const selectedCount = selected.length;
  const quotaFields = [
    { key: "amt", label: "AMT", input: quotaAmt },
    { key: "laminas", label: "Láminas", input: quotaLaminas },
    { key: "scPlus", label: "SC+", input: quotaScPlus },
  ] as const;
  const validAmount = (input: string) =>
    input.trim() !== "" && Number.isFinite(Number(input)) && Number(input) >= 0;
  const previewAmount = (input: string) => validAmount(input) ? Number(input) : 0;
  const weights = sellers.map(({ person, selection }) => ({
    id: person.id,
    minutesInStore: byHours ? minutesInStore(selection.scheduledTime, selection.scheduledEnd) || 0 : null,
  }));
  const previewReady = weights.every(({ minutesInStore }) => minutesInStore !== 0);
  const preview = distributeSalesQuotas(
    {
      amt: previewAmount(quotaAmt),
      laminas: previewAmount(quotaLaminas),
      scPlus: previewAmount(quotaScPlus),
    },
    weights,
  );

  function patchPerson(
    person: SalesPersonOption,
    patch: Partial<TeamSelection>,
  ) {
    const current = selectionFor(person);
    setTeam((value) => ({
      ...value,
      [person.id]: { ...current, ...patch },
    }));
  }

  async function save() {
    if (
      quotaAmt.trim() === "" ||
      quotaLaminas.trim() === "" ||
      quotaScPlus.trim() === ""
    ) {
      setError("Ingresa las tres cuotas del día.");
      return;
    }

    const amt = Number(quotaAmt);
    const laminas = Number(quotaLaminas);
    const scPlus = Number(quotaScPlus);

    if (
      !Number.isFinite(amt) ||
      !Number.isFinite(laminas) ||
      !Number.isFinite(scPlus) ||
      amt < 0 ||
      laminas < 0 ||
      scPlus < 0
    ) {
      setError("Ingresa correctamente las tres cuotas del día.");
      return;
    }

    if (selected.length === 0) {
      setError("Selecciona al menos una persona disponible.");
      return;
    }

    if (byHours && selected.some(({ selection }) =>
      !(minutesInStore(selection.scheduledTime, selection.scheduledEnd) > 0),
    )) {
      setError("Revisa que cada persona seleccionada tenga tiempo en tienda entre las 10:00 y las 22:00.");
      return;
    }

    if (sellers.length === 0 && (amt > 0 || laminas > 0 || scPlus > 0)) {
      setError("Marca «Vende hoy» para al menos una persona y así poder repartir la cuota.");
      return;
    }

    if (
      selected.some(
        ({ person }) =>
          !person.active || person.employmentState === "vacaciones",
      )
    ) {
      setError("No puedes programar personal inactivo o de vacaciones.");
      return;
    }

    setSaving(true);
    setError("");

    try {
      await postJson("/api/ventas/jornada/abrir", {
        date,
        quotaAmt: amt,
        quotaLaminas: laminas,
        quotaScPlus: scPlus,
        team: selected.map(({ person, selection }) => ({
          personId: person.id,
          scheduledTime: byHours ? selection.scheduledTime : person.plannedStart ?? "09:00",
          ...(byHours ? { scheduledEnd: selection.scheduledEnd } : {}),
          sellsToday: person.canSell ? selection.sellsToday : false,
        })),
      });

      onSaved();
    } catch (saveError) {
      setError(
        requestErrorMessage(saveError, "No se pudo abrir la jornada.",
          "No se recibió confirmación. Recarga la jornada para comprobar si se abrió."),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      confirmOnClose
      title="Apertura del día"
      description="Define cuotas y personal disponible. Al abrir el día, todo el equipo seleccionado inicia automáticamente su jornada."
      onClose={onClose}
      canClose={!saving}
      maxWidthClassName={byHours ? "max-w-6xl" : "max-w-5xl"}
    >
      <div className="space-y-5">
        {error ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700">
            {error}
          </div>
        ) : null}

        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2.5">
          <div>
            <p className="text-xs font-semibold text-slate-700">
              {initialQuota ? "Cuota diaria registrada" : "Sin cuota diaria registrada"}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {initialQuota
                ? "Se aplicarán los importes de Cuotas → Cuota diaria."
                : "Los importes quedarán guardados en Cuotas → Cuota diaria al abrir la jornada."}
            </p>
          </div>

          {!initialQuota && suggestion ? (
            <button
              type="button"
              onClick={() => {
                setQuotaAmt(String(suggestion.values.amt));
                setQuotaLaminas(String(suggestion.values.laminas));
                setQuotaScPlus(String(suggestion.values.scPlus));
              }}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-indigo-200 bg-white px-3 text-xs font-semibold text-indigo-700"
            >
              <FontAwesomeIcon icon={faLightbulb} className="text-[10px]" />
              Usar sugerencia
            </button>
          ) : null}
        </div>

        {!initialQuota && suggestion ? (
          <p className="-mt-2 text-[10px] text-slate-400">
            Sugerencia del mes comercial: {suggestion.label}. Solo rellena los campos; no guarda ni abre el día.
          </p>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-3">
          <label>
            <span className="mb-1.5 block text-xs font-medium text-slate-600">
              Cuota AMT
            </span>
            <input
              type="number"
              min="0"
              step="0.01"
              required
              readOnly={Boolean(initialQuota)}
              value={quotaAmt}
              onChange={(event) => setQuotaAmt(event.target.value)}
              placeholder="S/ 0.00"
              className="control-input h-10"
            />
          </label>

          <label>
            <span className="mb-1.5 block text-xs font-medium text-slate-600">
              Cuota Láminas
            </span>
            <input
              type="number"
              min="0"
              step="0.01"
              required
              readOnly={Boolean(initialQuota)}
              value={quotaLaminas}
              onChange={(event) => setQuotaLaminas(event.target.value)}
              placeholder="S/ 0.00"
              className="control-input h-10"
            />
          </label>

          <label>
            <span className="mb-1.5 block text-xs font-medium text-slate-600">
              Cuota SC+
            </span>
            <input
              type="number"
              min="0"
              step="0.01"
              required
              readOnly={Boolean(initialQuota)}
              value={quotaScPlus}
              onChange={(event) => setQuotaScPlus(event.target.value)}
              placeholder="S/ 0.00"
              className="control-input h-10"
            />
          </label>
        </div>

        <section>
          <fieldset className="mb-4 rounded-xl border border-slate-200 px-3 py-2.5">
            <legend className="px-1 text-xs font-semibold text-slate-700">Reparto de cuota</legend>
            <div className="flex flex-wrap gap-4 text-sm text-slate-700">
              <label className="flex items-center gap-2">
                <input type="radio" name="reparto-cuota" checked={!byHours} onChange={() => setByHours(false)} className="accent-indigo-600" />
                Equitativo
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="reparto-cuota" checked={byHours} onChange={() => setByHours(true)} className="accent-indigo-600" />
                Por horas en tienda
              </label>
            </div>
            {byHours ? (
              <p className="mt-1 text-xs text-slate-500">
                Se cuenta el tiempo del turno entre las {PDV_OPEN} y las {PDV_CLOSE}.
              </p>
            ) : null}
          </fieldset>
          <div className="mb-2 flex items-center justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-[0.06em] text-slate-500">
              Personal disponible
            </p>
            <span className="text-xs tabular-nums text-slate-400">
              {selectedCount} seleccionados
            </span>
          </div>

          {people.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-200 p-3 text-sm text-slate-500">
              No hay personal asignado a tu equipo para programar la jornada.
            </p>
          ) : null}

          {people.length > 0 ? (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="overflow-x-auto">
                <table
                  className={
                    "w-full text-left text-sm [&_td]:border-l [&_td]:border-slate-200 [&_th]:border-l [&_th]:border-slate-200 [&_td:first-child]:border-l-0 [&_th:first-child]:border-l-0 " +
                    (byHours ? "min-w-[1080px]" : "min-w-[760px]")
                  }
                >
                  <thead className="border-b border-slate-300 bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3 py-3 text-center">Disp.</th>
                      <th className="min-w-52 px-3 py-3">Colaborador</th>
                      <th className="px-3 py-3 text-center">Vende hoy</th>
                      {byHours ? (
                        <>
                          <th className="px-3 py-3 text-center">Ingreso</th>
                          <th className="px-3 py-3 text-center">Salida</th>
                          <th className="px-3 py-3 text-center">En tienda</th>
                        </>
                      ) : null}
                      {quotaFields.map(({ key, label }) => (
                        <th key={key} className="px-3 py-3 text-right">
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {people.map((person) => {
                      const selection = selectionFor(person);
                      const personalQuota = preview[person.id];
                      const duration =
                        minutesInStore(selection.scheduledTime, selection.scheduledEnd) || 0;
                      const timeOptions =
                        person.plannedStart && !times.includes(person.plannedStart)
                          ? [...times, person.plannedStart].sort()
                          : times;
                      const eligible =
                        person.active && person.employmentState === "activo";
                      const on = selection.selected;

                      return (
                        <tr
                          key={person.id}
                          className={
                            "transition " +
                            (on ? "bg-indigo-50/40" : "hover:bg-slate-50/60") +
                            (!eligible ? " opacity-55" : "")
                          }
                        >
                          <td className="px-3 py-2.5 text-center">
                            <input
                              type="checkbox"
                              checked={on}
                              disabled={!eligible}
                              aria-label={"Disponible: " + person.name}
                              onChange={() => patchPerson(person, { selected: !on })}
                              className="size-4 accent-indigo-600"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              disabled={!eligible}
                              onClick={() => patchPerson(person, { selected: !on })}
                              className="text-left disabled:cursor-not-allowed"
                            >
                              <p className="font-semibold text-slate-900">{person.name}</p>
                              <p className="mt-0.5 text-xs text-slate-500">
                                {person.role}
                                {!person.active
                                  ? " · Inactivo"
                                  : person.employmentState === "vacaciones"
                                    ? " · Vacaciones"
                                    : person.canSell
                                      ? " · Puede vender"
                                      : " · No vende"}
                              </p>
                            </button>
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <input
                              type="checkbox"
                              disabled={!on || !person.canSell}
                              checked={person.canSell ? selection.sellsToday : false}
                              aria-label={"Vende hoy: " + person.name}
                              onChange={(event) =>
                                patchPerson(person, { sellsToday: event.target.checked })
                              }
                              className="size-4 accent-indigo-600"
                            />
                          </td>
                          {byHours ? (
                            <>
                              <td className="px-3 py-2.5 text-center">
                                {on ? (
                                  <select
                                    value={selection.scheduledTime}
                                    onChange={(event) =>
                                      patchPerson(person, { scheduledTime: event.target.value })
                                    }
                                    className="control-input mx-auto h-8 w-24 text-xs"
                                  >
                                    {timeOptions.map((time) => (
                                      <option key={time} value={time}>
                                        {time}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-center">
                                {on ? (
                                  <input
                                    type="time"
                                    value={selection.scheduledEnd}
                                    onChange={(event) =>
                                      patchPerson(person, { scheduledEnd: event.target.value })
                                    }
                                    className="control-input mx-auto h-8 w-28 text-xs"
                                  />
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                              <td className="px-3 py-2.5 text-center text-xs font-semibold tabular-nums text-slate-700">
                                {on && duration > 0 ? formatStoreTime(duration) : "—"}
                              </td>
                            </>
                          ) : null}
                          {quotaFields.map(({ key, input }) => (
                            <td
                              key={key}
                              className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900"
                            >
                              {on && personalQuota && validAmount(input) && previewReady ? (
                                money.format(personalQuota[key])
                              ) : (
                                <span className="font-normal text-slate-300">—</span>
                              )}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="border-t border-slate-300 bg-slate-50 text-slate-900">
                    <tr>
                      <td
                        colSpan={2}
                        className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-slate-500"
                      >
                        Total repartido · {sellers.length}{" "}
                        {sellers.length === 1 ? "vendedor" : "vendedores"}
                      </td>
                      <td />
                      {byHours ? (
                        <>
                          <td />
                          <td />
                          <td />
                        </>
                      ) : null}
                      {quotaFields.map(({ key, input }) => (
                        <td
                          key={key}
                          className="px-3 py-2.5 text-right font-bold tabular-nums"
                        >
                          {validAmount(input) && previewReady && sellers.length > 0
                            ? money.format(
                                sellers.reduce(
                                  (sum, { person }) => sum + (preview[person.id]?.[key] ?? 0),
                                  0,
                                ),
                              )
                            : "—"}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          ) : null}
        </section>

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="h-10 rounded-lg border border-slate-200 px-4 text-sm font-medium text-slate-600"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={save}
            disabled={saving || selectedCount === 0}
            className="h-10 rounded-lg bg-slate-900 px-5 text-sm font-semibold text-white disabled:opacity-50"
          >
            {saving ? "Abriendo..." : "Abrir día"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
