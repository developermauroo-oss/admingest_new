"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ActionMessage } from "@/components/ui/action-message";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { requestErrorMessage, requestSignal } from "@/lib/request-feedback";
import {
  parseSettlementAmount,
  settlementMoney,
  settlementTotals,
  type SavedSettlement,
  type SettlementReadResult,
} from "@/features/ventas/domain/sales-day-settlement";

async function readSettlement(url: string, signal?: AbortSignal): Promise<SettlementReadResult> {
  const response = await fetch(url, { signal: requestSignal(30_000, signal), cache: "no-store" });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.message ?? "No se pudo cargar la liquidación.");
  }
  const result = await response.json();
  if (!result || typeof result !== "object" || !("saved" in result) || !("snapshot" in result)) {
    throw new SyntaxError("Respuesta de liquidación incompleta.");
  }
  return result;
}

export function SalesDaySettlementModal({
  journeyId,
  promoters,
  onClose,
}: {
  journeyId: string;
  promoters: string[];
  onClose: () => void;
}) {
  const url = "/api/ventas/jornada/liquidacion?jornada=" + encodeURIComponent(journeyId);
  const [result, setResult] = useState<SettlementReadResult | null>(null);
  const [promoter, setPromoter] = useState(promoters.length === 1 ? promoters[0] : "");
  const [notes, setNotes] = useState("");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [loadingEditor, setLoadingEditor] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const { saved, snapshot } = result ?? { saved: null, snapshot: null };

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const loaded = await readSettlement(url, controller.signal);
        if (!controller.signal.aborted) setResult(loaded);
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(requestErrorMessage(cause, "No se pudo cargar la liquidación."));
        }
      }
    }
    void load();
    return () => controller.abort();
  }, [url, loadAttempt]);

  const entries = snapshot?.methods.map((method) => ({
    ...method, collectedCents: parseSettlementAmount(draft[method.code] ?? ""),
  })) ?? [];
  const complete = entries.every(({ collectedCents }) => collectedCents !== null);
  const amounts = Object.fromEntries(entries.map(({ code, collectedCents }) => [code, collectedCents ?? 0]));
  const totals = snapshot ? settlementTotals(snapshot, amounts) : null;
  const needsReason = complete && totals?.hasDifference === true;

  async function editAmounts() {
    if (loadingEditor) return;
    setLoadingEditor(true);
    setError("");
    try {
      const loaded = await readSettlement(url + "&editar=1");
      if (!loaded.snapshot) throw new Error("No se pudo abrir la liquidación para editar.");
      setResult(loaded);
      setPromoter(loaded.saved?.promoter ?? (promoters.length === 1 ? promoters[0] : ""));
      setNotes(loaded.saved?.notes ?? "");
      setDraft(Object.fromEntries(loaded.snapshot.methods.map(({ code, expectedCents }) => {
        const cents = loaded.saved ? loaded.saved.amounts[code] : expectedCents;
        return [code, cents === undefined ? "" : (cents / 100).toFixed(2)];
      })));
      setEditing(true);
    } catch (cause) {
      setError(requestErrorMessage(cause, "No se pudo abrir la liquidación para editar."));
    } finally {
      setLoadingEditor(false);
    }
  }

  function closeForm() {
    if (saving) return;
    if (editing) {
      setError("");
      setEditing(false);
    } else {
      onClose();
    }
  }

  async function saveSettlement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!snapshot || !complete || saving) return;
    setError("");
    if (needsReason && !notes.trim()) {
      setError("Explica la diferencia para generar el PDF.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(url, {
        method: "POST",
        signal: requestSignal(),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          revision: saved?.revision ?? null,
          promoter, notes: needsReason ? notes : "", salesCents: snapshot.salesCents,
          methods: entries.map(({ code, expectedCents, collectedCents }) => ({ code, expectedCents, collectedCents })),
        }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.message ?? "No se pudo generar la liquidación.");
      }
      const updated: SavedSettlement = await response.json();
      setResult({ saved: updated, snapshot: null });
      setEditing(false);
    } catch (cause) {
      setError(requestErrorMessage(cause, "No se pudo generar la liquidación.",
        "No se recibió confirmación. Vuelve a abrir la liquidación para revisar si quedó guardada."));
    } finally {
      setSaving(false);
    }
  }

  if (result && !editing) {
    return (
      <Modal key="preview" open title={saved ? "Liquidación guardada" : "Liquidación preliminar"}
        onClose={onClose} maxWidthClassName="max-w-5xl">
        {error ? <ActionMessage className="mb-3" state={{ ok: false, message: error }} /> : null}
        {!saved ? <p className="mb-3 text-sm text-slate-600">La vista previa usa los pagos registrados. En Editar montos puedes confirmar el promotor y lo recaudado.</p> : null}
        <iframe
          title="PDF de liquidación de tiendas Samsung"
          src={`${url}&pdf=1&revision=${saved?.revision ?? 0}`}
          className="h-[65dvh] w-full rounded-lg border border-slate-200 bg-slate-50"
        />
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cerrar</Button>
          <Button onClick={editAmounts} disabled={loadingEditor}>{loadingEditor ? "Cargando…" : "Editar montos"}</Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal key="form" open confirmOnClose={Boolean(snapshot)} title={editing ? "Editar liquidación" : "Liquidación de tiendas Samsung"} onClose={closeForm}
      canClose={!saving} maxWidthClassName="max-w-3xl">
      {error ? <ActionMessage className="mb-3" state={{ ok: false, message: error }} /> : null}
      {!snapshot && !error ? <p role="status" className="text-sm text-slate-500">Cargando la liquidación…</p> : null}
      {!snapshot ? (
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="secondary" onClick={closeForm}>Cerrar</Button>
          {error ? (
            <Button onClick={() => {
              setError("");
              setLoadAttempt((attempt) => attempt + 1);
            }}>Volver a cargar</Button>
          ) : null}
        </div>
      ) : null}
      {snapshot ? (
        <form onSubmit={saveSettlement} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-600">
              Nombre del promotor<input className="control-input mt-1" required maxLength={85} list="liquidacion-promotores"
                value={promoter} onChange={(event) => setPromoter(event.target.value)} />
            </label>
            <datalist id="liquidacion-promotores">
              {[...new Set(promoters)].map((name) => <option value={name} key={name} />)}
            </datalist>
          </div>
          <section aria-label="Medios utilizados" className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {entries.length === 0 ? (
              <p className="p-3 text-sm text-slate-500">La jornada no registra pagos.</p>
            ) : entries.map(({ code, name, expectedCents, collectedCents }) => (
              <div key={code} className="grid gap-2 p-3 sm:grid-cols-[1fr_8rem] sm:items-start">
                <div className="text-xs text-slate-500">
                  <p className="text-sm font-semibold text-slate-800">{name}</p>
                  <p>Registrado {settlementMoney(expectedCents)}</p>
                  {collectedCents !== null && collectedCents !== expectedCents ? (
                    <p className="font-medium text-amber-700">Diferencia {settlementMoney(collectedCents - expectedCents)}</p>
                  ) : null}
                </div>
                <label className="text-xs text-slate-600">
                  Recaudado (S/)<input className="control-input mt-1" inputMode="decimal" required
                    aria-label={"Monto recaudado " + name} placeholder="0.00"
                    value={draft[code] ?? ""}
                    onChange={(event) => setDraft((current) => ({ ...current, [code]: event.target.value }))} />
                </label>
              </div>
            ))}
          </section>
          <dl className="grid grid-cols-3 gap-2 rounded-xl bg-slate-100 p-3 text-xs text-slate-600">
            {([
              ["Ventas totales", snapshot.salesCents],
              ["Total recaudado", complete ? totals?.collectedCents : undefined],
              ["Saldo", complete ? totals?.balanceCents : undefined],
            ] as const).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd className="mt-1 text-sm font-semibold tabular-nums text-slate-900">{value === undefined ? "—" : settlementMoney(value)}</dd>
              </div>
            ))}
          </dl>
          {needsReason ? (
            <ActionMessage tone="warning" state={{ ok: false, message: "Hay diferencias entre lo registrado y lo recaudado. Indica el sustento." }} />
          ) : null}
          {needsReason ? (
            <label className="block text-xs font-medium text-slate-600">
              Sustento de diferencias
              <textarea className="control-input mt-1 min-h-16" required maxLength={1000}
                value={notes} onChange={(event) => setNotes(event.target.value)} />
            </label>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={closeForm} disabled={saving}>{editing ? "Cancelar" : "Cerrar"}</Button>
            <Button type="submit" disabled={saving || !complete || !promoter.trim() || (needsReason && !notes.trim())}>
              {saving ? "Guardando…" : saved ? "Guardar cambios" : "Guardar y ver PDF"}
            </Button>
          </div>
        </form>
      ) : null}
    </Modal>
  );
}
