import { test } from "node:test";
import assert from "node:assert/strict";
import { reconcileCount, findDuplicateSerial, previewPhysicalScan, optimisticPhysicalScans, mergePhysicalScans } from "../src/features/inventario/domain/physical-count.ts";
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
