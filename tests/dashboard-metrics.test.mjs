import {test} from "node:test";
import assert from "node:assert/strict";
import {aggregateDashboard,dashboardPeriod} from "../src/features/dashboard/domain/metrics.ts";
test("separa venta total de AMT, láminas y SC+, respeta fecha Lima y metas",()=>{
 const d=aggregateDashboard("2026-12-26",7,[{id:"x",fecha:"2026-12-26T04:59:00Z",promotor_id:"a",total:100},{id:"y",fecha:"2026-12-26T05:00:00Z",promotor_id:"a",total:150}],[
 {fecha:"2026-12-26",promotor_id:"a",subtotal:100,cantidad:1,componente_amt:"HHP_FP",es_sc_plus:false,es_lamina:false},
 {fecha:"2026-12-26",promotor_id:"a",subtotal:20,cantidad:1,componente_amt:"",es_sc_plus:false,es_lamina:true},
 {fecha:"2026-12-26",promotor_id:"a",subtotal:30,cantidad:1,componente_amt:"",es_sc_plus:true,es_lamina:false}],
 [{fecha:"2026-12-26",cuota_amt:200,cuota_laminas:20,cuota_sc_plus:50}],[],{a:"Ana"});
 assert.equal(d.today.total,150);assert.equal(d.yesterday.total,100);assert.equal(d.today.amt,100);assert.equal(d.today.laminas,20);assert.equal(d.today.scPlus,30);assert.equal(d.matchedAmt,100);assert.equal(d.quotaTotal,200);assert.equal(d.sellers[0].total,150);assert.equal(d.daily[0].quota,null);assert.equal(d.categories.length,3);
});
test("periodos permitidos",()=>{assert.equal(dashboardPeriod("7"),7);assert.equal(dashboardPeriod("30"),30);assert.equal(dashboardPeriod("999"),14);});
