import "server-only";

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFArray, PDFDocument, PDFRawStream, StandardFonts, decodePDFRawStream, rgb } from "pdf-lib";
import { settlementTotals, type SettlementSnapshot } from "@/features/ventas/domain/sales-day-settlement";

export type SettlementPdfInput = {
  snapshot: SettlementSnapshot;
  promoter: string;
  amounts: Record<string, number>;
  notes: string;
};

export class SettlementPdfLayoutError extends Error {}

const settlementPdfFormat = "adminges:liquidacion:vouchers-v4";

/** Lee el total de ventas original del PDF emitido, no de las ventas actuales. */
function archivedSalesCents(pdf: PDFDocument): number {
  // Las liquidaciones emitidas con el diseño A4-v3 guardaron el total en metadatos.
  const storedTotal = /(?:^|\s)adminges:salesCents=(\d+)(?:\s|$)/.exec(pdf.getKeywords() ?? "");
  if (storedTotal && Number.isSafeInteger(Number(storedTotal[1]))) return Number(storedTotal[1]);
  const page = pdf.getPage(0);
  const contents = page.node.Contents();
  const streams = contents instanceof PDFArray
    ? Array.from({ length: contents.size() }, (_, index) => contents.lookup(index))
    : [contents];
  const candidates = new Set<number>();
  const expectedY = page.getHeight() - 312.63;
  for (const stream of streams) {
    if (!(stream instanceof PDFRawStream)) continue;
    const decoded = Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1");
    // Los generadores anteriores escriben el total con HelveticaBold en esta posición.
    const fields = decoded.matchAll(/1\s+0\s+0\s+1\s+([\d.]+)\s+([\d.]+)\s+Tm\s*<([\da-fA-F]+)>\s*Tj/g);
    for (const [, x, y, hex] of fields) {
      if (Number(x) < 43.9 || Number(x) > 144.1 || Math.abs(Number(y) - expectedY) > 0.1) continue;
      const value = Buffer.from(hex, "hex").toString("latin1");
      const match = /^S\/\s*([\d,]+)\.(\d{2})$/.exec(value);
      if (!match) continue;
      const cents = Number(match[1].replaceAll(",", "")) * 100 + Number(match[2]);
      if (Number.isSafeInteger(cents) && cents >= 0) candidates.add(cents);
    }
  }
  if (candidates.size !== 1) {
    throw new SettlementPdfLayoutError("No se pudo recuperar el total original de la liquidación histórica. El PDF guardado no se ha modificado.");
  }
  return [...candidates][0];
}

export async function refreshArchivedSettlementPdf({
  original, date, promoter, amounts, notes, catalog,
}: {
  original: Uint8Array;
  date: string;
  promoter: string;
  amounts: Record<string, number>;
  notes: string;
  catalog: { codigo: string; nombre: string }[];
}) {
  const archived = await PDFDocument.load(original, { updateMetadata: false });
  if (archived.getSubject() === settlementPdfFormat) return original;
  const salesCents = archivedSalesCents(archived);
  const labels = new Map(catalog.map(({ codigo, nombre }) => [codigo, nombre]));
  const codes = [...new Set([...labels.keys(), ...Object.keys(amounts)])]
    .filter((code) => Object.prototype.hasOwnProperty.call(amounts, code));
  const methods = codes.map((code) => ({
    code,
    name: labels.get(code) ?? code.replaceAll("_", " ").toUpperCase(),
    expectedCents: amounts[code],
  }));
  return generateSettlementPdf({ snapshot: { date, salesCents, methods }, promoter, amounts, notes });
}

const blue = rgb(47 / 255, 117 / 255, 181 / 255);
const black = rgb(0, 0, 0);
const white = rgb(1, 1, 1);
const currency = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// Casillas de la hoja Liquidacion, medidas sobre la exportación nativa de Excel.
const rows = {
  cash: { x: 162.1, right: 244.8, top: 180.22, dash: 231.13 },
  regular: { x: 162.1, right: 244.8, top: 193.83, dash: 231.13 },
  izipayEip: { x: 162.1, right: 244.8, top: 207.42, dash: 231.13 },
  niubizEip: { x: 162.1, right: 244.8, top: 221.02, dash: 231.13 },
  vida: { x: 399.65, right: 483.2, top: 180.22, dash: 469.27 },
  benefit: { x: 399.65, right: 483.2, top: 193.83, dash: 469.27 },
  scotia: { x: 399.65, right: 483.2, top: 207.42, dash: 469.27 },
  endless: { x: 399.65, right: 483.2, top: 221.02, dash: 469.27 },
  link: { x: 399.65, right: 483.2, top: 234.63, dash: 469.27 },
} as const;

