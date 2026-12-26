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

export function buildStockAlerts(products: AlertProduct[], sales: AlertSale[], stock: AlertStock[]) {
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
      velocity, lastSale: dates[dates.length - 1] }];
  }).sort((a, b) => a.stock - b.stock || b.velocity - a.velocity || b.sold - a.sold ||
    b.lastSale.localeCompare(a.lastSale) || a.sku.localeCompare(b.sku));
}
