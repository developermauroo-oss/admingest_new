"use client";

import { clockLabel, coverageMessage, shiftInterval, minutesLabel, weeklyHourBalance, type CoverageGap } from "@/features/asistencia/domain/schedule-time";
import { packCalendarShifts } from "@/features/asistencia/domain/schedule-calendar";

type Shift = {
  employeeId: string;
  name: string;
  kind: string;
  colorKind: string;
  start?: string;
  end?: string;
  breakMinutes: number;
  effectiveMinutes: number;
  label: string;
};
type Day = { date: Date; gaps: CoverageGap[]; shifts: Shift[] };
type Balance = { id: string; name: string; minutes: number; onLeave: boolean };

const OPEN = 420, CLOSE = 1440, SPAN = CLOSE - OPEN;
const REQUIRED_OPEN = 540, REQUIRED_CLOSE = 1320;
const HOUR_HEIGHT = 42;
const HEIGHT = SPAN / 60 * HOUR_HEIGHT;
const HOURS = Array.from({ length: SPAN / 60 + 1 }, (_, index) => OPEN + index * 60);
const colors: Record<string, string> = {
  A: "border-sky-200 bg-sky-100 text-sky-900",
  C: "border-violet-200 bg-violet-100 text-violet-900",
  AC: "border-amber-200 bg-amber-100 text-amber-900",
  P: "border-indigo-200 bg-indigo-100 text-indigo-900",
};
const position = (minutes: number) => (minutes - OPEN) / SPAN * 100;
const size = (minutes: number) => minutes / SPAN * 100;

function prepareDay(day: Day) {
  const intervals = day.shifts.flatMap((shift) => {
    if (!["A", "C", "AC", "P"].includes(shift.kind)) return [];
    const interval = shiftInterval(shift.start, shift.end);
    if (!interval) return [];
    const startMinute = Math.max(OPEN, interval.startMinute);
    const endMinute = Math.min(CLOSE, interval.endMinute);
    return endMinute > startMinute ? [{ ...shift, startMinute, endMinute }] : [];
  });
  const packed = packCalendarShifts(intervals);
  const visibleIds = new Set(intervals.map((shift) => shift.employeeId));
  return { ...day, ...packed, outside: day.shifts.filter((shift) => !visibleIds.has(shift.employeeId)) };
}

function gapMinutes(gaps: CoverageGap[]) {
  return gaps.reduce((sum, gap) => sum + gap.end - gap.start, 0);
}

