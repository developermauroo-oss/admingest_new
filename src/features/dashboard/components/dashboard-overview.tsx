import Link from "next/link";
import type { ReactNode } from "react";
import type { DashboardSummary } from "@/features/dashboard/server/loaders";
import { DashboardTrend } from "./dashboard-trend";
const money = (n: number) => n.toLocaleString("es-PE", { style: "currency", currency: "PEN" });
const pct = (n: number) => n.toLocaleString("es-PE", { maximumFractionDigits: 1 }) + "%";
const panel = "min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm";
const TONOS = {
    ok: { badge: "bg-emerald-50 text-emerald-700 ring-emerald-200", barra: "bg-emerald-500", icono: "✓", titulo: "Meta cumplida" },
    cerca: { badge: "bg-amber-50 text-amber-800 ring-amber-200", barra: "bg-amber-500", icono: "!", titulo: "Cerca de la meta" },
    bajo: { badge: "bg-rose-50 text-rose-700 ring-rose-200", barra: "bg-rose-500", icono: "↓", titulo: "Por debajo de la meta" },
};
const nivel = (avance: number) => TONOS[avance >= 100 ? "ok" : avance >= 80 ? "cerca" : "bajo"];
const brecha = (actual: number, meta: number) => actual > meta ? "Meta superada por " + money(actual - meta) : actual === meta ? "Meta cumplida" : "Falta " + money(meta - actual);
function Barra({ label, avance }: { label: string; avance: number | null }) { const ancho = Math.min(100, Math.max(0, avance ?? 0)); return <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ancho)}><div className={"h-full rounded-full " + (avance === null ? "" : nivel(avance).barra)} style={{ width: ancho + "%" }} /></div>; }
function Metric({ label, value, detail, tone = "text-slate-900" }: { label: string; value: ReactNode; detail: string; tone?: string }) { return <article className={panel}><p className="text-xs font-medium text-slate-500">{label}</p><p className={"mt-2 text-xl font-semibold tracking-tight tabular-nums " + tone}>{value}</p><p className="mt-1 text-xs text-slate-500">{detail}</p></article>; }
function Panel({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) { return <section className={panel}><h2 className="text-sm font-semibold text-slate-900">{title}</h2><p className="mt-1 text-xs text-slate-500">{subtitle}</p><div className="mt-4">{children}</div></section>; }
function Progress({ label, actual, target }: { label: string; actual: number; target: number | null }) { const meta = target !== null && target > 0 ? target : null; const p = meta === null ? null : actual / meta * 100; return <div><div className="flex justify-between gap-2 text-xs"><span className="font-semibold text-slate-700">{label}</span>{p === null ? <span className="text-slate-500">Sin cuota</span> : <span className={"rounded-full px-2 py-0.5 font-semibold ring-1 ring-inset " + nivel(p).badge}><span aria-hidden="true">{nivel(p).icono} </span>{pct(p)}</span>}</div><div className="mt-1.5"><Barra label={"Avance de " + label} avance={p} /></div><p className="mt-1 text-xs text-slate-500">{money(actual)} / {target === null ? "—" : money(target)}{meta === null ? "" : " · " + brecha(actual, meta)}</p></div>; }
function Aviso({ titulo, children }: { titulo: string; children: ReactNode }) { return <div role="status" className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 text-center"><p className="text-sm font-semibold text-slate-700">{titulo}</p><p className="mt-1 text-xs text-slate-500">{children}</p></div>; }
function ResumenCuota({ amt, cuota, dias }: { amt: number; cuota: number; dias: number }) {
    if (cuota <= 0) return <Aviso titulo="Sin cuotas en este periodo">Registra una cuota mayor a 0 o cambia el rango de días para ver el cumplimiento.</Aviso>;
    const avance = amt / cuota * 100;
    const tono = nivel(avance);
    return <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={"inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset " + tono.badge}><span aria-hidden="true">{tono.icono}</span>{tono.titulo}</span>
            <span className="text-lg font-bold tabular-nums text-slate-900">{pct(avance)}</span>
        </div>
        <div className="mt-2"><Barra label="Cumplimiento de cuota" avance={avance} /></div>
        <p className="mt-2 text-xs text-slate-500"><strong className="text-slate-800">{money(amt)}</strong> de {money(cuota)} · {brecha(amt, cuota)}</p>
        <p className="mt-1 text-xs text-slate-500">Calculado sobre {dias} {dias === 1 ? "día" : "días"} con cuota mayor a 0.</p>
    </div>;
}
const shortcuts = [["Día de venta", "Registrar y revisar ventas", "/ventas/dia"], ["Cuotas", "Seguimiento mensual", "/cuotas/seguimiento-mensual"], ["Alertas", "Priorizar reposición", "/inventario/alertas"], ["Inventario", "Stock actual", "/inventario/stock"], ["Asistencia", "Registrar asistencia", "/asistencia"], ["Personal", "Revisar equipo", "/personal"]];
export function DashboardOverview({ data: summary }: { data: DashboardSummary }) {
    const { data, days, date, salesOk, metricsOk, quotaOk, stock } = summary; const t = data.today;
    const target = quotaOk ? t.quota : null; const progress = metricsOk && target !== null && target > 0 ? t.amt / target * 100 : null;
    const sellerMax = Math.max(1, ...data.sellers.map(s => s.total)); const categoryMax = Math.max(1, ...data.categories.map(c => c.amount));
    const comparison = salesOk && data.yesterday.total > 0 ? (t.total / data.yesterday.total - 1) * 100 : null;
    return <div className="w-full min-w-0 space-y-4">
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div><p className="text-[10px] font-semibold uppercase tracking-widest text-indigo-600">Panel comercial</p><h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-950">Dashboard</h1><p className="mt-1 text-xs text-slate-500">{new Intl.DateTimeFormat("es-PE", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(date + "T12:00:00Z"))} · Ventas confirmadas</p></div>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">{[7, 14, 30].map(n => <Link key={n} href={"/inicio?periodo=" + n} aria-current={days === n ? "page" : undefined} className={"rounded-md px-3 py-2 text-xs font-semibold " + (days === n ? "bg-white text-indigo-700 shadow-sm" : "text-slate-500 hover:text-slate-800")}>{n} días</Link>)}</div>
        </section>
        {summary.partialData ? <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Algunos datos no pudieron cargarse; las métricas no disponibles no se presentan como cero.</div> : null}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">
            <article className={panel + " col-span-2"}>
                <div className="flex items-start justify-between gap-2"><p className="text-xs font-medium text-slate-500">Cumplimiento AMT hoy</p>{progress === null ? null : <span className={"rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset " + nivel(progress).badge}><span aria-hidden="true">{nivel(progress).icono} </span>{nivel(progress).titulo}</span>}</div>
                <p className="mt-2 text-xl font-semibold tracking-tight tabular-nums text-slate-900">{progress === null ? "—" : pct(progress)}</p>
                <div className="mt-2"><Barra label="Cumplimiento AMT de hoy" avance={progress} /></div>
                <p className="mt-2 text-xs text-slate-500">{progress === null || target === null ? (metricsOk && quotaOk ? "Sin cuota asignada para hoy" : "Datos no disponibles") : "Cuota " + money(target) + " · " + brecha(t.amt, target)}</p>
            </article>
            <Metric label="Venta total hoy" value={salesOk ? money(t.total) : "—"} detail={comparison === null ? "Incluye todos los productos" : pct(comparison) + " vs. ayer completo (día en curso)"} />
            <Metric label="AMT hoy" value={metricsOk ? money(t.amt) : "—"} detail="Excluye láminas y SC+" tone="text-indigo-700" />
            <Metric label="Transacciones hoy" value={salesOk ? t.transactions : "—"} detail="Ventas confirmadas" />
            <Metric label="Ticket promedio hoy" value={salesOk && t.transactions > 0 ? money(t.total / t.transactions) : "—"} detail="Venta total / transacciones" />
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
            <Panel title="Tendencia comercial" subtitle={days + " días · importe total confirmado"}>
                {salesOk ? <><DashboardTrend days={data.daily} mode="total" /><div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500"><div>Venta del período<p className="mt-1 text-sm font-semibold text-slate-900">{money(data.total)}</p></div><div>Transacciones<p className="mt-1 text-sm font-semibold text-slate-900">{data.transactions}</p></div></div></> : <p className="text-xs text-slate-500">Datos no disponibles.</p>}
            </Panel>
            <Panel title="Cuota diaria vs. AMT" subtitle="Venta diaria (AMT) frente a la meta. Los días sin cuota no muestran línea de meta.">
                {metricsOk && quotaOk ? <><DashboardTrend days={data.daily} mode="quota" /><div className="mt-3 border-t border-slate-100 pt-3"><ResumenCuota amt={data.matchedAmt} cuota={data.quotaTotal} dias={data.quotaDays} /></div></> : <Aviso titulo="No pudimos mostrar la comparación">{!metricsOk && !quotaOk ? "No se cargaron las ventas ni las cuotas." : !metricsOk ? "No se cargaron las ventas (AMT)." : "No se cargaron las cuotas."} Actualiza la página para intentarlo de nuevo.</Aviso>}
            </Panel>
            <Panel title="Avance de indicadores hoy" subtitle="Identifica las metas que requieren atención durante la jornada.">
                {metricsOk ? <div className="space-y-4"><Progress label="AMT" actual={t.amt} target={target} /><Progress label="Láminas" actual={t.laminas} target={quotaOk ? t.laminasQuota : null} /><Progress label="SC+" actual={t.scPlus} target={quotaOk ? t.scPlusQuota : null} /></div> : <p className="text-xs text-slate-500">Datos no disponibles.</p>}
                <Link href="/ventas/dia" className="mt-4 inline-block text-xs font-semibold text-indigo-700">Ir al día de venta →</Link>
            </Panel>
            <Panel title="Aporte por colaborador" subtitle="Venta total de hoy, ordenada por importe.">
                {!salesOk ? <p className="text-xs text-slate-500">Datos no disponibles.</p> : !data.sellers.length ? <p className="text-xs text-slate-500">Sin ventas confirmadas hoy.</p> : <div className="space-y-3">{data.sellers.map(s => <Link href={"/ventas/historial?" + new URLSearchParams({ desde: date, hasta: date, promotor: s.id, estado: "confirmada" })} key={s.id} className="block hover:opacity-80"><div className="mb-1 flex justify-between gap-3 text-xs"><span className="truncate font-medium text-slate-700">{s.name}</span><span className="shrink-0 text-slate-500">{money(s.total)} · {s.transactions} TX</span></div><div className="h-2 rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-500" style={{ width: s.total / sellerMax * 100 + "%" }} /></div></Link>)}</div>}
            </Panel>
            <Panel title="Composición de ventas" subtitle={"Importe por categoría en " + days + " días (ACC incluye WEA)."}>
                {!metricsOk ? <p className="text-xs text-slate-500">Datos no disponibles.</p> : !data.categories.length ? <p className="text-xs text-slate-500">Sin ventas en el período.</p> : <div className="space-y-3">{data.categories.map(c => <div key={c.name}><div className="mb-1 flex justify-between gap-2 text-xs"><span className="font-medium text-slate-700">{c.name}</span><span className="text-slate-500">{money(c.amount)} · {c.units} und.</span></div><div className="h-2 rounded-full bg-slate-100"><div className="h-full rounded-full bg-teal-500" style={{ width: Math.max(0, c.amount / categoryMax * 100) + "%" }} /></div></div>)}</div>}
            </Panel>
            <Panel title="Alertas para actuar" subtitle="Inventario actual KIO37 · demanda de últimos 30 días.">
                {stock ? <div className="grid grid-cols-2 gap-2">{[["Agotados", stock.exhausted, "text-rose-700"], ["Stock de 1 unidad", stock.critical, "text-amber-700"], ["Cobertura ≤ 3 días", stock.soon, "text-amber-700"], ["Reposición estimada · 14 d", stock.suggested, "text-indigo-700"]].map(([l, v, color]) => <div key={l} className="rounded-lg bg-slate-50 p-3"><p className="text-xs text-slate-500">{l}</p><p className={"mt-1 text-xl font-semibold " + color}>{v}</p></div>)}</div> : <p className="text-xs text-slate-500">No se pudo consultar inventario.</p>}
                <Link href="/inventario/alertas" className="mt-4 inline-block text-xs font-semibold text-indigo-700">Ver alertas y reposición →</Link><p className="mt-2 text-[11px] text-slate-500">Estimación según ventas observadas; no considera tránsito ni demanda no atendida.</p>
            </Panel>
        </div>
        <section className={panel}><h2 className="text-sm font-semibold text-slate-900">Accesos rápidos</h2><div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{shortcuts.map(([title, description, href]) => <Link key={href} href={href} className="rounded-lg border border-slate-200 p-3 hover:bg-slate-50"><p className="text-xs font-semibold text-slate-800">{title} →</p><p className="mt-1 text-xs text-slate-500">{description}</p></Link>)}</div></section>
    </div>;
}