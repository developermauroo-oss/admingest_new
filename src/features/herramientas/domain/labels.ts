export type ToolStock = { sku: string; name: string; category: string; warehouse: string; location: string; quantity: number };
export type LabelRow = { id: number; sku: string; name: string; storage: string; color: string; price: string; quantity: number };
export type Format = "hooks" | "small" | "large";
export const MAX_LABELS = 2000;
export const formats = {
  hooks: { width: 50, height: 35, columns: 3, rows: 6, left: 20, top: 18.5, gapX: 10, gapY: 10 },
  small: { width: 13, height: 19, columns: 5, rows: 7, left: 67, top: 3, gapX: 2.75, gapY: 2 },
  large: { width: 25, height: 19, columns: 3, rows: 7, left: 65, top: 4, gapX: 2, gapY: 4 },
} as const;
export const clean = (value: string) => value.trim().toUpperCase().replace(/\s+/g, " ");
export const money = (value: string) => "S/ " + Number(value).toLocaleString("es-PE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function validPrice(value: string) {
  return value.trim() !== "" && Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 999999.99;
}
export function categoryGroup(value: string) {
  const cat = clean(value);
  if (cat.startsWith("HHP")) return "HHP";
  if (cat.startsWith("TAB")) return "TAB";
  if (cat.startsWith("WEA")) return "WEA";
  return "";
}
export function modelFields(description: string) {
  const raw = clean(description);
  const compact = raw.replace(/\b\d{1,4}\s*(?:GB|TB)\b/g, " ").replace(/\s+/g, "");
  const z = compact.match(/Z(FLIP|FOLD)(\d+)/);
  const tab = compact.match(/TAB([AS]\d+)(ULTRA|FEPLUS|FE\+|FE|LITE|PLUS|\+)?/);
  const phone = compact.match(/(?:GALAXY)?([AS]\d{2})(ULTRA|FE|PLUS|\+)?/);
  const suffix = (v?: string) => v === "ULTRA" ? "U" : v === "PLUS" ? "+" : v === "FEPLUS" ? "FE+" : v || "";
  let name = raw.match(/GALAXY\s+([A-Z0-9+]+)/)?.[1] || raw.split(" ").slice(0, 2).join(" ") || "MODELO";
  if (z) name = "Z " + z[1] + z[2];
  else if (tab) {
    const v = suffix(tab[2]);
    name = (v.startsWith("FE") || v === "LITE" ? "" : "TAB ") + tab[1] + (v === "LITE" ? " LITE" : v);
  } else if (phone) name = phone[1] + (phone[2] === "FE" ? "F" : suffix(phone[2]));
  const storage = raw.match(/\b(\d{1,4})\s*(GB|TB)\b/);
  const colors: [string, RegExp][] = [
    ["SILVERBLUE", /SILVER\s*BLUE|SLIVER\s*BLUE/], ["ICEBLU", /ICE\s*BLU/], ["NAVI", /NAVY/],
    ["BLACK", /BLACK|\bBLK\b/], ["WHITE", /WHITE|\bWHT\b/], ["GRAY", /GRAY|GREY/],
    ["SILVER", /SILVER/], ["BLUE", /BLUE/], ["RED", /\bRED\b/], ["GREEN", /GREEN|MINT/],
    ["PINK", /PINK|ROSE/], ["PURPLE", /PURPLE|VIOLET|LAVENDER/], ["GOLD", /GOLD/],
    ["YELLOW", /YELLOW/], ["ORANGE", /ORANGE|PEACH/], ["BEIGE", /BEIGE|CREAM/],
  ];
  return { name, storage: storage ? storage[1] + storage[2] : "-", color: colors.find(([, re]) => re.test(raw))?.[0] || "-" };
}
export function stockLabels(stock: ToolStock[], scope: string, warehouse: string): Omit<LabelRow, "id">[] {
  const grouped = new Map<string, Omit<LabelRow, "id">>();
  for (const item of stock) {
    const location = clean(item.location);
    if (location !== "STOCK" || (warehouse && item.warehouse !== warehouse)) continue;
    const group = categoryGroup(item.category);
    if (!group || (scope !== "ALL" && group !== scope)) continue;
    if (!Number.isSafeInteger(item.quantity) || item.quantity <= 0) continue;
    const fields = modelFields(item.name);
    const key = JSON.stringify([fields.name, fields.storage, fields.color]);
    const previous = grouped.get(key);
    if (previous) {
      previous.quantity += item.quantity;
      if (previous.sku !== item.sku) previous.sku = "";
    } else grouped.set(key, { ...fields, sku: item.sku, price: "", quantity: item.quantity });
  }
  return [...grouped.values()].sort((a,b) => b.quantity - a.quantity || a.name.localeCompare(b.name));
}
export function labelCount(rows: LabelRow[]) {
  return rows.reduce((sum, row) => sum + (Number.isSafeInteger(row.quantity) && row.quantity > 0 ? row.quantity : 0), 0);
}
export function validRows(rows: LabelRow[], format: Format) {
  const count = labelCount(rows);
  return rows.length > 0 && count > 0 && count <= MAX_LABELS && rows.every(row =>
    row.name.trim() && Number.isSafeInteger(row.quantity) && row.quantity > 0 &&
    (format === "hooks" ? validPrice(row.price) : row.storage.trim() && row.color.trim()));
}
const pt = (mm: number) => mm * 72 / 25.4;
const n = (value: number) => Number(value.toFixed(3));
function literal(value: string) {
  return "(" + [...value.replace(/[\r\n\t]/g, " ")].map(char => {
    const code = char.charCodeAt(0);
    if ("()\\".includes(char)) return "\\" + char;
    if (code >= 32 && code <= 126) return char;
    if (code >= 160 && code <= 255) return "\\" + code.toString(8).padStart(3, "0");
    return "?";
  }).join("") + ")";
}
function weight(value: string) {
  return [...value].reduce((sum, char) => sum + ("Iil.,: ".includes(char) ? .31 : "WM@%".includes(char) ? .94 : .66), 0);
}
function centered(value: string, x: number, y: number, width: number, size: number, gray: number) {
  const units = Math.max(weight(value), 1);
  const font = Math.min(size, (width - pt(1.5)) / units);
  return gray + " g BT /F1 " + n(font) + " Tf 1 0 0 1 " + n(x + (width - units * font) / 2) + " " + n(y) + " Tm " + literal(value) + " Tj ET";
}
function wrapTitle(value: string) {
  const words = clean(value).split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (line && (line + " " + word).length > 22) { lines.push(line); line = word; }
    else line = line ? line + " " + word : word;
  }
  if (line) lines.push(line);
  if (lines.length > 3) return [...lines.slice(0, 2), lines[2] + "..."];
  return lines;
}
/** Vectorial A4, sin dependencias. Las coordenadas se expresan en mm desde arriba. */
export function generateLabelsPdf(rows: LabelRow[], format: Format): string {
  if (!validRows(rows, format)) throw new Error("Revisa los datos y cantidades de la cola.");
  const f = formats[format];
  const perPage = f.columns * f.rows;
  const labels = rows.flatMap(row => Array.from({ length: row.quantity }, () => row));
  const streams: string[] = [];
  const width = pt(210), height = pt(297);
  for (let start = 0; start < labels.length; start += perPage) {
    const commands: string[] = [];
    labels.slice(start, start + perPage).forEach((row, index) => {
      const x = pt(f.left + index % f.columns * (f.width + f.gapX));
      const y = height - pt(f.top + Math.floor(index / f.columns) * (f.height + f.gapY));
      const w = pt(f.width), h = pt(f.height);
      if (format === "hooks") {
        commands.push("0 g " + [n(x), n(y-h), n(w), n(h)].join(" ") + " re f");
        const lines = wrapTitle(row.name);
        lines.forEach((line, i) => commands.push(centered(line, x, y - pt(7 + i * 4.5), w, 11, 1)));
        commands.push(centered(money(row.price), x, y-h+pt(5.2), w, 20, 1));
      } else {
        const base = format === "small" ? 9 : 10;
        const offset = format === "small" ? 5.8 : 7.2;
        const step = format === "small" ? 4.2 : 5.2;
        [row.name, row.storage, row.color].forEach((line, i) =>
          commands.push(centered(clean(line), x, y-pt(offset+i*step), w, base, 0)));
      }
    });
    streams.push(commands.join("\n") + "\n");
  }
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [" + streams.map((_, i) => (4+i*2) + " 0 R").join(" ") + "] /Count " + streams.length + " >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
  ];
  streams.forEach((stream, i) => {
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + n(width) + " " + n(height) + "] /Resources << /Font << /F1 3 0 R >> >> /Contents " + (5+i*2) + " 0 R >>");
    objects.push("<< /Length " + stream.length + " >>\nstream\n" + stream + "endstream");
  });
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, i) => { offsets.push(pdf.length); pdf += (i+1) + " 0 obj\n" + object + "\nendobj\n"; });
  const xref = pdf.length;
  pdf += "xref\n0 " + offsets.length + "\n0000000000 65535 f \n";
  offsets.slice(1).forEach(offset => { pdf += String(offset).padStart(10, "0") + " 00000 n \n"; });
  return pdf + "trailer\n<< /Size " + offsets.length + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n";
}
