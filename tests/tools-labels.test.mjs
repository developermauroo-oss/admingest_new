import test from "node:test";
import assert from "node:assert/strict";
import { formats, modelFields, stockLabels, generateLabelsPdf, validRows, validPrice } from "../src/features/herramientas/domain/labels.ts";

const row = { id: 1, sku: "SKU1", name: "Galaxy S25 Ultra", storage: "256GB", color: "BLACK", price: "159.90", quantity: 1 };
test("conserva capacidades y medidas de las plantillas originales", () => {
  assert.deepEqual(Object.values(formats).map(f => [f.width,f.height,f.columns*f.rows]), [[50,35,18],[13,19,35],[25,19,21]]);
});
test("normaliza modelo, capacidad y color", () => {
  assert.deepEqual(modelFields("Galaxy S25 Ultra 256GB Titanium Black"), { name:"S25U", storage:"256GB", color:"BLACK" });
  assert.deepEqual(modelFields("Galaxy Z Fold7 512 GB Silver Blue"), { name:"Z FOLD7", storage:"512GB", color:"SILVERBLUE" });
  assert.deepEqual(modelFields("Galaxy Tab S10 FE+ 128GB Gray"), { name:"S10FE+", storage:"128GB", color:"GRAY" });
});
test("agrupa solo stock disponible y aplica categoría y almacén", () => {
  const item = { sku:"SKU1", name:"Galaxy S25 Ultra 256GB Black", category:"HHP S", warehouse:"A", location:"Stock", quantity:2 };
  const data = [item, {...item,sku:"SKU2",quantity:3}, {...item,location:"Exhibición",quantity:8}, {...item,warehouse:"B",quantity:10}, {...item,category:"ACC",quantity:20}, {...item,quantity:0}];
  assert.equal(stockLabels(data,"HHP","A").length,1);
  assert.equal(stockLabels(data,"HHP","A")[0].quantity,5);
  assert.equal(stockLabels(data,"TAB","A").length,0);
});
test("valida cantidades enteras y precios no negativos", () => {
  assert.equal(validPrice("0"),true);
  assert.equal(validPrice(""),false);
  assert.equal(validPrice("-1"),false);
  assert.equal(validRows([{...row,quantity:1.5}],"hooks"),false);
  assert.equal(validRows([{...row,quantity:2001}],"hooks"),false);
  assert.equal(validRows([{...row,storage:""}],"small"),false);
});
test("PDF A4 multipágina con offsets y contenido coherentes", () => {
  for (const [format, f] of Object.entries(formats)) {
    const count = f.columns*f.rows+1;
    const pdf = generateLabelsPdf([{...row,quantity:count}],format);
    assert.ok(pdf.startsWith("%PDF-1.4"));
    assert.match(pdf,/\/Count 2\b/);
    assert.equal((pdf.match(/\/Type \/Page\b/g)||[]).length,2);
    assert.ok([...pdf].every(char=>char.charCodeAt(0)<128));
    const offset = Number(pdf.match(/startxref\n(\d+)/)[1]);
    assert.equal(pdf.slice(offset,offset+4),"xref");
    const entries=pdf.slice(offset).split("\n").slice(3,10);
    entries.forEach((entry,i)=>{const pos=Number(entry.slice(0,10));assert.ok(pdf.startsWith((i+1)+" 0 obj",pos));});
  }
});
