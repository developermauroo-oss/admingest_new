import { faBoxesStacked, faTriangleExclamation, faChartLine, faCartShopping, faClock } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import Link from "next/link";
import type { ReactNode } from "react";
import { coverageDays, suggestedUnits, summarizeStockAlerts, stockAlertTrend, type StockAlert, type AlertFilters } from "@/features/inventario/domain/stock-alerts";
import { StockAlertTrendChart } from "./stock-alert-trend-chart";

const fmt=(n:number)=>n.toLocaleString("es-PE",{minimumFractionDigits:2,maximumFractionDigits:2});
const compact=(n:number)=>n.toLocaleString("es-PE",{maximumFractionDigits:1});
const categoryColors:Record<string,string>={HHP:"bg-indigo-600",TABS:"bg-cyan-600",WEA:"bg-violet-500",POWER:"bg-teal-500"};
const panel="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm";
function Metric({label,value,detail,icon,tone="slate",href}:{label:string;value:ReactNode;detail:string;icon:IconDefinition;tone?:string;href?:string}) {
 const tones:Record<string,string>={slate:"bg-slate-100 text-slate-700",rose:"bg-rose-50 text-rose-700",amber:"bg-amber-50 text-amber-700",indigo:"bg-indigo-50 text-indigo-700",teal:"bg-teal-50 text-teal-700"};
 const body=<><div className="flex items-center justify-between gap-2"><p className="text-xs font-medium text-slate-500">{label}</p><span className={"grid size-8 shrink-0 place-items-center rounded-lg "+tones[tone]}><FontAwesomeIcon icon={icon} className="text-sm"/></span></div><p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-slate-900">{value}</p><p className="mt-1 text-[11px] leading-4 text-slate-500">{detail}</p></>;
 return href?<Link href={href} className={panel+" block transition hover:border-indigo-300"}>{body}</Link>:<section className={panel}>{body}</section>;
}
function Panel({title,subtitle,children}:{title:string;subtitle:string;children:ReactNode}) {
 return <section className={panel}><h2 className="text-sm font-semibold text-slate-900">{title}</h2><p className="mt-1 text-xs text-slate-500">{subtitle}</p><div className="mt-4">{children}</div></section>;
}
function status(row:StockAlert){
 if(row.stock===0)return {label:"Agotado",color:"bg-rose-50 text-rose-700",action:"Reponer ahora"};
 if(coverageDays(row)<=3)return {label:"Cobertura ≤ 3 d",color:"bg-amber-50 text-amber-800",action:"Priorizar pedido"};
 return {label:row.stock===1?"Crítico":"Stock bajo",color:"bg-slate-100 text-slate-700",action:"Revisar reposición"};
}
export function StockAlertDashboard({rows,filters}:{rows:StockAlert[];filters:AlertFilters}){
 const s=summarizeStockAlerts(rows,filters.horizon);
 const trend=stockAlertTrend(rows,filters.from,filters.days);
 const maxCategory=Math.max(1,...s.categories.map(r=>r.skus));
 const maxSold=Math.max(1,...s.ranking.map(r=>r.sold));
 const stockHref=(stock:string)=>{
  const q=new URLSearchParams({period:filters.period,category:filters.category,stock,search:filters.search,minSold:String(filters.minSold),sort:filters.sort,horizon:String(filters.horizon)});
  if(filters.period==="custom"){q.set("from",filters.from);q.set("to",filters.to);}
  return "/inventario/alertas?"+q.toString();
 };
 return <div className="space-y-4">
  <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">
   <Metric label="SKU en alerta" value={rows.length} detail={s.stock+" unidades disponibles"} icon={faBoxesStacked} href={stockHref("")}/>
   <Metric label="Agotados" value={s.exhausted} detail={s.exhaustedSold+" unidades vendidas de estos SKU"} icon={faTriangleExclamation} tone="rose" href={stockHref("0")}/>
   <Metric label="Stock crítico" value={s.critical} detail="SKU con una unidad" icon={faBoxesStacked} tone="amber" href={stockHref("1")}/>
   <Metric label="Cobertura ≤ 3 días" value={s.soon} detail="Solo SKU con stock positivo" icon={faClock} tone="amber"/>
   <Metric label="Demanda observada" value={s.sold} detail={fmt(s.average)+" unid./día por SKU"} icon={faChartLine} tone="indigo"/>
   <Metric label="Reposición estimada" value={s.suggested} detail={"Unidades para "+filters.horizon+" días de cobertura"} icon={faCartShopping} tone="teal"/>
  </div>
  {!rows.length?<section className={panel+" py-10 text-center"}><p className="text-sm font-medium text-slate-800">No hay alertas con los filtros actuales.</p><p className="mt-1 text-xs text-slate-500">Amplía el rango o cambia los filtros para revisar otros productos.</p></section>:<>
  <div className="grid gap-4 xl:grid-cols-2">
   <Panel title="Alertas por categoría" subtitle="Cantidad de SKU por nivel de stock.">
    <div className="mb-4 flex flex-wrap gap-3 text-[11px] text-slate-500">{[["Agotado","bg-rose-500"],["1 unidad","bg-amber-500"],["2 unidades","bg-slate-400"]].map(([label,color])=><span key={label} className="inline-flex items-center gap-1.5"><span className={"size-2 rounded-sm "+color}/>{label}</span>)}</div>
    <div className="space-y-4">{s.categories.map(row=><div key={row.category}>
      <div className="mb-1.5 flex justify-between gap-2 text-xs"><span className="font-medium text-slate-700">{row.category}</span><span className="tabular-nums text-slate-500">{row.skus} SKU · {row.sold} vendidos</span></div>
      <div className="flex h-3 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={row.category+": "+row.exhausted+" agotados, "+row.critical+" críticos, "+row.low+" con dos unidades"}>{[[row.exhausted,"bg-rose-500"],[row.critical,"bg-amber-500"],[row.low,"bg-slate-400"]].map(([value,color])=><span key={color} className={String(color)} style={{width:Number(value)/maxCategory*100+"%"}}/>)}</div>
      <p className="mt-1 text-[10px] text-slate-500">{row.suggested} unid. de reposición estimada</p>
    </div>)}</div>
   </Panel>
   <Panel title="Tendencia de ventas" subtitle={filters.days>45?"Unidades vendidas por bloques de 7 días (último bloque puede ser parcial).":"Unidades vendidas por día, incluidos los días sin ventas."}>
    <StockAlertTrendChart data={trend}/>
    <p className="mt-1 text-[11px] text-slate-500">Histórico de los SKU actualmente en alerta que cumplen los filtros; no es la venta total de la tienda.</p>
   </Panel>
   <Panel title="Productos con mayor demanda" subtitle="Top 8 SKU en alerta por unidades vendidas en el rango.">
    <div className="space-y-3">{s.ranking.map(row=><div key={row.id}>
      <div className="mb-1 flex items-center justify-between gap-2 text-xs"><span title={row.nombre+" · "+row.sku} className="min-w-0 truncate font-medium text-slate-700">{row.nombre}</span><span className="shrink-0 tabular-nums text-slate-500">{row.sold} vend. · {row.stock} stock</span></div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className={"h-full rounded-full "+(categoryColors[row.category]??"bg-indigo-500")} style={{width:row.sold/maxSold*100+"%"}}/></div>
    </div>)}</div>
   </Panel>
   <Panel title="Prioridades de reposición" subtitle={"Top 5: agotados primero, luego menor cobertura. Objetivo: "+filters.horizon+" días."}>
    {!s.priority.length?<p className="text-sm text-slate-500">Ningún SKU requiere reposición según el objetivo seleccionado.</p>:<div className="divide-y divide-slate-100">{s.priority.map((row,i)=><div key={row.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-slate-100 text-xs font-semibold text-slate-600">{i+1}</span>
      <div className="min-w-0 flex-1"><p className="truncate text-xs font-semibold text-slate-800" title={row.nombre}>{row.nombre}</p><p className="mt-1 text-[10px] text-slate-500">{row.sku} · {row.stock} stock · {compact(coverageDays(row))} d cobertura</p><p className="mt-1 text-[10px] font-medium text-slate-700">{status(row).action}</p></div>
      <div className="shrink-0 text-right"><p className="text-sm font-bold tabular-nums text-indigo-700">+{suggestedUnits(row,filters.horizon)}</p><p className="text-[10px] text-slate-500">unidades</p></div>
    </div>)}</div>}
   </Panel>
  </div>
  <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
   <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4">
    <div><h2 className="text-sm font-semibold text-slate-900">Detalle y acciones por SKU</h2><p className="mt-1 text-xs text-slate-500">{rows.length} productos · {filters.days} días de ventas · stock actual</p></div>
    <span className="rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700">Objetivo: {filters.horizon} días</span>
   </div>
   <div className="overflow-x-auto"><table className="w-full min-w-[1150px] text-left text-sm">
    <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-500"><tr>{["Producto / SKU","Categoría","Stock","Vendidos","Días con venta","Prom. día / semana","Ritmo de venta","Cobertura est.","Reposición est.","Última venta","Estado / acción"].map(h=><th key={h} className="px-3 py-3">{h}</th>)}</tr></thead>
    <tbody>{rows.map(row=>{const state=status(row);const reorder=suggestedUnits(row,filters.horizon);return <tr key={row.id} className="border-t border-slate-100 hover:bg-slate-50/60">
      <td className="px-3 py-3"><p className="font-medium text-slate-900">{row.nombre}</p><p className="font-mono text-[10px] text-slate-500">{row.sku}</p></td>
      <td className="px-3 py-3 text-xs">{row.category}</td><td className={"px-3 py-3 font-bold tabular-nums "+(row.stock===0?"text-rose-700":"text-slate-900")}>{row.stock}</td>
      <td className="px-3 py-3 tabular-nums">{row.sold}</td><td className="px-3 py-3 tabular-nums">{row.sellingDays}</td>
      <td className="px-3 py-3 tabular-nums"><p className="font-semibold text-indigo-700">{fmt(row.dailyAverage)}</p><p className="text-[10px] text-slate-500">{fmt(row.weeklyAverage)} / sem.</p></td>
      <td className="px-3 py-3 tabular-nums">{fmt(row.velocity)}</td><td className="px-3 py-3 tabular-nums">{compact(coverageDays(row))} d</td>
      <td className="px-3 py-3 font-semibold tabular-nums text-indigo-700">{reorder>0?"+"+reorder:"—"}</td><td className="px-3 py-3 whitespace-nowrap text-xs">{row.lastSale}</td>
      <td className="px-3 py-3"><span className={"inline-flex whitespace-nowrap rounded-full px-2 py-1 text-[10px] font-semibold "+state.color}>{state.label}</span><p className="mt-1 text-[10px] text-slate-500">{row.stock===0||reorder>0?state.action:"Monitorear"}</p></td>
    </tr>})}</tbody>
   </table></div>
  </section>
  </>}
  <section className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-5 text-slate-600"><strong className="text-slate-700">Cómo interpretar:</strong> rotación = unidades vendidas / días calendario del rango. Ritmo = unidades / días entre primera y última venta. Cobertura = stock actual / rotación diaria. Reposición estimada = objetivo de cobertura × rotación diaria, redondeado hacia arriba, menos stock actual (mínimo cero). No considera pedidos en tránsito, plazo de entrega, estacionalidad ni demanda no atendida por falta de stock. Si hubo quiebres, la demanda real puede ser mayor.</section>
 </div>;
}
