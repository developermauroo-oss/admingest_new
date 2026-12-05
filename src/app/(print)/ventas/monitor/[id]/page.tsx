import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireRole } from "@/features/auth/server/authorization";
import { SalesDayMonitorRefresh } from "@/features/ventas/components/sales-day-monitor-refresh";
import { SalesDayOverview } from "@/features/ventas/components/sales-day-overview";
import { loadSalesDayById } from "@/features/ventas/server/loaders";

export const metadata: Metadata = { title: "Avance de jornada · AdminGes" };

export default async function SalesDayMonitorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireRole("supervisor", "zonal");
  const { id } = await params;
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) notFound();

  const data = await loadSalesDayById(id);
  if (!data?.journey?.configured) notFound();

  const open = data.journey.status === "abierta";
  const date = new Intl.DateTimeFormat("es-PE", {
    dateStyle: "long",
    timeZone: "America/Lima",
  }).format(new Date(`${data.date}T12:00:00-05:00`));

  return (
    <main className="mx-auto flex min-h-dvh max-w-screen-2xl flex-col gap-4 px-4 py-5 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Avance de jornada</h1>
          <p className="mt-1 text-sm text-slate-600">
            {date} · {open ? "En curso · Actualización cada 30 s" : "Cerrada"}
          </p>
        </div>
        <SalesDayMonitorRefresh open={open} />
      </header>
      <SalesDayOverview data={data} />
    </main>
  );
}
