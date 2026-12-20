import "server-only";
import { createClient } from "@/lib/supabase/server";
import { limaToday } from "@/features/cuotas/domain/daily-quota-dates";
import { cycleDates,emptyCategories,emptyQuotas,type ChartCycle,type ChartDay,type SalesChartsData,type SellerDay } from "@/features/cuotas/domain/sales-charts";
import { distributeSalesQuotas } from "@/features/ventas/domain/daily-allocation";

export async function loadSalesCharts(cycleId?:string):Promise<SalesChartsData> {
 const today=limaToday();
 const client=await createClient();
 let cycles:ChartCycle[]=[];
 let cycle:ChartCycle|null=null;
 try {
  const result=await client.from("cuotas_ciclos_comerciales").select("id,fecha_inicio,fecha_fin,cuota_amt,cuota_hhp_fp,cuota_hhp_mass,cuota_tabs,cuota_acc,cuota_laminas,cuota_sc_plus").order("fecha_inicio",{ascending:false}).limit(36);
  if(result.error)throw Error("No se pudieron consultar los ciclos comerciales.");
  cycles=(result.data??[]).map(row=>({id:row.id,start:row.fecha_inicio,end:row.fecha_fin,targets:{amt:Number(row.cuota_amt),hhpFp:Number(row.cuota_hhp_fp),hhpMass:Number(row.cuota_hhp_mass),tabs:Number(row.cuota_tabs),acc:Number(row.cuota_acc),laminas:Number(row.cuota_laminas),scPlus:Number(row.cuota_sc_plus)}}));
  cycle=(cycleId?cycles.find(row=>row.id===cycleId):cycles.find(row=>row.start<=today&&row.end>=today))??cycles[0]??null;
  if(!cycle)return {today,cycles,cycle,days:[],people:[]};
  const {start,end}=cycle;
  const [quotas,journeys]=await Promise.all([
    client.from("cuotas_tienda_diarias").select("fecha,cuota_amt,cuota_laminas,cuota_sc_plus").gte("fecha",start).lte("fecha",end),
    client.from("jornadas_venta").select("id,fecha,estado,configurada,cuota_amt,cuota_laminas,cuota_sc_plus").gte("fecha",start).lte("fecha",end)
  ]);
  if(quotas.error||journeys.error)throw Error("No se pudieron consultar las cuotas o jornadas.");
  const quotaByDate=new Map((quotas.data??[]).map(row=>[row.fecha,{amt:Number(row.cuota_amt),laminas:Number(row.cuota_laminas),scPlus:Number(row.cuota_sc_plus)}]));
  const journeyRows=journeys.data??[];
  const byDate=new Map(journeyRows.map(row=>[row.fecha,row]));
  const days:ChartDay[]=cycleDates(start,end).map(date=>{
    const journey=byDate.get(date);
    const fallback=journey?.configurada?{amt:Number(journey.cuota_amt),laminas:Number(journey.cuota_laminas),scPlus:Number(journey.cuota_sc_plus)}:null;
    return {date,closed:journey?.estado==="cerrada",actual:date<=today&&journey?emptyQuotas():null,quota:quotaByDate.get(date)??fallback,categories:emptyCategories(),sellers:[]};
  });
  const dayMap=new Map(days.map(day=>[day.date,day]));
  const sellerMaps=new Map(days.map(day=>[day.date,new Map<string,SellerDay>()]));
  function seller(date:string,id:string) {
   const map=sellerMaps.get(date)!;
   let value=map.get(id);
   if(!value){value={id,actual:emptyQuotas(),target:null,minutes:null};map.set(id,value);}
   return value;
  }
  const configured=journeyRows.filter(row=>row.configurada);
  if(configured.length) {
   const staff=await client.from("jornada_personal").select("jornada_id,persona_id,disponible,vende_hoy,minutos_pdv").in("jornada_id",configured.map(row=>row.id));
   if(staff.error)throw Error("No se pudo consultar el equipo de las jornadas.");
   for(const journey of configured) {
    const shifts=(staff.data??[]).filter(row=>row.jornada_id===journey.id&&row.disponible&&row.vende_hoy);
    const allocation=distributeSalesQuotas({amt:Number(journey.cuota_amt),laminas:Number(journey.cuota_laminas),scPlus:Number(journey.cuota_sc_plus)},shifts.map(row=>({id:row.persona_id,minutesInStore:row.minutos_pdv==null?null:Number(row.minutos_pdv)})));
    for(const shift of shifts) {
     const person=seller(journey.fecha,shift.persona_id);
     person.target=allocation[shift.persona_id]??null;
     person.minutes=shift.minutos_pdv==null?null:Number(shift.minutos_pdv);
    }
   }
  }
  if(start<=today)for(let offset=0;;offset+=1000) {
   const {data,error}=await client.from("ventas_metricas_comerciales").select("fecha,venta_id,producto_id,promotor_id,subtotal,componente_amt,es_sc_plus,es_lamina").gte("fecha",start).lte("fecha",end<today?end:today).order("fecha").order("venta_id").order("producto_id").range(offset,offset+999);
   if(error)throw Error("No se pudo consultar el historial completo de ventas.");
   for(const row of data??[]) {
    const day=dayMap.get(row.fecha);if(!day)continue;
    const amount=Number(row.subtotal);if(!Number.isFinite(amount))throw Error("Importe de venta inválido.");
    const actual=day.actual??(day.actual=emptyQuotas());
    const personal=row.promotor_id?seller(row.fecha,row.promotor_id).actual:null;
    const category=row.componente_amt==="HHP_FP"?"hhpFp":row.componente_amt==="HHP_MASS"?"hhpMass":row.componente_amt==="TABS"?"tabs":row.componente_amt==="ACC"?"acc":null;
    if(category){day.categories[category]+=amount;actual.amt+=amount;if(personal)personal.amt+=amount;}
    if(row.es_lamina){day.categories.laminas+=amount;actual.laminas+=amount;if(personal)personal.laminas+=amount;}
    if(row.es_sc_plus){day.categories.scPlus+=amount;actual.scPlus+=amount;if(personal)personal.scPlus+=amount;}
   }
   if(!data||data.length<1000)break;
  }
  for(const day of days)day.sellers=[...sellerMaps.get(day.date)!.values()];
  const ids=[...new Set(days.flatMap(day=>day.sellers.map(row=>row.id)))];
  const names=new Map<string,string>();
  if(ids.length) {
   const result=await client.from("personas").select("id,nombres,apellidos").in("id",ids);
   if(result.error)throw Error("No se pudo consultar los nombres del equipo.");
   for(const row of result.data??[])names.set(row.id,[row.nombres,row.apellidos].filter(Boolean).join(" "));
  }
  const people=ids.map((id,index)=>({id,name:names.get(id)||"Colaborador "+(index+1)})).sort((a,b)=>a.name.localeCompare(b.name));
  return {today,cycles,cycle,days,people};
 }catch(error){return {today,cycles,cycle,days:[],people:[],error:error instanceof Error?error.message:"No se pudieron cargar los gráficos."};}
}
