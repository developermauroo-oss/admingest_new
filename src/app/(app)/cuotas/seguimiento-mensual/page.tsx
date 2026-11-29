import { MonthlyTrackingView } from "@/features/cuotas/components/monthly-tracking-view";
import { loadMonthlyTracking } from "@/features/cuotas/server/monthly-loaders";

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function selectedWeeks(value: string | string[] | undefined) {
  const values = Array.isArray(value) ? value : [value];
  return [...new Set(
    values
      .flatMap((item) => (item ?? "").split(","))
      .map((item) => Number(item))
      .filter((item) => Number.isInteger(item) && item > 0),
  )].sort((a, b) => a - b);
}

export const dynamic = "force-dynamic";

export default async function MonthlyTrackingPage({
  searchParams,
}: {
  searchParams: Promise<{
    ciclo?: string | string[];
    semana?: string | string[];
  }>;
}) {
  const params = await searchParams;
  const cycleId = first(params.ciclo);
  const weeks = selectedWeeks(params.semana);
  const data = await loadMonthlyTracking(
    cycleId && /^[0-9a-f-]{36}$/i.test(cycleId) ? cycleId : undefined,
    weeks,
  );

  return <MonthlyTrackingView data={data} weeks={weeks} />;
}
