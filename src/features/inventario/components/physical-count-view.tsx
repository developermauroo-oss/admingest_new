"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { COUNT_LOCATIONS, LOCATION_LABELS, reconcileCount, findDuplicateSerial,
  type CountHeader, type CountSession, type CountLocation, type ScanMode,
} from "@/features/inventario/domain/physical-count";
import { startPhysicalCount, getPhysicalCount, scanPhysicalCount, undoPhysicalCount,
  closePhysicalCount, listPhysicalCounts } from "@/features/inventario/server/physical-count";

const primary = "rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50";
const secondary = "rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const panel = "rounded-xl border border-slate-200 bg-white p-4 shadow-sm";
const date = (value:string) => new Date(value).toLocaleString("es-PE",{timeZone:"America/Lima"});
type Filter = "all" | "missing" | "surplus" | "matched" | "unknown";

export function PhysicalCountView({initialHistory,initialError}:{
  initialHistory:CountHeader[];initialError:string|null;
}) {
  const [history,setHistory] = useState(initialHistory);
  const [session,setSession] = useState<CountSession|null>(null);
  const [mode,setMode] = useState<ScanMode>("auto");
  const [code,setCode] = useState("");
  const [filter,setFilter] = useState<Filter>("all");
  const [area,setArea] = useState<CountLocation|"all">("all");
  const [search,setSearch] = useState("");
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState<{text:string;error:boolean}|null>(
    initialError ? {text:initialError,error:true} : null);
  const [duplicate,setDuplicate] = useState<string|null>(null);
  const [confirmClose,setConfirmClose] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const tableScroll = useRef<HTMLDivElement>(null);
  const lock = useRef(false);
  const retry = useRef<{key:string;id:string}|null>(null);
  const report = useMemo(() => reconcileCount(session?.baseline ?? [],session?.scans ?? [],session?.status === "open"),[session]);
  const globalTotals = useMemo(() => reconcileCount(session?.baseline ?? [],session?.scans ?? [],true).totals,[session]);
  const last = session?.scans.filter(s => !s.voidedAt).at(-1);
  const recentImeis = (session?.scans ?? []).filter(s => !s.voidedAt && s.kind === "imei").slice(-5).reverse();
  const rows = useMemo(() => report.lines.filter(r => {
    if (session?.status === "closed" && area !== "all" && r.location !== area) return false;
    if (filter === "missing" && r.counted >= r.expected) return false;
    if (filter === "surplus" && r.counted <= r.expected) return false;
    if (filter === "matched" && r.counted !== r.expected) return false;
    if (filter === "unknown" && r.known) return false;
    return [r.code,r.sku,r.name].some(v => v?.toUpperCase().includes(search.trim().toUpperCase()));
  }).sort((a,b)=>{
    if (session?.status === "closed") return COUNT_LOCATIONS.indexOf(a.location)-COUNT_LOCATIONS.indexOf(b.location);
    // Pendientes y parciales primero; incidencias después; conciliados al final.
    const priority = (r: typeof a) => r.counted < r.expected ? 0 : r.counted > r.expected ? 1 : 2;
    return priority(a)-priority(b);
  }),[report,area,filter,search,session?.status]);
  const open = history.find(h => h.status === "open");
  useEffect(() => {
    if (session?.status === "open") input.current?.focus();
  },[session?.id,session?.status]);
  useEffect(() => { if (session?.status === "open" && last?.id && tableScroll.current) tableScroll.current.scrollTop = 0; },[last?.id,session?.status]);
  function accept(data:CountSession) {
    setSession(data);
    setDuplicate(null);
    const header:CountHeader = {id:data.id,status:data.status,created_at:data.created_at,closed_at:data.closed_at};
    setHistory(prev => [header,...prev.filter(h => h.id !== data.id)]
      .sort((a,b)=>b.created_at.localeCompare(a.created_at)));
  }
  async function run(action:()=>Promise<{data:CountSession|null;error:string|null}>,success:string,clear=false) {
    if (lock.current) return;
    lock.current = true; setBusy(true);
    try {
      const result = await action();
      if (!result.data) {
        if (clear && result.error?.startsWith("Código ya escaneado")) {
          setDuplicate(code.trim().toUpperCase()); setCode(""); retry.current=null; setNotice(null);
        } else setNotice({text:result.error ?? "No se pudo completar la operación.",error:true});
        return;
      }
      accept(result.data);
      if (clear) { setCode(""); retry.current=null; setFilter("all"); setSearch(""); setArea("all"); }
      if (clear) {
        const scan=result.data.scans.filter(s=>!s.voidedAt).at(-1);
        const line=scan && reconcileCount(result.data.baseline,result.data.scans,true).lines.find(r=>
          r.code===scan.code && r.kind===scan.kind);
        setNotice({text:!scan?.known ? "Unidad no identificada registrada como incidencia."
          : line && line.counted>line.expected ? "Unidad registrada. Sobrante respecto al total del sistema."
          : success,error:!scan?.known || Boolean(line && line.counted>line.expected)});
      } else setNotice({text:success,error:false});
    } catch {
      setNotice({text:"Error de conexión. Reintenta antes de continuar.",error:true});
    } finally {
      lock.current=false;setBusy(false);input.current?.focus();
    }
  }
  function scan(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session || session.status !== "open" || !code.trim() || lock.current) return;
    const normalized=code.trim().toUpperCase();
    if (findDuplicateSerial(session.scans,normalized)) {
      setDuplicate(normalized); setNotice(null); setCode(""); retry.current=null;
      input.current?.focus(); return;
    }
    setDuplicate(null);
    const key=JSON.stringify([session.id,mode,normalized]);
    if (retry.current?.key !== key) retry.current={key,id:crypto.randomUUID()};
    const request=retry.current.id;
    void run(()=>scanPhysicalCount(session.id,code,mode,request),"Unidad registrada.",true);
  }
  async function refreshHistory() {
    if(lock.current) return;
    lock.current=true;setBusy(true);
    try {
      const result=await listPhysicalCounts();
      if(result.data) setHistory(result.data);
      setNotice(result.error ? {text:result.error,error:true} : null);
    } catch { setNotice({text:"No se pudo actualizar el historial.",error:true}); }
    finally {lock.current=false;setBusy(false);}
  }
  const progress=globalTotals.expected ? Math.round(globalTotals.matched/globalTotals.expected*100) : 0;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-xl font-semibold text-slate-900">Conteo físico</h1>
        <p className="text-sm text-slate-500">Control de Stock, Devoluciones y Exhibiciones · KIO37</p></div>
      <button className={primary} disabled={busy} onClick={()=>void run(
        open ? ()=>getPhysicalCount(open.id) : startPhysicalCount,
        open ? "Conteo retomado." : "Conteo iniciado.")}>
        {open ? "Retomar conteo" : "Nuevo conteo"}</button>
    </div>
    {notice && <div role={notice.error ? "alert" : "status"} className={"rounded-lg border px-4 py-3 text-sm "+
      (notice.error ? "border-amber-200 bg-amber-50 text-amber-900" : "border-emerald-200 bg-emerald-50 text-emerald-800")}>{notice.text}</div>}
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_250px]">
      <div className="min-w-0 space-y-4">
      {!session ? <section className={panel}>
        <h2 className="font-semibold text-slate-900">Inicia un conteo</h2>
        <p className="mt-2 text-sm text-slate-600">Se congela el inventario físico de referencia al abrir. Cuenta las tres ubicaciones y evita ventas o traslados durante la revisión. El conteo no ajusta el stock automáticamente.</p>
      </section> : <>
        <section className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><p className="text-sm font-semibold text-slate-900">{session.status === "open" ? "Conteo abierto" : "Conteo cerrado"}</p>
              <p className="text-xs text-slate-500">Corte: {date(session.created_at)} · {session.id.slice(0,8)}</p></div>
            <span className="text-sm font-semibold text-indigo-700">{progress}% conciliado</span>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full bg-indigo-600" style={{width:progress+"%"}} /></div>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
            {([
              ["Sistema",globalTotals.expected,"text-slate-900"],
              ["Escaneados",globalTotals.counted,"text-indigo-700"],
              ["Conciliados",globalTotals.matched,"text-emerald-700"],
              ["Faltantes",globalTotals.missing,"text-red-700"],
              ["Sobrantes",globalTotals.surplus,"text-amber-700"],
            ] as const).map(([label,value,color])=><div key={label} className="rounded-lg border border-slate-100 bg-slate-50 p-3">
              <p className="text-xs text-slate-500">{label}</p><p className={"text-xl font-semibold "+color}>{value}</p>
            </div>)}
          </div>
          <p className="mt-2 text-xs text-slate-500">No identificados: {globalTotals.unknown} (incluidos en sobrantes). {session.status === "open" ? "Conciliación en tiempo real por código, sin separar ubicaciones." : "Reporte por ubicación de referencia; los códigos sin ubicación única se muestran aparte."}</p>
        </section>
        {session.status === "open" && <section className={panel}>
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Escaneo continuo</h2>
          <form onSubmit={scan} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <p className="self-center text-xs text-slate-600">Ubicación automática según inventario de referencia. No necesitas seleccionarla.</p>
              <label className="space-y-1 text-xs font-medium text-slate-600">Tipo de código
                <select value={mode} disabled={busy} onChange={e=>{setMode(e.target.value as ScanMode);input.current?.focus();}} className="block w-full rounded-lg border border-slate-200 p-2 text-sm">
                  <option value="auto">Automático</option><option value="imei">IMEI / Serie</option><option value="sku">SKU</option>
                </select>
              </label>
            </div>
            <div className="flex gap-2">
              <input ref={input} aria-label="Código IMEI o SKU" value={code} readOnly={busy}
                onChange={e=>{setCode(e.target.value);retry.current=null;}} maxLength={128} autoComplete="off"
                placeholder="Escanea el IMEI o SKU y presiona Enter" className="min-w-0 flex-1 rounded-lg border border-indigo-300 px-3 py-3 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200" />
              <button className={primary} disabled={busy || !code.trim()} type="submit">{busy ? "Guardando…" : "Contar +1"}</button>
            </div>
          </form>
          {duplicate && <div role="alert" className="mt-3 flex items-start justify-between gap-3 rounded-lg border-2 border-red-300 bg-red-50 px-4 py-3 text-red-800">
            <div><p className="font-semibold text-sm">Código ya escaneado — duplicado</p><p className="mt-1 break-all font-mono text-xs">{duplicate}</p><p className="mt-1 text-xs">No se agregó ninguna unidad. Continúa con el siguiente equipo.</p></div>
            <button type="button" aria-label="Cerrar alerta de duplicado" className="px-2 text-lg leading-none" onClick={()=>{setDuplicate(null);input.current?.focus();}}>×</button>
          </div>}
          {last && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 text-sm">
            <div><p className="font-medium text-slate-800">{last.name}</p><p className="text-xs text-slate-500">{last.code} · {date(last.at)}</p></div>
            <button className={secondary} disabled={busy} onClick={()=>void run(()=>undoPhysicalCount(session.id),"Último escaneo anulado.")}>Deshacer último</button>
          </div>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button className={secondary} disabled={busy} onClick={()=>setConfirmClose(true)}>Finalizar conteo</button>
            {confirmClose && <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
              ¿Revisaste las tres ubicaciones? El cierre será definitivo.
              <button className={primary} disabled={busy} onClick={()=>{setConfirmClose(false);void run(()=>closePhysicalCount(session.id),"Conteo cerrado sin modificar el inventario.");}}>Confirmar cierre</button>
              <button className={secondary} onClick={()=>setConfirmClose(false)}>Cancelar</button>
            </div>}
          </div>
        </section>}
        <section className={panel}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Últimos 5 IMEI escaneados</h2>
            <span className="text-xs text-slate-500">{recentImeis.length} / 5</span>
          </div>
          <div className="mt-3 divide-y divide-slate-100" aria-live="polite">
            {recentImeis.map((s,i)=><div key={s.code} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <div className="min-w-0"><p className="font-medium text-slate-900">{s.name}</p>
                <p className="break-all font-mono text-xs text-slate-600">{s.code}</p></div>
              <div className="text-right text-xs text-slate-500">
                <p>{i===0 ? "Más reciente" : ""}{session.status==="closed" ? " · "+LOCATION_LABELS[s.location] : ""}</p>
                <p>{date(s.at)}{!s.known ? " · No identificado" : ""}</p>
              </div>
            </div>)}
            {!recentImeis.length && <p className="py-3 text-sm text-slate-500">Todavía no hay IMEI escaneados.</p>}
          </div>
        </section>
        <section className={panel}>
          <h2 className="text-sm font-semibold text-slate-900">{session.status === "open" ? "Conciliación en tiempo real" : "Reporte final por almacén"}</h2>
          {session.status === "closed" && <p className="mt-2 text-xs text-slate-500">La ubicación corresponde al sistema, no verifica la ubicación física. Los indicadores superiores concilian por código; el desglose por almacén puede mostrar diferencias sin resolver si hay códigos sin ubicación única.</p>}
          <div className="my-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input aria-label="Buscar producto" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar SKU, IMEI o producto" className="rounded-lg border border-slate-200 p-2 text-sm" />
            {session.status === "closed" && <select aria-label="Filtrar ubicación" value={area} onChange={e=>setArea(e.target.value as CountLocation|"all")} className="rounded-lg border border-slate-200 p-2 text-sm">
              <option value="all">Todas las ubicaciones</option>{COUNT_LOCATIONS.map(l=><option key={l} value={l}>{LOCATION_LABELS[l]}</option>)}
            </select>}
            <select aria-label="Filtrar resultado" value={filter} onChange={e=>setFilter(e.target.value as Filter)} className="rounded-lg border border-slate-200 p-2 text-sm">
              <option value="all">Todos los resultados</option><option value="missing">Faltantes</option><option value="surplus">Sobrantes</option><option value="matched">Conciliados</option><option value="unknown">No identificados</option>
            </select>
          </div>
          <p className="mb-2 text-xs text-slate-500">Pendientes primero, conciliados al final. Verde: conciliado · Azul: parcial · Ámbar: sobrante · Borde índigo: último escaneo.</p>
          <div ref={tableScroll} className="max-h-[520px] overflow-auto">
            <table className="w-full whitespace-nowrap text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-600"><tr>{["Producto / código",...(session.status === "closed" ? ["Ubicación"] : []),"Sistema","Físico","Diferencia"].map(h=><th className="p-2 font-semibold" key={h}>{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">{rows.map((r,i)=>{
                const diff=r.counted-r.expected;
                const highlighted=session.status==="open" && r.code===last?.code && r.kind===last?.kind;
                const color=r.counted===0 ? "" : diff>0 ? "bg-amber-50" : diff===0 ? "bg-emerald-50" : "bg-sky-50";
                return <Fragment key={JSON.stringify([r.location,r.kind,r.code])}>{session.status==="closed" && (i===0 || rows[i-1].location!==r.location) && <tr className="bg-slate-100"><th colSpan={5} className="p-2 text-left font-semibold text-slate-800">{LOCATION_LABELS[r.location]}</th></tr>}<tr className={color+(highlighted?" ring-2 ring-inset ring-indigo-500":"")}>
                  <td className="p-2"><p className="font-medium text-slate-900">{r.name}</p><p className="font-mono text-slate-500">{r.kind.toUpperCase()} · {r.code}{!r.known ? " · No identificado" : ""}</p></td>
                  {session.status === "closed" && <td className="p-2 text-slate-600">{LOCATION_LABELS[r.location]}</td>}
                  <td className="p-2 tabular-nums">{r.expected}</td><td className="p-2 tabular-nums">{r.counted}</td>
                  <td className={"p-2 font-semibold tabular-nums "+(diff<0?"text-red-700":diff>0?"text-amber-700":"text-emerald-700")}>{diff>0?"+":""}{diff}</td>
                </tr></Fragment>;
              })}</tbody>
            </table>
            {!rows.length && <p className="p-5 text-center text-sm text-slate-500">Sin resultados para estos filtros.</p>}
          </div>
        </section>
      </>}
      </div>
      <aside className={panel+" h-fit"}>
        <div className="flex items-center justify-between gap-2"><h2 className="text-sm font-semibold text-slate-900">Historial</h2>
          <button className="text-xs text-indigo-700 disabled:opacity-50" disabled={busy} onClick={()=>void refreshHistory()}>Actualizar</button></div>
        <div className="mt-3 space-y-2">{history.map(h=><button key={h.id} disabled={busy}
          className={"w-full rounded-lg border p-3 text-left text-xs "+(session?.id===h.id?"border-indigo-400 bg-indigo-50":"border-slate-200 hover:bg-slate-50")}
          onClick={()=>{setConfirmClose(false);setCode("");retry.current=null;void run(()=>getPhysicalCount(h.id),"Conteo cargado.");}}>
          <p className="font-semibold text-slate-900">{date(h.created_at)}</p>
          <p className={h.status==="open"?"text-indigo-700":"text-slate-500"}>{h.status==="open"?"Abierto":"Cerrado"} · {h.id.slice(0,8)}</p>
        </button>)}
        {!history.length && <p className="text-sm text-slate-500">Sin conteos anteriores.</p>}</div>
      </aside>
    </div>
  </div>;
}
