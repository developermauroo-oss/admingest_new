import "server-only";

import { PDFArray, PDFDocument, PDFRawStream, StandardFonts, decodePDFRawStream, rgb } from "pdf-lib";
import { settlementTotals, type SettlementSnapshot } from "@/features/ventas/domain/sales-day-settlement";

export type SettlementPdfInput = {
  snapshot: SettlementSnapshot;
  promoter: string;
  amounts: Record<string, number>;
  notes: string;
};

export class SettlementPdfLayoutError extends Error {}

const settlementPdfFormat = "adminges:liquidacion:a4-v3";

/** Lee el total de ventas original del PDF emitido, no de las ventas actuales. */
function archivedSalesCents(pdf: PDFDocument): number {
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
const lightGray = rgb(0.816, 0.808, 0.808);
const currency = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

// Se conservan las dos columnas y los mismos medios de la plantilla original.
const rows = {
  cash: { side: 0, index: 0, label: "DEPOSITO EFECTIVO:" },
  regular: { side: 0, index: 1, label: "IZIPAY REGULAR:" },
  izipayEip: { side: 0, index: 2, label: "IZIPAY EIP:" },
  niubizEip: { side: 0, index: 3, label: "NIUBIZ EIP:" },
  vida: { side: 1, index: 0, label: "PUNTOS VIDA:" },
  benefit: { side: 1, index: 1, label: "MILLAS BENEFIT:" },
  scotia: { side: 1, index: 2, label: "PUNTOS SCOTIA:" },
  endless: { side: 1, index: 3, label: "ENDLESS:" },
  link: { side: 1, index: 4, label: "PAGO LINK:" },
} as const;

const pageWidth = 595.28;
const pageHeight = 841.89;
const margin = 18;
const gap = 12;
const usableWidth = pageWidth - 2 * margin;
const columnWidth = (usableWidth - gap) / 2;
const rowStart = 124;
const rowStep = 17;
const maxSummaryRows = 11;
const maxNotesLines = 6;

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
  // A4 nativo: el espacio útil se distribuye entre resumen, totales y vouchers.
  const pdf = await PDFDocument.create();
  pdf.setTitle("Liquidación de tiendas Samsung");
  pdf.setSubject(settlementPdfFormat);
  pdf.setKeywords(["adminges:salesCents=" + snapshot.salesCents]);
  const page = pdf.addPage([pageWidth, pageHeight]);
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);

  function field(value: string, left: number, right: number, top: number, size: number,
    align: "left" | "right" | "center", color = blue, target = page, face = font) {
    const text = printable(value).replaceAll("\n", " ");
    if (!text) return;
    const measured = face.widthOfTextAtSize(text, size);
    const fitted = measured > right - left ? size * (right - left) / measured : size;
    const width = face.widthOfTextAtSize(text, fitted);
    const x = align === "left" ? left : align === "right" ? right - width : left + (right - left - width) / 2;
    target.drawText(text, { x, y: target.getHeight() - top, size: fitted, font: face, color });
  }

  function rule(left: number, right: number, top: number, target = page, thickness = 0.85) {
    const y = target.getHeight() - top;
    target.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness, color: black });
  }

  function frame(left: number, top: number, width: number, height: number, target = page) {
    target.drawRectangle({ x: left, y: target.getHeight() - top - height, width, height,
      borderColor: black, borderWidth: 1.3 });
  }

  const rightEdge = pageWidth - margin;
  const date = snapshot.date.split("-").reverse().join("/");
  field("LIQUIDACION DE TIENDAS SAMSUNG", margin, rightEdge, 34, 16, "center", black);
  field("Serie:", margin, margin + 34, 57, 10.4, "left", black);
  for (let i = 0; i < 4; i++) rule(margin + 35 + i * 13, margin + 45 + i * 13, 60);
  field("Nombre de Tienda:", margin + 92, margin + 188, 57, 10.4, "left", black);
  field("KIOSKO MALL IQUITOS", margin + 190, rightEdge - 109, 57, 10.4, "center");
  rule(margin + 190, rightEdge - 109, 60);
  field("FECHA", rightEdge - 103, rightEdge - 70, 57, 10.4, "left", black);
  field(date, rightEdge - 66, rightEdge, 57, 10.4, "center");
  rule(rightEdge - 66, rightEdge, 60);
  field("NOMBRE DEL PROMOTOR:", margin, margin + 143, 79, 10.4, "left", black);
  field(promoter.toUpperCase(), margin + 145, rightEdge, 79, 11, "center");
  rule(margin + 145, rightEdge, 82);
  field("RESUMEN DE LIQUIDACION", margin, rightEdge, 104, 11.4, "left", black);
  rule(margin, margin + 160, 108);

  const assigned = new Map<Row, number>();
  const extra: { name: string; amount: number }[] = [];
  for (const method of snapshot.methods) {
    const amount = amounts[method.code] ?? 0;
    const key = aliases.get(normalized(method.code)) ?? aliases.get(normalized(method.name));
    if (key) assigned.set(key, (assigned.get(key) ?? 0) + amount);
    else extra.push({ name: method.name, amount });
  }

  function paymentAmount(amount: number | undefined, left: number, right: number, top: number, target = page) {
    field("S/", left + 3, left + 17, top, 10.4, "left", blue, target);
    field(amount === undefined ? "-" : currency.format(amount / 100), left + 19, right - 3,
      top, 10.4, "right", blue, target);
    rule(left, right, top + 3.6, target);
  }

  for (const [key, row] of Object.entries(rows) as [Row, (typeof rows)[Row]][]) {
    const x = margin + row.side * (columnWidth + gap);
    const top = rowStart + row.index * rowStep;
    field(row.label, x, x + columnWidth - 108, top, 10.4, "left", black);
    paymentAmount(assigned.get(key), x + columnWidth - 105, x + columnWidth, top);
  }

  function drawExtra(entry: (typeof extra)[number] | null, side: number, top: number, target = page) {
    const x = margin + side * (columnWidth + gap);
    const nameLeft = x + 47;
    const nameRight = x + columnWidth - 116;
    const amountLeft = x + columnWidth - 105;
    const right = x + columnWidth;
    field("OTROS:", x, nameLeft - 2, top, 10.4, "left", black, target);
    field(":", nameRight + 2, amountLeft - 2, top, 10.4, "center", black, target);
    if (entry) {
      field(entry.name.toUpperCase(), nameLeft + 1, nameRight - 1, top, 10.4, "center", blue, target);
      paymentAmount(entry.amount, amountLeft, right, top, target);
    } else {
      rule(amountLeft, right, top + 3.6, target);
    }
    rule(nameLeft, nameRight, top + 3.6, target);
  }

  const visibleExtra = extra.length ? extra : [null];
  // La quinta fila izquierda está libre; a partir de la sexta, ambas columnas.
  const extraSlots = [{ side: 0, index: 4 }];
  for (let index = 5; index < maxSummaryRows; index++) {
    extraSlots.push({ side: 0, index }, { side: 1, index });
  }
  const placed = visibleExtra.slice(0, extraSlots.length);
  placed.forEach((entry, index) => {
    const slot = extraSlots[index];
    drawExtra(entry, slot.side, rowStart + slot.index * rowStep);
  });
  const lastRow = Math.max(4, ...placed.map((_, index) => extraSlots[index].index));
  const overflow = visibleExtra.slice(extraSlots.length);
  const lastPaymentTop = rowStart + lastRow * rowStep;
  if (overflow.length) {
    field("Más medios en hoja(s) siguiente(s)", margin, rightEdge, lastPaymentTop + 16, 9, "right", black);
  }

  const totals = settlementTotals(snapshot, amounts);
  const totalLabelTop = lastPaymentTop + (overflow.length ? 34 : 24);
  const totalFrameTop = totalLabelTop + 9;
  const totalHeight = 29;
  const totalGap = 15;
  const totalWidth = (usableWidth - totalGap * 2) / 3;
  const totalCards = [
    { label: "VENTAS TOTALES S/", value: "S/ " + currency.format(snapshot.salesCents / 100) },
    { label: "TOTAL RECAUDADO S/", value: "S/ " + currency.format(totals.collectedCents / 100) },
    { label: "SALDO S/", value: totals.balanceCents === 0 ? "S/ -" : "S/ " + currency.format(totals.balanceCents / 100) },
  ];
  totalCards.forEach((card, index) => {
    const left = margin + index * (totalWidth + totalGap);
    field(card.label, left, left + totalWidth, totalLabelTop, 11, "center", black);
    frame(left, totalFrameTop, totalWidth, totalHeight);
    field(card.value, left + 5, left + totalWidth - 5, totalFrameTop + 20, 15.1, "center");
  });
  field("(saldo debe ser cero)", margin + 2 * (totalWidth + totalGap), rightEdge, totalFrameTop + totalHeight + 11,
    8.5, "center", black);

  const noteSize = 9;
  const noteStep = 11;
  const noteWidth = usableWidth - 4;
  const lines: string[] = [];
  // Se ajustan las observaciones al ancho disponible, sin truncarlas.
  const content = printable(notes).replace(/\r/g, "").trim();
  if (content) {
    for (const paragraph of content.split("\n")) {
      if (!paragraph.trim()) continue;
      let line = "";
      for (const char of paragraph) {
        if (regular.widthOfTextAtSize(line + char, noteSize) > noteWidth) {
          const lastSpace = line.lastIndexOf(" ");
          if (lastSpace > 0) {
            lines.push(line.slice(0, lastSpace).trim());
            line = line.slice(lastSpace + 1);
          } else {
            lines.push(line);
            line = "";
          }
        }
        line += char;
      }
      if (line.trim()) lines.push(line.trim());
    }
  }
  const firstNotes = lines.slice(0, maxNotesLines);
  const remainingNotes = lines.slice(maxNotesLines);
  // Una línea si no hay sustento; el espacio sobrante pasa a los cuatro vouchers.
  const notesHeight = 18 + Math.max(1, firstNotes.length) * noteStep + (remainingNotes.length ? 11 : 0);
  const notesTop = pageHeight - margin - notesHeight;
  const vouchersTop = totalFrameTop + totalHeight + 19;
  const vouchersBottom = notesTop - 9;
  const voucherHeight = (vouchersBottom - vouchersTop - gap) / 2;
  if (voucherHeight < 100) throw new SettlementPdfLayoutError("No hay espacio suficiente para los vouchers.");

  const voucherLabels = [
    ["DEPOSITO EFECTIVO"],
    ["VOUCHER IZIPAY EIP", "/", "CIERRE IZIPAY EIP"],
    ["VOUCHER IZIPAY REGULAR", "/", "CIERRE IZIPAY REGULAR"],
    ["VOUCHER NIUBIZ EIP", "/", "CIERRE NIUBIZ EIP"],
  ];
  voucherLabels.forEach((labels, index) => {
    const x = margin + (index % 2) * (columnWidth + gap);
    const top = vouchersTop + Math.floor(index / 2) * (voucherHeight + gap);
    frame(x, top, columnWidth, voucherHeight);
    const center = top + voucherHeight / 2;
    const labelHeight = labels.length === 1 ? 35 : 46;
    const labelWidth = Math.min(columnWidth - 24, labels.length === 1 ? 155 : 178);
    const labelLeft = x + (columnWidth - labelWidth) / 2;
    if (labels.length > 1) frame(labelLeft, center - labelHeight / 2, labelWidth, labelHeight);
    labels.forEach((label, i) => field(label, labelLeft + 3, labelLeft + labelWidth - 3,
      center + 3 + (i - (labels.length - 1) / 2) * 13, labels.length === 1 ? 13.2 : 10.4,
      "center", labels.length === 1 ? lightGray : black, page, regular));
  });

  field("Observaciones:", margin, rightEdge, notesTop + 10, 10.4, "left", black);
  firstNotes.forEach((line, index) => field(line, margin, rightEdge, notesTop + 23 + index * noteStep,
    noteSize, "left", black, page, regular));
  if (!firstNotes.length) rule(margin, rightEdge, notesTop + 25, page, 0.55);
  if (remainingNotes.length) field("Observaciones continúan en hoja(s) siguiente(s)", margin, rightEdge,
    notesTop + 23 + firstNotes.length * noteStep, 8.5, "left", black, page, regular);

  function continuationPage(label: string) {
    const next = pdf.addPage([pageWidth, pageHeight]);
    field("LIQUIDACION DE TIENDAS SAMSUNG", margin, rightEdge, 34, 16, "center", black, next);
    field(label, margin, rightEdge, 56, 11, "center", black, next);
    field(promoter.toUpperCase(), margin, rightEdge - 85, 77, 10.4, "left", blue, next);
    field(date, rightEdge - 80, rightEdge, 77, 10.4, "right", blue, next);
    return next;
  }
  const continuationRows = Math.floor((pageHeight - margin - 104) / rowStep) + 1;
  const capacity = continuationRows * 2;
  for (let start = 0; start < overflow.length; start += capacity) {
    const next = continuationPage("MEDIOS DE PAGO - CONTINUACION");
    overflow.slice(start, start + capacity).forEach((entry, index) => {
      drawExtra(entry, index % 2, 100 + Math.floor(index / 2) * rowStep, next);
    });
  }
  const notesCapacity = Math.floor((pageHeight - margin - 100) / noteStep);
  for (let start = 0; start < remainingNotes.length; start += notesCapacity) {
    const next = continuationPage("OBSERVACIONES - CONTINUACION");
    remainingNotes.slice(start, start + notesCapacity).forEach((line, index) =>
      field(line, margin, rightEdge, 100 + index * noteStep, noteSize, "left", black, next, regular));
  }
  return pdf.save();
}