// Los dos rótulos OTROS de la plantilla son espacios dinámicos.
const extraSlots = [
  { side: "left", top: 234.63 },
  { side: "left", top: 248.22 },
  { side: "right", top: 248.22 },
  { side: "left", top: 261.82 },
  { side: "right", top: 261.82 },
] as const;

type Row = keyof typeof rows;
const aliases = new Map<string, Row>([
  ["efectivo", "cash"], ["deposito efectivo", "cash"],
  ["izipay regular", "regular"], ["izipay eip", "izipayEip"],
  ["niubiz eip", "niubizEip"], ["niuviz eip", "niubizEip"], ["niubiz", "niubizEip"],
  ["puntos vida", "vida"], ["millas benefit", "benefit"], ["puntos scotia", "scotia"],
  ["endless", "endless"], ["pago link", "link"], ["pago por link", "link"],
]);

function normalized(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function printable(value: string) {
  return value.normalize("NFC").replace(/[–—]/g, "-").replace(/[^\x20-\x7e\xa0-\xff\n]/g, "?");
}

export async function generateSettlementPdf({ snapshot, promoter, amounts, notes }: SettlementPdfInput) {
  const template = await readFile(join(process.cwd(), "src/features/ventas/server/liquidacion-plantilla.pdf"));
  const pdf = await PDFDocument.load(template);
  pdf.setTitle("Liquidación de tiendas Samsung");
  pdf.setSubject(settlementPdfFormat);
  pdf.setKeywords(["adminges:salesCents=" + snapshot.salesCents]);
  const page = pdf.getPage(0);
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);

  function field(value: string, left: number, right: number, top: number, size: number, align: "left" | "right" | "center", color = blue, target = page) {
    const text = printable(value).replaceAll("\n", " ");
    const measured = font.widthOfTextAtSize(text, size);
    const fitted = measured > right - left ? size * (right - left) / measured : size;
    const width = font.widthOfTextAtSize(text, fitted);
    const x = align === "left" ? left : align === "right" ? right - width : left + (right - left - width) / 2;
    target.drawText(text, { x, y: target.getHeight() - top, size: fitted, font, color });
  }

  field(snapshot.date.split("-").reverse().join("/"), 466, 534, 98, 10.4, "center");
  field(promoter.toUpperCase(), 149, 345, 125.8, 10.4, "center");

  const assigned = new Map<Row, number>();
  const extra: { name: string; amount: number }[] = [];
  for (const method of snapshot.methods) {
    const amount = amounts[method.code] ?? 0;
    const key = aliases.get(normalized(method.code)) ?? aliases.get(normalized(method.name));
    if (key) assigned.set(key, (assigned.get(key) ?? 0) + amount);
    else extra.push({ name: method.name, amount });
  }

  for (const [key, { x, right, top, dash }] of Object.entries(rows) as [Row, (typeof rows)[Row]][]) {
    const amount = assigned.get(key);
    field("S/", x, x + 13, top, 10.4, "left");
    if (amount === undefined) field("-", dash, dash + 5, top, 10.4, "left");
    else field(currency.format(amount / 100), x + 17, right, top, 10.4, "right");
  }

  // Oculta únicamente los dos OTROS impresos y sus líneas vacías.
  page.drawRectangle({ x: 19, y: 589.2, width: 232, height: 26.6, color: white });

  function drawExtra(entry: (typeof extra)[number] | null, side: "left" | "right", top: number, target = page) {
    const left = side === "left";
    const labelX = left ? 20.4 : 287.05;
    const nameX = left ? 65.3 : 332;
    const nameRight = left ? 146.025 : 385;
    const amountX = left ? 162.1 : 399.65;
    const right = left ? 244.8 : 483.2;
    const lineX = left ? 156.43 : 394.55;
    field("OTROS:", labelX, nameX - 2, top, 10.4, "left", black, target);
    field(":", nameRight + 2, lineX - 2, top, 10.4, "center", black, target);
    if (entry) {
      field(entry.name.toUpperCase(), nameX + 1, nameRight - 1, top, 10.4, "center", blue, target);
      field("S/", amountX, amountX + 13, top, 10.4, "left", blue, target);
      field(currency.format(entry.amount / 100), amountX + 17, right, top, 10.4, "right", blue, target);
    }
    const y = target.getHeight() - top - 3.55;
    target.drawLine({ start: { x: nameX, y }, end: { x: nameRight, y }, thickness: 0.9, color: black });
    target.drawLine({ start: { x: lineX, y }, end: { x: lineX + 93.7, y }, thickness: 0.9, color: black });
  }

  // Sin pagos adicionales se conserva una sola casilla OTROS vacía.
  const visibleExtra = extra.length ? extra : [null];
  visibleExtra.slice(0, extraSlots.length).forEach((entry, index) => {
    const slot = extraSlots[index];
    drawExtra(entry, slot.side, slot.top);
  });

  // La plantilla A4 conserva las áreas de vouchers y los totales.
  // Si el espacio del resumen se agota, se agregan hojas de continuación.
  const overflow = visibleExtra.slice(extraSlots.length);
  const rowsPerColumn = 50;
  const pageCapacity = rowsPerColumn * 2;
  if (overflow.length) {
    field("Más medios en hoja(s) siguiente(s)", 287.05, 534, 153, 9, "right", black);
  }
  for (let start = 0; start < overflow.length; start += pageCapacity) {
    const continuation = pdf.addPage([page.getWidth(), page.getHeight()]);
    field("LIQUIDACION DE TIENDAS SAMSUNG", 19, 535, 69, 15.1, "center", black, continuation);
    field("MEDIOS DE PAGO - CONTINUACION", 19, 535, 94, 10.4, "center", black, continuation);
    field(snapshot.date.split("-").reverse().join("/"), 466, 534, 114, 10.4, "center", blue, continuation);
    field(promoter.toUpperCase(), 20.4, 395, 114, 10.4, "left", blue, continuation);
    overflow.slice(start, start + pageCapacity).forEach((entry, index) => {
      drawExtra(entry, index < rowsPerColumn ? "left" : "right", 142 + (index % rowsPerColumn) * 13.6, continuation);
    });
  }

  const totals = settlementTotals(snapshot, amounts);
  field("S/ " + currency.format(snapshot.salesCents / 100), 44, 144, 312.63, 15.1, "center");
  field("S/ " + currency.format(totals.collectedCents / 100), 219, 311, 312.63, 15.1, "center");
  field("S/", 391, 409, 312.63, 15.1, "left");
  if (totals.balanceCents === 0) field("-", 472.77, 479, 312.63, 15.1, "left");
  else field(currency.format(totals.balanceCents / 100), 415, 492, 312.63, 15.1, "right");

  // Único cambio visual sobre la plantilla original: ampliar los cuatro
  // recuadros de vouchers. Se conservan los rótulos impresos y su tipografía.
  // Coordenadas PDF de los bordes originales (medidas en puntos).
  const oldColumns = [
    { left: 17.6, right: 274.45 },
    { left: 284.25, right: 535.98 },
  ];
  const oldRows = [
    { bottom: 341.05, top: 506.77 },
    { bottom: 163.02, top: 328.75 },
  ];
  const border = 1.9;
  const cover = 0.25;
  for (const { left, right } of oldColumns) {
    for (const { bottom, top } of oldRows) {
      // Borrar solamente los cuatro bordes, sin cubrir el interior ni rótulos.
      page.drawRectangle({ x: left - cover, y: top - border - cover,
        width: right - left + 2 * cover, height: border + 2 * cover, color: white });
      page.drawRectangle({ x: left - cover, y: bottom - cover,
        width: right - left + 2 * cover, height: border + 2 * cover, color: white });
      page.drawRectangle({ x: left - cover, y: bottom - cover,
        width: border + 2 * cover, height: top - bottom + 2 * cover, color: white });
      page.drawRectangle({ x: right - border - cover, y: bottom - cover,
        width: border + 2 * cover, height: top - bottom + 2 * cover, color: white });
    }
  }
  // Se aprovecha el margen derecho y se reduce la separación entre filas.
  // Totales terminan en y=519.07; Observaciones comienza debajo de y=155.82.
  const newColumns = [
    { left: 17.6, right: 291.6 },
    { left: 301.6, right: page.getWidth() - 17.6 },
  ];
  const newRows = [
    { bottom: 339.5, top: 514.5 },
    { bottom: 158.5, top: 333.5 },
  ];
  for (const { left, right } of newColumns) {
    for (const { bottom, top } of newRows) {
      page.drawRectangle({
        x: left + border / 2, y: bottom + border / 2,
        width: right - left - border, height: top - bottom - border,
        borderColor: black, borderWidth: border,
      });
    }
  }

  const observations = notes;
  if (observations) {
    const content = printable(observations);
    const size = 9;
    const lines: string[] = [];
    for (const paragraph of content.split("\n")) {
      let line = "";
      for (const char of paragraph) {
        if (regular.widthOfTextAtSize(line + char, size) > 508) {
          const lastSpace = line.lastIndexOf(" ");
          if (lastSpace > 0) {
            lines.push(line.slice(0, lastSpace));
            line = line.slice(lastSpace + 1);
          } else {
            lines.push(line);
            line = "";
          }
        }
        line += char;
      }
      lines.push(line.trim());
    }
    if (lines.length > 8) throw new SettlementPdfLayoutError("Reduce las observaciones para que quepan en la plantilla de una página.");
    lines.forEach((line, index) => page.drawText(line, {
      x: 21, y: page.getHeight() - (713 + index * 9.5), font: regular, size, color: black,
    }));
  }

  return pdf.save();
}
