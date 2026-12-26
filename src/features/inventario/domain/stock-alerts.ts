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
      velocity, dailySales: dates.map(day => ({day, quantity: days.get(day) ?? 0})), dailyAverage: sold / Math.max(1, periodDays), weeklyAverage: sold / Math.max(1, periodDays) * 7, lastSale: dates[dates.length - 1] }];
  }).sort((a, b) => a.stock - b.stock || b.velocity - a.velocity || b.sold - a.sold ||
    b.lastSale.localeCompare(a.lastSale) || a.sku.localeCompare(b.sku));
}

export type AlertQuery = Record<string, string | string[] | undefined>;
export const alertPeriods = ["7", "15", "30", "60", "90", "custom"] as const;
export type AlertPeriod = typeof alertPeriods[number];
export type AlertFilters = {
  period: AlertPeriod; from: string; to: string; days: number;
  category: string; stock: string; search: string; minSold: number; sort: string; horizon: number;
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
  const sort = ["urgency","sold","rotation","recent","name","coverage","replenish"].includes(value("sort")) ? value("sort") : "urgency";
  const requestedMin = Number(value("minSold"));
  const minSold = Number.isInteger(requestedMin) && requestedMin >= 2 && requestedMin <= 9999 ? requestedMin : 2;
  const error = days < 1 || days > 366 || to > today
    ? "Selecciona un rango válido de hasta 366 días, sin fechas futuras."
    : undefined;
  const horizon = [7,14,30].includes(Number(value("horizon"))) ? Number(value("horizon")) : 14;
  return {period, from, to, days, category, stock, horizon, search: value("search").trim().slice(0,120), minSold, sort, error};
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
  if (filters.sort === "coverage") filtered.sort((a,b)=>coverageDays(a)-coverageDays(b) || b.dailyAverage-a.dailyAverage);
  if (filters.sort === "replenish") filtered.sort((a,b)=>suggestedUnits(b,filters.horizon)-suggestedUnits(a,filters.horizon) || a.stock-b.stock);
  if (filters.sort === "name") filtered.sort((a,b)=>a.nombre.localeCompare(b.nombre,"es"));
  return filtered;
}

/** Cobertura y reposición orientativas: demanda histórica observada, no pronóstico de ventas perdidas. */
export function coverageDays(row: Pick<StockAlert,"stock"|"dailyAverage">) {
  return row.dailyAverage > 0 ? row.stock / row.dailyAverage : Infinity;
}
export function suggestedUnits(row: Pick<StockAlert,"stock"|"dailyAverage">, horizon: number) {
  return Math.max(0, Math.ceil(row.dailyAverage * horizon - 1e-9) - row.stock);
}
export function summarizeStockAlerts(rows: StockAlert[], horizon: number) {
  const categories = ["HHP","TABS","WEA","POWER"].map(category => {
    const group = rows.filter(row=>row.category===category);
    return {category, skus:group.length, sold:group.reduce((s,r)=>s+r.sold,0),
      exhausted:group.filter(r=>r.stock===0).length, critical:group.filter(r=>r.stock===1).length,
      low:group.filter(r=>r.stock===2).length, suggested:group.reduce((s,r)=>s+suggestedUnits(r,horizon),0)};
  });
  const sold = rows.reduce((s,r)=>s+r.sold,0);
  const exhausted = rows.filter(r=>r.stock===0);
  const soon = rows.filter(r=>r.stock>0 && coverageDays(r)<=3);
  const ranking = [...rows].sort((a,b)=>b.sold-a.sold || a.stock-b.stock || a.sku.localeCompare(b.sku)).slice(0,8);
  const priority = [...rows].filter(r=>r.stock===0 || suggestedUnits(r,horizon)>0)
    .sort((a,b)=>Number(b.stock===0)-Number(a.stock===0) || coverageDays(a)-coverageDays(b) || b.dailyAverage-a.dailyAverage || b.velocity-a.velocity).slice(0,5);
  return {categories,sold,exhausted:exhausted.length,soon:soon.length,
    critical:rows.filter(r=>r.stock===1).length,low:rows.filter(r=>r.stock===2).length,
    exhaustedSold:exhausted.reduce((s,r)=>s+r.sold,0),stock:rows.reduce((s,r)=>s+r.stock,0),
    suggested:rows.reduce((s,r)=>s+suggestedUnits(r,horizon),0),
    average:rows.length?rows.reduce((s,r)=>s+r.dailyAverage,0)/rows.length:0,ranking,priority};
}
export function stockAlertTrend(rows: StockAlert[], from: string, days: number) {
  const daily = new Map<string,number>();
  for (const row of rows) for (const sale of row.dailySales) daily.set(sale.day,(daily.get(sale.day)??0)+sale.quantity);
  const step = days>45?7:1;
  return Array.from({length:Math.ceil(days/step)},(_,i)=>{
    const start=i*step;
    const length=Math.min(step,days-start);
    const date=offsetDate(from,start);
    const end=offsetDate(from,start+length-1);
    let sold=0;
    for(let j=0;j<length;j++) sold+=daily.get(offsetDate(from,start+j))??0;
    return {date,end,label:date.slice(8,10)+"/"+date.slice(5,7),sold,days:length};
  });
}
