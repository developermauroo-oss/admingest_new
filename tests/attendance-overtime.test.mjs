import assert from "node:assert/strict";
import test from "node:test";
import { weeklyHourBalance } from "../src/features/asistencia/domain/schedule-time.ts";

const cases = [[2880,false,0,0],[3000,false,120,0],[3090,false,210,0],[2790,false,0,90],[0,true,0,0],[2880,false,0,0],[3060,false,180,0],[2881,false,1,0],[2879,false,0,1]];
for (const [minutes, onLeave, extraMinutes, missingMinutes] of cases) {
  test(`Balance semanal: ${minutes} min, licencia=${onLeave}`, () => {
    assert.deepEqual(weeklyHourBalance(minutes, onLeave), { targetMinutes:2880, extraMinutes, missingMinutes });
  });
}
