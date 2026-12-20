export function shiftInterval(start?: string | null, end?: string | null){
  if (!start || !end || !/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end)) return null;
  const [sh,sm] = start.split(":").map(Number);
  const [eh,em] = end.split(":").map(Number);
  const startMinute=sh*60+sm;
  const endMinute=eh===0 && em===0 && startMinute>0 ? 1440 : eh*60+em;
  return endMinute>startMinute ? {startMinute,endMinute} : null;
}
export function grossMinutes(start?: string | null, end?: string | null): number{const interval=shiftInterval(start,end);return interval ? interval.endMinute-interval.startMinute : 0;}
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
export function coverageGaps(entries: CoverageEntry[], closed = false): CoverageGap[] {
  if (closed) return [];
  const opening = 9 * 60, closing = 22 * 60;
  const intervals = entries.flatMap(row => {
    if (!["A","C","AC","P"].includes(row.kind)) return [];
    const interval = shiftInterval(row.start, row.end);
    return interval ? [{ start: Math.max(opening, interval.startMinute), end: Math.min(closing, interval.endMinute) }] : [];
  }).filter(row => row.end > row.start).sort((a,b) => a.start-b.start);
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

export function isWorkShift(kind: string) { return ["A","C","AC","P"].includes(kind); }
export function missingWeeklyRest(kinds: string[]) { return kinds.some(isWorkShift) && !kinds.includes("D"); }

export type ClosingCoverage = { minute: number; count: number };
export function closingCoverage(entries: CoverageEntry[], closed = false): ClosingCoverage | null {
  if (closed) return null;
  const intervals = entries.flatMap(row => {
    if (!isWorkShift(row.kind)) return [];
    const interval = shiftInterval(row.start, row.end);
    return interval ? [interval] : [];
  });
  const minute = Math.max(22 * 60, ...intervals.map(row => row.endMinute));
  return { minute, count: intervals.filter(row => row.startMinute < minute && row.endMinute >= minute).length };
}
export function closingCoverageMessage(closing: ClosingCoverage) {
  const clock = closing.minute === 1440 ? "00:00" : clockLabel(closing.minute);
  return closing.count === 0 ? `Sin personal al cierre (${clock})` :
    closing.count === 1 ? `Cierre excepcional: 1 persona (${clock})` :
    `Cierre: ${closing.count} personas (${clock})`;
}
