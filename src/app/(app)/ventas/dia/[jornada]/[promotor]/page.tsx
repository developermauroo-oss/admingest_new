import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loadSalesHistory } from "@/features/ventas/server/loaders";

export const dynamic="force-dynamic";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const money=(n:number)=>n.toLocaleString("es-PE",{style:"currency",currency:"PEN"});
const time=(d:string)=>new Intl.DateTimeFormat("es-PE",{timeZone:"America/Lima",hour:"2-digit",minute:"2-digit"}).format(new Date(d));

export default async function SellerDayPage({params,searchParams}:{params:Promise<{jornada:string;promotor:string}>;searchParams:Promise<Record<string,string|string[]|undefined>>}) {
 const {jornada,promotor}=await params;
 if(!uuid.test(jornada)||!uuid.test(promotor))notFound();
 const query=await searchParams;
 const requested=typeof query.pagina==="string"?Number(query.pagina):1;
 const page=Number.isSafeInteger(requested)&&requested>0?Math.min(requested,100000):1;
 const client=await createClient();
 const journey=await client.from("jornadas_venta").select("id,fecha").eq("id",jornada).maybeSingle();
 if(journey.error||!journey.data)notFound();
 const data=await loadSalesHistory({journeyId:jornada,promoterId:promotor,from:"",to:"",status:"todos",category:"",type:"",paymentMethod:"",search:"",page});
 const name=data.rows[0]?.promoterName||data.promoters.find(p=>p.id===promotor)?.name||"Colaborador";
 const base="/ventas/dia/"+jornada+"/"+promotor;
 const pages=Math.max(1,Math.ceil(data.total/data.pageSize));
 return <div className="space-y-4">
  <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
   <div><p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">Día de venta · {journey.data.fecha}</p><h1 className="mt-1 text-xl font-semibold text-slate-900">{name}</h1><p className="mt-1 text-xs text-slate-500">Ventas registradas a nombre del colaborador en esta jornada. Incluye anuladas, identificadas por estado.</p></div>
   <Link href="/ventas/dia" className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700">Volver al día de venta</Link>
  </section>
  {!data.schemaReady?<section role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">No se pudieron consultar las ventas de esta jornada.</section>:<section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
   <div className="border-b border-slate-100 p-4 text-sm font-medium text-slate-700">{data.total} transacciones registradas</div>
   <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr>{["Hora","Estado","Categorías","Unidades","Importe","Detalle"].map(h=><th key={h} className="px-4 py-3">{h}</th>)}</tr></thead>
   <tbody>{data.rows.map(sale=><tr key={sale.id} className="border-t border-slate-100"><td className="px-4 py-3 text-slate-600">{time(sale.date)}</td><td className="px-4 py-3"><span className={"rounded-full px-2 py-1 text-xs font-semibold "+(sale.status==="confirmada"?"bg-emerald-50 text-emerald-700":"bg-rose-50 text-rose-700")}>{sale.status==="confirmada"?"Confirmada":"Anulada"}</span></td><td className="px-4 py-3 text-xs">{sale.categories.join(", ")||"—"}</td><td className="px-4 py-3 tabular-nums">{sale.units}</td><td className="px-4 py-3 font-semibold tabular-nums">{money(sale.total)}</td><td className="px-4 py-3"><Link href={"/ventas/historial/"+sale.id} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-indigo-700">Ver detalle</Link></td></tr>)}
   {!data.rows.length?<tr><td colSpan={6} className="p-10 text-center text-slate-500">No hay ventas registradas para este colaborador en la jornada.</td></tr>:null}</tbody></table></div>
   <div className="flex items-center justify-end gap-3 border-t border-slate-100 p-3 text-xs text-slate-600">{page>1?<Link href={base+"?pagina="+(page-1)}>Anterior</Link>:null}<span>{page} / {pages}</span>{page<pages?<Link href={base+"?pagina="+(page+1)}>Siguiente</Link>:null}</div>
  </section>}
 </div>;
}
