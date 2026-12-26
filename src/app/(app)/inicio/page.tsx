import { DashboardOverview } from "@/features/dashboard/components/dashboard-overview";
import { loadDashboardSummary } from "@/features/dashboard/server/loaders";
import { dashboardPeriod } from "@/features/dashboard/domain/metrics";
export const dynamic="force-dynamic";
export default async function DashboardPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const params=await searchParams;const data=await loadDashboardSummary(dashboardPeriod(params.periodo));
 return <DashboardOverview data={data}/>;
}
