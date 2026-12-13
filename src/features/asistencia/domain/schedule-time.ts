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

export type CoverageGap = { start: number; end: number };
export type CoverageEntry = { kind: string; start?: string | null; end?: string | null };
export function coverageGaps(entries: CoverageEntry[]): CoverageGap[] {
  const opening = 9 * 60, closing = 22 * 60;
  const intervals = entries.filter(row => ["A","C","AC","P"].includes(row.kind) && row.start && row.end && /^([01]\d|2[0-3]):[0-5]\d$/.test(row.start) && /^([01]\d|2[0-3]):[0-5]\d$/.test(row.end))
    .map(row => ({ start: Math.max(opening, Number(row.start!.slice(0,2))*60 + Number(row.start!.slice(3,5))), end: Math.min(closing, Number(row.end!.slice(0,2))*60 + Number(row.end!.slice(3,5))) }))
    .filter(row => row.end > row.start).sort((a,b) => a.start-b.start);
  const gaps = [];
  let cursor = opening;
  for (const row of intervals) {
    if (row.start > cursor) gaps.push({start:cursor,end:row.start});
    cursor = Math.max(cursor,row.end);
  }
  if (cursor < closing) gaps.push({start:cursor,end:closing});
  return gaps;
}
export function clockLabel(minutes: number) {
  return String(Math.floor(minutes/60)).padStart(2,"0")+":"+String(minutes%60).padStart(2,"0");
}
export function minutesLabel(minutes: number) {
  const hours=Math.floor(minutes/60), remainder=minutes%60;
  return [hours ? `${hours} h` : "", remainder ? `${remainder} min` : ""].filter(Boolean).join(" ") || "0 h";
}
export function coverageMessage(gap: CoverageGap) {
  const label = gap.start === 540 && gap.end === 1320 ? "Sin turno" : gap.start === 540 ? "Sin apertura" : gap.end === 1320 ? "Sin cierre" : "Sin cobertura";
  return `${label}: ${clockLabel(gap.start)}–${clockLabel(gap.end)} (${minutesLabel(gap.end-gap.start)})`;
}

export function weeklyHourBalance(totalMinutes: number, onLeave = false) {
  const targetMinutes=48*60;
  return {
    targetMinutes,
    extraMinutes:onLeave?0:Math.max(0,totalMinutes-targetMinutes),
    missingMinutes:onLeave?0:Math.max(0,targetMinutes-totalMinutes),
  };
}
