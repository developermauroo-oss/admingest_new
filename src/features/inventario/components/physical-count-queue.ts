"use client";
import type { PendingPhysicalScan } from "@/features/inventario/domain/physical-count";

// Cada solicitud se persiste antes de actualizar la interfaz. Las claves por
// solicitud evitan sobrescribir otros escaneos y permiten reintentos idempotentes.
const prefix=(sessionId:string)=>"adminges:physical-count:v1:"+sessionId+":";
const key=(sessionId:string,id:string)=>prefix(sessionId)+id;
export function storePending(sessionId:string,item:PendingPhysicalScan) {
  localStorage.setItem(key(sessionId,item.id),JSON.stringify(item));
}
export function removePending(sessionId:string,id:string) {
  localStorage.removeItem(key(sessionId,id));
}
export function loadPending(sessionId:string):PendingPhysicalScan[] {
  const p=prefix(sessionId);
  const result:PendingPhysicalScan[]=[];
  for(let i=0;i<localStorage.length;i++){
    const k=localStorage.key(i);
    if(!k?.startsWith(p)) continue;
    const raw=localStorage.getItem(k);
    if(!raw) continue;
    const item=JSON.parse(raw) as PendingPhysicalScan;
    if(!item.id || k!==key(sessionId,item.id) || typeof item.code!=="string" ||
       !["auto","imei","sku"].includes(item.mode) || typeof item.at!=="string")
      throw new Error("Cola local inválida");
    result.push(item);
  }
  return result.sort((a,b)=>a.at.localeCompare(b.at));
}
