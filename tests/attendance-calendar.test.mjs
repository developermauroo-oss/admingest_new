import assert from "node:assert/strict";
import test from "node:test";
import { packCalendarShifts } from "../src/features/asistencia/domain/schedule-calendar.ts";

test("Los turnos simultáneos se colocan en carriles diferentes y se reutiliza un carril libre", () => {
  const result = packCalendarShifts([
    {id:"a",startMinute:540,endMinute:1020},
    {id:"b",startMinute:900,endMinute:1320},
    {id:"c",startMinute:1020,endMinute:1200},
  ]);
  assert.equal(result.lanes,2);
  assert.deepEqual(result.shifts.map(row=>row.lane),[0,1,0]);
});
test("Un turno que empieza al terminar otro reutiliza el carril", () => {
  assert.equal(packCalendarShifts([{startMinute:540,endMinute:840},{startMinute:840,endMinute:1320}]).lanes,1);
});
test("Sin turnos se conserva el espacio para mostrar los huecos", () => {
  assert.deepEqual(packCalendarShifts([]),{shifts:[],lanes:1});
});
