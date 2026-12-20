"use client";

import { useEffect, useMemo, useState } from "react";
import { downloadWeeklySchedule } from "@/features/asistencia/domain/schedule-export";
import { Modal } from "@/components/ui/modal";
import { clonePreviousSchedule, shiftScheduleDate } from "@/features/asistencia/domain/schedule-clone";
import { AttendanceCalendar } from "@/features/asistencia/components/attendance-calendar";
import { assignEmployeeColors, DEFAULT_EMPLOYEE_COLOR, shiftColor, SHIFT_COLORS } from "@/features/asistencia/domain/schedule-colors";
import { grossMinutes, defaultBreakMinutes, formatHours, coverageGaps, coverageMessage, minutesLabel, weeklyHourBalance, isWorkShift, missingWeeklyRest, closingCoverage, closingCoverageMessage } from "@/features/asistencia/domain/schedule-time";
import { isUnconfirmedResponse, requestErrorMessage, waitForResponse } from "@/lib/request-feedback";
import {
  loadWeeklySchedule,
  saveWeeklySchedule,
} from "@/features/asistencia/server/schedule-actions";

type Employee = {
  id: string;
  name: string;
  exportName: string;
  document?: string | null;
  role: string;
  stores: { id: string; nombre: string; codigo?: string }[];
  canSell: boolean;
  active: boolean;
};
type Kind = "A" | "C" | "AC" | "D" | "P" | "VAC" | "LIC" | "F";
type Entry = { kind: Kind; start?: string; end?: string; hasBreak?: boolean; breakMinutes?: number };
type CustomTarget = { employeeId: string; day: Date } | null;
type Mode = "loading" | "view" | "edit" | "error";
type ViewBy = "type" | "hours" | "calendar";
type LoadResult = Awaited<ReturnType<typeof loadWeeklySchedule>>;

const presets: Record<Exclude<Kind, "P">, Entry> = {
  A: { kind: "A", start: "09:00", end: "17:00", hasBreak: true },
  C: { kind: "C", start: "15:00", end: "22:00", hasBreak: false },
  AC: { kind: "AC", start: "09:00", end: "22:00", hasBreak: true },
  D: { kind: "D" },
  VAC: { kind: "VAC" },
  LIC: { kind: "LIC" },
  F: { kind: "F" },
};
const labels: Record<Kind, string> = {
  A: "A · 09:00–17:00",
  C: "C · 15:00–22:00",
  AC: "AC · 09:00–22:00",
  D: "Descanso",
  P: "Personalizado",
  VAC: "Vacaciones",
  LIC: "Licencia",
  F: "Feriado",
};
const offLabels: Partial<Record<Kind, string>> = {
  D: "Descanso",
  VAC: "Vacaciones",
  LIC: "Licencia",
  F: "Feriado",
};

const fieldClass =
  "h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100";
const ghostBtn =
  "h-10 shrink-0 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50";
const primaryBtn =
  "h-10 shrink-0 whitespace-nowrap rounded-lg bg-indigo-600 px-4 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:opacity-50";

