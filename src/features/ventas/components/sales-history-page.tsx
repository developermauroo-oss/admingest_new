import { SalesHistoryTable } from "@/features/ventas/components/sales-history-table";
import type {
  SalesHistoryFilters,
  SalesHistoryStatusFilter,
} from "@/features/ventas/domain/types";
import { loadSalesHistory } from "@/features/ventas/server/loaders";

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function validDate(value: string | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(value + "T00:00:00Z");
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : "";
}

function status(value: string | undefined): SalesHistoryStatusFilter {
  return value === "confirmada" || value === "anulada" ? value : "todos";
}

function pageNumber(value: string | undefined) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
}

export async function SalesHistoryPage({
  searchParams,
  basePath,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  basePath?: string;
}) {
  const params = await searchParams;

  const filters: SalesHistoryFilters = {
    from: validDate(first(params.desde)),
    to: validDate(first(params.hasta)),
    status: status(first(params.estado)),
    promoterId: first(params.promotor) ?? "",
    category: first(params.categoria) ?? "",
    type: first(params.tipo) ?? "",
    paymentMethod: first(params.pago) ?? "",
    search: first(params.q) ?? "",
    page: pageNumber(first(params.pagina)),
  };

  const data = await loadSalesHistory(filters);
  return <SalesHistoryTable data={data} basePath={basePath} />;
}
