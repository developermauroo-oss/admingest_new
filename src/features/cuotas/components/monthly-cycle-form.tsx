"use client";

import { requestErrorMessage, requestSignal } from "@/lib/request-feedback";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Swal from "sweetalert2";
import {
  commercialEndDate,
  distributeMonthlyTargets,
  monthlyAmt,
} from "@/features/cuotas/domain/monthly-allocation";
import type {
  MonthlyCycleDetail,
  MonthlyCycleWeeks,
  MonthlyEligiblePerson,
} from "@/features/cuotas/domain/monthly-types";

function money(value: number) {
  return new Intl.NumberFormat("es-PE", {
    style: "currency",
    currency: "PEN",
  }).format(value);
}

function dateLabel(value: string) {
  const parts = value.split("-");
  return parts.length === 3
    ? parts[2] + "/" + parts[1] + "/" + parts[0]
    : value;
}

function numeric(value: string) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
}

const cardClass =
  "rounded-xl border border-slate-200 bg-white p-4 shadow-sm";

export function MonthlyCycleForm({
  today,
  people,
  selected,
}: {
  today: string;
  people: MonthlyEligiblePerson[];
  selected: MonthlyCycleDetail | null;
}) {
  const router = useRouter();
  const [startDate, setStartDate] = useState(selected?.startDate ?? today);
  const [weeks, setWeeks] = useState<MonthlyCycleWeeks>(selected?.weeks ?? 4);
  const commercialDays = weeks * 7;
  const endDate = commercialEndDate(startDate, weeks);
  const [hhpFp, setHhpFp] = useState(
    selected ? String(selected.targets.hhpFp) : "",
  );
  const [hhpMass, setHhpMass] = useState(
    selected ? String(selected.targets.hhpMass) : "",
  );
  const [tabs, setTabs] = useState(
    selected ? String(selected.targets.tabs) : "",
  );
  const [acc, setAcc] = useState(selected ? String(selected.targets.acc) : "");
  const [scPlus, setScPlus] = useState(
    selected ? String(selected.targets.scPlus) : "",
  );
  const [laminas, setLaminas] = useState(
    selected ? String(selected.targets.laminas) : "",
  );
  const [arPct, setArPct] = useState(
    selected ? String(selected.targets.arPct) : "",
  );
  const [tradeInUnits, setTradeInUnits] = useState(
    selected ? String(selected.targets.tradeInUnits) : "0",
  );
  const [ecoPct, setEcoPct] = useState(
    selected ? String(selected.targets.ecoPct) : "",
  );
  const [days, setDays] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      people.map((person) => [
        person.id,
        selected?.sellers.find((seller) => seller.id === person.id)?.days ??
        (selected ? 0 : commercialDays),
      ]),
    ),
  );
  const [saving, setSaving] = useState(false);
  const existingIds = new Set(selected?.sellers.map((seller) => seller.id) ?? []);
  function showError(message: string) {
    return Swal.fire({ icon: "error", title: "No se pudo guardar la cuota", text: message, width: 360, confirmButtonText: "Aceptar" });
  }
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const base = { hhpFp: numeric(hhpFp), hhpMass: numeric(hhpMass), tabs: numeric(tabs), acc: numeric(acc) };
  const targets = {
    ...base,
    amt: monthlyAmt(base),
    scPlus: numeric(scPlus),
    laminas: numeric(laminas),
    arPct: numeric(arPct),
    ecoPct: numeric(ecoPct),
    tradeInUnits: numeric(tradeInUnits),
  };
  const weightedPeople = people.map((person) => ({
    id: person.id,
    days: days[person.id] ?? (selected ? 0 : commercialDays),
  })).filter((person) => !selected || existingIds.has(person.id) || person.days > 0);

  const totalPersonDays = weightedPeople.reduce(
    (sum, person) => sum + person.days,
    0,
  );

  const allocations = distributeMonthlyTargets(targets, weightedPeople);

  /**
   * Desglose por línea de cada persona. Usa el valor que entrega la
   * distribución si existe; si no, reparte el AMT individual según la mezcla
   * de cuotas del ciclo, así la suma siempre cuadra con su AMT.
   */
  function lines(personId: string) {
    const allocation = allocations[personId] as unknown as
      | Record<string, unknown>
      | undefined;
    const amt = typeof allocation?.amt === "number" ? allocation.amt : 0;
    const pick = (key: "hhpFp" | "hhpMass" | "tabs" | "acc") => {
      const value = allocation?.[key];
      if (typeof value === "number") return value;
      return targets.amt > 0 ? amt * (targets[key] / targets.amt) : 0;
    };
    return {
      amt,
      hhpFp: pick("hhpFp"),
      hhpMass: pick("hhpMass"),
      tabs: pick("tabs"),
      acc: pick("acc"),
    };
  }

  function changeWeeks(next: MonthlyCycleWeeks) {
    const oldCommercialDays = commercialDays;
    const nextCommercialDays = next * 7;
    setWeeks(next);
    setDays((current) =>
      Object.fromEntries(
        people.map((person) => {
          const previous = current[person.id] ?? (selected ? 0 : oldCommercialDays);
          return [
            person.id,
            previous === oldCommercialDays
              ? nextCommercialDays
              : Math.min(previous, nextCommercialDays),
          ];
        }),
      ),
    );
  }

  async function copySummary(person: MonthlyEligiblePerson) {
    const allocation = allocations[person.id];
    const line = lines(person.id);
    const personDays = days[person.id] ?? (selected ? 0 : commercialDays);
    const text = [
      `${person.name} · Cuota mensual`,
      `Ciclo: ${dateLabel(startDate)}${endDate ? " al " + dateLabel(endDate) : ""} (${personDays} días)`,
      `AMT: ${money(line.amt)}`,
      `HHP FP: ${money(line.hhpFp)}`,
      `HHP MASS: ${money(line.hhpMass)}`,
      `TABS: ${money(line.tabs)}`,
      `ACC: ${money(line.acc)}`,
      `SC+: ${money(allocation?.scPlus ?? 0)}`,
      `Láminas: ${money(allocation?.laminas ?? 0)}`,
      `AR: ${(allocation?.arPct ?? targets.arPct).toFixed(2)}%`,
      `ECO: ${(allocation?.ecoPct ?? targets.ecoPct).toFixed(2)}%`,
      `Trade-in: ${allocation?.tradeInUnits ?? 0} und.`,
    ].join("\n");

    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(person.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      await Swal.fire({ icon: "error", title: "No se pudo copiar", text: "No se pudo copiar el resumen.", width: 360, confirmButtonText: "Aceptar" });
    }
  }

  async function save() {
    if (saving) return;
    if (!startDate) {
      await showError("Selecciona la fecha de inicio.");
      return;
    }

    if (people.length === 0) {
      await showError("No hay personal activo habilitado para vender.");
      return;
    }

    if (!Number.isInteger(targets.tradeInUnits) || targets.tradeInUnits < 0) {
      await showError("Trade-in debe ser una cuota entera de unidades HHP FP.");
      return;
    }

    if ([hhpFp, hhpMass, tabs, acc, scPlus, laminas, arPct, ecoPct, tradeInUnits].some((value) => !Number.isFinite(Number(value)) || Number(value) < 0)) {
      await showError("Las cuotas deben ser números no negativos.");
      return;
    }
    if (targets.arPct > 100 || targets.ecoPct > 100) {
      await showError("AR y ECO deben estar entre 0% y 100%.");
      return;
    }
    if (totalPersonDays <= 0) {
      await showError("La suma de días del equipo debe ser mayor a cero.");
      return;
    }

    const invalid = weightedPeople.find(
      (person) =>
        !Number.isInteger(person.days) ||
        person.days < 0 ||
        person.days > commercialDays,
    );

    if (invalid) {
      await showError("Revisa los días planificados del equipo.");
      return;
    }

    setSaving(true);


    try {
      const response = await fetch("/api/cuotas/mensual", {
        signal: requestSignal(),
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cycleId: selected?.id ?? null,
          startDate,
          weeks,
          hhpFp: targets.hhpFp,
          hhpMass: targets.hhpMass,
          tabs: targets.tabs,
          acc: targets.acc,
          scPlus: targets.scPlus,
          laminas: targets.laminas,
          arPct: targets.arPct,
          ecoPct: targets.ecoPct,
          tradeInUnits: targets.tradeInUnits,
          people: weightedPeople.map((person) => ({
            personId: person.id,
            days: person.days,
          })),
        }),
      });

      const payload = (await response.json()) as {
        id?: string;
        message?: string;
      };

      if (!response.ok || !payload.id || (selected && payload.id !== selected.id)) {
        throw new Error(payload.message ?? "No se pudo guardar el ciclo.");
      }

      const result = await Swal.fire({ icon: "success", title: selected ? "Cuota actualizada" : "Cuota guardada", text: "Los cambios se verificaron en la base de datos.", width: 360, confirmButtonText: "Aceptar", showDenyButton: true, denyButtonText: "Ver seguimiento", denyButtonColor: "#334155" });
      const destination = result.isDenied ? "/cuotas/seguimiento-mensual" : "/cuotas/mensual";
      window.location.assign(destination + "?ciclo=" + encodeURIComponent(payload.id));
    } catch (error) {
      await showError(
        requestErrorMessage(error, "No se pudo guardar la cuota mensual.",
          "No se recibió confirmación. Recarga la vista para comprobar si se guardó el cambio."),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Fila 1: ciclo (1/3) + cuota de ventas (2/3) */}
      <div className="grid gap-4 lg:grid-cols-3">
        <section className={`${cardClass} flex flex-col`}>
          <CardHeader
            title={selected ? "Editar cuota mensual" : "Nueva cuota mensual"}
            action={
              selected ? (
                <button
                  type="button"
                  onClick={() => router.push("/cuotas/mensual")}
                  className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
                >
                  Nuevo
                </button>
              ) : null
            }
          />
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <FieldLabel>Fecha de inicio</FieldLabel>
              <input
                type="date"
                value={startDate}
                onChange={(event) => setStartDate(event.target.value)}
                className="control-input h-10"
              />
            </label>
            <label className="block">
              <FieldLabel>Duración</FieldLabel>
              <select
                value={weeks}
                onChange={(event) =>
                  changeWeeks(Number(event.target.value) === 5 ? 5 : 4)
                }
                className="control-input h-10"
              >
                <option value={4}>4 semanas · 28 días</option>
                <option value={5}>5 semanas · 35 días</option>
              </select>
            </label>
            <div className="col-span-2">
              <FieldLabel>Final</FieldLabel>
              <div className="flex h-10 items-center rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm font-medium text-slate-700">
                {endDate ? dateLabel(endDate) : "—"}
              </div>
            </div>
          </div>
          <p className="mt-auto pt-3 text-[11px] text-slate-400">
            El día inicial cuenta como día 1; el final se calcula solo.
          </p>
        </section>

        <section className={`${cardClass} flex flex-col lg:col-span-2`}>
          <CardHeader title="Cuota de ventas" />
          <div className="flex flex-1 flex-col justify-between gap-3">
            <div className="flex flex-1 items-center justify-between rounded-lg bg-indigo-50 px-4 py-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-600">
                  AMT total
                </p>
                <p className="mt-0.5 text-xs text-indigo-500">
                  Suma automática de las cuatro líneas
                </p>
              </div>
              <p className="text-2xl font-bold tabular-nums text-indigo-700">
                {money(targets.amt)}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
              <QuotaInput label="HHP FP · S/Z" value={hhpFp} onChange={setHhpFp} />
              <QuotaInput
                label="HHP MASS · A"
                value={hhpMass}
                onChange={setHhpMass}
              />
              <QuotaInput label="TABS" value={tabs} onChange={setTabs} />
              <QuotaInput label="ACC" value={acc} onChange={setAcc} />
            </div>
          </div>
        </section>
      </div>

      {/* Fila 2: láminas y SC+ (1/3) + gestión (2/3) */}
      <div className="grid gap-4 lg:grid-cols-3">
        <section className={cardClass}>
          <CardHeader title="Láminas y SC+" />
          <div className="grid grid-cols-2 gap-3">
            <QuotaInput label="Láminas" value={laminas} onChange={setLaminas} />
            <QuotaInput label="SC+" value={scPlus} onChange={setScPlus} />
          </div>
        </section>

        <section className={`${cardClass} lg:col-span-2`}>
          <CardHeader title="Cuota de gestión" />
          <div className="grid gap-3 sm:grid-cols-3">
            <QuotaInput label="AR %" value={arPct} onChange={setArPct} percent />
            <QuotaInput label="ECO %" value={ecoPct} onChange={setEcoPct} percent />
            <QuotaInput
              label="Trade-in · unidades HHP FP"
              value={tradeInUnits}
              onChange={setTradeInUnits}
              units
            />
          </div>
        </section>
      </div>

      {/* Equipo: una ficha por colaborador */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Cuota por colaborador
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Cada ficha muestra lo que le corresponde según sus días ({commercialDays}{" "}
              por defecto).
            </p>
          </div>
        </div>

        {people.length === 0 ? (
          <div className={`${cardClass} py-12 text-center text-sm text-slate-400`}>
            No hay personal activo con capacidad de venta.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {people.map((person) => {
              const personDays = days[person.id] ?? (selected ? 0 : commercialDays);
              const allocation = allocations[person.id];
              const line = lines(person.id);
              const share =
                totalPersonDays > 0 ? (personDays / totalPersonDays) * 100 : 0;

              return (
                <article
                  key={person.id}
                  className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-sm"
                >
                  <header className="flex items-start gap-3 border-b border-slate-100 p-4">
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-slate-900 text-xs font-semibold text-white">
                      {initials(person.name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">
                        {person.name}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        {person.role}
                        {person.employmentState === "vacaciones"
                          ? " · Vacaciones"
                          : ""}
                      </p>
                    </div>
                    <label className="shrink-0 text-center">
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                        Días
                      </span>
                      <input
                        type="number"
                        min="0"
                        max={commercialDays}
                        step="1"
                        value={personDays}
                        onChange={(event) =>
                          setDays((current) => ({
                            ...current,
                            [person.id]: Math.max(
                              0,
                              Math.min(
                                commercialDays,
                                Math.round(Number(event.target.value) || 0),
                              ),
                            ),
                          }))
                        }
                        className="control-input mt-0.5 h-8 w-16 text-center text-sm"
                      />
                    </label>
                  </header>

                  <div className="space-y-4 p-4">
                    <div>
                      <div className="flex items-end justify-between">
                        <div>
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                            Cuota AMT
                          </p>
                          <p className="text-2xl font-bold tabular-nums text-slate-900">
                            {money(line.amt)}
                          </p>
                        </div>
                        <p className="text-xs font-medium tabular-nums text-slate-500">
                          {share.toFixed(1)}% del equipo
                        </p>
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-indigo-500 transition-all"
                          style={{ width: `${Math.min(100, share)}%` }}
                        />
                      </div>
                    </div>

                    <dl className="divide-y divide-slate-100 text-sm">
                      <Row label="HHP FP" value={money(line.hhpFp)} />
                      <Row label="HHP MASS" value={money(line.hhpMass)} />
                      <Row label="TABS" value={money(line.tabs)} />
                      <Row label="ACC" value={money(line.acc)} />
                      <Row label="SC+" value={money(allocation?.scPlus ?? 0)} />
                      <Row label="Láminas" value={money(allocation?.laminas ?? 0)} />
                    </dl>

                    <div className="grid grid-cols-3 gap-2">
                      <Chip
                        label="AR"
                        value={`${(allocation?.arPct ?? targets.arPct).toFixed(2)}%`}
                      />
                      <Chip
                        label="ECO"
                        value={`${(allocation?.ecoPct ?? targets.ecoPct).toFixed(2)}%`}
                      />
                      <Chip
                        label="Trade-in"
                        value={`${allocation?.tradeInUnits ?? 0} und.`}
                      />
                    </div>
                  </div>

                  <footer className="mt-auto border-t border-slate-100 px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => copySummary(person)}
                      className="w-full rounded-lg py-1.5 text-xs font-semibold text-indigo-600 transition hover:bg-indigo-50"
                    >
                      {copiedId === person.id ? "Resumen copiado" : "Copiar resumen"}
                    </button>
                  </footer>
                </article>
              );
            })}
          </div>
        )}

        {/* Barra de acción bajo el equipo */}
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 px-4 py-3 shadow-lg backdrop-blur">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-slate-500">
            <span>
              Ciclo{" "}
              <b className="font-semibold tabular-nums text-slate-800">
                {dateLabel(startDate)}
                {endDate ? " → " + dateLabel(endDate) : ""}
              </b>
            </span>
            <span>
              AMT total{" "}
              <b className="font-semibold tabular-nums text-slate-800">
                {money(targets.amt)}
              </b>
            </span>
            <span className="tabular-nums">
              {people.length} personas · {totalPersonDays} jornadas
            </span>
          </div>
          <button
            type="button"
            disabled={saving || people.length === 0}
            onClick={save}
            className="h-10 whitespace-nowrap rounded-lg bg-slate-900 px-6 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400"
          >
            {saving
              ? "Guardando..."
              : selected
                ? "Actualizar cuota mensual"
                : "Guardar cuota mensual"}
          </button>
        </div>
      </section>
    </div>
  );
}

function CardHeader({
  title,
  action,
}: {
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex min-h-7 items-center justify-between gap-2">
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      {action}
    </div>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="mb-1.5 block text-xs font-medium text-slate-600">
      {children}
    </span>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-1.5">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="font-medium tabular-nums text-slate-800">{value}</dd>
    </div>
  );
}

function Chip({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-slate-50 px-2 py-2 text-center">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
        {label}
      </p>
      <p className="mt-0.5 text-xs font-semibold tabular-nums text-slate-800">
        {value}
      </p>
    </div>
  );
}

function QuotaInput({
  label,
  value,
  onChange,
  percent = false,
  units = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  percent?: boolean;
  units?: boolean;
}) {
  return (
    <label className="block">
      <FieldLabel>{label}</FieldLabel>
      <input
        type="number"
        min="0"
        max={percent ? "100" : undefined}
        step={units ? "1" : "0.01"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={units ? "0 und." : percent ? "0.00%" : "S/ 0.00"}
        className="control-input h-10"
      />
    </label>
  );
}
