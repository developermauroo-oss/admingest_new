"use client";
import { useState } from "react";
import Link from "next/link";
import { type AlertFilters } from "@/features/inventario/domain/stock-alerts";

export function StockAlertFilters({filters,today}:{filters:AlertFilters;today:string}) {
  const [period,setPeriod]=useState(filters.period);
  const field="h-10 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700";
  const label="mb-1 block text-xs font-medium text-slate-500";
  return <form action="/inventario/alertas" method="get" className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
    <label><span className={label}>Rango de ventas</span><select name="period" value={period} onChange={e=>setPeriod(e.target.value as AlertFilters["period"])} className={field}>
      {["7","15","30","60","90"].map(value=><option key={value} value={value}>Últimos {value} días</option>)}<option value="custom">Personalizado</option>
    </select></label>
    {period==="custom"?<>
      <label><span className={label}>Desde</span><input type="date" name="from" defaultValue={filters.from} max={today} required className={field}/></label>
      <label><span className={label}>Hasta</span><input type="date" name="to" defaultValue={filters.to} max={today} required className={field}/></label>
    </>:null}
    <label><span className={label}>Categoría</span><select name="category" defaultValue={filters.category} className={field}><option value="">Todas</option>{["HHP","TABS","WEA","POWER"].map(value=><option key={value}>{value}</option>)}</select></label>
    <label><span className={label}>Stock actual</span><select name="stock" defaultValue={filters.stock} className={field}><option value="">Todos (0–2)</option><option value="0">0 · Agotado</option><option value="1">1 · Crítico</option><option value="2">2 · Stock bajo</option></select></label>
    <label><span className={label}>Mínimo vendido</span><input type="number" min={2} max={9999} name="minSold" defaultValue={filters.minSold} className={field}/></label>
    <label><span className={label}>Producto / SKU</span><input name="search" defaultValue={filters.search} maxLength={120} placeholder="Buscar..." className={field}/></label>
    <label><span className={label}>Ordenar por</span><select name="sort" defaultValue={filters.sort} className={field}><option value="urgency">Urgencia y ritmo</option><option value="sold">Unidades vendidas</option><option value="rotation">Rotación promedio</option><option value="recent">Última venta</option><option value="coverage">Menor cobertura</option><option value="replenish">Mayor reposición sugerida</option><option value="name">Producto A–Z</option></select></label>
    <label><span className={label}>Cobertura objetivo</span><select name="horizon" defaultValue={filters.horizon} className={field}>{[7,14,30].map(n=><option key={n} value={n}>{n} días</option>)}</select></label>
    <div className="col-span-2 flex flex-wrap items-center gap-2 sm:col-span-3 xl:col-span-6">
      <button type="submit" className="h-10 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white">Aplicar filtros</button>
      <Link href="/inventario/alertas" className="inline-flex h-10 items-center rounded-lg border border-slate-200 px-3 text-sm text-slate-600">Limpiar</Link>
      {!filters.error?<span className="text-xs text-slate-500">{filters.from} a {filters.to} · {filters.days} días</span>:null}
    </div>
  </form>;
}
