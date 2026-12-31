"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { COUNT_LOCATIONS, LOCATION_LABELS, validateCountFinalization, reconcileCount, summarizeCountLocations, reconcileProducts, orderProductsByRecentScan, physicalProductKey, previewPhysicalScan, matchesProductCountFilter, skuQuantityTarget, validCountQuantity, MAX_COUNT_QUANTITY, findDuplicateSerial, optimisticPhysicalScans, mergePhysicalScans,
  type ProductCountFilter, type ScanKind, type CountHeader, type CountSession, type CountLocation, type ScanMode, type PendingPhysicalScan, type CountScan,
} from "@/features/inventario/domain/physical-count";
import { startPhysicalCount, getPhysicalCount, syncPhysicalScans, undoPhysicalCount,
  closePhysicalCount, finalizePhysicalCount, listPhysicalCounts } from "@/features/inventario/server/physical-count";

import { loadPending, storePending, removePending } from "./physical-count-queue";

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
  const [filter,setFilter] = useState<Filter>("all");
  const [productSearch,setProductSearch] = useState("");
  const [productStatus,setProductStatus] = useState<ProductCountFilter>("all");
  const [productKind,setProductKind] = useState<ScanKind|"all">("all");
  const [productFlash,setProductFlash] = useState<Record<string,number>>({});
  const flashTimers=useRef(new Map<string,ReturnType<typeof setTimeout>>());
  const localPreviewIds=useRef(new Set<string>());
  const flashSequence=useRef(0);
  const flashProduct=useCallback((key:string)=>{
    const previous=flashTimers.current.get(key);
    if(previous) clearTimeout(previous);
    const token=++flashSequence.current;
    setProductFlash(current=>({...current,[key]:token}));
    flashTimers.current.set(key,setTimeout(()=>{
      flashTimers.current.delete(key);
      setProductFlash(current=>{if(current[key]!==token)return current;const next={...current};delete next[key];return next;});
    },1800));
  },[]);
  useEffect(()=>{
    const timers=flashTimers.current;
    return ()=>{for(const timer of timers.values()) clearTimeout(timer);timers.clear();};
  },[]);
  const [area,setArea] = useState<CountLocation|"all">("all");
  const [detailLocation,setDetailLocation] = useState<CountLocation|null>(null);
  const [detailSearch,setDetailSearch] = useState("");
  const [detailKind,setDetailKind] = useState<ScanKind|"all">("all");
  const [detailStatus,setDetailStatus] = useState<"missing"|"surplus"|"all">("missing");
  const [search,setSearch] = useState("");
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState<{text:string;error:boolean}|null>(
    initialError ? {text:initialError,error:true} : null);
  const [duplicate,setDuplicate] = useState<string|null>(null);
  const [confirmClose,setConfirmClose] = useState(false);
  const [responsible,setResponsible] = useState("");
  const [supervisor,setSupervisor] = useState("");
  const [observations,setObservations] = useState("");
  const [pdfBusy,setPdfBusy] = useState(false);
  const finalFields=validateCountFinalization({responsible_name:responsible,supervisor_name:supervisor,observations});
  const [quantityTarget,setQuantityTarget] = useState<{code:string;name:string;expected:number}|null>(null);
  const [quantity,setQuantity] = useState("1");
  const [quantityNotice,setQuantityNotice] = useState<string|null>(null);
  const quantityDialog=useRef<HTMLDialogElement>(null);
  const quantityInput=useRef<HTMLInputElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const tableScroll = useRef<HTMLDivElement>(null);
  const lock = useRef(false);
  const queueRef = useRef<PendingPhysicalScan[]>([]);
  const syncLock = useRef(false);
  const [queue,setQueue] = useState<PendingPhysicalScan[]>([]);
  const [syncing,setSyncing] = useState(false);
  const [syncError,setSyncError] = useState<string|null>(null);
  const [storageError,setStorageError] = useState<string|null>(null);
  const sessionId=session?.id;
  const sessionStatus=session?.status;
  const updateQueue=useCallback((items:PendingPhysicalScan[])=>{
    queueRef.current=items; setQueue(items);
  },[]);
  const previewScans=useMemo(()=>session ? optimisticPhysicalScans(session,queue) : [],[session,queue]);
  const savedCount=session?.scans.filter(s=>!s.voidedAt).length??0;
  const pendingCount=queue.filter(s=>!s.error).length;
  const rejected=queue.filter(s=>s.error);
  const blocked=busy || syncing || queue.length>0 || Boolean(storageError) || Boolean(quantityTarget);
  const sync=useCallback(async()=>{
    if(!sessionId || sessionStatus!=="open" || syncLock.current || lock.current) return;
    const batch=queueRef.current.filter(s=>!s.error).slice(0,50);
    if(!batch.length) return;
    syncLock.current=true; setSyncing(true);
    try {
      const result=await syncPhysicalScans(sessionId,batch);
      if(!result.data){setSyncError(result.error??"No se pudo sincronizar. Reintentando.");return;}
      const accepted:CountScan[]=[];
      for(const ack of result.data){
        if(ack.scan){
          accepted.push(ack.scan);
          if(!localPreviewIds.current.has(ack.id) && !ack.scan.voidedAt) flashProduct(physicalProductKey(ack.scan));
        }
        localPreviewIds.current.delete(ack.id);
      }
      setSession(prev=>prev?.id===sessionId ? {...prev,scans:mergePhysicalScans(prev.scans,accepted)} : prev);
      // Retirar solo los IDs confirmados; escaneos agregados durante la petición permanecen en cola.
      const remaining=[...queueRef.current];
      for(const ack of result.data){
        const index=remaining.findIndex(s=>s.id===ack.id);
        if(index===-1) continue;
        if(ack.error){
          const item={...remaining[index],error:ack.error};
          storePending(sessionId,item); remaining[index]=item;
          if(ack.error.startsWith("Código ya escaneado")) setDuplicate(item.code);
        } else {
          removePending(sessionId,ack.id); remaining.splice(index,1);
        }
      }
      updateQueue(remaining); setSyncError(null); setStorageError(null);
    } catch {
      setSyncError("No se pudo completar la sincronización. Los escaneos pendientes se conservan y se reintentarán.");
    } finally {syncLock.current=false;setSyncing(false);}
  },[sessionId,sessionStatus,updateQueue,flashProduct]);
  useEffect(()=>{
    if(!sessionId || sessionStatus!=="open") return;
    const timer=window.setInterval(()=>void sync(),750);
    window.addEventListener("online",sync);
    return ()=>{window.clearInterval(timer);window.removeEventListener("online",sync);};
  },[sessionId,sessionStatus,sync]);
  useEffect(()=>{
    if(!queue.length) return;
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue="";};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[queue.length]);
  function resolveRejected(item:PendingPhysicalScan,retry:boolean){
    if(!sessionId || syncLock.current || lock.current) return;
    try{
      if(retry){
        const next={...item,mode,error:undefined};
        storePending(sessionId,next);
        updateQueue(queueRef.current.map(s=>s.id===item.id?next:s));

      }else{
        removePending(sessionId,item.id);
        updateQueue(queueRef.current.filter(s=>s.id!==item.id));
      }
      setStorageError(null); input.current?.focus();
    }catch{setStorageError("No se pudo actualizar la cola local. Revisa el almacenamiento del navegador.");}
  }
  const locationReport = useMemo(() => reconcileCount(session?.baseline ?? [],previewScans),[session,previewScans]);
  const locationRows = useMemo(()=>summarizeCountLocations(locationReport.lines),[locationReport]);
  const detailTotals=locationRows.find(r=>r.location===detailLocation);
  const detailRows=useMemo(()=>locationReport.lines.filter(r=>{
    if(r.location!==detailLocation) return false;
    if(detailStatus==="missing" && r.counted>=r.expected) return false;
    if(detailStatus==="surplus" && r.counted<=r.expected) return false;
    if(detailKind!=="all" && r.kind!==detailKind) return false;
    const query=detailSearch.trim().toUpperCase();
    return [r.name,r.sku??"",r.code].some(value=>value.toUpperCase().includes(query));
  }).sort((a,b)=>a.name.localeCompare(b.name,"es") || a.code.localeCompare(b.code)),[locationReport,detailLocation,detailStatus,detailKind,detailSearch]);
  function openLocationDetail(location:CountLocation){
    if(detailLocation===location){closeLocationDetail();return;}
    setDetailSearch("");setDetailKind("all");setDetailStatus(location==="sin_ubicacion"?"surplus":"missing");setDetailLocation(location);
    if(sessionStatus==="open") input.current?.focus({preventScroll:true});
  }
  function closeLocationDetail(){
    setDetailLocation(null);
    if(sessionStatus==="open") input.current?.focus({preventScroll:true});
  }
  const globalReport = useMemo(() => reconcileCount(session?.baseline ?? [],previewScans,true),[session,previewScans]);
  const report = sessionStatus==="open" ? globalReport : locationReport;
  const globalTotals = globalReport.totals;
  const allProductRows = useMemo(()=>{
    const products=reconcileProducts(globalReport.lines);
    return sessionStatus==="open" ? orderProductsByRecentScan(products,previewScans) : products;
  },[globalReport,previewScans,sessionStatus]);
  const productRows = useMemo(()=>allProductRows.filter(row=>
    matchesProductCountFilter(row,productStatus,productKind) &&
    [row.name,row.sku??""].some(value=>value.toUpperCase().includes(productSearch.trim().toUpperCase()))
  ),[allProductRows,productSearch,productStatus,productKind]);
  const last = previewScans.filter(s => !s.voidedAt).at(-1);
  const recentImeis = previewScans.filter(s => !s.voidedAt && s.kind === "imei").slice(-5).reverse();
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
    // Reabrir la sesión recupera cualquier solicitud persistida antes de una recarga.
    const stored=loadPending(data.id);
    const ids=new Set(data.scans.map(s=>s.id));
    for(const item of stored) if(ids.has(item.id)) removePending(data.id,item.id);
    updateQueue(stored.filter(s=>!ids.has(s.id)));
    if(sessionId!==data.id || data.status!=="open"){
      for(const timer of flashTimers.current.values()) clearTimeout(timer);
      flashTimers.current.clear();localPreviewIds.current.clear();setProductFlash({});
    }
    if(sessionId!==data.id || data.finalization){setResponsible("");setSupervisor("");setObservations("");}
    setSession(data); setDuplicate(null); setStorageError(null); setSyncError(null);
    const header:CountHeader = {id:data.id,status:data.status,created_at:data.created_at,closed_at:data.closed_at,finalization:data.finalization};
    setHistory(prev => [header,...prev.filter(h => h.id !== data.id)]
      .sort((a,b)=>b.created_at.localeCompare(a.created_at)));
  }
  async function run(action:()=>Promise<{data:CountSession|null;error:string|null}>,success:string) {
    if (lock.current || syncLock.current || queueRef.current.length) return;
    // También comprueba solicitudes persistidas en otra pestaña del mismo navegador.
    if(sessionId && sessionStatus==="open"){
      try {
        const stored=loadPending(sessionId);
        if(stored.length){updateQueue(stored);setNotice({text:"Sincroniza los escaneos pendientes antes de continuar.",error:true});return;}
      }catch{setStorageError("No se puede verificar la cola local.");return;}
    }
    lock.current=true;setBusy(true);
    try {
      const result=await action();
      if(!result.data){setNotice({text:result.error??"No se pudo completar la operación.",error:true});return;}
      accept(result.data);
      setNotice({text:success,error:false});
    }catch{setNotice({text:"No se pudo cargar el conteo o su cola local. Reintenta.",error:true});}
    finally{lock.current=false;setBusy(false);input.current?.focus();}
  }
  useEffect(()=>{
    if(!quantityTarget) return;
    const dialog=quantityDialog.current;
    if(dialog && !dialog.open) dialog.showModal();
    quantityInput.current?.focus(); quantityInput.current?.select();
  },[quantityTarget]);
  function closeQuantity(){
    quantityDialog.current?.close();setQuantityTarget(null);setQuantityNotice(null);
    input.current?.focus();
  }
  function enqueueUnits(code:string,scanMode:ScanMode,amount:number){
    if(!session || session.status!=="open" || lock.current) return 0;
    const added:PendingPhysicalScan[]=[];
    const at=new Date().toISOString();
    // En caso de fallo de almacenamiento, las unidades ya persistidas se cuentan
    // exactamente una vez; el modal conserva la cantidad restante.
    try{
      for(let i=0;i<amount;i++){
        const item:PendingPhysicalScan={id:crypto.randomUUID(),code,mode:scanMode,at};
        storePending(session.id,item);added.push(item);
      }
      setStorageError(null);
    }catch{
      setStorageError("Almacenamiento local insuficiente. Se guardaron "+added.length+" de "+amount+" unidades.");
    }
    if(added.length){
      updateQueue([...queueRef.current,...added]);
      const preview=previewPhysicalScan(session.baseline,added[0]);
      if(preview){
        for(const item of added) localPreviewIds.current.add(item.id);
        flashProduct(physicalProductKey(preview));
      }
      setDuplicate(null);setNotice(null);setFilter("all");setSearch("");setArea("all");
    }
    return added.length;
  }
  function confirmQuantity(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(!quantityTarget) return;
    const amount=validCountQuantity(quantity);
    if(amount===null){setQuantityNotice("Ingresa una cantidad entera entre 1 y "+MAX_COUNT_QUANTITY+".");return;}
    const added=enqueueUnits(quantityTarget.code,"sku",amount);
    if(added===amount){
      setNotice({text:amount+" unidades agregadas al conteo. Pendientes de sincronización.",error:false});
      closeQuantity();
    }else{
      setQuantity(String(amount-added));
      setQuantityNotice("Se agregaron "+added+" unidades. Faltan "+(amount-added)+" por guardar; reintenta solo las restantes.");
      quantityInput.current?.focus();quantityInput.current?.select();
    }
  }
  function scan(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const field=input.current;
    if(!session || session.status!=="open" || !field || !field.value.trim() || lock.current || quantityTarget) return;
    const normalized=field.value.trim().toUpperCase();
    const currentScans=optimisticPhysicalScans(session,queueRef.current);
    if(findDuplicateSerial(currentScans,normalized) ||
       queueRef.current.some(s=>!s.error && s.mode==="imei" && s.code===normalized)){
      setDuplicate(normalized);setNotice(null);field.value="";field.focus();return;
    }
    const target=skuQuantityTarget(session.baseline,currentScans,normalized,mode);
    if(target){
      field.value="";setDuplicate(null);setQuantity("1");setQuantityNotice(null);setQuantityTarget(target);return;
    }
    if(enqueueUnits(normalized,mode,1)===1) field.value="";
    field.focus();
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
      <button className={primary} disabled={blocked} onClick={()=>void run(
        open ? ()=>getPhysicalCount(open.id) : startPhysicalCount,
        open ? "Conteo retomado." : "Conteo iniciado.")}>
        {open ? "Retomar conteo" : "Nuevo conteo"}</button>
    </div>
    {notice && <div role={notice.error ? "alert" : "status"} className={"rounded-lg border px-4 py-3 text-sm "+
      (notice.error ? "border-amber-200 bg-amber-50 text-amber-900" : "border-emerald-200 bg-emerald-50 text-emerald-800")}>{notice.text}</div>}
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_410px] 2xl:grid-cols-[minmax(0,1fr)_440px]">
      <div className="min-w-0 space-y-4">
      {!session ? <section className={panel}>
        <h2 className="font-semibold text-slate-900">Inicia un conteo</h2>
        <p className="mt-2 text-sm text-slate-600">Se congela el inventario físico de referencia al abrir. Cuenta las tres ubicaciones y evita ventas o traslados durante la revisión. El conteo no ajusta el stock automáticamente.</p>
      </section> : <>
        <section className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><p className="text-sm font-semibold text-slate-900">{session.status === "open" ? "Conteo abierto" : session.finalization ? "Inventario finalizado" : "Pendiente de finalización"}</p>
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
        {session.status === "closed" && <section className={panel}>
          <h2 className="text-sm font-semibold text-slate-900">{session.finalization?"Constancia de inventario":"Finalización administrativa"}</h2>
          {session.finalization ? <div className="mt-3 space-y-3">
            <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">Inventario finalizado el {date(session.finalization.finalized_at)}.</div>
            <div className="grid gap-2 sm:grid-cols-2 text-sm"><div><p className="text-xs text-slate-500">Encargado del conteo</p><p className="font-medium">{session.finalization.responsible_name}</p></div>
              <div><p className="text-xs text-slate-500">Supervisor</p><p className="font-medium">{session.finalization.supervisor_name}</p></div></div>
            <div><p className="text-xs text-slate-500">Observaciones</p><p className="whitespace-pre-wrap break-words text-sm">{session.finalization.observations}</p></div>
            <button className={primary} disabled={pdfBusy} onClick={async()=>{
              setPdfBusy(true);
              try{const {downloadPhysicalCountPdf}=await import("@/features/inventario/domain/physical-count-pdf");await downloadPhysicalCountPdf(session);}
              catch{setNotice({text:"No se pudo generar la constancia PDF. Reintenta.",error:true});}
              finally{setPdfBusy(false);}
            }}>{pdfBusy?"Generando PDF…":"Descargar constancia PDF"}</button>
          </div> : <form className="mt-3 space-y-3" onSubmit={e=>{
            e.preventDefault();
            if(!finalFields || blocked)return;
            void run(()=>finalizePhysicalCount(session.id,finalFields),"Inventario finalizado. Constancia PDF disponible.");
          }}>
            <p className="rounded-lg bg-amber-50 p-3 text-xs text-amber-900">El conteo físico está cerrado. Completa los tres campos para finalizar el inventario, incluso si no existen diferencias.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-xs font-medium text-slate-700">Nombre del encargado del conteo<input required maxLength={160} value={responsible} onChange={e=>setResponsible(e.target.value)} className="block w-full rounded-lg border border-slate-200 p-2 text-sm" placeholder="Nombres y apellidos" /></label>
              <label className="space-y-1 text-xs font-medium text-slate-700">Nombre del supervisor<input required maxLength={160} value={supervisor} onChange={e=>setSupervisor(e.target.value)} className="block w-full rounded-lg border border-slate-200 p-2 text-sm" placeholder="Nombres y apellidos" /></label>
            </div>
            <label className="block space-y-1 text-xs font-medium text-slate-700">Observaciones obligatorias<textarea required maxLength={8000} rows={4} value={observations} onChange={e=>setObservations(e.target.value)} className="block w-full rounded-lg border border-slate-200 p-2 text-sm" placeholder="Explica las diferencias o confirma que no hubo incidencias." /></label>
            <button className={primary} type="submit" disabled={blocked || !finalFields}>Finalizar inventario y habilitar PDF</button>
            <p className="text-xs text-slate-500">La finalización es definitiva y no ajusta el stock.</p>
          </form>}
        </section>}
        {session.status === "open" && <section className={panel}>
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Escaneo rápido</h2>
          <div className="mb-3 grid grid-cols-3 gap-2 text-sm">
            <div className="rounded-lg bg-slate-50 p-2"><p className="text-xs text-slate-500">Guardados</p><p className="font-semibold text-emerald-700">{savedCount}</p></div>
            <div className="rounded-lg bg-amber-50 p-2"><p className="text-xs text-slate-500">Por sincronizar</p><p className="font-semibold text-amber-800">{pendingCount}</p></div>
            <div className="rounded-lg bg-slate-50 p-2"><p className="text-xs text-slate-500">Por revisar</p><p className="font-semibold text-red-700">{rejected.length}</p></div>
          </div>
          <p role="status" className="mb-2 text-xs text-slate-600">{syncing?"Sincronizando lote…":pendingCount?"Guardado local. Pendiente de confirmar en servidor.":"Sin escaneos pendientes de enviar."} Los códigos fuera del corte se confirman en el servidor.</p>
          {(syncError || storageError) && <div role="alert" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{storageError??syncError} <button type="button" disabled={syncing} className="underline" onClick={()=>void sync()}>Reintentar sincronización</button></div>}
          {rejected.length>0 && <div className="mb-3 space-y-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
            <p className="font-semibold">Escaneos rechazados: no están contabilizados</p>
            {rejected.map(item=><div key={item.id} className="flex flex-wrap items-center gap-2 border-t border-red-200 pt-2">
              <span className="font-mono">{item.code}</span><span>{item.error}</span>
              <button type="button" className="underline" disabled={syncing} onClick={()=>resolveRejected(item,true)}>Reintentar con tipo seleccionado</button>
              <button type="button" className="underline" disabled={syncing} onClick={()=>resolveRejected(item,false)}>Descartar</button>
            </div>)}
          </div>}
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
              <input ref={input} aria-label="Código IMEI o SKU" defaultValue="" readOnly={busy}
                onKeyDown={e=>{if((e.key==="Enter" || e.key==="Tab") && e.currentTarget.value.trim()){e.preventDefault(); e.currentTarget.form?.requestSubmit();}}} maxLength={128} autoComplete="off"
                placeholder="Escanea IMEI o SKU · Enter o Tab" className="min-w-0 flex-1 rounded-lg border border-indigo-300 px-3 py-3 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-indigo-200" />
              <button className={primary} disabled={busy} type="submit">Contar</button>
            </div>
          </form>
          {quantityTarget && <dialog ref={quantityDialog} aria-labelledby="physical-quantity-title"
            onCancel={e=>{e.preventDefault();closeQuantity();}}
            className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl backdrop:bg-slate-900/40">
            <form onSubmit={confirmQuantity} className="space-y-4">
              <div><h2 id="physical-quantity-title" className="text-base font-semibold">Cantidad física</h2>
                <p className="mt-1 text-sm font-medium">{quantityTarget.name}</p>
                <p className="break-all font-mono text-xs text-slate-500">{quantityTarget.code}</p></div>
              <div className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-sm">
                <div><p className="text-xs text-slate-500">Sistema</p><p className="font-semibold">{quantityTarget.expected}</p></div>
                <div><p className="text-xs text-slate-500">Ya contadas</p><p className="font-semibold">{globalReport.lines.filter(r=>r.kind==="sku" && r.code===quantityTarget.code).reduce((sum,r)=>sum+r.counted,0)}</p></div>
              </div>
              <label className="block text-sm font-medium">Unidades que deseas agregar
                <div className="mt-2 flex items-center gap-2">
                  <button type="button" className={secondary+" min-w-10"} aria-label="Restar una unidad" onClick={()=>setQuantity(q=>String(Math.max(1,(validCountQuantity(q)??1)-1)))}>−</button>
                  <input ref={quantityInput} type="number" inputMode="numeric" min={1} max={MAX_COUNT_QUANTITY} step={1} value={quantity}
                    onChange={e=>setQuantity(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-indigo-300 p-2 text-center text-xl font-semibold tabular-nums" required />
                  <button type="button" className={secondary+" min-w-10"} aria-label="Sumar una unidad" onClick={()=>setQuantity(q=>String(Math.min(MAX_COUNT_QUANTITY,(validCountQuantity(q)??0)+1)))}>+</button>
                </div>
              </label>
              <p className="text-xs text-slate-500">Se sumará esta cantidad al conteo existente. No reemplaza las unidades ya contadas.</p>
              {quantityNotice && <p role="alert" className="text-xs text-red-700">{quantityNotice}</p>}
              <div className="flex justify-end gap-2">
                <button type="button" className={secondary} onClick={closeQuantity}>Cancelar</button>
                <button type="submit" className={primary} disabled={validCountQuantity(quantity)===null}>Agregar {validCountQuantity(quantity)??""} unidades</button>
              </div>
            </form>
          </dialog>}
          {duplicate && <div role="alert" className="mt-3 flex items-start justify-between gap-3 rounded-lg border-2 border-red-300 bg-red-50 px-4 py-3 text-red-800">
            <div><p className="font-semibold text-sm">Código ya escaneado — duplicado</p><p className="mt-1 break-all font-mono text-xs">{duplicate}</p><p className="mt-1 text-xs">No se agregó ninguna unidad. Continúa con el siguiente equipo.</p></div>
            <button type="button" aria-label="Cerrar alerta de duplicado" className="px-2 text-lg leading-none" onClick={()=>{setDuplicate(null);input.current?.focus();}}>×</button>
          </div>}
          {last && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 text-sm">
            <div><p className="font-medium text-slate-800">{last.name}</p><p className="text-xs text-slate-500">{last.code} · {date(last.at)}{queue.some(s=>s.id===last.id) ? " · Por sincronizar" : ""}</p></div>
            <button className={secondary} disabled={blocked} onClick={()=>void run(()=>undoPhysicalCount(session.id),"Último escaneo anulado.")}>Deshacer último</button>
          </div>}
          {queue.length>0 && <p className="mt-2 text-xs text-amber-800">Sincroniza o resuelve los pendientes para cerrar o deshacer el conteo.</p>}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button className={secondary} disabled={blocked} onClick={()=>setConfirmClose(true)}>Cerrar conteo físico</button>
            {confirmClose && <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
              ¿Revisaste las tres ubicaciones? Se congelarán los escaneos; podrás finalizar con observaciones después.
              <button className={primary} disabled={blocked} onClick={()=>{setConfirmClose(false);void run(()=>closePhysicalCount(session.id),"Conteo cerrado. Pendiente de finalización administrativa.");}}>Confirmar cierre</button>
              <button className={secondary} onClick={()=>setConfirmClose(false)}>Cancelar</button>
            </div>}
          </div>
        </section>}
        <section className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><h2 className="text-sm font-semibold text-slate-900">Conciliación por producto</h2>
              <p className="mt-1 text-xs text-slate-500">Una fila por SKU y variante · todas las ubicaciones · avance por unidades.</p></div>
            <span className="text-xs font-medium text-slate-600">{productRows.length} de {allProductRows.length} productos</span>
          </div>
          <div className="my-3 space-y-2">
            <input aria-label="Buscar producto agrupado" value={productSearch} onChange={e=>setProductSearch(e.target.value)}
              placeholder="Buscar modelo, color, capacidad o SKU" className="w-full rounded-lg border border-slate-200 p-2 text-sm" />
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <select aria-label="Estado de conciliación por producto" value={productStatus} onChange={e=>setProductStatus(e.target.value as ProductCountFilter)} className="min-w-0 rounded-lg border border-slate-200 p-2 text-sm">
                <option value="all">Todos los estados</option>
                <option value="pending">Sin contar</option>
                <option value="partial">Parcialmente contados</option>
                <option value="missing">Con faltantes</option>
                <option value="matched">Conciliados</option>
                <option value="surplus">Con sobrantes</option>
                <option value="unknown">No identificados</option>
              </select>
              <select aria-label="Tipo de producto" value={productKind} onChange={e=>setProductKind(e.target.value as ScanKind|"all")} className="min-w-0 rounded-lg border border-slate-200 p-2 text-sm">
                <option value="all">Todos los tipos</option>
                <option value="imei">Seriados (IMEI)</option>
                <option value="sku">No seriados (SKU)</option>
              </select>
              <button type="button" className={secondary} onClick={()=>{setProductSearch("");setProductStatus("all");setProductKind("all");}}>Limpiar</button>
            </div>
          </div>
          <div className="max-h-[420px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-600"><tr>
                {["Producto / SKU","Sistema","Contadas","Faltan","Sobran","Avance"].map(h=><th key={h} className="whitespace-nowrap p-2 font-semibold">{h}</th>)}
              </tr></thead>
              <tbody className="divide-y divide-slate-100">{productRows.map(r=>{
                const percent=r.expected ? Math.round(r.matched/r.expected*100) : 0;
                const complete=r.expected>0 && r.missing===0 && r.surplus===0;
                const color=r.surplus>0?"bg-amber-50":complete?"bg-emerald-50":r.counted>0?"bg-sky-50":"";
                const bar=r.surplus>0?"bg-amber-500":complete?"bg-emerald-500":"bg-sky-500";
                const flashing=session.status==="open" && Boolean(productFlash[r.key]);
                return <tr key={r.key} className={"transition-colors duration-500 "+(flashing?"bg-indigo-100 ring-2 ring-inset ring-indigo-400":color)}>
                  <td className="min-w-[180px] p-2"><p className="font-medium text-slate-900">{r.name}{flashing && <span className="ml-2 inline-block rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">Escaneado</span>}</p>
                    <p className="break-all font-mono text-slate-500">{r.sku??"Sin SKU"}{!r.known?" · No identificado":""}</p></td>
                  <td className="p-2 tabular-nums">{r.expected}</td>
                  <td className="p-2 font-semibold tabular-nums">{r.counted}</td>
                  <td className={"p-2 tabular-nums "+(r.missing?"text-red-700":"text-slate-400")}>{r.missing}</td>
                  <td className={"p-2 tabular-nums "+(r.surplus?"text-amber-700":"text-slate-400")}>{r.surplus}</td>
                  <td className="min-w-[100px] p-2"><p className="font-semibold tabular-nums">{r.expected?percent+"%":"Sobrante"}</p>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className={"h-full "+bar} style={{width:percent+"%"}} /></div></td>
                </tr>;
              })}</tbody>
            </table>
            {!productRows.length && <p className="p-4 text-center text-sm text-slate-500">Sin productos para mostrar.</p>}
          </div>
          <p className="mt-2 text-xs text-slate-500">Verde: conciliado · Azul: parcial · Ámbar: sobrantes. Últimas lecturas primero dentro de cada estado; los conciliados permanecen al final. Destello índigo temporal al escanear. El avance exige los IMEI correctos.</p>
        </section>
        <section className={panel}>
          <h2 className="text-sm font-semibold text-slate-900">{session.status === "open" ? "Conciliación unitaria por IMEI / SKU" : "Reporte final por almacén"}</h2>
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
      <aside className="min-w-0 space-y-4 self-start">
      <section className={panel}>
        <div className="flex items-center justify-between gap-2"><h2 className="text-sm font-semibold text-slate-900">Historial</h2>
          <button className="text-xs text-indigo-700 disabled:opacity-50" disabled={blocked} onClick={()=>void refreshHistory()}>Actualizar</button></div>
        <div className="mt-3 space-y-2">{history.map(h=><button key={h.id} disabled={blocked}
          className={"w-full rounded-lg border p-3 text-left text-xs "+(session?.id===h.id?"border-indigo-400 bg-indigo-50":"border-slate-200 hover:bg-slate-50")}
          onClick={()=>{setConfirmClose(false);if(input.current) input.current.value="";void run(()=>getPhysicalCount(h.id),"Conteo cargado.");}}>
          <p className="font-semibold text-slate-900">{date(h.created_at)}</p>
          <p className={h.status==="open"?"text-indigo-700":h.finalization?"text-emerald-700":"text-amber-700"}>{h.status==="open"?"Abierto":h.finalization?"Finalizado":"Pendiente de finalización"} · {h.id.slice(0,8)}</p>
        </button>)}
        {!history.length && <p className="text-sm text-slate-500">Sin conteos anteriores.</p>}</div>
      </section>
        {session && <section className={panel}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Últimos 5 IMEI escaneados</h2>
            <span className="text-xs text-slate-500">{recentImeis.length} / 5</span>
          </div>
          <div className="mt-3 divide-y divide-slate-100" aria-live="polite">
            {recentImeis.map((s,i)=><div key={s.code} className="space-y-1 py-2 text-sm">
              <div className="min-w-0"><p className="font-medium text-slate-900">{s.name}</p>
                <p className="break-all font-mono text-xs text-slate-600">{s.code}</p></div>
              <div className="text-xs text-slate-500">
                <p>{i===0 ? "Más reciente" : ""}{session.status==="closed" ? " · "+LOCATION_LABELS[s.location] : ""}</p>
                <p>{date(s.at)}{queue.some(item=>item.id===s.id) ? " · Por sincronizar" : ""}{!s.known ? " · No identificado" : ""}</p>
              </div>
            </div>)}
            {!recentImeis.length && <p className="py-3 text-sm text-slate-500">Todavía no hay IMEI escaneados.</p>}
          </div>
        </section>}
        {session && <section className={panel}>
          <h2 className="text-sm font-semibold text-slate-900">Cantidad por almacén</h2>
          <p className="mt-1 text-xs text-slate-500">Avance según ubicación registrada en el sistema.</p>
          <div className="mt-3 space-y-3">
            {locationRows.map(r=>{
              const progress=r.expected?Math.round(r.matched/r.expected*100):0;
              const complete=r.expected>0 && r.missing===0 && r.surplus===0;
              const tone=r.surplus>0?"bg-amber-500":complete?"bg-emerald-500":"bg-indigo-500";
              return <button key={r.location} type="button" onClick={()=>openLocationDetail(r.location)}
                aria-label={"Ver detalle de "+LOCATION_LABELS[r.location]} aria-expanded={detailLocation===r.location} aria-controls={detailLocation===r.location?"location-detail-list":undefined} className={"block w-full rounded-lg border p-3 text-left transition hover:border-indigo-300 hover:bg-indigo-50/40 focus-visible:outline-2 focus-visible:outline-indigo-500 "+(detailLocation===r.location?"border-indigo-400 bg-indigo-50":"border-slate-100 bg-slate-50")}>
                <span className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-800">{LOCATION_LABELS[r.location]}</span>
                  <span className="text-xs font-semibold tabular-nums text-slate-600">{r.expected?progress+"%":"Sin referencia"}</span>
                </span>
                <span className="mt-2 grid grid-cols-2 gap-2">
                  <span><span className="block text-xs text-slate-500">Sistema</span><span className="block text-lg font-semibold tabular-nums text-slate-900">{r.expected}</span></span>
                  <span><span className="block text-xs text-slate-500">Contadas</span><span className="block text-lg font-semibold tabular-nums text-indigo-700">{r.counted}</span></span>
                </span>
                <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-slate-200"><span className={"block h-full "+tone} style={{width:progress+"%"}} /></span>
                <span className="mt-2 flex justify-between gap-2 text-xs">
                  <span className={r.missing?"text-red-700":"text-slate-500"}>Faltan: {r.missing}</span>
                  <span className={r.surplus?"text-amber-700":"text-slate-500"}>Sobran: {r.surplus}</span>
                </span>
                <span className="mt-2 block text-xs font-semibold text-indigo-700">{detailLocation===r.location?"Ocultar detalle":r.location==="sin_ubicacion"?"Ver incidencias":"Ver faltantes y detalle"}</span>
              </button>;
            })}
          </div>
          <p className="mt-3 text-xs text-slate-500">Incluye escaneos pendientes de sincronizar. La ubicación automática no acredita dónde se encontró físicamente la unidad.</p>
        </section>}
        {session && detailLocation && <section id="location-detail-list" aria-labelledby="location-detail-title" className={panel+" min-w-0"}>
          <div className="flex items-start justify-between gap-2">
            <div><h2 id="location-detail-title" className="text-sm font-semibold text-slate-900">{LOCATION_LABELS[detailLocation]} · Detalle</h2>
              <p className="mt-1 text-xs text-slate-500">Busca las unidades pendientes en físico. La lista se actualiza con cada escaneo.</p></div>
            <button type="button" className={secondary+" shrink-0"} aria-label="Ocultar detalle de almacén" onClick={closeLocationDetail}>Ocultar</button>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {([["Sistema",detailTotals?.expected??0,"text-slate-900"],["Contadas",detailTotals?.counted??0,"text-indigo-700"],["Faltantes",detailTotals?.missing??0,"text-red-700"],["Sobrantes",detailTotals?.surplus??0,"text-amber-700"]] as const).map(([label,value,color])=>
              <div key={label} className="rounded-lg bg-slate-50 p-2"><p className="text-xs text-slate-500">{label}</p><p className={"text-lg font-semibold tabular-nums "+color}>{value}</p></div>)}
          </div>
          <div className="mt-3 space-y-2">
            <input value={detailSearch} onChange={e=>setDetailSearch(e.target.value)} placeholder="Buscar producto, IMEI o SKU" aria-label="Buscar en almacén" className="w-full min-w-0 rounded-lg border border-slate-200 p-2 text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <select aria-label="Estado del detalle" value={detailStatus} onChange={e=>setDetailStatus(e.target.value as "missing"|"surplus"|"all")} className="min-w-0 rounded-lg border border-slate-200 p-2 text-sm">
                <option value="missing">Faltantes</option><option value="surplus">Sobrantes</option><option value="all">Todos</option>
              </select>
              <select aria-label="Tipo de código en almacén" value={detailKind} onChange={e=>setDetailKind(e.target.value as ScanKind|"all")} className="min-w-0 rounded-lg border border-slate-200 p-2 text-sm">
                <option value="all">Todos los tipos</option><option value="imei">IMEI / Serie</option><option value="sku">SKU</option>
              </select>
            </div>
            {sessionStatus==="open" && <button type="button" className={primary+" w-full"} onClick={()=>input.current?.focus({preventScroll:true})}>Volver a escanear</button>}
          </div>
          <div className="mt-3 max-h-[500px] overflow-auto divide-y divide-slate-100 rounded-lg border border-slate-100">
            {detailRows.map(r=><div key={JSON.stringify([r.kind,r.code])} className={"space-y-1 p-2 "+(r.counted>r.expected?"bg-amber-50":r.counted===r.expected?"bg-emerald-50":"")}>
              <div className="flex items-start justify-between gap-2"><p className="min-w-0 break-words text-xs font-semibold text-slate-900">{r.name}</p>
                {r.expected>r.counted && <span className="shrink-0 rounded bg-red-50 px-2 py-1 text-xs font-semibold text-red-700">Faltan {r.expected-r.counted}</span>}
                {r.counted>r.expected && <span className="shrink-0 rounded bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-800">Sobran {r.counted-r.expected}</span>}
              </div>
              <p className="break-all font-mono text-xs text-slate-600">{r.kind.toUpperCase()} · {r.code}</p>
              {r.kind==="imei" && r.sku && <p className="break-all text-xs text-slate-500">SKU: {r.sku}</p>}
              <p className="text-xs tabular-nums text-slate-500">Sistema: {r.expected} · Contadas: {r.counted}</p>
            </div>)}
            {!detailRows.length && <p className="p-4 text-center text-xs text-slate-500">{detailStatus==="missing" && detailTotals?.missing===0?"No hay unidades faltantes en este almacén.":"Sin resultados para estos filtros."}</p>}
          </div>
          <p className="mt-2 text-xs text-slate-600">{detailRows.length} códigos visibles · {detailRows.reduce((sum,r)=>sum+Math.max(r.expected-r.counted,0),0)} unidades faltantes</p>
        </section>}
      </aside>
    </div>
  </div>;
}
