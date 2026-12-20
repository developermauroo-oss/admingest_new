import assert from "node:assert/strict";
import test from "node:test";
import { closingCoverage } from "../src/features/asistencia/domain/schedule-time.ts";
const shift=(start,end,kind="P")=>({kind,start,end});
test("cierre habitual: dos o más personas",()=>{
  assert.deepEqual(closingCoverage([shift("09:00","17:00"),shift("15:00","22:00"),shift("16:00","22:00")]),{minute:1320,count:2});
  assert.equal(closingCoverage([shift("15:00","22:00"),shift("16:00","22:00"),shift("17:00","22:00")]).count,3);
});
test("cierre individual y ausencia de cierre",()=>{
  assert.deepEqual(closingCoverage([shift("09:00","21:00"),shift("15:00","22:00")]),{minute:1320,count:1});
  assert.deepEqual(closingCoverage([shift("09:00","21:00")]),{minute:1320,count:0});
});
test("cierre extendido hasta medianoche",()=>{
  assert.deepEqual(closingCoverage([shift("15:00","22:00"),shift("16:00","00:00"),shift("17:00","00:00")]),{minute:1440,count:2});
  assert.deepEqual(closingCoverage([shift("15:00","22:00"),shift("16:00","00:00")]),{minute:1440,count:1});
});
test("feriado y ausencias no cuentan",()=>{
  assert.equal(closingCoverage([],true),null);
  assert.equal(closingCoverage([shift("15:00","22:00","VAC"),shift("15:00","22:00","D")]).count,0);
});
