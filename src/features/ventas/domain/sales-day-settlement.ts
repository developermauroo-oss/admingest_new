export type SettlementMethod = {
  code: string;
  name: string;
  expectedCents: number;
};

export type SettlementSnapshot = {
  date: string;
  salesCents: number;
  methods: SettlementMethod[];
};

export type SavedSettlement = {
  revision: number;
  promoter: string;
  notes: string;
  amounts: Record<string, number>;
};

export type SettlementReadResult = {
  saved: SavedSettlement | null;
  snapshot: SettlementSnapshot | null;
};

export function parseSettlementAmount(value: string): number | null {
  const amount = value.trim();
  if (!/^\d{1,10}(?:[.,]\d{1,2})?$/.test(amount)) return null;
  const [whole, decimal = ""] = amount.replace(",", ".").split(".");
  return Number(whole) * 100 + Number(decimal.padEnd(2, "0"));
}

const amountFormat = new Intl.NumberFormat("es-PE", {
  style: "currency",
  currency: "PEN",
});

export function settlementMoney(cents: number) {
  return amountFormat.format(cents / 100);
}

export function settlementTotals(
  snapshot: SettlementSnapshot,
  amounts: Record<string, number>,
) {
  const collectedCents = snapshot.methods.reduce(
    (sum, method) => sum + (amounts[method.code] ?? 0),
    0,
  );
  const balanceCents = collectedCents - snapshot.salesCents;
  const hasDifference = balanceCents !== 0 ||
    snapshot.methods.some(({ code, expectedCents }) => amounts[code] !== expectedCents);
  return { collectedCents, balanceCents, hasDifference };
}
