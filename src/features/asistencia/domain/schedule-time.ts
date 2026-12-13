export function grossMinutes(start?: string | null, end?: string | null): number {
  if (!start || !end || !/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end)) return 0;
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  return Math.max(0, eh * 60 + em - sh * 60 - sm);
}
export function defaultBreakMinutes(gross: number): number {
  return gross >= 600 ? 120 : 60;
}
export function storedBreakMinutes(start: string | null | undefined, end: string | null | undefined, hasBreak: boolean, hours: number): number {
  if (!hasBreak) return 0;
  const gross = grossMinutes(start, end);
  const saved = gross - Math.round(hours * 60);
  return Number.isFinite(saved) && saved > 0 && saved < gross ? saved : defaultBreakMinutes(gross);
}
export function formatHours(minutes: number): number {
  return Number((minutes / 60).toFixed(2));
}
