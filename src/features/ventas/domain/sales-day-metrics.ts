import type { SalesMetricProgress, SalesProgress, SalesStaffMember } from "@/features/ventas/domain/types";

export const IGV_RATE = 0.18;

export function totalSalesProgress({ amt, laminas, scPlus }: SalesProgress): SalesMetricProgress {
  const actual = amt.actual + laminas.actual + scPlus.actual;
  const target = amt.target + laminas.target + scPlus.target;
  return { actual, target, percent: target > 0 ? (actual / target) * 100 : 0 };
}

export function salesAttachRate(attachedUnits: number, deviceUnits: number) {
  return deviceUnits > 0 ? (attachedUnits / deviceUnits) * 100 : null;
}

export type SummaryRow = {
  tickets: number;
  units: number;
  gross: number; // Total confirmado, incluido SC+.
  net: number; // Solo AMT y Láminas, sin IGV.
  avgTicket: number; // TK promedio = venta neta / tickets
  ar: number | null;
  eco: number | null;
};

export function buildSummaryRow(
  progress: { amt: { actual: number }; laminas: { actual: number } },
  totals: { amount: number; sales: number; units: number },
  ar: number | null,
  eco: number | null,
): SummaryRow {
  const baseWithTax = progress.amt.actual + progress.laminas.actual;
  const net = Math.round(baseWithTax / (1 + IGV_RATE) * 100) / 100;

  return {
    tickets: totals.sales,
    units: totals.units,
    gross: totals.amount,
    net,
    avgTicket: totals.sales > 0 ? net / totals.sales : 0,
    ar,
    eco,
  };
}

export function personSummaryRow(person: SalesStaffMember) {
  return buildSummaryRow(
    person.progress,
    { amount: person.total, sales: person.salesCount, units: person.units },
    person.ar,
    person.eco,
  );
}
