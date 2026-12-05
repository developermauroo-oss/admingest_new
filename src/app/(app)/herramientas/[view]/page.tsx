import { notFound } from "next/navigation";
import { ToolsView } from "@/features/herramientas/components/tools-view";
import type { ToolStock } from "@/features/herramientas/domain/labels";
import { createClient } from "@/lib/supabase/server";

const views = new Set(["specs", "gancheras", "preciador"]);

async function loadToolStock(): Promise<ToolStock[]> {
  const supabase = await createClient();
  const stock: ToolStock[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from("inventario_stock")
      .select("row_key, sku, nombre, categoria_principal, categoria_venta, categoria, almacen, ubicacion, cantidad_disponible")
      .eq("is_active", true)
      .order("row_key")
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error("No se pudo consultar el catálogo.");
    for (const row of data ?? []) {
      const sku = String(row.sku ?? "").trim();
      if (!sku) continue;
      const categories = [row.categoria_principal, row.categoria_venta, row.categoria].filter(Boolean).map(String);
      stock.push({
        sku, name: String(row.nombre || sku),
        category: categories.find(value => /^(HHP|TAB|WEA)/i.test(value.trim())) || categories[0] || "",
        warehouse: String(row.almacen ?? ""), location: String(row.ubicacion ?? ""),
        quantity: Number(row.cantidad_disponible) || 0,
      });
    }
    if (!data || data.length < pageSize) break;
  }
  return stock;
}

export default async function ToolsViewPage({ params }: { params: Promise<{ view: string }> }) {
  const { view } = await params;
  if (!views.has(view)) notFound();
  if (view === "specs") return <ToolsView view={view} />;
  const stock = await loadToolStock().catch(() => null);
  return <ToolsView view={view} stock={stock ?? []} stockError={stock === null} />;
}
