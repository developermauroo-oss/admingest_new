import { notFound } from "next/navigation";
import { requireRole } from "@/features/auth/server/authorization";
import { SaleHistoryDetail } from "@/features/ventas/components/sale-history-detail";
import { loadSaleHistoryDetail } from "@/features/ventas/server/loaders";

export default async function PosSalePage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("supervisor");
  const { id } = await params;
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) notFound();
  const data = await loadSaleHistoryDetail(id);
  if (data.schemaReady && !data.sale) notFound();
  return (
    <main className="mx-auto max-w-screen-xl p-4 sm:p-6">
      <SaleHistoryDetail data={data} historyHref="/ventas/pos/historial" />
    </main>
  );
}
