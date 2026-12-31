import { test } from "node:test";
import assert from "node:assert/strict";
import { validateCountFinalization, reconcileCount, summarizeCountLocations, findDuplicateSerial, previewPhysicalScan, optimisticPhysicalScans, mergePhysicalScans, reconcileProducts, orderProductsByRecentScan, physicalProductKey, matchesProductCountFilter, skuQuantityTarget, validCountQuantity } from "../src/features/inventario/domain/physical-count.ts";
const e=(code,kind,location,expected)=>({code,sku:code,name:code,kind,location,expected});
const s=(id,code,kind,location,extra={})=>({id,code,sku:code,name:code,kind,location,known:true,at:"2026-12-27T15:00:00Z",...extra});
test("SKU repetido suma unidades y no compensa faltantes con sobrantes",()=>{
  const result=reconcileCount([e("A","sku","stock",2),e("B","sku","stock",2)],
    [s("1","A","sku","stock"),s("2","A","sku","stock"),s("3","A","sku","stock")]);
  assert.deepEqual(result.totals,{expected:4,counted:3,matched:2,missing:2,surplus:1,unknown:0});
});
test("IMEI en otra ubicación se refleja como faltante y sobrante",()=>{
  const result=reconcileCount([e("001","imei","stock",1)],[s("1","001","imei","exhibiciones")]);
  assert.equal(result.totals.matched,0);
  assert.equal(result.totals.missing,1);
  assert.equal(result.totals.surplus,1);
});
test("anulaciones y códigos desconocidos no alteran el esperado",()=>{
  const result=reconcileCount([e("A","sku","devoluciones",1)],
    [s("1","A","sku","devoluciones",{voidedAt:"2026-12-27"}),s("2","XYZ","imei","stock",{known:false})]);
  assert.equal(result.totals.counted,1);
  assert.equal(result.totals.unknown,1);
  assert.equal(result.totals.missing,1);
});
test("distingue códigos iguales de diferentes tipos y conserva ceros iniciales",()=>{
  const result=reconcileCount([e("001","imei","stock",1),e("001","sku","stock",1)],
    [s("1","001","imei","stock")]);
  assert.equal(result.totals.matched,1);
  assert.equal(result.totals.missing,1);
});


test("conciliación abierta agrupa códigos de distintas ubicaciones", () => {
  const base=[{code:"SKU-X",sku:"SKU-X",name:"Accesorio",kind:"sku",location:"stock",expected:1},{code:"SKU-X",sku:"SKU-X",name:"Accesorio",kind:"sku",location:"exhibiciones",expected:2}];
  const scans=[{id:"1",code:"SKU-X",sku:"SKU-X",name:"Accesorio",kind:"sku",location:"sin_ubicacion",known:true,at:"2026-12-30"}];
  const live=reconcileCount(base,scans,true);
  assert.equal(live.lines.length,1); assert.equal(live.lines[0].expected,3); assert.equal(live.totals.matched,1);
  const final=reconcileCount(base,scans); assert.equal(final.lines.length,3); assert.equal(final.lines.find(r=>r.location==="sin_ubicacion").counted,1);
});


test("duplicados: solo series activas, normalizadas; SKU y anulados permitidos", () => {
  const scan={id:"1",code:"SERIE-1",sku:"SKU-1",name:"Equipo",kind:"imei",location:"stock",known:true,at:"2026-12-30"};
  assert.equal(findDuplicateSerial([scan]," serie-1 ")?.id,"1");
  assert.equal(findDuplicateSerial([{...scan,voidedAt:"2026-12-30"}],"SERIE-1"),undefined);
  assert.equal(findDuplicateSerial([{...scan,kind:"sku",code:"SKU-1"}],"SKU-1"),undefined);
});

test("previsualización inmediata sin duplicar solicitudes confirmadas ni IMEI",()=>{
  const session={baseline:[e("IMEI","imei","exhibiciones",1),e("SKU","sku","stock",3)],scans:[s("saved","SKU","sku","stock")]};
  const p=(id,code,mode="auto",extra={})=>({id,code,mode,at:"2026-12-30",...extra});
  const pending=[p("saved","SKU"),p("a","IMEI"),p("b","IMEI"),p("c","SKU"),p("d","SKU"),p("e","UNKNOWN"),p("f","SKU","auto",{error:"rechazado"})];
  const optimistic=optimisticPhysicalScans(session,pending);
  assert.equal(optimistic.length,4);
  assert.equal(optimistic.find(x=>x.id==="a").location,"exhibiciones");
  assert.equal(previewPhysicalScan(session.baseline,p("z","IMEI","sku")),null);
  assert.equal(mergePhysicalScans(optimistic,[{...optimistic[0],voidedAt:"2026-12-30"}]).length,4);
});

