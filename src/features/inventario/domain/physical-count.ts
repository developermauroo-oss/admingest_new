export const COUNT_LOCATIONS = ["stock", "devoluciones", "exhibiciones", "sin_ubicacion"] as const;
export type CountLocation = typeof COUNT_LOCATIONS[number];
export const LOCATION_LABELS: Record<CountLocation, string> = {
  stock: "Stock", devoluciones: "Devoluciones", exhibiciones: "Exhibiciones", sin_ubicacion: "Sin ubicación asignable",
};
export type ScanKind = "imei" | "sku";
export type ScanMode = ScanKind | "auto";
export type CountExpected = {
  code: string; sku: string; name: string; kind: ScanKind;
  location: CountLocation; expected: number;
};
export type CountScan = {
  id: string; code: string; sku: string | null; name: string; kind: ScanKind;
  location: CountLocation; known: boolean; at: string; voidedAt?: string;
};
export type CountFinalization = {responsible_name:string;supervisor_name:string;observations:string;finalized_at:string;finalized_by:string};
export type CountFinalizationInput = Pick<CountFinalization,"responsible_name"|"supervisor_name"|"observations">;
export type CountHeader = {
  id: string; created_at: string; closed_at: string | null;
  status: "open" | "closed";
  finalization?: CountFinalization | null;
};
export type CountSession = CountHeader & {
  snapshot_id: string; baseline: CountExpected[]; scans: CountScan[];
};
export type CountLine = {
  code: string; sku: string | null; name: string; kind: ScanKind;
  location: CountLocation; expected: number; counted: number; known: boolean;
};
export function reconcileCount(baseline: CountExpected[], scans: CountScan[], aggregate = false) {
  const rows = new Map<string, CountLine>();
  const key = (v: {location: CountLocation; kind: ScanKind; code: string}) =>
    JSON.stringify([aggregate ? "all" : v.location, v.kind, v.code]);
  for (const e of baseline) {
    const k = key(e);
    const prev = rows.get(k);
    rows.set(k, {...e, expected: (prev?.expected ?? 0) + e.expected, counted: 0, known: true});
  }
  for (const s of scans) {
    if (s.voidedAt) continue;
    const k = key(s);
    const row = rows.get(k) ?? {
      code: s.code, sku: s.sku, name: s.name, kind: s.kind, location: s.location,
      expected: 0, counted: 0, known: s.known,
    };
    row.counted += 1;
    rows.set(k, row);
  }
  const lines = [...rows.values()].filter(r => r.expected > 0 || r.counted > 0);
  const totals = lines.reduce((t,r) => ({
    expected: t.expected + r.expected,
    counted: t.counted + r.counted,
    matched: t.matched + Math.min(r.expected, r.counted),
    missing: t.missing + Math.max(r.expected - r.counted, 0),
    surplus: t.surplus + Math.max(r.counted - r.expected, 0),
    unknown: t.unknown + (r.known ? 0 : r.counted),
  }), {expected:0,counted:0,matched:0,missing:0,surplus:0,unknown:0});
  return {lines, totals};
}

// Un IMEI/serie identifica una sola unidad. Los SKU pueden repetirse.
export function findDuplicateSerial(scans: CountScan[], code: string) {
  const normalized = code.trim().toUpperCase();
  return scans.find(s => !s.voidedAt && s.kind === "imei" && s.code.trim().toUpperCase() === normalized);
}

export type PendingPhysicalScan = {id:string;code:string;mode:ScanMode;at:string;error?:string};
export type PhysicalScanAck = {id:string;scan:CountScan;error?:never} | {id:string;scan?:never;error:string};

// Solo los códigos reconocidos en el corte se concilian de forma optimista.
// Los demás esperan la clasificación autoritativa de Supabase.
export function previewPhysicalScan(baseline: CountExpected[], item: PendingPhysicalScan): CountScan | null {
  if (item.error) return null;
  const code=item.code.trim().toUpperCase();
  const serial=baseline.find(e=>e.kind==="imei" && e.code===code);
  const entry=serial ?? baseline.find(e=>e.kind==="sku" && e.code===code);
  if (!entry || (item.mode!=="auto" && item.mode!==entry.kind)) return null;
  const locations=new Set(baseline.filter(e=>e.kind===entry.kind && e.code===code && e.expected>0).map(e=>e.location));
  return {id:item.id,code,sku:entry.sku,name:entry.name,kind:entry.kind,known:true,at:item.at,
    location:locations.size===1 ? [...locations][0] : "sin_ubicacion"};
}
export function mergePhysicalScans(saved: CountScan[], incoming: CountScan[]): CountScan[] {
  const byId=new Map(saved.map(s=>[s.id,s]));
  for(const scan of incoming) byId.set(scan.id,scan);
  return [...byId.values()];
}
export function optimisticPhysicalScans(session: CountSession, pending: PendingPhysicalScan[]): CountScan[] {
  const savedIds=new Set(session.scans.map(s=>s.id));
  const result=[...session.scans];
  for(const item of pending){
    if(savedIds.has(item.id)) continue;
    const scan=previewPhysicalScan(session.baseline,item);
    if(scan && !(scan.kind==="imei" && findDuplicateSerial(result,scan.code))) result.push(scan);
  }
  return result;
}

