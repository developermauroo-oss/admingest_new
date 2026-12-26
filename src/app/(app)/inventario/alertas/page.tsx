import Link from "next/link";
import { loadStockAlerts } from "@/features/inventario/server/stock-alerts";
import { parseAlertFilters, filterStockAlerts, type AlertQuery } from "@/features/inventario/domain/stock-alerts";
import { peruDateString } from "@/features/ventas/server/loaders";
import { StockAlertFilters } from "@/features/inventario/components/stock-alert-filters";
import { StockAlertDashboard } from "@/features/inventario/components/stock-alert-dashboard";

export const dynamic = "force-dynamic";

export default async function InventoryAlertsPage({searchParams}: {searchParams: Promise<AlertQuery>}) {
  const today=peruDateString();
  const filters=parseAlertFilters(await searchParams,today);
  const result=filters.error
    ? {ok:false as const,message:filters.error}
    : await loadStockAlerts(filters).then(
      data=>({ok:true as const,data}),
      (error:unknown)=>({ok:false as const,message:error instanceof Error?error.message:"No se pudieron cargar las alertas de stock."}),
    );
  const alerts=result.ok?filterStockAlerts(result.data.alerts,filters):[];
  return <div className="min-w-0 space-y-4">
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-4">
        <div><p className="text-[10px] font-semibold uppercase tracking-widest text-indigo-600">Inventario / Reposición</p><h1 className="mt-1 text-xl font-semibold tracking-tight text-slate-900">Alertas de stock</h1><p className="mt-1 text-xs text-slate-500">Demanda y riesgo de desabastecimiento · KIO37 · ventas confirmadas.</p></div>
        <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600"><p className="font-medium">Stock al {today}</p>{!filters.error?<p className="mt-0.5">Ventas: {filters.from} a {filters.to}</p>:null}</div>
      </div>
      <div className="px-4 pb-4"><StockAlertFilters key={JSON.stringify(filters)} filters={filters} today={today}/></div>
    </section>
    {!result.ok?<section className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">{result.message} <Link href="/inventario/alertas" className="underline">Restablecer filtros</Link></section>:<StockAlertDashboard rows={alerts} filters={filters}/>}
  </div>;
}
