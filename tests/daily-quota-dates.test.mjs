import assert from "node:assert/strict";
import test from "node:test";
import { isDailyQuotaDate, quotaDateOffset, quotaWeekDates, limaToday } from "../src/features/cuotas/domain/daily-quota-dates.ts";
test("permite fechas futuras válidas, rechaza días inexistentes",()=>{
  assert.equal(isDailyQuotaDate("2026-12-21"),true);
  assert.equal(isDailyQuotaDate("2026-02-30"),false);
  assert.equal(isDailyQuotaDate("2028-02-29"),true);
  assert.equal(isDailyQuotaDate("0000-01-01"),false);
});
test("navega entre semanas y años sin cambiar el día por zona horaria",()=>{
  assert.equal(quotaDateOffset("2026-12-31",1),"2027-01-01");
  assert.equal(quotaDateOffset("2026-01-01",-1),"2025-12-31");
  assert.deepEqual(quotaWeekDates("2026-12-20"),["2026-12-14","2026-12-15","2026-12-16","2026-12-17","2026-12-18","2026-12-19","2026-12-20"]);
  assert.equal(quotaWeekDates("2026-12-21")[6],"2026-12-27");
});
test("hoy se determina con la medianoche de Perú",()=>{
  assert.equal(limaToday(new Date("2026-12-21T04:59:59Z")),"2026-12-20");
  assert.equal(limaToday(new Date("2026-12-21T05:00:00Z")),"2026-12-21");
});
