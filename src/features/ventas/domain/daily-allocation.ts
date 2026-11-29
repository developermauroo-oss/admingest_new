import { allocateMoney } from "@/features/cuotas/domain/monthly-allocation";
import type { SalesQuotas } from "@/features/ventas/domain/types";

export const PDV_OPEN = "10:00";
export const PDV_CLOSE = "22:00";

function minutes(time: string) {
  if (!/^\d{2}:\d{2}$/.test(time)) return Number.NaN;
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function minutesInStore(start: string, end: string) {
  return Math.max(0, Math.min(minutes(end), minutes(PDV_CLOSE)) -
    Math.max(minutes(start), minutes(PDV_OPEN)));
}

export function formatStoreTime(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return remainder ? `${hours} h ${remainder} min` : `${hours} h`;
}

export function distributeSalesQuotas(
  quotas: SalesQuotas,
  sellers: { id: string; minutesInStore: number | null }[],
): Record<string, SalesQuotas> {
  const weights = [...sellers].sort((a, b) => a.id.localeCompare(b.id)).map(
    ({ id, minutesInStore }) => ({ id, days: minutesInStore ?? 1 }),
  );
  const amt = allocateMoney(quotas.amt, weights);
  const laminas = allocateMoney(quotas.laminas, weights);
  const scPlus = allocateMoney(quotas.scPlus, weights);
  return Object.fromEntries(weights.map(({ id }) => [
    id, { amt: amt[id], laminas: laminas[id], scPlus: scPlus[id] },
  ]));
}
