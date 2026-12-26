import { test } from "node:test";
import assert from "node:assert/strict";
import { buildStockAlerts, alertCategory, parseAlertFilters, filterStockAlerts, coverageDays, suggestedUnits, summarizeStockAlerts, stockAlertTrend } from "../src/features/inventario/domain/stock-alerts.ts";
const product = (id, principal = "HHP", type = null) => ({id, sku:id, nombre:id, categoria:principal, categoria_principal:principal, categoria_venta:type, familia:null});
const sale = (productId, day, quantity) => ({productId, day, quantity});
test("detecta agotados aunque no estén en la vista de stock y prioriza velocidad", () => {
 const rows = buildStockAlerts([product("fast"),product("slow"),product("low"),product("enough")],
 [sale("fast","2026-12-22",2),sale("fast","2026-12-23",2),sale("slow","2026-12-20",2),sale("slow","2026-12-26",2),sale("low","2026-12-25",4),sale("enough","2026-12-25",5)],
 [{productId:"low",quantity:2},{productId:"enough",quantity:3}]);
 assert.deepEqual(rows.map(r=>r.id),["fast","slow","low"]);
 assert.equal(rows[0].velocity,2);
 assert.equal(rows[0].stock,0);
});
test("excluye accesorios distintos de POWER y productos con poca demanda", () => {
 assert.equal(alertCategory(product("charger","ACC","POWER")), "POWER");
 assert.equal(alertCategory(product("case","ACC","CASE")), null);
 assert.equal(alertCategory(product("tab","TAB")), "TABS");
 assert.equal(alertCategory(product("watch","WEA")), "WEA");
 assert.equal(buildStockAlerts([product("p")],[sale("p","2026-12-26",1)],[]).length,0);
});

test("rango predeterminado de 30 días y rangos mayores", () => {
 const today="2026-12-26";
 assert.equal(parseAlertFilters({},today).from,"2026-11-27");
 assert.equal(parseAlertFilters({period:"60"},today).from,"2026-10-28");
 assert.equal(parseAlertFilters({period:"90"},today).days,90);
 const custom=parseAlertFilters({period:"custom",from:"2026-11-01",to:"2026-12-01"},today);
 assert.equal(custom.days,31);
 assert.equal(custom.error,undefined);
 for(const [from,to] of [["2026-02-30","2026-03-02"],["2026-12-27","2026-12-28"],["2026-12-26","2026-12-25"],["2025-01-01","2026-12-26"]])
  assert.ok(parseAlertFilters({period:"custom",from,to},today).error);
});
test("promedio usa todos los días del rango y no solo días de venta", () => {
 const rows=buildStockAlerts([product("p")],[sale("p","2026-12-22",6),sale("p","2026-12-23",3)],[],30);
 assert.equal(rows[0].dailyAverage,0.3);
 assert.ok(Math.abs(rows[0].weeklyAverage-2.1)<1e-9);
 assert.equal(rows[0].velocity,4.5);
});
test("filtros combinados por SKU, categoría, stock, mínimo vendido y orden", () => {
 const rows=buildStockAlerts([product("ÁBC","TAB"),product("ABC2","TAB"),product("ABC3","HHP")],
 [sale("ÁBC","2026-12-20",6),sale("ABC2","2026-12-20",9),sale("ABC3","2026-12-20",7)],
 [{productId:"ABC2",quantity:1}],30);
 const filters=parseAlertFilters({category:"TABS",stock:"0",search:"abc",minSold:"5"},"2026-12-26");
 assert.deepEqual(filterStockAlerts(rows,filters).map(r=>r.id),["ÁBC"]);
 assert.deepEqual(filterStockAlerts(rows,{...filters,stock:"",sort:"sold"}).map(r=>r.id),["ABC2","ÁBC"]);
 assert.equal(filterStockAlerts(rows,{...filters,minSold:7}).length,0);
});

test("cobertura, reposición objetivo y resumen se calculan por SKU", () => {
 const rows=buildStockAlerts([product("p"),product("q","TAB"),product("r","WEA")],
 [sale("p","2026-12-20",15),sale("q","2026-12-20",10),sale("r","2026-12-20",2)],
 [{productId:"q",quantity:1},{productId:"r",quantity:2}],30);
 const p=rows.find(r=>r.id==="p"),q=rows.find(r=>r.id==="q"),r=rows.find(r=>r.id==="r");
 assert.equal(coverageDays(p),0);assert.equal(coverageDays(q),3);
 assert.equal(suggestedUnits(p,14),7);assert.equal(suggestedUnits(q,14),4);assert.equal(suggestedUnits(r,14),0);
 const summary=summarizeStockAlerts(rows,14);
 assert.equal(summary.suggested,11);assert.equal(summary.exhaustedSold,15);assert.equal(summary.soon,1);
 assert.equal(summary.stock,3);assert.equal(summary.sold,27);assert.equal(summary.categories[1].suggested,4);
 assert.deepEqual(summary.priority.map(x=>x.id),["p","q"]);
 assert.equal(parseAlertFilters({horizon:"30"},"2026-12-26").horizon,30);
});
test("la serie temporal conserva ceros y agrupa rangos largos sin perder ventas",()=>{
 const rows=buildStockAlerts([product("p")],[sale("p","2026-11-01",2),sale("p","2026-11-07",3),sale("p","2026-12-20",5)],[],60);
 const trend=stockAlertTrend(rows,"2026-11-01",60);
 assert.equal(trend.length,9);assert.equal(trend[0].sold,5);assert.equal(trend[1].sold,0);assert.equal(trend.at(-1).days,4);
 assert.equal(trend.reduce((s,r)=>s+r.sold,0),10);
 const daily=stockAlertTrend(rows,"2026-11-01",7);
 assert.deepEqual(daily.map(r=>r.sold),[2,0,0,0,0,0,3]);
});
