import "server-only";

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { settlementTotals, type SettlementSnapshot } from "@/features/ventas/domain/sales-day-settlement";

export type SettlementPdfInput = {
  snapshot: SettlementSnapshot;
  promoter: string;
  amounts: Record<string, number>;
  notes: string;
};

export class SettlementPdfLayoutError extends Error {}

const blue = rgb(47 / 255, 117 / 255, 181 / 255);
const black = rgb(0, 0, 0);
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
  sc: { x: 162.1, right: 244.8, top: 234.63, dash: 231.13 },
  sf: { x: 162.1, right: 244.8, top: 248.22, dash: 231.13 },
  vida: { x: 399.65, right: 483.2, top: 180.22, dash: 469.27 },
  benefit: { x: 399.65, right: 483.2, top: 193.83, dash: 469.27 },
  scotia: { x: 399.65, right: 483.2, top: 207.42, dash: 469.27 },
  endless: { x: 399.65, right: 483.2, top: 221.02, dash: 469.27 },
  link: { x: 399.65, right: 483.2, top: 234.63, dash: 469.27 },
} as const;

type Row = keyof typeof rows;
const aliases = new Map<string, Row>([
  ["efectivo", "cash"], ["deposito efectivo", "cash"],
  ["izipay regular", "regular"], ["izipay eip", "izipayEip"],
  ["niubiz eip", "niubizEip"], ["niuviz eip", "niubizEip"], ["niubiz", "niubizEip"],
  ["sc", "sc"], ["sc plus", "sc"], ["samsung care", "sc"], ["samsung care plus", "sc"],
  ["sf", "sf"], ["sf plus", "sf"], ["samsung finance", "sf"], ["samsung finance plus", "sf"],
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
  const page = pdf.getPage(0);
  const font = await pdf.embedFont(StandardFonts.HelveticaBold);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);

  function field(value: string, left: number, right: number, top: number, size: number, align: "left" | "right" | "center", color = blue) {
    const text = printable(value).replaceAll("\n", " ");
    const measured = font.widthOfTextAtSize(text, size);
    const fitted = measured > right - left ? size * (right - left) / measured : size;
    const width = font.widthOfTextAtSize(text, fitted);
    const x = align === "left" ? left : align === "right" ? right - width : left + (right - left - width) / 2;
    page.drawText(text, { x, y: page.getHeight() - top, size: fitted, font, color });
  }

  field(snapshot.date.split("-").reverse().join("/"), 466, 534, 98, 10.4, "center");
  field(promoter.toUpperCase(), 149, 345, 125.8, 10.4, "center");

  const assigned = new Map<Row, number>();
  const extra: string[] = [];
  for (const method of snapshot.methods) {
    const amount = amounts[method.code];
    const key = aliases.get(normalized(method.code)) ?? aliases.get(normalized(method.name));
    if (key) assigned.set(key, (assigned.get(key) ?? 0) + amount);
    else extra.push(method.name + ": S/ " + currency.format(amount / 100));
  }

  for (const [key, { x, right, top, dash }] of Object.entries(rows) as [Row, (typeof rows)[Row]][]) {
    const amount = assigned.get(key);
    if (key === "sc" || key === "sf") {
      if (amount === undefined) continue;
      field(key === "sc" ? "SC+" : "SF+", 65, 146, top, 10.4, "center", black);
    }
    field("S/", x, x + 13, top, 10.4, "left");
    if (amount === undefined) field("-", dash, dash + 5, top, 10.4, "left");
    else field(currency.format(amount / 100), x + 17, right, top, 10.4, "right");
  }

  const totals = settlementTotals(snapshot, amounts);
  field("S/ " + currency.format(snapshot.salesCents / 100), 44, 144, 312.63, 15.1, "center");
  field("S/ " + currency.format(totals.collectedCents / 100), 219, 311, 312.63, 15.1, "center");
  field("S/", 391, 409, 312.63, 15.1, "left");
  if (totals.balanceCents === 0) field("-", 472.77, 479, 312.63, 15.1, "left");
  else field(currency.format(totals.balanceCents / 100), 415, 492, 312.63, 15.1, "right");

  const observations = [notes, extra.length ? "Medios sin casilla: " + extra.join(" | ") : ""].filter(Boolean).join("\n");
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