export function AttendanceCalendar({ days, balances, disabled, canEdit, onEdit }: {
  days: Day[];
  balances: Balance[];
  disabled: boolean;
  canEdit: boolean;
  onEdit: (employeeId: string, day: Date) => void;
}) {
  const week = days.map(prepareDay);
  const covered = week.filter((day) => !day.gaps.length).length;
  const missing = week.reduce((sum, day) => sum + gapMinutes(day.gaps), 0);
  const noOpening = week.filter((day) => day.gaps.some((gap) => gap.start === REQUIRED_OPEN)).length;
  const widths = week.map((day) => Math.max(140, day.lanes * 92 + 8));
  const columns = "58px " + widths.map((width) => "minmax(" + width + "px, 1fr)").join(" ");
  const minWidth = 58 + widths.reduce((sum, width) => sum + width, 0);

  return (
    <div className="w-full min-w-0 max-w-full">
      <div className="grid grid-cols-3 divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/50">
        <div className="px-3 py-3 sm:px-5">
          <p className="text-xs text-slate-500">Días cubiertos</p>
          <p className="mt-1 text-xl font-bold tabular-nums text-emerald-700">{covered}/{days.length}</p>
        </div>
        <div className="px-3 py-3 sm:px-5">
          <p className="text-xs text-slate-500">Sin cobertura</p>
          <p className={"mt-1 text-xl font-bold tabular-nums " + (missing ? "text-rose-700" : "text-emerald-700")}>{minutesLabel(missing)}</p>
        </div>
        <div className="px-3 py-3 sm:px-5">
          <p className="text-xs text-slate-500">Sin apertura</p>
          <p className={"mt-1 text-xl font-bold tabular-nums " + (noOpening ? "text-rose-700" : "text-emerald-700")}>{noOpening} {noOpening === 1 ? "día" : "días"}</p>
        </div>
      </div>
      <div className="w-full min-w-0 max-w-full overflow-x-auto overscroll-x-contain" tabIndex={0} role="region" aria-label="Calendario semanal, desplaza horizontalmente para ver todos los días">
        <div className="grid" style={{ gridTemplateColumns: columns, minWidth }}>
          <div className="sticky left-0 z-20 border-b border-r border-slate-200 bg-slate-50 px-1 py-3 text-center text-[10px] font-medium text-slate-500">Hora</div>
          {week.map((day) => (
            <div key={"header-" + day.date.toISOString()} className={"min-w-0 border-b border-r border-slate-200 px-2 py-2 text-center " + (day.gaps.length ? "bg-rose-50/70" : "bg-slate-50")}>
              <p className="text-xs font-semibold capitalize text-slate-700">{day.date.toLocaleDateString("es-PE", { weekday: "short", day: "2-digit", month: "2-digit" })}</p>
              <p className={"mt-1 text-[10px] font-semibold " + (day.gaps.length ? "text-rose-700" : "text-emerald-700")}>{day.gaps.length ? "Faltan " + minutesLabel(gapMinutes(day.gaps)) : "Cobertura OK"}</p>
              {day.gaps.map((gap) => <p key={gap.start} className="text-[10px] leading-tight text-rose-700">{coverageMessage(gap)}</p>)}
            </div>
          ))}
          <div className="sticky left-0 z-20 border-r border-slate-200 bg-white" style={{ height: HEIGHT }}>
            {HOURS.map((hour) => <span key={hour} className="absolute right-2 -translate-y-1/2 text-[10px] tabular-nums text-slate-500" style={{ top: position(hour) + "%", transform: hour === OPEN ? "none" : hour === CLOSE ? "translateY(-100%)" : undefined }}>{hour === CLOSE ? "00:00" : clockLabel(hour)}</span>)}
          </div>
          {week.map((day) => (
            <div key={"timeline-" + day.date.toISOString()} className="relative border-r border-slate-200 bg-white" style={{ height: HEIGHT }}>
              <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bg-slate-50" style={{ top: 0, height: size(REQUIRED_OPEN-OPEN) + "%" }} />
              <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bg-slate-50" style={{ top: position(REQUIRED_CLOSE) + "%", height: size(CLOSE-REQUIRED_CLOSE) + "%" }} />
              {HOURS.slice(0,-1).map((hour) => <div key={hour} className="pointer-events-none absolute inset-x-0 border-t border-dashed border-slate-200" style={{ top: position(hour) + "%" }} />)}
              {day.gaps.map((gap) => (
                <div key={gap.start} title={coverageMessage(gap)} className="pointer-events-none absolute inset-x-0 z-10 flex items-center justify-center overflow-hidden border-y border-dashed border-rose-300 bg-rose-100/90 px-1 text-center" style={{ top: position(gap.start) + "%", height: size(gap.end-gap.start) + "%" }}>
                  <span className="text-[10px] font-semibold leading-tight text-rose-800">{gap.end-gap.start >= 45 ? coverageMessage(gap) : ""}</span>
                </div>
              ))}
              {day.shifts.map((shift) => (
                <button
                  key={shift.employeeId}
                  type="button"
                  disabled={disabled}
                  aria-label={shift.name + ", " + shift.start + " a " + shift.end + ", ver detalle del turno"}
                  title={shift.name + " · " + shift.start + "–" + shift.end + " · " + minutesLabel(shift.effectiveMinutes) + " efectivas" + (shift.breakMinutes ? " · Descanso " + minutesLabel(shift.breakMinutes) : "")}
                  onClick={() => onEdit(shift.employeeId, day.date)}
                  className={"absolute z-[1] flex min-w-0 flex-col items-start overflow-hidden rounded-md border px-1.5 py-1 text-left text-[10px] leading-tight transition enabled:hover:brightness-95 focus-visible:z-20 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:cursor-default " + (colors[shift.colorKind] ?? colors.P)}
                  style={{
                    top: position(shift.startMinute) + "%",
                    height: size(shift.endMinute-shift.startMinute) + "%",
                    left: "calc(" + shift.lane / day.lanes * 100 + "% + 2px)",
                    width: "calc(" + 100 / day.lanes + "% - 4px)",
                  }}
                >
                  <span className="w-full truncate text-[11px] font-semibold">{shift.name}</span>
                  <span className="w-full truncate tabular-nums">{shift.start}–{shift.end}</span>
                  <span className="mt-1 w-full break-words font-semibold">{minutesLabel(shift.effectiveMinutes)}</span>
                  <span className="hidden w-full truncate opacity-80 sm:block">efectivas</span>
                  {shift.breakMinutes ? <span className="mt-0.5 hidden w-full truncate opacity-80 sm:block">Pausa {minutesLabel(shift.breakMinutes)}</span> : null}
                  {shift.kind === "P" ? <span className="mt-0.5 hidden w-full truncate opacity-80 sm:block">Personalizado</span> : null}
                </button>
              ))}
            </div>
          ))}
          <div className="sticky left-0 z-20 border-r border-t border-slate-200 bg-slate-50 px-1 py-2 text-center text-[10px] font-medium text-slate-500">Otros</div>
          {week.map((day) => (
            <div key={"outside-" + day.date.toISOString()} className="flex min-w-0 flex-col gap-1 border-r border-t border-slate-200 bg-slate-50/40 p-1.5">
              {day.outside.length ? day.outside.map((shift) => (
                <button key={shift.employeeId} type="button" disabled={disabled} onClick={() => onEdit(shift.employeeId, day.date)} title={shift.name + " · " + shift.label + " · Ver detalle"} className="rounded border border-slate-200 bg-white px-1.5 py-1 text-left text-[10px] text-slate-600 enabled:hover:border-indigo-300">
                  <span className="block truncate font-semibold">{shift.name}</span>
                  <span className="block truncate">{shift.start && shift.end ? shift.start + "–" + shift.end + " · Fuera de rango" : shift.label}</span>
                </button>
              )) : <span className="text-center text-[10px] text-slate-400">—</span>}
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-200 px-3 py-3 text-[11px] text-slate-500">
        {[["Apertura","bg-sky-200"],["Cierre","bg-violet-200"],["AC","bg-amber-200"],["Sin cobertura","bg-rose-200"]].map(([label,color]) => <span key={label} className="inline-flex items-center gap-1.5"><span className={"size-2.5 rounded-sm " + color} />{label}</span>)}
        <span className="ml-auto text-slate-500">{canEdit ? "Pulsa un turno para ver sus horas y editarlo." : "Pulsa un turno para ver sus horas."}</span>
        <p className="w-full text-[10px] text-slate-500">Vista extendida 07:00–00:00 (medianoche del día siguiente). La cobertura obligatoria se valida de 09:00 a 22:00; las franjas grises son adicionales. No se ubican las pausas dentro del turno.</p>
      </div>
      <div className="border-t border-slate-200 px-3 py-3 sm:px-5">
        <p className="mb-3 text-sm font-semibold text-slate-800">Balance semanal · meta 48 h</p>
        <div className="grid gap-2 lg:grid-cols-2">
          {balances.map((person) => {
            const { extraMinutes, missingMinutes } = weeklyHourBalance(person.minutes, person.onLeave);
            const color = person.onLeave ? "bg-slate-300" : extraMinutes > 0 ? "bg-indigo-500" : missingMinutes > 0 ? "bg-amber-400" : "bg-emerald-500";
            return (
              <div key={person.id} className="flex min-w-0 items-center gap-3 rounded-lg border border-slate-200 px-3 py-2">
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-slate-700" title={person.name}>{person.name}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={"Horas de " + person.name} aria-valuenow={Math.min(2880,person.minutes)} aria-valuemin={0} aria-valuemax={2880}>
                  <div className={"h-full rounded-full " + color} style={{ width: Math.min(100, person.minutes/2880*100) + "%" }} />
                </div>
                <div className="w-28 shrink-0 text-right text-xs tabular-nums">
                  <p className="font-semibold text-slate-700">{minutesLabel(person.minutes)} / 48 h</p>
                  <p className={"text-[10px] " + (person.onLeave ? "text-slate-500" : extraMinutes > 0 ? "text-indigo-700" : missingMinutes > 0 ? "text-amber-700" : "text-emerald-700")}>{person.onLeave ? "Vacaciones / licencia" : extraMinutes > 0 ? "Extras +" + minutesLabel(extraMinutes) : missingMinutes > 0 ? "Faltan " + minutesLabel(missingMinutes) : "Correcto"}</p>
                </div>
              </div>
            );
          })}
          {!balances.length ? <p className="text-xs text-slate-500">No hay colaboradores activos asignados.</p> : null}
        </div>
      </div>
    </div>
  );
}
