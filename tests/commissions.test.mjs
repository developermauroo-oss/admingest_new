import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateCommission,
  COMMISSION_RULES,
  emptyMoney,
  PROMOTER_COMMISSION_BASES,
  promoterBonusAmount,
  promoterBonusTier,
} from "../src/features/inteligencia/domain/projection.ts";

const targets = { ...emptyMoney(), hhpFp: 10, hhpMass: 10, tabs: 10, acc: 10, scPlus: 10 };

test("8 de 10 en Premium aporta 20 puntos; 5 de 10 en accesorios aporta cero", () => {
  const actual = { ...emptyMoney(), hhpFp: 8, acc: 5 };
  const result = calculateCommission(actual, targets, 0, 10, 0, 10, 0, 0, 10);
  const premium = result.rows.find((row) => row.key === "hhpFp");
  const accessories = result.rows.find((row) => row.key === "acc");
  assert.equal(premium.raw, 80);
  assert.equal(premium.points, 20);
  assert.equal(accessories.raw, 50);
  assert.equal(accessories.points, 0);
  assert.equal(result.knownPoints, 20);
});

test("los importes SES y Kio coinciden con el Excel al centavo", () => {
  const cases = [
    [74.99, 0, 0], [80, 346.56, 321.81], [90, 560, 520],
    [100, 700, 650], [110, 770, 715], [120, 840, 780], [126, 910, 845],
  ];
  for (const [points, ses, kio] of cases) {
    const { factor } = promoterBonusTier(points);
    assert.equal(promoterBonusAmount("SES", factor), ses);
    assert.equal(promoterBonusAmount("KIOSKO", factor), kio);
  }
});

test("los intervalos sin regla quedan sin tramo", () => {
  for (const points of [75, 84.01, 94.04, 104.02, 114.01, 125.5]) {
    assert.equal(promoterBonusTier(points), null);
  }
  assert.equal(promoterBonusTier(75.01).tier, 1);
  assert.equal(promoterBonusTier(84).tier, 1);
  assert.equal(promoterBonusTier(84.05).tier, 2);
  assert.equal(promoterBonusTier(140).tier, 6);
});

test("el 70% activa la caja, el 140% la limita y AR aporta su peso", () => {
  const actual = { ...emptyMoney(), hhpFp: 7, hhpMass: 6.9, tabs: 15 };
  const result = calculateCommission(actual, targets, 0, 10, 0, 10, 0, 10, 10);
  const byKey = Object.fromEntries(result.rows.map((row) => [row.key, row]));
  assert.equal(byKey.hhpFp.points, 17.5);
  assert.equal(byKey.hhpMass.points, 0);
  assert.equal(byKey.tabs.effective, 140);
  assert.equal(byKey.tabs.points, 21);
  assert.equal(byKey.ar.points, 5);
  assert.equal(result.knownPoints, 43.5);
});

test("ambos tipos comparten los pesos y tienen bases diferentes", () => {
  assert.deepEqual(COMMISSION_RULES.map(({ weight }) => weight), [25, 18, 15, 17, 5, 5, 5, 10]);
  assert.deepEqual(PROMOTER_COMMISSION_BASES, { SES: 700, KIOSKO: 650 });
  assert.equal(
    calculateCommission(targets, targets, 10, 10, 10, 10, 100, 10, 10).knownPoints,
    100,
  );
});
