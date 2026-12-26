import { test } from "node:test";
import assert from "node:assert/strict";
import { buildStockAlerts, alertCategory } from "../src/features/inventario/domain/stock-alerts.ts";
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
