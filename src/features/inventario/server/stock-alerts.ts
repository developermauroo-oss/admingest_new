import "server-only";

import { createClient } from "@/lib/supabase/server";
import { MAIN_WAREHOUSE } from "@/features/inventario/domain/types";
import { buildStockAlerts, type AlertProduct, type AlertSale, type AlertStock } from "@/features/inventario/domain/stock-alerts";
import { daysAgoDateString, peruDateString } from "@/features/ventas/server/loaders";

export async function loadStockAlerts() {
  const supabase = await createClient();
  const from = daysAgoDateString(6);
  const to = peruDateString();
  const pageSize = 500;
  // No inferir agotados si todavía no existe una toma de inventario aplicada.
  const snapshot = await supabase.from("inventory_snapshots").select("id").eq("status", "applied").limit(1);
  if (snapshot.error || !snapshot.data?.length) throw new Error("No hay un inventario aplicado disponible para calcular alertas.");

  const sales: AlertSale[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from("venta_detalles")
      .select("id, producto_id, cantidad, ventas!inner(fecha, estado)")
      .eq("ventas.estado", "confirmada")
      .gte("ventas.fecha", from + "T00:00:00-05:00")
      .lte("ventas.fecha", new Date().toISOString())
      .order("id").range(offset, offset + pageSize - 1);
    if (error) throw new Error("No se pudieron consultar las ventas recientes.");
    for (const row of data ?? []) {
      const sale = Array.isArray(row.ventas) ? row.ventas[0] : row.ventas;
      if (sale?.fecha) sales.push({ productId: row.producto_id, quantity: Number(row.cantidad), day: peruDateString(new Date(sale.fecha)) });
    }
    if (!data || data.length < pageSize) break;
  }
  const ids = [...new Set(sales.map((sale) => sale.productId))];
  const products: AlertProduct[] = [];
  const stock: AlertStock[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100);
    const catalog = await supabase.from("productos")
      .select("id, sku, nombre, categoria, categoria_principal, categoria_venta, familia")
      .in("id", batch);
    if (catalog.error || catalog.data?.length !== batch.length) throw new Error("No se pudo consultar el catálogo completo.");
    products.push(...catalog.data);
    for (let offset = 0; ; offset += pageSize) {
      const result = await supabase.from("inventario_stock")
        .select("row_key, id, stock_actual")
        .eq("almacen", MAIN_WAREHOUSE).ilike("ubicacion", "stock")
        .in("id", batch).order("row_key").range(offset, offset + pageSize - 1);
      if (result.error) throw new Error("No se pudo consultar el stock operativo.");
      for (const row of result.data ?? []) stock.push({ productId: row.id, quantity: Number(row.stock_actual) });
      if (!result.data || result.data.length < pageSize) break;
    }
  }
  return { from, to, alerts: buildStockAlerts(products, sales, stock) };
}
