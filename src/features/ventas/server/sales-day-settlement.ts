import "server-only";

import type { SettlementSnapshot } from "@/features/ventas/domain/sales-day-settlement";
import { createClient } from "@/lib/supabase/server";

type SupabaseClient = Awaited<ReturnType<typeof createClient>>;

export class SettlementDayNotClosedError extends Error {}

async function allRows<Row>(
  page: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: unknown }>,
) {
  const rows: Row[] = [];
  const size = 500;
  for (let start = 0; ; start += size) {
    const { data, error } = await page(start, start + size - 1);
    if (error || !data) throw new Error("No se pudieron leer los pagos de la jornada.");
    rows.push(...data);
    if (data.length < size) return rows;
  }
}

export async function loadClosedSettlementDay(supabase: SupabaseClient, journeyId: string) {
  const { data: journey, error } = await supabase.from("jornadas_venta")
    .select("fecha, configurada, estado").eq("id", journeyId).maybeSingle();
  if (error) throw new Error("No se pudo leer la jornada.");
  if (journey && journey.estado !== "cerrada") {
    throw new SettlementDayNotClosedError("Cierra la jornada antes de generar la liquidación.");
  }
  return journey?.configurada ? journey : null;
}

export async function loadSalesDaySettlement(
  supabase: SupabaseClient,
  journeyId: string,
  date: string,
): Promise<SettlementSnapshot> {
  const [sales, payments, catalog] = await Promise.all([
    allRows((from, to) => supabase.from("ventas").select("id, total")
      .eq("jornada_id", journeyId).eq("estado", "confirmada").order("id").range(from, to)),
    allRows((from, to) => supabase.from("venta_pagos")
      .select("id, metodo, monto, ventas!inner(jornada_id, estado)")
      .eq("ventas.jornada_id", journeyId).eq("ventas.estado", "confirmada")
      .order("id").range(from, to)),
    supabase.from("metodos_pago").select("codigo, nombre, sort_order").order("sort_order"),
  ]);
  if (catalog.error) throw new Error("No se pudo leer el catálogo de pagos.");

  const expected = new Map<string, number>();
  for (const payment of payments) {
    const cents = Math.round(Number(payment.monto) * 100);
    if (cents <= 0) continue;
    expected.set(payment.metodo, (expected.get(payment.metodo) ?? 0) + cents);
  }
  const ordered = new Map((catalog.data ?? []).map((method) => [method.codigo, method.nombre]));
  // Los pagos históricos conservan su código aunque el medio ya no esté disponible.
  for (const code of expected.keys()) {
    if (!ordered.has(code)) ordered.set(code, code.replaceAll("_", " ").toUpperCase());
  }

  return {
    date,
    salesCents: sales.reduce((total, sale) => total + Math.round(Number(sale.total) * 100), 0),
    methods: [...ordered].flatMap(([code, name]) => {
      const expectedCents = expected.get(code);
      return expectedCents === undefined ? [] : [{ code, name, expectedCents }];
    }),
  };
}
