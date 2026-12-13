import assert from "node:assert/strict";
import test from "node:test";
import { grossMinutes, shiftInterval, coverageGaps, storedBreakMinutes } from "../src/features/asistencia/domain/schedule-time.ts";

for (const [start,end,expected] of [["07:00","15:00",480],["15:00","00:00",540],["22:00","00:00",120],["00:00","00:00",0],["00:00","07:00",420],["22:00","01:00",0],["23:30","00:00",30],["07:00","00:00",1020],["09:00","17:00",480],["invalid","00:00",0]]) {
  test(`Duración ${start}–${end}`, () => assert.equal(grossMinutes(start,end),expected));
}
test("Medianoche es el final del día visualizado", () => {
  assert.deepEqual(shiftInterval("15:00","00:00"), {startMinute:900,endMinute:1440});
});
test("Turnos extendidos conservan la cobertura obligatoria", () => {
  assert.deepEqual(coverageGaps([{kind:"P",start:"07:00",end:"15:00"},{kind:"P",start:"15:00",end:"00:00"}]), []);
  assert.deepEqual(coverageGaps([{kind:"P",start:"07:00",end:"14:00"},{kind:"P",start:"15:00",end:"00:00"}]), [{start:840,end:900}]);
});
test("Se conserva el descanso de un turno que acaba a medianoche", () => {
  assert.equal(storedBreakMinutes("15:00","00:00",true,8),60);
});
