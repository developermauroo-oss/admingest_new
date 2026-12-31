"use server";

import { createClient } from "@/lib/supabase/server";
import { validateCountFinalization, type CountFinalizationInput, type CountHeader, type CountSession, type ScanMode, type PendingPhysicalScan, type PhysicalScanAck } from "@/features/inventario/domain/physical-count";

const messages: Record<string,string> = {
  NO_SNAPSHOT: "No hay un inventario aplicado. Carga el inventario antes de iniciar.",
  COUNT_NOT_OPEN: "El conteo ya está cerrado o no tienes acceso.",
  DUPLICATE_IMEI: "Código ya escaneado — duplicado. No se agregó ninguna unidad.",
  SERIAL_REQUIRED: "Este producto requiere su IMEI o serie individual, no el SKU.",
  USE_IMEI: "El código corresponde a una serie. Usa modo IMEI o Automático.",
  USE_SKU: "El código corresponde a un SKU. Usa modo SKU o Automático.",
  CHOOSE_CODE_TYPE: "Código no reconocido. Selecciona IMEI o SKU para registrarlo como incidencia.",
  INTANGIBLE: "Samsung Care+ no forma parte del inventario físico.",
  NO_SCAN: "No hay escaneos para deshacer.",
  INVALID_SCAN: "Código o ubicación no válidos.",
  AUTH_REQUIRED: "Tu sesión expiró. Vuelve a iniciar sesión.",
};
function errorText(error: {message:string;code?:string}) {
  if (error.code === "23505") return "Ya tienes un conteo abierto. Retómalo desde el historial.";
  if (error.code === "42P01" || error.code === "PGRST205" || error.code === "PGRST202")
    return "El módulo requiere el SQL 050/051/052/053 en la base de datos de este entorno.";
  return messages[error.message] ?? "No se pudo guardar o consultar el conteo. Verifica la conexión.";
}
type Result<T> = {data:T;error:null} | {data:null;error:string};
export async function listPhysicalCounts(): Promise<Result<CountHeader[]>> {
  const db = await createClient();
  const {data,error} = await db.from("inventory_physical_counts")
    .select("id,created_at,closed_at,status,finalization:inventory_physical_count_finalizations(responsible_name,supervisor_name,observations,finalized_at,finalized_by)").order("created_at",{ascending:false}).limit(50);
  return error ? {data:null,error:errorText(error)} : {data:(data ?? []) as unknown as CountHeader[],error:null};
}
export async function getPhysicalCount(id:string): Promise<Result<CountSession>> {
  const db = await createClient();
  const {data,error} = await db.from("inventory_physical_counts")
    .select("id,created_at,closed_at,status,snapshot_id,baseline,scans,finalization:inventory_physical_count_finalizations(responsible_name,supervisor_name,observations,finalized_at,finalized_by)").eq("id",id).single();
  return error ? {data:null,error:errorText(error)} : {data:data as unknown as CountSession,error:null};
}
export async function startPhysicalCount(): Promise<Result<CountSession>> {
  const db = await createClient();
  const {data,error} = await db.rpc("start_inventory_physical_count");
  if (error) return {data:null,error:errorText(error)};
  return getPhysicalCount(String(data));
}
export async function scanPhysicalCount(id:string, code:string, mode:ScanMode, request:string): Promise<Result<CountSession>> {
  const db = await createClient();
  const {error} = await db.rpc("scan_inventory_physical_count_auto",{
    p_id:id,p_code:code,p_mode:mode,p_request:request,
  });
  if (error) return {data:null,error:errorText(error)};
  return getPhysicalCount(id);
}
export async function undoPhysicalCount(id:string): Promise<Result<CountSession>> {
  const db = await createClient();
  const {error} = await db.rpc("undo_inventory_physical_scan",{p_id:id});
  if (error) return {data:null,error:errorText(error)};
  return getPhysicalCount(id);
}
export async function closePhysicalCount(id:string): Promise<Result<CountSession>> {
  const db = await createClient();
  const {error} = await db.rpc("close_inventory_physical_count",{p_id:id});
  if (error) return {data:null,error:errorText(error)};
  return getPhysicalCount(id);
}

export async function syncPhysicalScans(id:string, items:PendingPhysicalScan[]): Promise<Result<PhysicalScanAck[]>> {
  if (!items.length || items.length>50) return {data:null,error:"Lote de escaneos inválido."};
  const db=await createClient();
  const {data,error}=await db.rpc("sync_inventory_physical_scans",{
    p_id:id,p_items:items.map(({id,code,mode})=>({id,code,mode})),
  });
  if(error) return {data:null,error:errorText(error)};
  if(!Array.isArray(data) || data.length!==items.length) return {data:null,error:"Respuesta incompleta. Se reintentará sin duplicar."};
  const results=data as PhysicalScanAck[];
  if(new Set(results.map(x=>x.id)).size!==items.length || items.some(x=>!results.some(r=>r.id===x.id && (r.scan?.id===x.id || typeof r.error==="string"))))
    return {data:null,error:"Respuesta inválida. Se reintentará sin duplicar."};
  return {data:results.map(r=>r.error ? {id:r.id,error:messages[r.error]??r.error} : r),error:null};
}

export async function finalizePhysicalCount(id:string,input:CountFinalizationInput):Promise<Result<CountSession>> {
  const fields=validateCountFinalization(input);
  if(!fields) return {data:null,error:"Completa encargado, supervisor y observaciones."};
  const db=await createClient();
  const current=await getPhysicalCount(id);
  if(!current.data) return current;
  if(current.data.status!=="closed") return {data:null,error:"Cierra primero el conteo físico."};
  if(current.data.finalization) return current;
  const {error}=await db.from("inventory_physical_count_finalizations").insert({count_id:id,...fields});
  if(error && error.code!=="23505") return {data:null,error:errorText(error)};
  return getPhysicalCount(id);
}