export type ProductCountLine = {
  key: string; sku: string | null; name: string; expected: number; counted: number;
  matched: number; missing: number; surplus: number; known: boolean; kinds: ScanKind[];
};

// Agrupar por SKU exacto (variante), sin compensar IMEI faltantes con series sobrantes.
export function reconcileProducts(lines: CountLine[]): ProductCountLine[] {
  const products = new Map<string, ProductCountLine>();
  for (const line of lines) {
    const key = physicalProductKey(line);
    const row = products.get(key) ?? {
      key,sku:line.sku,name:line.name,expected:0,counted:0,matched:0,missing:0,surplus:0,known:line.known,kinds:[],
    };
    if(!row.kinds.includes(line.kind)) row.kinds.push(line.kind);
    row.expected += line.expected;
    row.counted += line.counted;
    row.matched += Math.min(line.expected,line.counted);
    row.missing += Math.max(line.expected-line.counted,0);
    row.surplus += Math.max(line.counted-line.expected,0);
    products.set(key,row);
  }
  const priority = (row:ProductCountLine) => row.surplus>0 ? 1 : row.missing>0 ? 0 : 2;
  return [...products.values()].sort((a,b)=>priority(a)-priority(b) ||
    a.name.localeCompare(b.name,"es") || (a.sku??"").localeCompare(b.sku??""));
}

export const MAX_COUNT_QUANTITY = 500;
export function skuQuantityTarget(baseline:CountExpected[], scans:CountScan[], code:string, mode:ScanMode) {
  const normalized=code.trim().toUpperCase();
  const entries=baseline.filter(e=>e.code===normalized);
  if(entries.some(e=>e.kind==="imei") || scans.some(s=>s.kind==="imei" && s.code===normalized)) return null;
  if(mode==="imei") return null;
  const sku=entries.find(e=>e.kind==="sku");
  const known= scans.find(s=>s.kind==="sku" && s.code===normalized && s.known);
  if(!sku && !known && mode!=="sku") return null;
  return {code:normalized,name:sku?.name??known?.name??"SKU por verificar",
    expected:entries.filter(e=>e.kind==="sku").reduce((total,e)=>total+e.expected,0)};
}
export function validCountQuantity(value:string):number|null {
  if(!/^\d+$/.test(value.trim())) return null;
  const n=Number(value);
  return Number.isSafeInteger(n) && n>=1 && n<=MAX_COUNT_QUANTITY ? n : null;
}

export type ProductCountFilter = "all" | "pending" | "partial" | "missing" | "matched" | "surplus" | "unknown";
export function matchesProductCountFilter(row:ProductCountLine, status:ProductCountFilter, kind:ScanKind|"all"):boolean {
  if(kind!=="all" && !row.kinds.includes(kind)) return false;
  switch(status){
    case "pending": return row.expected>0 && row.counted===0;
    case "partial": return row.matched>0 && row.missing>0 && row.surplus===0;
    case "missing": return row.missing>0;
    case "matched": return row.expected>0 && row.missing===0 && row.surplus===0;
    case "surplus": return row.surplus>0;
    case "unknown": return !row.known;
    default: return true;
  }
}

export function physicalProductKey(item:Pick<CountLine,"sku"|"known"|"kind"|"code">):string {
  return item.known && item.sku ? JSON.stringify(["sku",item.sku]) : JSON.stringify(["unknown",item.kind,item.code]);
}

// Prioridad de conciliación intacta; dentro de cada bloque, últimas lecturas primero.
export function orderProductsByRecentScan(rows:ProductCountLine[], scans:CountScan[]):ProductCountLine[] {
  const recency=new Map<string,number>();
  scans.forEach((scan,index)=>{if(!scan.voidedAt) recency.set(physicalProductKey(scan),index);});
  const priority=(row:ProductCountLine)=>row.surplus>0?1:row.missing>0?0:2;
  return [...rows].sort((a,b)=>priority(a)-priority(b) ||
    (recency.get(b.key)??-1)-(recency.get(a.key)??-1) ||
    a.name.localeCompare(b.name,"es") || (a.sku??"").localeCompare(b.sku??""));
}

export function summarizeCountLocations(lines:CountLine[]) {
  return COUNT_LOCATIONS.map(location=>{
    const totals=lines.filter(row=>row.location===location).reduce((acc,row)=>({
      expected:acc.expected+row.expected,
      counted:acc.counted+row.counted,
      matched:acc.matched+Math.min(row.expected,row.counted),
      missing:acc.missing+Math.max(row.expected-row.counted,0),
      surplus:acc.surplus+Math.max(row.counted-row.expected,0),
    }),{expected:0,counted:0,matched:0,missing:0,surplus:0});
    return {location,...totals};
  }).filter(row=>row.location!=="sin_ubicacion" || row.expected>0 || row.counted>0);
}

export function validateCountFinalization(input:CountFinalizationInput):CountFinalizationInput|null {
  const responsible_name=input.responsible_name.trim(),supervisor_name=input.supervisor_name.trim(),observations=input.observations.trim();
  return responsible_name.length>0 && responsible_name.length<=160 && supervisor_name.length>0 && supervisor_name.length<=160 && observations.length>0 && observations.length<=8000
    ? {responsible_name,supervisor_name,observations} : null;
}