test("resumen por variante: agrupa IMEI y conserva las diferencias de identidad",()=>{
  const base=[{...e("I1","imei","stock",1),sku:"S26-512-BLACK",name:"S26 Ultra 512 GB Negro"},
    {...e("I2","imei","exhibiciones",1),sku:"S26-512-BLACK",name:"S26 Ultra 512 GB Negro"},
    {...e("I3","imei","stock",1),sku:"S26-512-BLUE",name:"S26 Ultra 512 GB Azul"}];
  const scans=[s("1","I1","imei","stock",{sku:"S26-512-BLACK"}),s("2","OTHER","imei","sin_ubicacion",{sku:"S26-512-BLACK",name:"S26 Ultra 512 GB Negro"})];
  const rows=reconcileProducts(reconcileCount(base,scans,true).lines);
  const black=rows.find(r=>r.sku==="S26-512-BLACK");
  assert.equal(rows.length,2);
  assert.deepEqual([black.expected,black.counted,black.matched,black.missing,black.surplus],[2,2,1,1,1]);
  const complete=reconcileProducts(reconcileCount(base,[scans[0],s("3","I2","imei","exhibiciones",{sku:"S26-512-BLACK"})],true).lines);
  assert.equal(complete.at(-1).sku,"S26-512-BLACK");
  assert.equal(complete.at(-1).matched,2);
});
test("resumen de SKU repetidos y códigos desconocidos no mezcla variantes",()=>{
  const base=[e("ACC","sku","stock",3)];
  const scans=[s("1","ACC","sku","stock"),s("2","ACC","sku","stock"),s("3","X","imei","sin_ubicacion",{known:false,sku:null}),s("4","Y","imei","sin_ubicacion",{known:false,sku:null})];
  const rows=reconcileProducts(reconcileCount(base,scans,true).lines);
  assert.equal(rows.length,3);
  assert.equal(rows.find(r=>r.sku==="ACC").counted,2);
  assert.equal(rows.find(r=>r.sku==="ACC").missing,1);
});

test("modal de cantidad para SKU, no para series y validación de enteros",()=>{
  const base=[e("SERIAL","imei","stock",1),e("ACC","sku","stock",3),e("ACC","sku","exhibiciones",2)];
  assert.equal(skuQuantityTarget(base,[],"SERIAL","auto"),null);
  assert.equal(skuQuantityTarget(base,[],"SERIAL","sku"),null);
  assert.equal(skuQuantityTarget(base,[]," acc ","auto").expected,5);
  assert.equal(skuQuantityTarget(base,[],"OTHER","sku").code,"OTHER");
  assert.equal(skuQuantityTarget(base,[],"OTHER","auto"),null);
  assert.equal(validCountQuantity("12"),12);
  for(const invalid of ["0","-1","1.5","1e2","501",""]) assert.equal(validCountQuantity(invalid),null);
});

test("filtros agrupados distinguen tipos y estados sin ocultar diferencias de identidad",()=>{
  const base=[{...e("A1","imei","stock",1),sku:"A"}, {...e("A2","imei","stock",1),sku:"A"},e("B","sku","stock",3),e("C","sku","stock",1),e("D","sku","stock",1)];
  const scans=[s("1","A1","imei","stock",{sku:"A"}),s("2","EXTRA","imei","sin_ubicacion",{sku:"A"}),s("3","B","sku","stock"),s("4","C","sku","stock"),s("5","X","imei","sin_ubicacion",{sku:null,known:false})];
  const rows=reconcileProducts(reconcileCount(base,scans,true).lines);
  const filter=(status,kind="all")=>rows.filter(r=>matchesProductCountFilter(r,status,kind)).map(r=>r.sku);
  assert.deepEqual(filter("pending"),["D"]);
  assert.deepEqual(filter("partial"),["B"]);
  assert.deepEqual(filter("matched"),["C"]);
  assert.deepEqual(filter("missing","imei"),["A"]);
  assert.ok(filter("surplus").includes("A"));
  assert.ok(filter("unknown").includes(null));
  assert.deepEqual(filter("matched","imei"),[]);
});

test("orden reciente conserva conciliados al final e ignora anulaciones",()=>{
  const base=[e("A","sku","stock",3),e("B","sku","stock",3),e("C","sku","stock",1),e("D","sku","stock",3)];
  const scans=[s("1","B","sku","stock"),s("2","A","sku","stock"),s("3","C","sku","stock"),s("4","D","sku","stock",{voidedAt:"2026-12-30"}),s("5","B","sku","stock")];
  const rows=orderProductsByRecentScan(reconcileProducts(reconcileCount(base,scans,true).lines),scans);
  assert.deepEqual(rows.map(r=>r.sku),["B","A","D","C"]);
  assert.equal(rows[0].key,physicalProductKey(scans[4]));
});

test("resumen por ubicación conserva cantidades y separa códigos sin almacén",()=>{
  const base=[e("A","sku","stock",4),e("I","imei","exhibiciones",1),e("B","sku","devoluciones",2)];
  const scans=[s("1","A","sku","stock"),s("2","I","imei","exhibiciones"),s("3","X","imei","sin_ubicacion",{known:false,sku:null}),s("4","B","sku","devoluciones",{voidedAt:"2026-12-30"})];
  const rows=summarizeCountLocations(reconcileCount(base,scans).lines);
  assert.deepEqual(rows.map(r=>[r.location,r.expected,r.counted,r.missing,r.surplus]),[
    ["stock",4,1,3,0],["devoluciones",2,0,2,0],["exhibiciones",1,1,0,0],["sin_ubicacion",0,1,0,1]]);
  assert.equal(summarizeCountLocations([]).length,3);
});

test("finalización requiere nombres y observaciones no vacías",()=>{
  assert.equal(validateCountFinalization({responsible_name:"A",supervisor_name:"B",observations:"  "}),null);
  assert.equal(validateCountFinalization({responsible_name:"",supervisor_name:"B",observations:"OK"}),null);
  assert.deepEqual(validateCountFinalization({responsible_name:" A ",supervisor_name:" B ",observations:" Sin incidencias "}),{responsible_name:"A",supervisor_name:"B",observations:"Sin incidencias"});
});
