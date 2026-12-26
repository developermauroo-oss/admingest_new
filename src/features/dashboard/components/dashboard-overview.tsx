import Link from "next/link";
import type { ReactNode } from "react";
import type { DashboardSummary } from "@/features/dashboard/server/loaders";
import { DashboardTrend } from "./dashboard-trend";
const money=(n:number)=>n.toLocaleString("es-PE",{style:"currency",currency:"PEN"});
const pct=(n:number)=>n.toLocaleString("es-PE",{maximumFractionDigits:1})+"%";
const panel="min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm";
function Metric({label,value,detail,tone="text-slate-900"}:{label:string;value:ReactNode;detail:string;tone?:string}){return <article className={panel}><p className="text-xs font-medium text-slate-500">{label}</p><p className={"mt-2 text-xl font-semibold tracking-tight tabular-nums "+tone}>{value}</p><p className="mt-1 text-xs text-slate-500">{detail}</p></article>;}
function Panel({title,subtitle,children}:{title:string;subtitle:string;children:ReactNode}){return <section className={panel}><h2 className="text-sm font-semibold text-slate-900">{title}</h2><p className="mt-1 text-xs text-slate-500">{subtitle}</p><div className="mt-4">{children}</div></section>;}
function Progress({label,actual,target}:{label:string;actual:number;target:number|null}){const p=target!==null&&target>0?actual/target*100:null;return <div><div className="flex justify-between gap-2 text-xs"><span className="font-semibold text-slate-700">{label}</span><span className="font-semibold text-slate-700">{p===null?"Sin cuota":pct(p)}</span></div><div className="mt-1.5 h-2 rounded-full bg-slate-100"><div className={"h-full rounded-full "+(p!==null&&p>=100?"bg-emerald-500":"bg-indigo-500")} style={{width:Math.min(100,Math.max(0,p??0))+"%"}}/></div><p className="mt-1 text-xs text-slate-500">{money(actual)} / {target===null?"—":money(target)} {target!==null&&target>0?" · Falta "+money(Math.max(0,target-actual)):""}</p></div>;}
const shortcuts=[["Día de venta","Registrar y revisar ventas","/ventas/dia"],["Cuotas","Seguimiento mensual","/cuotas/seguimiento-mensual"],["Alertas","Priorizar reposición","/inventario/alertas"],["Inventario","Stock actual","/inventario/stock"],["Asistencia","Registrar asistencia","/asistencia"],["Personal","Revisar equipo","/personal"]];
export function DashboardOverview({data:summary}:{data:DashboardSummary}){
 const {data,days,date,salesOk,metricsOk,quotaOk,stock}=summary;const t=data.today;
 const target=quotaOk?t.quota:null;const progress=metricsOk&&target!==null&&target>0?t.amt/target*100:null;
 const sellerMax=Math.max(1,...data.sellers.map(s=>s.total));const categoryMax=Math.max(1,...data.categories.map(c=>c.amount));
 const comparison=salesOk&&data.yesterday.total>0?(t.total/data.yesterday.total-1)*100:null;
 return <div className="w-full min-w-0 space-y-4">
  <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
   <div><p className="text-[10px] font-semibold uppercase tracking-widest text-indigo-600">Panel comercial</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">Dashboard</h1><p className="mt-1 text-xs text-slate-500">{new Intl.DateTimeFormat("es-PE",{timeZone:"UTC",weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(new Date(date+"T12:00:00Z"))} · Ventas confirmadas</p></div>
   <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">{[7,14,30].map(n=><Link key={n} href={"/inicio?periodo="+n} aria-current={days===n?"page":undefined} className={"rounded-md px-3 py-2 text-xs font-semibold "+(days===n?"bg-white text-indigo-700 shadow-sm":"text-slate-500 hover:text-slate-800")}>{n} días</Link>)}</div>
  </section>
  {summary.partialData?<div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Algunos datos no pudieron cargarse; las métricas no disponibles no se presentan como cero.</div>:null}
  <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">
   <Metric label="Venta total hoy" value={salesOk?money(t.total):"—"} detail={comparison===null?"Incluye todos los productos":pct(comparison)+" vs. ayer completo (día en curso)"} />
   <Metric label="AMT hoy" value={metricsOk?money(t.amt):"—"} detail="Excluye láminas y SC+" tone="text-indigo-700"/>
   <Metric label="Cuota AMT" value={target===null?"—":money(target)} detail="Meta diaria asignada"/>
   <Metric label="Cumplimiento AMT" value={progress===null?"—":pct(progress)} detail={progress===null?"Sin cuota o datos": "Falta "+money(Math.max(0,(target??0)-t.amt))} tone={progress!==null&&progress>=100?"text-emerald-700":"text-indigo-700"}/>
   <Metric label="Transacciones hoy" value={salesOk?t.transactions:"—"} detail="Ventas confirmadas"/>
   <Metric label="Ticket promedio hoy" value={salesOk&&t.transactions>0?money(t.total/t.transactions):"—"} detail="Venta total / transacciones"/>
  </div>
  <div className="grid gap-4 xl:grid-cols-2">
   <Panel title="Tendencia comercial" subtitle={days+" días · importe total confirmado"}>
    {salesOk?<><DashboardTrend days={data.daily} mode="total"/><div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500"><div>Venta del período<p className="mt-1 text-sm font-semibold text-slate-900">{money(data.total)}</p></div><div>Transacciones<p className="mt-1 text-sm font-semibold text-slate-900">{data.transactions}</p></div></div></>:<p className="text-xs text-slate-500">Datos no disponibles.</p>}
   </Panel>
   <Panel title="Cuota diaria vs. AMT" subtitle="Compara el indicador correcto con la meta; días sin cuota aparecen sin línea.">
    {metricsOk&&quotaOk?<><DashboardTrend days={data.daily} mode="quota"/><p className="mt-3 border-t border-slate-100 pt-3 text-xs text-slate-500">Cumplimiento en {data.quotaDays} días con meta positiva: <strong className="text-slate-800">{data.quotaTotal>0?pct(data.matchedAmt/data.quotaTotal*100):"—"}</strong></p></>:<p className="text-xs text-slate-500">Datos no disponibles.</p>}
   </Panel>
   <Panel title="Avance de indicadores hoy" subtitle="Identifica las metas que requieren atención durante la jornada.">
    {metricsOk?<div className="space-y-4"><Progress label="AMT" actual={t.amt} target={target}/><Progress label="Láminas" actual={t.laminas} target={quotaOk?t.laminasQuota:null}/><Progress label="SC+" actual={t.scPlus} target={quotaOk?t.scPlusQuota:null}/></div>:<p className="text-xs text-slate-500">Datos no disponibles.</p>}
    <Link href="/ventas/dia" className="mt-4 inline-block text-xs font-semibold text-indigo-700">Ir al día de venta →</Link>
   </Panel>
   <Panel title="Aporte por colaborador" subtitle="Venta total de hoy, ordenada por importe.">
    {!salesOk?<p className="text-xs text-slate-500">Datos no disponibles.</p>:!data.sellers.length?<p className="text-xs text-slate-500">Sin ventas confirmadas hoy.</p>:<div className="space-y-3">{data.sellers.map(s=><Link href={"/ventas/historial?"+new URLSearchParams({desde:date,hasta:date,promotor:s.id,estado:"confirmada"})} key={s.id} className="block hover:opacity-80"><div className="mb-1 flex justify-between gap-3 text-xs"><span className="truncate font-medium text-slate-700">{s.name}</span><span className="shrink-0 text-slate-500">{money(s.total)} · {s.transactions} TX</span></div><div className="h-2 rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-500" style={{width:s.total/sellerMax*100+"%"}}/></div></Link>)}</div>}
   </Panel>
   <Panel title="Composición de ventas" subtitle={"Importe por categoría en "+days+" días (ACC incluye WEA)."}>
    {!metricsOk?<p className="text-xs text-slate-500">Datos no disponibles.</p>:!data.categories.length?<p className="text-xs text-slate-500">Sin ventas en el período.</p>:<div className="space-y-3">{data.categories.map(c=><div key={c.name}><div className="mb-1 flex justify-between gap-2 text-xs"><span className="font-medium text-slate-700">{c.name}</span><span className="text-slate-500">{money(c.amount)} · {c.units} und.</span></div><div className="h-2 rounded-full bg-slate-100"><div className="h-full rounded-full bg-teal-500" style={{width:Math.max(0,c.amount/categoryMax*100)+"%"}}/></div></div>)}</div>}
   </Panel>
   <Panel title="Alertas para actuar" subtitle="Inventario actual KIO37 · demanda de últimos 30 días.">
    {stock?<div className="grid grid-cols-2 gap-2">{[["Agotados",stock.exhausted,"text-rose-700"],["Stock de 1 unidad",stock.critical,"text-amber-700"],["Cobertura ≤ 3 días",stock.soon,"text-amber-700"],["Reposición estimada · 14 d",stock.suggested,"text-indigo-700"]].map(([l,v,color])=><div key={l} className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">{l}</p><p className={"mt-1 text-xl font-semibold "+color}>{v}</p></div>)}</div>:<p className="text-xs text-slate-500">No se pudo consultar inventario.</p>}
    <Link href="/inventario/alertas" className="mt-4 inline-block text-xs font-semibold text-indigo-700">Ver alertas y reposición →</Link><p className="mt-2 text-[11px] text-slate-500">Estimación según ventas observadas; no considera tránsito ni demanda no atendida.</p>
   </Panel>
  </div>
  <section className={panel}><h2 className="text-sm font-semibold text-slate-900">Accesos rápidos</h2><div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{shortcuts.map(([title,description,href])=><Link key={href} href={href} className="rounded-lg border border-slate-200 p-3 hover:bg-slate-50"><p className="text-xs font-semibold text-slate-800">{title} →</p><p className="mt-1 text-xs text-slate-500">{description}</p></Link>)}</div></section>
 </div>;
}
