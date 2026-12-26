import Link from "next/link";
import { loadStockAlerts } from "@/features/inventario/server/stock-alerts";
import { parseAlertFilters, filterStockAlerts, type AlertQuery } from "@/features/inventario/domain/stock-alerts";
import { peruDateString } from "@/features/ventas/server/loaders";
import { StockAlertFilters } from "@/features/inventario/components/stock-alert-filters";

export const dynamic = "force-dynamic";

export default async function InventoryAlertsPage({searchParams}: {searchParams: Promise<AlertQuery>}) {
  const today = peruDateString();
  const filters = parseAlertFilters(await searchParams, today);
  const result = filters.error
    ? {ok: false as const, message: filters.error}
    : await loadStockAlerts(filters).then(
        (data) => ({ok: true as const, data}),
        (error: unknown) => ({ok: false as const, message: error instanceof Error ? error.message : "No se pudieron cargar las alertas de stock."}),
      );
  const alerts = result.ok ? filterStockAlerts(result.data.alerts, filters) : [];
  const total = alerts.reduce((sum, row) => sum + row.sold, 0);
  const average = alerts.length ? total / filters.days / alerts.length : 0;
  const fmt = (value: number) => value.toLocaleString("es-PE", {minimumFractionDigits:2,maximumFractionDigits:2});
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h1 className="text-lg font-semibold text-slate-900">Alertas de stock</h1>
        <p className="mt-1 text-xs text-slate-500">Stock actual operativo KIO37 · HHP, TABS, WEA y ACC POWER · Solo ventas confirmadas.</p>
        <StockAlertFilters key={JSON.stringify(filters)} filters={filters} today={today}/>
      </section>
      {!result.ok ? <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">{result.message} <Link href="/inventario/alertas" className="underline">Restablecer filtros</Link></section> : <>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
          {[0,1,2].map(stock=><section key={stock} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
            <p className="text-xs text-slate-500">{stock===0?"Agotados":stock===1?"Críticos":"Stock bajo"}</p>
            <p className={"mt-1 text-2xl font-semibold tabular-nums "+(stock===0?"text-rose-700":"text-amber-700")}>{alerts.filter(row=>row.stock===stock).length}</p>
          </section>)}
          <section className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm"><p className="text-xs text-slate-500">Unidades vendidas</p><p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{total}</p></section>
          <section className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm"><p className="text-xs text-slate-500">Rotación media por SKU</p><p className="mt-1 text-2xl font-semibold tabular-nums text-indigo-700">{fmt(average)}</p><p className="text-[10px] text-slate-500">unidades/día</p></section>
        </div>
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-800">{alerts.length} productos · {filters.days} días</h2>
            <p className="mt-1 text-xs text-slate-500">Rotación promedio: unidades vendidas / días calendario del rango, incluidos los días sin ventas. Ritmo: unidades / días entre primera y última venta, ambas incluidas.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>{["Producto / SKU","Categoría","Stock actual","Vendidos","Días con ventas","Prom. unid./día","Prom. unid./semana","Ritmo de venta (unid./día)","Última venta","Estado"].map(header=><th key={header} className="px-3 py-3">{header}</th>)}</tr>
              </thead>
              <tbody>
                {alerts.map(row=><tr key={row.id} className="border-t border-slate-100">
                  <td className="px-3 py-3"><p className="font-medium text-slate-900">{row.nombre}</p><p className="font-mono text-[10px] text-slate-500">{row.sku}</p></td>
                  <td className="px-3 py-3">{row.category}</td>
                  <td className="px-3 py-3 font-semibold tabular-nums">{row.stock}</td>
                  <td className="px-3 py-3 tabular-nums">{row.sold}</td>
                  <td className="px-3 py-3 tabular-nums">{row.sellingDays}</td>
                  <td className="px-3 py-3 font-semibold tabular-nums text-indigo-700">{fmt(row.dailyAverage)}</td>
                  <td className="px-3 py-3 tabular-nums">{fmt(row.weeklyAverage)}</td>
                  <td className="px-3 py-3 tabular-nums">{fmt(row.velocity)}</td>
                  <td className="px-3 py-3 text-xs">{row.lastSale}</td>
                  <td className="px-3 py-3"><span className={"whitespace-nowrap rounded-full px-2 py-1 text-xs font-semibold "+(row.stock===0?"bg-rose-50 text-rose-700":"bg-amber-50 text-amber-800")}>{row.stock===0?"Agotado":row.stock===1?"Crítico":"Stock bajo"}</span></td>
                </tr>)}
                {!alerts.length?<tr><td colSpan={10} className="p-6 text-center text-slate-500">No hay productos que cumplan los filtros seleccionados.</td></tr>:null}
              </tbody>
            </table>
          </div>
        </section>
      </>}
    </div>
  );
}
