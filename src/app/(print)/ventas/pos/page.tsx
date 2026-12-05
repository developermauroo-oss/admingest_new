import { notFound } from "next/navigation";
import { requireRole } from "@/features/auth/server/authorization";
import { SalesDayView } from "@/features/ventas/components/sales-day-view";
import { loadCurrentSalesDay, loadPaymentMethods } from "@/features/ventas/server/loaders";

export const metadata = { title: "Punto de venta · AdminGes" };

export default async function SalesPosPage({ searchParams }: {
  searchParams: Promise<{ jornada?: string }>;
}) {
  await requireRole("supervisor");
  const { jornada } = await searchParams;
  const [data, payments] = await Promise.all([loadCurrentSalesDay(), loadPaymentMethods()]);
  if (jornada && data.schemaReady && data.journey?.id !== jornada) notFound();
  return (
    <main className="mx-auto min-h-dvh max-w-screen-2xl bg-slate-50 px-4 pt-4 sm:px-6 sm:pt-6">
      <h1 className="mb-3 text-xl font-semibold tracking-tight text-slate-900">Punto de venta</h1>
      <SalesDayView key={data.journey?.id} mode="pos" data={data} paymentMethods={payments} />
    </main>
  );
}
