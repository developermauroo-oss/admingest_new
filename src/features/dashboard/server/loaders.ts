import "server-only";
import { createClient } from "@/lib/supabase/server";
import { aggregateDashboard, offsetDay, limaDay, type DashboardSale, type DashboardMetric, type DashboardQuota, type DashboardJourney } from "@/features/dashboard/domain/metrics";
import { parseAlertFilters, summarizeStockAlerts } from "@/features/inventario/domain/stock-alerts";
import { loadStockAlerts } from "@/features/inventario/server/stock-alerts";

export type DashboardSummary=Awaited<ReturnType<typeof loadDashboardSummary>>;
export async function loadDashboardSummary(days=14){
 const client=await createClient();const date=limaDay();const from=offsetDay(date,1-days);const next=offsetDay(date,1);
 const salesTask=async()=>{const rows:DashboardSale[]=[];for(let offset=0;;offset+=500){
  const {data,error}=await client.from("ventas").select("id,fecha,promotor_id,total").eq("estado","confirmada").gte("fecha",from+"T00:00:00-05:00").lt("fecha",next+"T00:00:00-05:00").order("id").range(offset,offset+499);
  if(error)throw Error("ventas");rows.push(...(data??[]));if(!data||data.length<500)break;
 }return rows;};
 const metricsTask=async()=>{const rows:DashboardMetric[]=[];for(let offset=0;;offset+=500){
  const {data,error}=await client.from("ventas_metricas_comerciales").select("fecha,promotor_id,subtotal,cantidad,componente_amt,es_sc_plus,es_lamina").gte("fecha",from).lte("fecha",date).order("fecha").order("venta_id").order("producto_id").order("subtotal").range(offset,offset+499);
  if(error)throw Error("métricas");rows.push(...(data??[]));if(!data||data.length<500)break;
 }return rows;};
 const [sales,metrics,quota,journey,people,inventory]=await Promise.allSettled([
  salesTask(),metricsTask(),client.from("cuotas_tienda_diarias").select("fecha,cuota_amt,cuota_laminas,cuota_sc_plus").gte("fecha",from).lte("fecha",date),
  client.from("jornadas_venta").select("fecha,configurada,estado,cuota_amt,cuota_laminas,cuota_sc_plus").gte("fecha",from).lte("fecha",date),
  client.from("ventas_historial_promotores").select("promotor_id,promotor_nombre"),
  loadStockAlerts(parseAlertFilters({period:"30"},date))
 ]);
 const salesOk=sales.status==="fulfilled";const metricsOk=metrics.status==="fulfilled";
 const quotaOk=quota.status==="fulfilled"&&!quota.value.error;const journeyOk=journey.status==="fulfilled"&&!journey.value.error;
 const names:Record<string,string>={};
 if(people.status==="fulfilled"&&!people.value.error)for(const row of people.value.data??[])names[row.promotor_id]=row.promotor_nombre;
 const data=aggregateDashboard(date,days,salesOk?sales.value:[],metricsOk?metrics.value:[],quotaOk?(quota.value.data??[]) as DashboardQuota[]:[],journeyOk?(journey.value.data??[]) as DashboardJourney[]:[],names);
 const stock=inventory.status==="fulfilled"?summarizeStockAlerts(inventory.value.alerts,14):null;
 return {date,days,data,salesOk,metricsOk,quotaOk:quotaOk&&journeyOk,partialData:!salesOk||!metricsOk||!quotaOk||!journeyOk||!stock,stock:stock?{exhausted:stock.exhausted,critical:stock.critical,soon:stock.soon,suggested:stock.suggested}:null};
}