function monday(date: Date) {
  const result = new Date(date);
  result.setHours(12, 0, 0, 0);
  result.setDate(result.getDate() - ((result.getDay() + 6) % 7));
  return result;
}
function dateValue(date: Date) {
  return date.toLocaleDateString("en-CA", { timeZone: "America/Lima" });
}
function makeWeek(value: string) {
  const start = monday(new Date(`${value}T12:00:00`));
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return day;
  });
}
function pauseMinutes(entry: Entry) {
  if (!entry.hasBreak) return 0;
  return entry.kind === "P"
    ? entry.breakMinutes ?? defaultBreakMinutes(grossMinutes(entry.start, entry.end))
    : defaultBreakMinutes(grossMinutes(entry.start, entry.end));
}
function durationMinutes(entry: Entry) {
  if (["D", "VAC", "LIC", "F"].includes(entry.kind)) return 0;
  return Math.max(0, grossMinutes(entry.start, entry.end) - pauseMinutes(entry));
}
function duration(entry: Entry) {
  return formatHours(durationMinutes(entry));
}
/** Tipo a mostrar en la vista: un personalizado se clasifica por su hora de ingreso. */
function viewType(entry: Entry): { code: Kind; note?: string } {
  if (entry.kind !== "P") return { code: entry.kind };
  const startHour = Number((entry.start ?? "12:00").split(":")[0]);
  return startHour < 12
    ? { code: "A", note: "Apertura" }
    : { code: "C", note: "Cierre" };
}
export function AttendanceSchedule({ employees }: { employees: Employee[] }) {
  const active = useMemo(
    () => employees.filter((employee) => employee.active),
    [employees],
  );
  const stores = useMemo(
    () =>
      [
        ...new Map(
          active.flatMap((employee) =>
            employee.stores.map((store) => [store.id, store.nombre]),
          ),
        ).entries(),
      ].map(([id, nombre]) => ({ id, nombre })),
    [active],
  );
  const [storeId, setStoreId] = useState(stores[0]?.id ?? "all");
  const [weekStart, setWeekStart] = useState(() => {
    const next = monday(new Date());
    next.setDate(next.getDate() + 7);
    return dateValue(next);
  });
  const [hasCapa, setHasCapa] = useState(false);
  const [holidays, setHolidays] = useState<string[]>([]);
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [mode, setMode] = useState<Mode>(stores[0] ? "loading" : "edit");
  const [hasSaved, setHasSaved] = useState(false);
  const [viewBy, setViewBy] = useState<ViewBy>("type");
  const [target, setTarget] = useState<CustomTarget>(null);
  const [calendarTarget, setCalendarTarget] = useState<CustomTarget>(null);
  const [calendarEditing, setCalendarEditing] = useState(false);
  const [calendarKind, setCalendarKind] = useState<Kind>("P");
  const [calendarError, setCalendarError] = useState("");
  const [custom, setCustom] = useState<Entry>({
    kind: "P",
    start: "14:00",
    end: "22:00",
    hasBreak: false,
  });
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [copying, setCopying] = useState(false);
  const [cloneOpen, setCloneOpen] = useState(false);
  const [closingExceptionOpen, setClosingExceptionOpen] = useState(false);
  const [clonePending, setClonePending] = useState<string[]>([]);
  const [cloned, setCloned] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const days = useMemo(() => makeWeek(weekStart), [weekStart]);
  // Temporalmente se permite editar semanas pasadas.
  const editable = true;
  const isEdit = mode === "edit";
  const canEdit = isEdit && editable && !saving;
  const team = active.filter(
    (employee) =>
      storeId === "all" ||
      employee.stores.some((store) => store.id === storeId),
  );
  const employeeColors = useMemo(() => assignEmployeeColors(active.map((employee) => employee.id)), [active]);
  const employeeColor = (id: string) => employeeColors.get(id) ?? DEFAULT_EMPLOYEE_COLOR;
  const key = (id: string, day: Date) => `${id}:${dateValue(day)}`;
  const isHoliday = (day: Date) => holidays.includes(dateValue(day));
  const entry = (id: string, day: Date) => entries[key(id, day)] ?? (isHoliday(day) ? presets.F : presets.D);
  const acCount = (id: string) =>
    days.filter((day) => entry(id, day).kind === "AC").length;
  const restCount = (id: string) =>
    days.filter((day) => !clonePending.includes(key(id,day)) && entry(id, day).kind === "D").length;
  const toggleHoliday = (day: Date, closed: boolean) => {
    if (!canEdit || storeId === "all") return;
    const date = dateValue(day);
    setHolidays(current => closed ? [...new Set([...current, date])] : current.filter(value => value !== date));
    setEntries(current => {
      const result = { ...current };
      for (const employee of team) {
        const cell = key(employee.id, day);
        const existing = current[cell];
        if (closed) {
          if (!existing || isWorkShift(existing.kind)) result[cell] = presets.F;
        } else if (existing?.kind === "F") result[cell] = presets.D;
      }
      return result;
    });
    if (closed) setClonePending(current => current.filter(cell => !cell.endsWith(":"+date)));
    setNotice("");
  };
  const allowedKind = (kind: Kind, day: Date) => !isHoliday(day) || !isWorkShift(kind);
  const update = (id: string, day: Date, next: Entry) => {
    if (!canEdit) return false;
    if (next.kind === "F" && !isHoliday(day)) {
      if (storeId === "all") { setNotice("Selecciona una tienda."); return false; }
      toggleHoliday(day, true);
      setEntries(current => ({...current, [key(id, day)]: presets.F}));
      return true;
    }
    if (!allowedKind(next.kind, day)) {
      const message = "Desmarca el feriado antes de asignar turnos.";
      setNotice(message); setCalendarError(message); return false;
    }
    if (
      next.kind === "AC" &&
      entry(id, day).kind !== "AC" &&
      acCount(id) >= 1
    ) {
      setNotice("Solo se permite un turno AC por colaborador y semana.");
      setCalendarError("Solo se permite un turno AC por colaborador y semana.");
      return false;
    }
    if (
      next.kind === "D" &&
      (entry(id, day).kind !== "D" || clonePending.includes(key(id,day))) &&
      restCount(id) >= 1
    ) {
      setNotice("Solo se permite un día de descanso por colaborador y semana.");
      setCalendarError("Solo se permite un día de descanso por colaborador y semana.");
      return false;
    }
    setEntries((current) => ({ ...current, [key(id, day)]: next }));
    setClonePending(current => current.filter(cell => cell !== key(id,day)));
    setNotice("");
    return true;
  };
  const storeMinutes = (id: string) =>
    days.reduce((sum, day) => sum + durationMinutes(entry(id, day)), 0);
  const storeHours = (id: string) => formatHours(storeMinutes(id));
  const totalMinutes = (id: string) => storeMinutes(id) + (hasCapa ? 120 : 0);
  const totalHours = (id: string) => formatHours(totalMinutes(id));
  const targetStoreHours = hasCapa ? 46 : 48;
  const difference = (id: string) => totalMinutes(id) - 48 * 60;
  const hourBalance = (id: string) => weeklyHourBalance(totalMinutes(id), onLeave(id));
  const coverage = days.map((day) => storeId === "all" ? [] : coverageGaps(team.map((employee) => entry(employee.id, day)), isHoliday(day)));
  const closingByDay = days.map(day => storeId === "all" ? null : closingCoverage(team.map(employee => entry(employee.id,day)), isHoliday(day)));
  const exceptionalClosingDays = days.filter((_,index) => closingByDay[index]?.count === 1);
  const noRest = (id: string) => missingWeeklyRest(days.map(day => clonePending.includes(key(id,day)) ? "" : entry(id, day).kind));
  const onLeave = (id: string) =>
    days.every((day) => ["VAC", "LIC"].includes(entry(id, day).kind));

  const applyLoaded = (result: LoadResult) => {
    setClonePending([]);
    setCloned(false);
    if (!result.ok) {
      setNotice("No se pudo cargar el horario.");
      setMode("error");
      return;
    }
    if (!result.schedule) {
      setEntries({});
      setHolidays([]);
      setHasCapa(false);
      setHasSaved(false);
      setMode("edit");
      return;
    }
    setHasCapa(result.schedule.hasCapa);
    setHolidays(result.schedule.holidays ?? []);
    setEntries(
      Object.fromEntries(
        result.schedule.entries.map((item) => [
          `${item.personaId}:${item.date}`,
          {
            kind: item.kind as Kind,
            start: item.start,
            end: item.end,
            hasBreak: item.hasBreak,
            breakMinutes: item.breakMinutes,
          },
        ]),
      ),
    );
    setHasSaved(true);
    setMode("view");
  };

  // El reinicio de estado ocurre en los handlers (no dentro del efecto),
  // para evitar setState síncrono en useEffect.
  const resetFor = (nextStore: string) => {
    setClonePending([]);
    setCloned(false);
    setNotice("");
    if (!nextStore || nextStore === "all") {
      setEntries({});
      setHolidays([]);
      setHasCapa(false);
      setHasSaved(false);
      setMode("edit");
    } else {
      setMode("loading");
    }
  };
  const changeStore = (nextStore: string) => {
    setStoreId(nextStore);
    resetFor(nextStore);
  };
  const changeWeek = (nextWeek: string) => {
    setWeekStart(nextWeek);
    resetFor(storeId);
  };

  useEffect(() => {
    if (!storeId || storeId === "all") return;
    let current = true;
    waitForResponse(loadWeeklySchedule({ storeId, weekStart })).then((result) => {
      if (current) applyLoaded(result);
    }).catch((error: unknown) => {
      if (!current) return;
      setNotice(requestErrorMessage(error, "No se pudo cargar el horario."));
      setMode("error");
    });
    return () => {
      current = false;
    };
  }, [storeId, weekStart, loadAttempt]);

  const openCustom = (employeeId: string, day: Date) => {
    if (!canEdit || isHoliday(day)) return;
    const current = entry(employeeId, day);
    setCustom(
      current.kind === "P"
        ? current
        : { kind: "P", start: "14:00", end: "22:00", hasBreak: false },
    );
    setTarget({ employeeId, day });
  };
  const saveCustom = () => {
    if (!target || !canEdit) return;
    if (!custom.start || !custom.end || durationMinutes(custom) <= 0 || durationMinutes(custom) > 720 || (custom.hasBreak && (!Number.isInteger(pauseMinutes(custom)) || pauseMinutes(custom) <= 0))) {
      setNotice("Revisa ingreso, salida y descanso del horario personalizado.");
      return;
    }
    if (update(target.employeeId, target.day, custom)) {
      setMode("edit");
      setTarget(null);
    }
  };
  const openCalendarShift = (employeeId: string, day: Date) => {
    if (saving || (mode !== "view" && !isEdit)) return;
    setCalendarKind(entry(employeeId, day).kind);
    setCalendarEditing(false);
    setCalendarError("");
    setCalendarTarget({ employeeId, day });
  };
  const applyCalendarShift = () => {
    if (!calendarTarget || !canEdit || !calendarEditing) return;
    const { employeeId, day } = calendarTarget;
    if (!allowedKind(calendarKind, day)) { setCalendarError("Desmarca el feriado antes de asignar turnos."); return; }
    if (calendarKind === "P") {
      const current = entry(employeeId, day);
      setCustom(current.start && current.end
        ? { ...current, kind: "P", breakMinutes: pauseMinutes(current) }
        : { kind: "P", start: "14:00", end: "22:00", hasBreak: false });
      setTarget(calendarTarget);
      setCalendarTarget(null);
    } else if (update(employeeId, day, presets[calendarKind])) {
      setMode("edit");
      setCalendarTarget(null);
    }
  };
  const copyPreviousWeek = async () => {
    if (!canEdit || storeId === "all") return;
    setCloneOpen(false);
    setCopying(true);
    setSaving(true);
    setNotice("Cargando horario de la semana anterior…");
    try {
      const result = await waitForResponse(loadWeeklySchedule({storeId,weekStart:shiftScheduleDate(weekStart,-7)}));
      if (!result.ok) { setNotice("No se pudo consultar la semana anterior."); return; }
      if (!result.schedule) { setNotice("Esta tienda no tiene un horario guardado para la semana anterior."); return; }
      const draft = clonePreviousSchedule({weekStart,employeeIds:team.map(employee=>employee.id),holidays,current:entries,previous:result.schedule.entries});
      if (!draft.copied) { setNotice("No hay turnos o descansos de la semana anterior que se puedan copiar al equipo actual."); return; }
      setEntries(draft.entries);
      setHasCapa(result.schedule.hasCapa);
      setClonePending(draft.pending);
      setCloned(true);
      setViewBy("type");
      setNotice(`Se copiaron ${draft.copied} asignaciones de la semana anterior. Revisa el borrador y guárdalo.${draft.pending.length ? ` Hay ${draft.pending.length} asignaciones pendientes de revisar.` : ""} Los feriados y ausencias no se trasladan automáticamente.`);
    } catch (error) {
      setNotice(requestErrorMessage(error,"No se pudo copiar el horario anterior."));
    } finally { setCopying(false); setSaving(false); }
  };
  const save = async (confirmSingleClosing = false) => {
    if (!canEdit) return;
    if (!storeId || storeId === "all") {
      setNotice("Selecciona una tienda para guardar.");
      return;
    }
    if (clonePending.length) {
      setNotice(`Revisa las ${clonePending.length} asignaciones pendientes de la copia antes de guardar.`);
      return;
    }
    const invalid = team.find(
      (employee) =>
        !onLeave(employee.id) &&
        ((holidays.length === 0 && hourBalance(employee.id).missingMinutes > 0) ||
          acCount(employee.id) > 1 ||
          restCount(employee.id) > 1),
    );
    if (invalid) {
      const { missingMinutes } = hourBalance(invalid.id);
      setNotice(`${invalid.name}: ${holidays.length === 0 && missingMinutes > 0 ? `le faltan ${minutesLabel(missingMinutes)} para las 48 h semanales.` : "no cumple el límite de turnos AC o días de descanso."}`);
      return;
    }
    const gapDay = coverage.findIndex((gaps) => gaps.length > 0);
    if (gapDay >= 0) {
      setNotice(`${days[gapDay].toLocaleDateString("es-PE", { weekday: "long", day: "2-digit", month: "2-digit" })}: ${coverage[gapDay].map(coverageMessage).join(" · ")}.`);
      return;
    }
    const noClosing = closingByDay.findIndex(closing => closing?.count === 0);
    if (noClosing >= 0) {
      setNotice(`${dateValue(days[noClosing])}: falta personal al cierre.`);
      return;
    }
    if (exceptionalClosingDays.length && !confirmSingleClosing) {
      setClosingExceptionOpen(true);
      return;
    }
    setClosingExceptionOpen(false);
    setSaving(true);
    try {
      const result = await waitForResponse(saveWeeklySchedule({
        storeId,
        weekStart: dateValue(days[0]),
        hasCapa,
        holidays,
        singleClosingExceptions: confirmSingleClosing ? exceptionalClosingDays.map(dateValue) : [],
        entries: team.flatMap((employee) =>
          days.map((day) => {
            const item = entry(employee.id, day);
            return {
              personaId: employee.id,
              date: dateValue(day),
              kind: item.kind,
              start: item.start ?? null,
              end: item.end ?? null,
              hasBreak: Boolean(item.hasBreak),
              breakMinutes: pauseMinutes(item),
              hours: duration(item),
            };
          }),
        ),
      }));
      setNotice(result.message);
      if (result.ok) {
        setMode("loading");
        setLoadAttempt((attempt) => attempt + 1);
      }
    } catch (error) {
      setNotice(requestErrorMessage(error, "No se pudo guardar el horario.",
        "No se recibió confirmación. Recarga el horario para comprobar si se guardó."));
      if (isUnconfirmedResponse(error)) setMode("error");
    } finally {
      setSaving(false);
    }
  };
  const reloadSchedule = () => {
    setNotice("");
    setMode("loading");
    setLoadAttempt((attempt) => attempt + 1);
  };
  const exportExcel = () => {
    if (storeId === "all") {
      setNotice("Selecciona una tienda para exportar su horario.");
      return;
    }
    const store = team.flatMap((employee) => employee.stores).find((item) => item.id === storeId);
    if (!store) {
      setNotice("No se encontró la tienda del horario.");
      return;
    }
    try {
      downloadWeeklySchedule({
        storeName: store.nombre,
        storeCode: store.codigo ?? "",
        dates: days.map(dateValue),
        holidays,
        employees: team.map((employee) => ({
          name: employee.exportName,
          document: employee.document ?? "",
          role: employee.role,
          shifts: days.map((day) => {
            const item = entry(employee.id, day);
            return { kind: item.kind, start: item.start, end: item.end, minutes: durationMinutes(item) };
          }),
          capaMinutes: hasCapa ? 120 : 0,
          totalMinutes: totalMinutes(employee.id),
          extraMinutes: hourBalance(employee.id).extraMinutes,
          missingMinutes: hourBalance(employee.id).missingMinutes,
        })),
      });
    } catch {
      setNotice("No se pudo generar el archivo Excel.");
    }
  };

  const rangeLabel = `${days[0].toLocaleDateString("es-PE", {
    day: "2-digit",
    month: "short",
  })} – ${days[6].toLocaleDateString("es-PE", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  })}`;

  const calendarEntry = calendarTarget ? entry(calendarTarget.employeeId, calendarTarget.day) : null;
  const calendarEmployee = calendarTarget ? team.find((employee) => employee.id === calendarTarget.employeeId) : undefined;
  const headCell =
    "px-3 text-center text-xs font-semibold uppercase tracking-wide";

  return (
    <div className="w-full min-w-0 max-w-full space-y-4">
      {/* Barra de filtros y acciones: una fila en escritorio, máximo dos al reducir */}
      <section className="min-w-0 max-w-full rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Tienda"
            disabled={saving}
            className={`${fieldClass} w-full min-w-0 max-w-full sm:w-auto sm:min-w-[11rem] sm:flex-1 sm:max-w-xs`}
            value={storeId}
            onChange={(event) => changeStore(event.target.value)}
          >
            <option value="all">Todas las tiendas</option>
            {stores.map((store) => (
              <option key={store.id} value={store.id}>
                {store.nombre}
              </option>
            ))}
          </select>
          <input
            aria-label="Semana"
            disabled={saving}
            className={`${fieldClass} w-44 min-w-0 max-w-full`}
            type="date"
            value={weekStart}
            onChange={(event) => {
              if (!event.target.value) return;
              changeWeek(
                dateValue(monday(new Date(`${event.target.value}T12:00:00`))),
              );
            }}
          />
          <span className="hidden h-10 shrink-0 items-center whitespace-nowrap rounded-lg bg-slate-50 px-3 text-xs font-medium text-slate-500 xl:inline-flex">
            {rangeLabel}
          </span>
          {isEdit ? (
            <label className="flex h-10 shrink-0 cursor-pointer select-none items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 px-3 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={hasCapa}
                disabled={!canEdit}
                onChange={(event) => setHasCapa(event.target.checked)}
                className="size-4 rounded border-slate-300 text-indigo-600"
              />
              CAPA · 2 h
            </label>
          ) : hasCapa ? (
            <span className="inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-lg bg-sky-50 px-3 text-sm font-medium text-sky-700">
              CAPA · 2 h
            </span>
          ) : null}

          <div className="flex w-full min-w-0 max-w-full flex-wrap items-center gap-2 xl:ml-auto xl:w-auto xl:flex-1 xl:justify-end">
            {mode === "view" || isEdit ? (
              <div
                role="group"
                aria-label="Vista"
                className="flex h-10 w-full min-w-0 items-center rounded-lg bg-slate-100 p-1 text-xs font-semibold sm:w-auto sm:text-sm"
              >
                {(isEdit
                  ? ([["type", "Tabla"], ["calendar", "Calendario"]] as const)
                  : ([["type", "Por tipo"], ["hours", "Por horas"], ["calendar", "Calendario"]] as const)
                ).map(([value, text]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={viewBy === value || (isEdit && viewBy === "hours" && value === "type")}
                    disabled={saving}
                    onClick={() => setViewBy(value)}
                    className={`h-8 min-w-0 flex-1 whitespace-nowrap rounded-md px-1.5 transition sm:flex-none sm:px-3 ${
                      viewBy === value || (isEdit && viewBy === "hours" && value === "type")
                        ? "bg-white text-indigo-700 shadow-sm"
                        : "text-slate-500 hover:text-slate-700"
                    }`}
                  >
                    {text}
                  </button>
                ))}
              </div>
            ) : null}
            <button
              type="button"
              onClick={exportExcel}
              disabled={mode === "loading" || mode === "error"}
              className={`${ghostBtn} max-w-full grow sm:grow-0`}
            >
              Exportar Excel
            </button>
            {mode === "view" ? (
              <button
                type="button"
                disabled={!editable}
                onClick={() => {
                  setNotice("");
                  setMode("edit");
                }}
                className={`${primaryBtn} max-w-full grow sm:grow-0`}
              >
                Editar horario
              </button>
            ) : null}
            {isEdit ? (
              <>
                {storeId !== "all" ? <button type="button" disabled={!canEdit} onClick={() => setCloneOpen(true)} className={`${ghostBtn} max-w-full grow sm:grow-0`}>{copying ? "Copiando…" : "Copiar semana anterior"}</button> : null}
                {hasSaved || cloned ? (
                  <button
                    type="button"
                    onClick={reloadSchedule}
                    disabled={saving}
                    className={`${ghostBtn} max-w-full grow sm:grow-0`}
                  >
                    Cancelar
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={!editable || saving}
                  onClick={() => void save()}
                  className={`${primaryBtn} max-w-full grow sm:grow-0`}
                >
                  {saving && !copying ? "Guardando..." : "Guardar horario"}
                </button>
              </>
            ) : null}
          </div>
        </div>
        {isEdit && clonePending.length ? <p role="status" className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">{clonePending.length} turnos pendientes de asignar. Selecciona un tipo en las celdas marcadas antes de guardar.</p> : null}
        {notice ? (
          <p
            role="status"
            className="mt-3 rounded-lg bg-indigo-50 px-3 py-2 text-sm text-indigo-800"
          >
            {notice}
          </p>
        ) : null}
      </section>

      <section className="min-w-0 max-w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        {mode === "loading" ? (
          <p className="px-5 py-12 text-center text-sm text-slate-400">
            Cargando horario...
          </p>
        ) : mode === "error" ? (
          <div className="px-5 py-12 text-center">
            <button type="button" className={ghostBtn} onClick={reloadSchedule}>Volver a cargar el horario</button>
          </div>
        ) : viewBy === "calendar" ? (
          storeId === "all" ? (
            <p className="px-5 py-12 text-center text-sm text-slate-500">Selecciona una tienda para visualizar su calendario y cobertura.</p>
          ) : (
            <AttendanceCalendar
              days={days.map((day, index) => ({
                date: day,
                gaps: coverage[index],
                closed: isHoliday(day),
                closing: closingByDay[index],
                shifts: team.map((employee) => {
                  const item = entry(employee.id, day);
                  return {
                    employeeId: employee.id,
                    employeeColor: employeeColor(employee.id),
                    name: employee.name,
                    kind: item.kind,
                    colorKind: viewType(item).code,
                    start: item.start,
                    end: item.end,
                    breakMinutes: pauseMinutes(item),
                    effectiveMinutes: durationMinutes(item),
                    label: clonePending.includes(key(employee.id,day)) ? "Pendiente de asignar" : offLabels[item.kind] ?? labels[item.kind],
                  };
                }),
              }))}
              balances={team.map((employee) => ({
                id: employee.id,
                employeeColor: employeeColor(employee.id),
                name: employee.name,
                minutes: totalMinutes(employee.id),
                onLeave: onLeave(employee.id),
                noRest: noRest(employee.id),
              }))}
              disabled={saving}
              canEdit={canEdit}
              onEdit={openCalendarShift}
              onToggleHoliday={toggleHoliday}
            />
          )
        ) : (
          <div className="min-w-0 max-w-full">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-slate-200 px-3 py-2 text-[10px] text-slate-500">
              <span className="font-semibold text-slate-700">Color de turno:</span>
              {Object.entries(SHIFT_COLORS).map(([code, item]) => (
                <span key={code} className="inline-flex items-center gap-1">
                  <span className="rounded px-1.5 py-0.5 font-bold" style={{backgroundColor:item.fill,color:item.color}}>{code}</span>{item.label}
                </span>
              ))}
              <span className="text-slate-400">El fondo de cada fila identifica al colaborador.</span>
            </div>
            <div className="w-full min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
            <table className="w-full min-w-[1100px] text-left text-sm [&_td]:border-l [&_td]:border-slate-200 [&_th]:border-l [&_th]:border-slate-200 [&_td:first-child]:border-l-0 [&_th:first-child]:border-l-0">
              <thead className="border-b border-slate-300 bg-slate-50/80 text-slate-500">
                <tr>
                  <th className="min-w-52 px-4 py-3 text-xs font-semibold uppercase tracking-wide">
                    Colaborador
                  </th>
                  {days.map((day, index) => (
                    <th
                      key={day.toISOString()}
                      className={`min-w-32 px-2 py-3 text-center text-xs font-semibold ${coverage[index].length ? "bg-rose-50" : ""}`}
                    >
                      <span className="block uppercase tracking-wide text-slate-400">
                        {day.toLocaleDateString("es-PE", { weekday: "short" })}
                      </span>
                      <span className="text-slate-700">
                        {day.toLocaleDateString("es-PE", {
                          day: "2-digit",
                          month: "2-digit",
                        })}
                      </span>
                      {isHoliday(day) ? <span className="mt-1 block text-[10px] font-bold text-orange-800">Feriado · Cerrado</span> : null}
                      {canEdit && storeId !== "all" ? <button type="button" onClick={() => toggleHoliday(day, !isHoliday(day))} className="mt-1 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10px] text-slate-600">{isHoliday(day) ? "Reabrir día" : "Marcar feriado"}</button> : null}
                      {closingByDay[index] ? <span className={`mt-1 block text-[10px] font-semibold ${closingByDay[index]!.count === 0 ? "text-rose-700" : closingByDay[index]!.count === 1 ? "text-amber-700" : "text-emerald-700"}`}>{closingCoverageMessage(closingByDay[index]!)}</span> : null}
                      {coverage[index].map((gap) => (
                        <span key={`${gap.start}-${gap.end}`} className="mt-1 block text-[10px] font-medium leading-tight text-rose-700">
                          {coverageMessage(gap)}
                        </span>
                      ))}
                    </th>
                  ))}
                  <th className={headCell}>Tienda</th>
                  <th className={headCell}>CAPA</th>
                  <th className={headCell}>Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {team.map((employee) => (
                  <tr
                    key={employee.id}
                    className="transition"
                    style={{ backgroundColor: employeeColor(employee.id).row }}
                  >
                    <td className="px-4 py-2.5" style={{ boxShadow: `inset 4px 0 ${employeeColor(employee.id).accent}`, backgroundColor: employeeColor(employee.id).fill }}>
                      <p className="font-semibold" style={{ color: employeeColor(employee.id).text }}>
                        {employee.name}
                      </p>
                      <p className="text-xs text-slate-400">{employee.role}</p>
                      {noRest(employee.id) ? <p className="mt-1 text-[10px] font-semibold text-amber-800">Sin descanso semanal</p> : null}
                    </td>
                    {days.map((day) => {
                      const current = entry(employee.id, day);

                      if (!isEdit) {
                        const off = offLabels[current.kind];
                        const { code, note } = viewType(current);
                        return (
                          <td
                            key={day.toISOString()}
                            className="px-1.5 py-2 text-center"
                          >
                            <div
                              className="mx-auto flex min-h-[3rem] w-full flex-col items-center justify-center rounded-md border px-1.5 py-1"
                              style={{ backgroundColor: shiftColor(code).fill, color: shiftColor(code).color, borderColor: shiftColor(code).color + "55" }}
                            >
                              {off ? (
                                <span className="text-xs font-medium">
                                  {off}
                                </span>
                              ) : viewBy === "type" ? (
                                <>
                                  <span className="text-sm font-bold leading-tight">
                                    {code}
                                  </span>
                                  {note ? (
                                    <span className="text-[10px] leading-tight opacity-80">
                                      {note} · pers.
                                    </span>
                                  ) : null}
                                </>
                              ) : (
                                <>
                                  <span className="text-[10px] font-bold leading-tight">{code}{current.kind === "P" ? " · P" : ""}</span>
                                  <span className="text-xs font-semibold leading-tight">
                                    {current.start}–{current.end}
                                  </span>
                                  <span className="text-[10px] leading-tight opacity-80">
                                    {duration(current)} h
                                  </span>
                                </>
                              )}
                            </div>
                          </td>
                        );
                      }

                      return (
                        <td key={day.toISOString()} className="px-1.5 py-2">
                          <select
                            disabled={!canEdit}
                            value={clonePending.includes(key(employee.id,day)) ? "" : current.kind}
                            onChange={(event) => {
                              const kind = event.target.value as Kind;
                              if (kind === "P") openCustom(employee.id, day);
                              else
                                update(
                                  employee.id,
                                  day,
                                  presets[kind as Exclude<Kind, "P">],
                                );
                            }}
                            className="w-full rounded-md border px-1.5 py-1 text-xs font-medium disabled:opacity-60"
                            style={{ backgroundColor: shiftColor(viewType(current).code).fill, color: shiftColor(viewType(current).code).color, borderColor: shiftColor(viewType(current).code).color + "55" }}
                          >
                            {clonePending.includes(key(employee.id,day)) ? <option value="" disabled>Pendiente de asignar</option> : null}
                            {Object.keys(labels).map((kind) => (
                              <option key={kind} value={kind} disabled={!allowedKind(kind as Kind, day)}>
                                {labels[kind as Kind]}
                              </option>
                            ))}
                          </select>
                          <div className="mt-1 flex items-center justify-center gap-1 text-[10px] text-slate-400">
                            {current.kind === "P" ? (
                              <>
                                <span className="text-indigo-600">
                                  {current.start}–{current.end}
                                </span>
                                <button
                                  type="button"
                                  disabled={!editable}
                                  onClick={() => openCustom(employee.id, day)}
                                  title="Editar horario personalizado"
                                  aria-label="Editar horario personalizado"
                                  className="grid size-4 place-items-center rounded text-indigo-600 hover:bg-indigo-50 disabled:opacity-50"
                                >
                                  ✎
                                </button>
                                <span>·</span>
                              </>
                            ) : null}
                            <span className="font-semibold">
                              {duration(current)} h
                            </span>
                          </div>
                        </td>
                      );
                    })}
                    <td className="text-center font-semibold text-slate-700">
                      {storeHours(employee.id)}
                    </td>
                    <td className="text-center font-semibold text-sky-700">
                      {hasCapa ? 2 : 0}
                    </td>
                    <td
                      className={`px-1 py-2 text-center text-base font-bold ${difference(employee.id) === 0 ? "text-emerald-700" : !onLeave(employee.id) && difference(employee.id) > 0 ? "text-indigo-700" : "text-slate-800"}`}
                    >
                      {totalHours(employee.id)}
                      {!onLeave(employee.id) && difference(employee.id) !== 0 ? (
                        <span className={`block whitespace-nowrap text-[10px] font-semibold ${difference(employee.id) > 0 ? "text-indigo-700" : "text-amber-700"}`}>
                          {difference(employee.id) > 0 ? `Extras +${minutesLabel(hourBalance(employee.id).extraMinutes)}` : `Faltan ${minutesLabel(-difference(employee.id))}`}
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))}
                {team.length === 0 ? (
                  <tr>
                    <td
                      colSpan={11}
                      className="px-5 py-12 text-center text-slate-400"
                    >
                      No hay colaboradores activos asignados.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
            </div>
          </div>
        )}
        {isEdit ? (
          <div className="border-t border-slate-200 bg-slate-50/50 px-4 py-2 text-[11px] text-slate-500">
            A 7 h · C 7 h · AC 11 h (máx. 1) · Descanso máx. 1 · Meta{" "}
            {targetStoreHours} h tienda{hasCapa ? " + 2 h CAPA" : ""} ·
            Personalizado: descanso configurable · Cobertura continua 09:00–22:00 salvo feriados · Cierre: mínimo 2 personas, salvo excepción confirmada · Las horas sobre 48 h se consideran extras. {holidays.length ? "Semana con feriado: el faltante se informa sin bloquear el guardado." : ""}
          </div>
        ) : mode === "view" ? (
          <div className="border-t border-slate-200 bg-slate-50/50 px-4 py-2 text-[11px] text-slate-500">
            Personalizados: ingreso antes de las 12:00 = Apertura (A) · desde
            las 12:00 = Cierre (C)
          </div>
        ) : null}
      </section>

      <Modal
        open={closingExceptionOpen && canEdit}
        title="Confirmar cierre excepcional"
        description="La regla habitual es contar con al menos dos colaboradores al cierre. Los siguientes días tienen solo uno."
        onClose={() => setClosingExceptionOpen(false)}
        maxWidthClassName="max-w-md"
      >
        <div className="space-y-3 text-sm text-slate-600">
          <ul className="space-y-1 rounded-lg bg-amber-50 p-3 text-amber-900">
            {exceptionalClosingDays.map(day => {
              const closing = closingByDay[days.indexOf(day)];
              return <li key={dateValue(day)}>{day.toLocaleDateString("es-PE", {weekday:"long",day:"2-digit",month:"2-digit"})} · {closing ? closingCoverageMessage(closing) : ""}</li>;
            })}
          </ul>
          <p>Corrige los turnos si es posible. Confirma únicamente si se trata de una excepción necesaria.</p>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" className={ghostBtn} onClick={() => setClosingExceptionOpen(false)}>Corregir horario</button>
            <button type="button" className={primaryBtn} onClick={() => void save(true)}>Confirmar y guardar</button>
          </div>
        </div>
      </Modal>
      <Modal
        open={cloneOpen && canEdit}
        title="Copiar semana anterior"
        description="Se copiarán los turnos y descansos del mismo colaborador y día de la semana, así como la configuración CAPA."
        onClose={() => setCloneOpen(false)}
        maxWidthClassName="max-w-md"
      >
        <div className="space-y-3 text-sm text-slate-600">
          <p>Origen: {shiftScheduleDate(weekStart,-7).split("-").reverse().join("/")} · Destino: {weekStart.split("-").reverse().join("/")}</p>
          <p>Los turnos del borrador que coincidan serán reemplazados. Los feriados, vacaciones y licencias no se copian automáticamente. Se conservarán los ya asignados en la semana de destino.</p>
          <p>No se guardará nada hasta que confirmes el horario.</p>
          <div className="flex flex-wrap justify-end gap-2"><button type="button" className={ghostBtn} onClick={() => setCloneOpen(false)}>Cancelar</button><button type="button" className={primaryBtn} onClick={copyPreviousWeek}>Copiar horario</button></div>
        </div>
      </Modal>
      <Modal
        open={Boolean(calendarTarget)}
        confirmOnClose={canEdit && calendarEditing}
        title={canEdit && calendarEditing ? "Editar turno" : "Detalle del turno"}
        description={calendarTarget ? calendarTarget.day.toLocaleDateString("es-PE", { weekday: "long", day: "2-digit", month: "long", year: "numeric" }) : undefined}
        onClose={() => setCalendarTarget(null)}
        maxWidthClassName="max-w-sm"
      >
        {calendarTarget && calendarEntry ? (
          <div className="min-w-0 space-y-4">
            <div className="min-w-0">
              <p className="flex items-center gap-2 break-words text-base font-semibold" style={{color:employeeColor(calendarTarget.employeeId).text}}><span className="size-3 shrink-0 rounded-full" style={{backgroundColor:employeeColor(calendarTarget.employeeId).accent}} />{calendarEmployee?.name}</p>
              <p className="break-words text-xs text-slate-500">{calendarEmployee?.role}</p>
              <span className="mt-2 inline-flex max-w-full rounded-md border px-2 py-1 text-xs font-semibold" style={{backgroundColor:shiftColor(viewType(calendarEntry).code).fill,color:shiftColor(viewType(calendarEntry).code).color,borderColor:shiftColor(viewType(calendarEntry).code).color+"55"}}>
                {calendarEntry.kind === "P" ? `Personalizado · ${viewType(calendarEntry).note ?? ""}` : labels[calendarEntry.kind]}
              </span>
            </div>
            {isHoliday(calendarTarget.day) ? <p className="rounded-lg bg-orange-50 p-2 text-xs font-semibold text-orange-800">Tienda cerrada por feriado. El descanso personal se asigna por separado.</p> : null}
            {calendarEntry.start && calendarEntry.end ? (
              <>
                <div className="grid min-w-0 grid-cols-2 divide-x divide-slate-200 overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                  <div className="min-w-0 p-3">
                    <p className="text-xs text-slate-500">Ingreso</p>
                    <p className="mt-1 text-xl font-semibold tabular-nums text-slate-800">{calendarEntry.start}</p>
                  </div>
                  <div className="min-w-0 p-3">
                    <p className="text-xs text-slate-500">Salida</p>
                    <p className="mt-1 text-xl font-semibold tabular-nums text-slate-800">{calendarEntry.end}</p>
                    {calendarEntry.end === "00:00" ? <p className="text-[10px] text-slate-500">Día siguiente</p> : null}
                  </div>
                </div>
                <dl className="space-y-2 text-sm">
                  <div className="flex items-center justify-between gap-2"><dt className="text-slate-500">Duración del turno</dt><dd className="font-medium tabular-nums text-slate-800">{minutesLabel(grossMinutes(calendarEntry.start, calendarEntry.end))}</dd></div>
                  <div className="flex items-center justify-between gap-2"><dt className="text-slate-500">Descanso</dt><dd className="font-medium tabular-nums text-slate-800">{pauseMinutes(calendarEntry) ? minutesLabel(pauseMinutes(calendarEntry)) : "Sin descanso"}</dd></div>
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-indigo-50 px-3 py-2.5"><dt className="font-semibold text-indigo-800">Horas efectivas</dt><dd className="font-bold tabular-nums text-indigo-800">{minutesLabel(durationMinutes(calendarEntry))}</dd></div>
                </dl>
              </>
            ) : (
              <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">Sin horas de trabajo programadas para este día.</p>
            )}
            {canEdit && calendarEditing ? (
              <label className="block text-sm font-medium text-slate-700">
                Tipo de turno
                <select
                  value={calendarKind}
                  onChange={(event) => { setCalendarKind(event.target.value as Kind); setCalendarError(""); }}
                  className={`${fieldClass} mt-1.5 w-full min-w-0`}
                >
                  {Object.entries(labels).map(([kind, label]) => <option key={kind} value={kind} disabled={!allowedKind(kind as Kind, calendarTarget.day)}>{label}</option>)}
                </select>
              </label>
            ) : null}
            {calendarError ? <p role="alert" className="text-xs text-rose-600">{calendarError}</p> : null}
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" onClick={() => setCalendarTarget(null)} className={ghostBtn}>{canEdit && calendarEditing ? "Cancelar" : "Cerrar"}</button>
              {canEdit && calendarEditing ? (
                <button type="button" onClick={applyCalendarShift} disabled={saving} className={primaryBtn}>{calendarKind === "P" ? "Configurar horario" : "Aplicar"}</button>
              ) : canEdit ? (
                <button type="button" onClick={() => { if (canEdit) setCalendarEditing(true); }} disabled={saving} className={primaryBtn}>Editar turno</button>
              ) : null}
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(target) && canEdit}
        confirmOnClose
        title="Horario personalizado"
        description="Define ingreso, salida y duración del descanso."
        onClose={() => setTarget(null)}
        maxWidthClassName="max-w-md"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm font-medium text-slate-700">
              Ingreso
              <input
                type="time"
                value={custom.start}
                onChange={(event) =>
                  setCustom((current) => ({
                    ...current,
                    start: event.target.value,
                  }))
                }
                className={`${fieldClass} mt-1.5 w-full`}
              />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Salida
              <input
                type="time"
                value={custom.end}
                onChange={(event) =>
                  setCustom((current) => ({
                    ...current,
                    end: event.target.value,
                  }))
                }
                className={`${fieldClass} mt-1.5 w-full`}
              />
            </label>
          </div>
          {custom.end === "00:00" && custom.start && custom.start !== "00:00" ? <p className="text-xs text-slate-500">La salida a las 00:00 corresponde a la medianoche del día siguiente.</p> : null}
          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
            <input
              type="checkbox"
              checked={Boolean(custom.hasBreak)}
              onChange={(event) =>
                setCustom((current) => ({
                  ...current,
                  hasBreak: event.target.checked,
                   breakMinutes: event.target.checked ? (current.breakMinutes || defaultBreakMinutes(grossMinutes(current.start, current.end))) : 0,
                }))
              }
              className="size-4 rounded border-slate-300 text-indigo-600"
            />
            Corresponde descanso
          </label>
          {custom.hasBreak ? (
            <label className="block text-sm font-medium text-slate-700">
              Duración del descanso
              <select
                value={pauseMinutes(custom)}
                onChange={(event) =>
                  setCustom((current) => ({ ...current, breakMinutes: Number(event.target.value) }))
                }
                className={`${fieldClass} mt-1.5 w-full`}
              >
                {Array.from(new Set([
                  ...Array.from({ length: Math.max(0, Math.ceil(grossMinutes(custom.start, custom.end) / 30) - 1) }, (_, i) => (i + 1) * 30),
                  pauseMinutes(custom),
                ])).sort((a, b) => a - b).map((minutes) => (
                  <option key={minutes} value={minutes}>{formatHours(minutes)} h</option>
                ))}
              </select>
            </label>
          ) : null}
          <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
            Horas programadas: <b>{duration(custom)} h</b>.{" "}
            {custom.hasBreak
              ? `Se descuentan ${formatHours(pauseMinutes(custom))} h de descanso.`
              : "No se descuenta pausa."}
          </p>
          {durationMinutes(custom) <= 0 || durationMinutes(custom) > 720 ? (
            <p className="text-xs text-rose-600">El turno debe tener entre 1 minuto y 12 horas efectivas. Revisa el ingreso, salida y descanso.</p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setTarget(null)}
              className="rounded-lg px-3 py-2 text-sm font-medium text-slate-600"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={saveCustom}
              disabled={durationMinutes(custom) <= 0 || durationMinutes(custom) > 720 || (Boolean(custom.hasBreak) && pauseMinutes(custom) <= 0)}
              className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              Aplicar
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
