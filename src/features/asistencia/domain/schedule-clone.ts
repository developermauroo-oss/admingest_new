export type CloneKind = "A" | "C" | "AC" | "P" | "D" | "F" | "VAC" | "LIC";
export type CloneEntry = { kind: CloneKind; start?: string; end?: string; hasBreak?: boolean; breakMinutes?: number };
type PreviousEntry = Omit<CloneEntry,"kind"> & {kind: string; personaId: string; date: string};
export function shiftScheduleDate(date: string, offset: number) {
  const result = new Date(date + "T00:00:00Z");
  result.setUTCDate(result.getUTCDate() + offset);
  return result.toISOString().slice(0,10);
}
export function clonePreviousSchedule(input: {
  weekStart: string; employeeIds: string[]; holidays: string[];
  current: Record<string,CloneEntry>; previous: PreviousEntry[];
}) {
  const entries = {...input.current};
  const source = new Map(input.previous.map(row=>[row.personaId+":"+row.date,row]));
  const pending: string[] = [];
  let copied = 0;
  for (const id of input.employeeIds) {
    for (let day=0;day<7;day++) {
      const date=shiftScheduleDate(input.weekStart,day);
      const key=id+":"+date;
      const existing=entries[key];
      if (input.holidays.includes(date) || existing?.kind==="VAC" || existing?.kind==="LIC") continue;
      const row=source.get(id+":"+shiftScheduleDate(date,-7));
      if (!row || !["A","C","AC","P","D"].includes(row.kind)) {
        if (!existing) pending.push(key);
        continue;
      }
      entries[key]={kind:row.kind as CloneKind,start:row.start,end:row.end,hasBreak:row.hasBreak,breakMinutes:row.breakMinutes};
      copied++;
    }
  }
  return {entries,pending,copied};
}
