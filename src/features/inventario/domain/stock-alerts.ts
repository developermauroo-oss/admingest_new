export type AlertProduct = {
  id: string;
  sku: string;
  nombre: string;
  categoria: string | null;
  categoria_principal: string | null;
  categoria_venta: string | null;
  familia: string | null;
};

export type AlertSale = { productId: string; day: string; quantity: number };
export type AlertStock = { productId: string; quantity: number };

export function alertCategory(product: AlertProduct): string | null {
  const principal = (product.categoria_principal || product.categoria?.split("/")[0] || "")
    .trim().toUpperCase();
  if (principal === "HHP") return "HHP";
  if (["TAB", "TABS", "TABLET", "TABLETS"].includes(principal)) return "TABS";
  if (["WEA", "WEARABLE", "WEARABLES"].includes(principal)) return "WEA";
  const structured = [product.categoria_venta, product.familia, product.categoria?.split("/").slice(1).join(" ")].join(" ").toUpperCase();
  if (["ACC", "ACCESORIOS"].includes(principal) && /\bPOWER\b/.test(structured)) return "POWER";
  return null;
}

export function buildStockAlerts(products: AlertProduct[], sales: AlertSale[], stock: AlertStock[], periodDays = 7) {
  const byProduct = new Map<string, Map<string, number>>();
  for (const sale of sales) {
    if (!Number.isFinite(sale.quantity) || sale.quantity <= 0) continue;
    const days = byProduct.get(sale.productId) ?? new Map<string, number>();
    days.set(sale.day, (days.get(sale.day) ?? 0) + sale.quantity);
    byProduct.set(sale.productId, days);
  }
  const stockByProduct = new Map<string, number>();
  for (const row of stock) {
    stockByProduct.set(row.productId, (stockByProduct.get(row.productId) ?? 0) + row.quantity);
  }
  return products.flatMap((product) => {
    const category = alertCategory(product);
    const days = byProduct.get(product.id);
    const available = Math.max(0, stockByProduct.get(product.id) ?? 0);
    if (!category || !days || available > 2) return [];
    const dates = [...days.keys()].sort();
    const sold = [...days.values()].reduce((total, quantity) => total + quantity, 0);
    if (sold < 2) return [];
    const span = Math.round((Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / 86400000) + 1;
    const velocity = sold / Math.max(1, span);
    return [{ ...product, category, stock: available, sold, sellingDays: dates.length,
      velocity, dailyAverage: sold / Math.max(1, periodDays), weeklyAverage: sold / Math.max(1, periodDays) * 7, lastSale: dates[dates.length - 1] }];
  }).sort((a, b) => a.stock - b.stock || b.velocity - a.velocity || b.sold - a.sold ||
    b.lastSale.localeCompare(a.lastSale) || a.sku.localeCompare(b.sku));
}

export type AlertQuery = Record<string, string | string[] | undefined>;
export const alertPeriods = ["7", "15", "30", "60", "90", "custom"] as const;
export type AlertPeriod = typeof alertPeriods[number];
export type AlertFilters = {
  period: AlertPeriod; from: string; to: string; days: number;
  category: string; stock: string; search: string; minSold: number; sort: string;
  error?: string;
};
const dayMs = 86400000;
function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}
function offsetDate(date: string, offset: number) {
  return new Date(Date.parse(date + "T00:00:00Z") + offset * dayMs).toISOString().slice(0,10);
}
export function parseAlertFilters(query: AlertQuery, today: string): AlertFilters {
  const value = (key: string) => typeof query[key] === "string" ? query[key] as string : "";
  const rawPeriod = value("period");
  const period = alertPeriods.find(p => p === rawPeriod) ?? "30";
  const to = period === "custom" ? value("to") : today;
  const from = period === "custom" ? value("from") : offsetDate(today, 1 - Number(period));
  const days = validDate(from) && validDate(to) ? (Date.parse(to) - Date.parse(from)) / dayMs + 1 : 0;
  const category = ["HHP", "TABS", "WEA", "POWER"].includes(value("category")) ? value("category") : "";
  const stock = ["0","1","2"].includes(value("stock")) ? value("stock") : "";
  const sort = ["urgency","sold","rotation","recent","name"].includes(value("sort")) ? value("sort") : "urgency";
  const requestedMin = Number(value("minSold"));
  const minSold = Number.isInteger(requestedMin) && requestedMin >= 2 && requestedMin <= 9999 ? requestedMin : 2;
  const error = days < 1 || days > 366 || to > today
    ? "Selecciona un rango válido de hasta 366 días, sin fechas futuras."
    : undefined;
  return {period, from, to, days, category, stock, search: value("search").trim().slice(0,120), minSold, sort, error};
}
export type StockAlert = ReturnType<typeof buildStockAlerts>[number];
function normalizeSearch(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
}
export function filterStockAlerts(rows: StockAlert[], filters: AlertFilters) {
  const terms = normalizeSearch(filters.search).split(/\s+/).filter(Boolean);
  const filtered = rows.filter(row =>
    (!filters.category || row.category === filters.category) &&
    (!filters.stock || row.stock === Number(filters.stock)) &&
    row.sold >= filters.minSold &&
    terms.every(term => normalizeSearch(row.nombre + " " + row.sku).includes(term))
  );
  if (filters.sort === "sold") filtered.sort((a,b)=>b.sold-a.sold || a.stock-b.stock);
  if (filters.sort === "rotation") filtered.sort((a,b)=>b.dailyAverage-a.dailyAverage || b.velocity-a.velocity || a.stock-b.stock);
  if (filters.sort === "recent") filtered.sort((a,b)=>b.lastSale.localeCompare(a.lastSale) || a.stock-b.stock);
  if (filters.sort === "name") filtered.sort((a,b)=>a.nombre.localeCompare(b.nombre,"es"));
  return filtered;
}
