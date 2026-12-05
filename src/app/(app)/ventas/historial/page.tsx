import { SalesHistoryPage } from "@/features/ventas/components/sales-history-page";

export const dynamic = "force-dynamic";

export default function HistoryPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <SalesHistoryPage searchParams={searchParams} />;
}
