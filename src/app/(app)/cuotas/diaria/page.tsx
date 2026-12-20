import { DailyQuotaView } from "@/features/cuotas/components/daily-quota-view";
import { loadDailyQuotaPage } from "@/features/cuotas/server/loaders";

import { isDailyQuotaDate, limaToday } from "@/features/cuotas/domain/daily-quota-dates";

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export const dynamic = "force-dynamic";

export default async function DailyQuotaPage({
  searchParams,
}: {
  searchParams: Promise<{ fecha?: string | string[] }>;
}) {
  const params = await searchParams;
  const today = limaToday();
  const requested = first(params.fecha);
  const date = isDailyQuotaDate(requested) ? requested : today;
  const data = await loadDailyQuotaPage(date);

  return <DailyQuotaView key={date + ":" + (data.quota?.updatedAt ?? "new")} data={data} today={today} />;
}
