import { SalesChartsView } from "@/features/cuotas/components/sales-charts-view";
import { loadSalesCharts } from "@/features/cuotas/server/sales-charts-loader";
export const dynamic="force-dynamic";
export default async function SalesChartsPage({searchParams}:{searchParams:Promise<{ciclo?:string|string[]}>}) {
 const params=await searchParams;
 const id=Array.isArray(params.ciclo)?params.ciclo[0]:params.ciclo;
 const data=await loadSalesCharts(id&&/^[0-9a-f-]{36}$/i.test(id)?id:undefined);
 return <SalesChartsView key={data.cycle?.id??"empty"} data={data}/>;
}
