import assert from "node:assert/strict";
import test from "node:test";
import { coverageGaps, missingWeeklyRest } from "../src/features/asistencia/domain/schedule-time.ts";
test("Feriado de tienda no requiere cobertura",()=>assert.deepEqual(coverageGaps([{kind:"F"},{kind:"D"}],true),[]));
test("Día abierto sin turnos sí requiere cobertura",()=>assert.deepEqual(coverageGaps([{kind:"D"}]),[{start:540,end:1320}]));
test("Feriado no sustituye descanso personal",()=>{assert.equal(missingWeeklyRest(["A","C","F","A","C","P","A"]),true);assert.equal(missingWeeklyRest(["A","C","F","D","C","P","A"]),false);assert.equal(missingWeeklyRest(["VAC","F","VAC","VAC","VAC","VAC","VAC"]),false);});
