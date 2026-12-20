"use client";

import { clockLabel, coverageMessage, shiftInterval, minutesLabel, weeklyHourBalance, closingCoverageMessage, type ClosingCoverage, type CoverageGap } from "@/features/asistencia/domain/schedule-time";
import { packCalendarShifts } from "@/features/asistencia/domain/schedule-calendar";
import { shiftColor, SHIFT_COLORS, type EmployeeColor } from "@/features/asistencia/domain/schedule-colors";

type Shift = {
  employeeId: string;
  employeeColor: EmployeeColor;
  name: string;
  kind: string;
  colorKind: string;
  start?: string;
  end?: string;
  breakMinutes: number;
  effectiveMinutes: number;
  label: string;
};
type Day = { date: Date; closed: boolean; closing: ClosingCoverage | null; gaps: CoverageGap[]; shifts: Shift[] };
type Balance = { id: string; name: string; minutes: number; onLeave: boolean; noRest: boolean; employeeColor: EmployeeColor };

const OPEN = 420, CLOSE = 1440, SPAN = CLOSE - OPEN;
const REQUIRED_OPEN = 540, REQUIRED_CLOSE = 1320;
const HOUR_HEIGHT = 42;
const HEIGHT = SPAN / 60 * HOUR_HEIGHT;
const HOURS = Array.from({ length: SPAN / 60 + 1 }, (_, index) => OPEN + index * 60);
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

