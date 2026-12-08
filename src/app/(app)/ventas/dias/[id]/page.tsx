import { canViewSalesDaySettlement } from "@/features/ventas/server/sales-day-settlement-access";
import { notFound } from "next/navigation";
import { SalesDayHistoryDetail } from "@/features/ventas/components/sales-day-history-detail";
import { loadSalesDayById } from "@/features/ventas/server/loaders";

export const dynamic = "force-dynamic";

export default async function SalesDayHistoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ liquidacion?: string | string[] }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);

  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    notFound();
  }

  const [data, canViewSettlement] = await Promise.all([
    loadSalesDayById(id),
    canViewSalesDaySettlement(),
  ]);
  if (!data) notFound();

  const openSettlementInitially = canViewSettlement && query.liquidacion === "1";
  return <SalesDayHistoryDetail key={`${id}:${openSettlementInitially}`} data={data}
    canViewSettlement={canViewSettlement} openSettlementInitially={openSettlementInitially} />;
}
