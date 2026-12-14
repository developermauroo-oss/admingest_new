import assert from "node:assert/strict";
import test from "node:test";
import {clonePreviousSchedule,shiftScheduleDate} from "../src/features/asistencia/domain/schedule-clone.ts";
test("shift date across year",()=>assert.equal(shiftScheduleDate("2027-01-04",-7),"2026-12-28"));
test("copy regular shifts, preserve destination holiday and absences, flag missing rows",()=>{
 const current={"a:2027-01-06":{kind:"VAC"}};
 const result=clonePreviousSchedule({weekStart:"2027-01-04",employeeIds:["a","new"],holidays:["2027-01-05"],current,previous:[{personaId:"a",date:"2026-12-28",kind:"P",start:"07:00",end:"16:00",hasBreak:true,breakMinutes:90},{personaId:"a",date:"2026-12-29",kind:"C"},{personaId:"a",date:"2026-12-30",kind:"A"},{personaId:"a",date:"2026-12-31",kind:"F"},{personaId:"a",date:"2027-01-01",kind:"D"},{personaId:"former",date:"2026-12-28",kind:"A"}]});
 assert.equal(result.copied,2);assert.equal(result.entries["a:2027-01-04"].breakMinutes,90);assert.equal(result.entries["a:2027-01-06"].kind,"VAC");assert.equal(result.entries["a:2027-01-08"].kind,"D");assert.ok(result.pending.includes("a:2027-01-07"));assert.ok(result.pending.includes("new:2027-01-04"));assert.equal(result.entries["former:2027-01-04"],undefined);assert.equal(result.entries["a:2027-01-05"],undefined);assert.equal(Object.keys(current).length,1);
});
