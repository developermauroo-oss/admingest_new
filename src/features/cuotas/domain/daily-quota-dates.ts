export function isDailyQuotaDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(value+"T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===value;
}

export function quotaDateOffset(value: string, days: number) {
  const date = new Date(value+"T00:00:00Z");
  date.setUTCDate(date.getUTCDate()+days);
  return date.toISOString().slice(0,10);
}

export function quotaWeekDates(value: string) {
  const weekday=new Date(value+"T00:00:00Z").getUTCDay();
  const monday=quotaDateOffset(value,-((weekday+6)%7));
  return Array.from({length:7},(_,i)=>quotaDateOffset(monday,i));
}

export function limaToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Lima",year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
}
