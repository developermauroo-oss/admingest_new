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
export type CountHeader = {
  id: string; created_at: string; closed_at: string | null;
  status: "open" | "closed";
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
