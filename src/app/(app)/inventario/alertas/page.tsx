import { loadStockAlerts } from "@/features/inventario/server/stock-alerts";

export const dynamic = "force-dynamic";

export default async function InventoryAlertsPage() {
  const result = await loadStockAlerts().then(
    (data) => ({ ok: true as const, data }),
    (error: unknown) => ({ ok: false as const, message: error instanceof Error ? error.message : "No se pudieron cargar las alertas de stock." }),
  );
  if (!result.ok) {
    return <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">{result.message}</section>;
  }
  const { from, to, alerts } = result.data;
  return (
      <div className="space-y-4">
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <h1 className="text-lg font-semibold text-slate-900">Alertas de stock</h1>
          <p className="mt-1 text-xs text-slate-500">Del {from} al {to} · Stock operativo KIO37 · Mínimo 2 unidades vendidas · HHP, TABS, WEA y ACC POWER</p>
        </section>
        <div className="grid grid-cols-3 gap-3">
          {[0, 1, 2].map((stock) => (
            <section key={stock} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <p className="text-xs text-slate-500">{stock === 0 ? "Agotados" : stock === 1 ? "Críticos" : "Stock bajo"}</p>
              <p className={"mt-1 text-2xl font-semibold tabular-nums " + (stock === 0 ? "text-rose-700" : "text-amber-700")}>{alerts.filter((row) => row.stock === stock).length}</p>
            </section>
          ))}
        </div>
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px] text-left text-sm">
              <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>{["Producto / SKU", "Categoría", "Stock", "Vendidos (7 días)", "Días con ventas", "Unid./día del período de venta", "Última venta", "Estado"].map((header) => <th key={header} className="px-3 py-3">{header}</th>)}</tr>
              </thead>
              <tbody>
                {alerts.map((row) => (
                  <tr key={row.id} className="border-t border-slate-100">
                    <td className="px-3 py-3"><p className="font-medium text-slate-900">{row.nombre}</p><p className="font-mono text-[10px] text-slate-500">{row.sku}</p></td>
                    <td className="px-3 py-3">{row.category}</td>
                    <td className="px-3 py-3 font-semibold tabular-nums">{row.stock}</td>
                    <td className="px-3 py-3 tabular-nums">{row.sold}</td>
                    <td className="px-3 py-3 tabular-nums">{row.sellingDays}</td>
                    <td className="px-3 py-3 tabular-nums">{row.velocity.toFixed(1)}</td>
                    <td className="px-3 py-3 text-xs">{row.lastSale}</td>
                    <td className="px-3 py-3"><span className={"whitespace-nowrap rounded-full px-2 py-1 text-xs font-semibold " + (row.stock === 0 ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800")}>{row.stock === 0 ? "Agotado" : row.stock === 1 ? "Crítico" : "Stock bajo"}</span></td>
                  </tr>
                ))}
                {!alerts.length ? <tr><td colSpan={8} className="p-6 text-center text-slate-500">No hay productos que cumplan los criterios de alerta.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    );

}