export function AttendanceCalendar({ days, balances, disabled, canEdit, onEdit, onToggleHoliday }: {
  days: Day[];
  balances: Balance[];
  disabled: boolean;
  canEdit: boolean;
  onEdit: (employeeId: string, day: Date) => void;
  onToggleHoliday: (day: Date, closed: boolean) => void;
}) {
  const week = days.map(prepareDay);
  const openDays = week.filter(day => !day.closed);
  const covered = openDays.filter((day) => !day.gaps.length).length;
  const missing = week.reduce((sum, day) => sum + gapMinutes(day.gaps), 0);
  const noOpening = week.filter((day) => day.gaps.some((gap) => gap.start === REQUIRED_OPEN)).length;
  const widths = week.map((day) => Math.max(140, day.lanes * 92 + 8));
  const columns = "58px " + widths.map((width) => "minmax(" + width + "px, 1fr)").join(" ");
  const DAY_GAP = 8;
  const minWidth = 58 + widths.reduce((sum, width) => sum + width, 0) + DAY_GAP * week.length;

  return (
    <div className="w-full min-w-0 max-w-full">
      <div className="grid grid-cols-3 divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/50">
        <div className="px-3 py-3 sm:px-5">
          <p className="text-xs text-slate-500">Días cubiertos</p>
          {week.length !== openDays.length ? <p className="text-[10px] text-orange-800">{week.length-openDays.length} feriado(s)</p> : null}
          <p className="mt-1 text-xl font-bold tabular-nums text-emerald-700">{covered}/{openDays.length}</p>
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
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-slate-200 px-3 py-2 text-xs">
        <span className="text-[10px] font-semibold text-slate-500">Colaboradores:</span>
        {balances.map(person => <span key={person.id} className="inline-flex max-w-full items-center gap-1.5 rounded-md px-2 py-1 text-[10px] font-semibold" style={{backgroundColor:person.employeeColor.fill,color:person.employeeColor.text}}><span className="size-2 shrink-0 rounded-full" style={{backgroundColor:person.employeeColor.accent}} /><span className="truncate">{person.name}</span></span>)}
      </div>
      <div className="w-full min-w-0 max-w-full overflow-x-auto overscroll-x-contain" tabIndex={0} role="region" aria-label="Calendario semanal, desplaza horizontalmente para ver todos los días">
        <div className="grid bg-slate-200/70" style={{ gridTemplateColumns: columns, columnGap: DAY_GAP, minWidth }}>
          <div className="sticky left-0 z-20 border-b border-r border-slate-200 bg-slate-50 px-1 py-3 text-center text-[10px] font-medium text-slate-500">Hora</div>
          {week.map((day) => (
            <div key={"header-" + day.date.toISOString()} className={"min-w-0 border-b border-r border-slate-200 px-2 py-2 text-center " + (day.closed ? "bg-orange-50" : day.gaps.length ? "bg-rose-50/70" : "bg-slate-50")}>
              <p className="text-xs font-semibold capitalize text-slate-700">{day.date.toLocaleDateString("es-PE", { weekday: "short", day: "2-digit", month: "2-digit" })}</p>
              <p className={"mt-1 text-[10px] font-semibold " + (day.closed ? "text-orange-800" : day.gaps.length ? "text-rose-700" : "text-emerald-700")}>{day.closed ? "Feriado · Cerrado" : day.gaps.length ? "Faltan " + minutesLabel(gapMinutes(day.gaps)) : "Cobertura OK"}</p>
              {day.closing ? <p className={"mt-1 text-[10px] font-semibold " + (day.closing.count === 0 ? "text-rose-700" : day.closing.count === 1 ? "text-amber-700" : "text-emerald-700")}>{closingCoverageMessage(day.closing)}</p> : null}
              {canEdit ? <button type="button" onClick={() => onToggleHoliday(day.date, !day.closed)} className="mt-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] text-slate-600">{day.closed ? "Reabrir día" : "Marcar feriado"}</button> : null}
              {day.gaps.map((gap) => <p key={gap.start} className="text-[10px] leading-tight text-rose-700">{coverageMessage(gap)}</p>)}
            </div>
          ))}
          <div className="sticky left-0 z-20 border-r border-slate-200 bg-white" style={{ height: HEIGHT }}>
            {HOURS.map((hour) => <span key={hour} className="absolute right-2 -translate-y-1/2 text-[10px] tabular-nums text-slate-500" style={{ top: position(hour) + "%", transform: hour === OPEN ? "none" : hour === CLOSE ? "translateY(-100%)" : undefined }}>{hour === CLOSE ? "00:00" : clockLabel(hour)}</span>)}
          </div>
          {week.map((day) => (
            <div key={"timeline-" + day.date.toISOString()} className="relative border-x border-slate-200 bg-white" style={{ height: HEIGHT }}>
              {day.closed ? <div className="absolute inset-0 z-[2] flex items-center justify-center bg-orange-50/95 p-2 text-center text-xs font-semibold text-orange-800">Feriado · Tienda cerrada</div> : null}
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
                  className="absolute z-[1] flex min-w-0 flex-col items-start overflow-hidden rounded-md border border-l-[3px] px-1.5 py-1 text-left text-[10px] leading-tight transition enabled:hover:brightness-95 focus-visible:z-20 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:cursor-default"
                  style={{
                    backgroundColor: shift.employeeColor.fill,
                    borderColor: shift.employeeColor.accent,
                    color: shift.employeeColor.text,
                    top: position(shift.startMinute) + "%",
                    height: size(shift.endMinute-shift.startMinute) + "%",
                    left: "calc(" + shift.lane / day.lanes * 100 + "% + 2px)",
                    width: "calc(" + 100 / day.lanes + "% - 4px)",
                  }}
                >
                  <span className="w-full truncate text-[11px] font-semibold">{shift.name}</span>
                  <span className="my-0.5 max-w-full truncate rounded px-1.5 py-0.5 text-[10px] font-bold" style={{backgroundColor:shiftColor(shift.colorKind).fill,color:shiftColor(shift.colorKind).color,boxShadow:"inset 0 0 0 1px "+shiftColor(shift.colorKind).color+"66"}}>{shift.colorKind}{shift.kind === "P" ? " · P" : ""}</span>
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
            <div key={"outside-" + day.date.toISOString()} className="flex min-w-0 flex-col gap-1 border-x border-t border-slate-200 bg-slate-50 p-1.5">
              {day.outside.length ? day.outside.map((shift) => (
                <button key={shift.employeeId} type="button" disabled={disabled} onClick={() => onEdit(shift.employeeId, day.date)} title={shift.name + " · " + shift.label + " · Ver detalle"} className="rounded border border-l-[3px] px-1.5 py-1 text-left text-[10px] enabled:hover:brightness-95" style={{backgroundColor:shift.employeeColor.fill,borderColor:shift.employeeColor.accent,color:shift.employeeColor.text}}>
                  <span className="block truncate font-semibold">{shift.name}</span>
                  <span className="mt-0.5 inline-block max-w-full truncate rounded px-1 py-0.5 font-semibold" style={{backgroundColor:shiftColor(shift.colorKind).fill,color:shiftColor(shift.colorKind).color}}>{shift.start && shift.end ? shift.start + "–" + shift.end + " · Fuera de rango" : shift.label}</span>
                </button>
              )) : <span className="text-center text-[10px] text-slate-400">—</span>}
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-200 px-3 py-3 text-[11px] text-slate-500">
        <span className="font-semibold">Color de turno:</span>
        {Object.entries(SHIFT_COLORS).map(([code,item]) => <span key={code} className="inline-flex items-center gap-1"><span className="rounded px-1 py-0.5 text-[10px] font-bold" style={{backgroundColor:item.fill,color:item.color}}>{code}</span>{item.label}</span>)}
        <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-rose-200" />Sin cobertura</span>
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
              <div key={person.id} className="flex min-w-0 items-center gap-3 rounded-lg border border-l-[3px] border-slate-200 px-3 py-2" style={{backgroundColor:person.employeeColor.row,borderLeftColor:person.employeeColor.accent}}>
                <div className="min-w-0 flex-1"><span className="block truncate text-xs font-medium" style={{color:person.employeeColor.text}} title={person.name}>{person.name}</span>{person.noRest ? <p className="text-[10px] font-semibold text-amber-800">Sin descanso semanal</p> : null}</div>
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
