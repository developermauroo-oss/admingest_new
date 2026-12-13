import assert from "node:assert/strict";
import test from "node:test";
import { buildScheduleWorkbook } from "../src/features/asistencia/domain/schedule-export.ts";

test("Ambos bloques muestran el total de horas efectivas inmediatamente después del domingo", () => {
  const shifts = [660,420,420,0,480,0,0].map(minutes => ({kind: minutes ? "P" : "D",start: minutes ? "09:00" : undefined,end: minutes ? "17:00" : undefined,minutes}));
  const { book, styles } = buildScheduleWorkbook({
    storeName:"Tienda de prueba",storeCode:"T01",dates:["2026-12-14","2026-12-15","2026-12-16","2026-12-17","2026-12-18","2026-12-19","2026-12-20"],
    employees:[{name:"Persona de prueba",document:"00000000",role:"Supervisor",shifts,capaMinutes:120,totalMinutes:2100,extraMinutes:0,missingMinutes:780}],
  });
  const sheet = book.Sheets.Horario;
  assert.equal(sheet.K1.v,"H");
  assert.equal(sheet.K4.v,33);
  assert.equal(sheet.K7.v,"H");
  assert.equal(sheet.K10.v,33);
  assert.equal(styles.get("K1"),1);
  assert.equal(styles.get("K7"),1);
  assert.ok(sheet["!merges"].some(({s,e})=>s.c===10&&s.r===0&&e.c===10&&e.r===2));
  assert.ok(sheet["!merges"].some(({s,e})=>s.c===10&&s.r===6&&e.c===10&&e.r===8));
});
