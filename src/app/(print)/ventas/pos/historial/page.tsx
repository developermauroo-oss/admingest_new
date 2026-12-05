import Link from "next/link";
import { requireRole } from "@/features/auth/server/authorization";
import { SalesHistoryPage } from "@/features/ventas/components/sales-history-page";

export default async function PosHistoryPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireRole("supervisor");
  return (
    <main className="mx-auto max-w-screen-2xl space-y-4 p-4 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-slate-900">Historial de ventas</h1>
        <Link href="/ventas/pos" className="text-sm font-medium text-indigo-700 underline">Volver al POS</Link>
      </header>
      <SalesHistoryPage searchParams={searchParams} basePath="/ventas/pos/historial" />
    </main>
  );
}
