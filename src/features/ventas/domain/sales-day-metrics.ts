import type { SalesStaffMember } from "@/features/ventas/domain/types";

export const IGV_RATE = 0.18;

export type SummaryRow = {
  tickets: number;
  units: number;
  gross: number; // Total confirmado, incluido SC+.
  net: number; // Solo AMT y Láminas, sin IGV.
  avgTicket: number; // TK promedio = venta neta / tickets
  ar: number | null; // pendiente de definir
  eco: number | null; // pendiente de definir
};

export function buildSummaryRow(
  progress: { amt: { actual: number }; laminas: { actual: number } },
  totals: { amount: number; sales: number; units: number },
): SummaryRow {
  const baseWithTax = progress.amt.actual + progress.laminas.actual;
  const net = Math.round(baseWithTax / (1 + IGV_RATE) * 100) / 100;

  return {
    tickets: totals.sales,
    units: totals.units,
    gross: totals.amount,
    net,
    avgTicket: totals.sales > 0 ? net / totals.sales : 0,
    // AR y ECO: definir la fórmula y completar aquí.
    ar: null,
    eco: null,
  };
}

export function personSummaryRow(person: SalesStaffMember) {
  return buildSummaryRow(person.progress, {
    amount: person.total,
    sales: person.salesCount,
    units: person.units,
  });
}
