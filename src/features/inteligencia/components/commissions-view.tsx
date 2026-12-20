import {
  PROMOTER_COMMISSION_BASES,
  PROMOTER_BONUS_TIERS,
  promoterBonusAmount,
  promoterBonusTier,
  type CommissionResult,
} from "@/features/inteligencia/domain/projection";
import type { CommercialIntelligence } from "@/features/inteligencia/server/loaders";
import { PeriodFilter, MetricCard, pen, pct, Unavailable } from "./period-filter";
import { SCPlusCommissionReport } from "./sc-plus-commission-report";

function PromoterBonusTable() {
  return (
    <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="mb-3 font-semibold text-slate-900">Tramos del bono por tipo de promotor</h2>
      <table className="w-full min-w-[360px] text-sm">
        <thead className="bg-slate-50 text-slate-600">
          <tr>
            <th className="p-3 text-left">Cierre ponderado</th>
            <th className="p-3 text-right">Tramo</th>
            <th className="p-3 text-right">SES · {pen(PROMOTER_COMMISSION_BASES.SES)}</th>
            <th className="p-3 text-right">Kio · {pen(PROMOTER_COMMISSION_BASES.KIOSKO)}</th>
          </tr>
        </thead>
        <tbody>
          {PROMOTER_BONUS_TIERS.map(({ tier, label, factor }) => (
            <tr key={tier} className="border-t border-slate-100">
              <th scope="row" className="p-3 text-left font-medium">{label}</th>
              <td className="p-3 text-right">{tier}</td>
              <td className="p-3 text-right">{pen(promoterBonusAmount("SES", factor))}</td>
              <td className="p-3 text-right">{pen(promoterBonusAmount("KIOSKO", factor))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function PromoterBonusEstimate({ result }: { result: CommissionResult }) {
  if (result.incomplete) return <p className="mt-3 text-slate-500">Bono estimado pendiente de completar los indicadores.</p>;
  const tier = promoterBonusTier(result.knownPoints);
  if (!tier) return <p className="mt-3 font-medium text-amber-800">Tramo por confirmar para este cierre.</p>;
  return (
    <p className="mt-3 font-medium text-slate-700">
      Bono estimado · Tramo {tier.tier} · SES {pen(promoterBonusAmount("SES", tier.factor))}
      {" · "}Kio {pen(promoterBonusAmount("KIOSKO", tier.factor))}
    </p>
  );
}

function CommissionTable({
  result, title, description,
}: {
  result: CommissionResult;
  title: string;
  description: string;
}) {
  return (
    <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="text-base font-semibold text-slate-900">{title}</h2>
      <p className="mt-1 mb-4 text-xs leading-5 text-slate-500">{description}</p>
      <table className="w-full min-w-[580px] text-sm">
        <thead className="bg-slate-50 text-xs uppercase text-slate-500">
          <tr>
            <th className="p-3 text-left">Caja / indicador</th>
            <th className="p-3 text-right">Peso</th>
            <th className="p-3 text-right">Cumplimiento</th>
            <th className="p-3 text-right">Aplicado (0–140%)</th>
            <th className="p-3 text-right">Aporte ponderado</th>
            <th className="p-3 text-right">Caja SES</th>
            <th className="p-3 text-right">Caja Kio</th>
          </tr>
        </thead>
        <tbody>
          {result.rows.map((row) => (
            <tr key={row.key} className="border-t border-slate-100">
              <th className="p-3 text-left font-semibold text-slate-800">{row.label}</th>
              <td className="p-3 text-right">{row.weight}%</td>
              <td className="p-3 text-right">{pct(row.raw)}</td>
              <td className="p-3 text-right">{pct(row.effective)}</td>
              <td className="p-3 text-right font-semibold">{pct(row.points)}</td>
              <td className="p-3 text-right">{pen(PROMOTER_COMMISSION_BASES.SES * row.weight / 100)}</td>
              <td className="p-3 text-right">{pen(PROMOTER_COMMISSION_BASES.KIOSKO * row.weight / 100)}</td>
            </tr>
          ))}
          <tr className="border-t-2 border-slate-200 bg-indigo-50 font-semibold text-indigo-900">
            <th scope="row" className="p-3 text-left">{result.incomplete ? "Cierre parcial" : "Cierre ponderado"}</th>
            <td className="p-3 text-right">100%</td>
            <td colSpan={2} className="p-3 text-center">Sin liquidar</td>
            <td className="p-3 text-right">{pct(result.knownPoints)}</td>
            <td className="p-3 text-right">{pen(PROMOTER_COMMISSION_BASES.SES)}</td>
            <td className="p-3 text-right">{pen(PROMOTER_COMMISSION_BASES.KIOSKO)}</td>
          </tr>
        </tbody>
      </table>
      {result.incomplete ? (
        <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
          Resultado incompleto: falta una cuota válida o el denominador de algún indicador.
          No se calcula la comisión final ni el pago individual.
        </p>
      ) : null}
    </section>
  );
}

export function CommissionsView({ data }: { data: CommercialIntelligence }) {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold text-slate-950">Comisiones · cálculo automático</h1>
        <p className="mt-1 text-sm text-slate-500">
          Esquema desde julio. Cada indicador aporta su cumplimiento por su peso, desde 70% y con tope de 140%.
        </p>
      </div>
      <PeriodFilter data={data} path="/comisiones" />
      {!data.schemaReady || !data.cycle || !data.general ||
        !data.commission || !data.projectedCommission ? (
        <Unavailable data={data} />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard label="Avance general AMT" value={pct(data.general.targets.amt > 0
              ? data.general.actual.amt / data.general.targets.amt * 100 : null)} />
            <MetricCard label={data.commission.incomplete ? "Cierre parcial · actual" : "Cierre ponderado · actual"} value={pct(data.commission.knownPoints)}
              caption="Avance anterior a la liquidación del bono" />
            <MetricCard label="Ponderación · simulación" value={pct(data.projectedCommission.knownPoints)}
              caption="Pronóstico de cierre · puede quedar incompleto" />
            <MetricCard label="Trade-in HHP FP" value={data.commission.tradeIn.actualUnits + " / " + data.commission.tradeIn.targetUnits + " und."}
              caption={"Penetración sobre HHP FP: " + pct(data.commission.tradeIn.penetrationPct)} />
          </div>
          <CommissionTable
            result={data.commission}
            title="Cuadro de comisiones · avance real"
            description="Se calcula con ventas confirmadas del ciclo; ponderación por caja, no porcentaje del sueldo."
          />
          <SCPlusCommissionReport data={data} />
          <CommissionTable
            result={data.projectedCommission}
            title="Simulador automático · cierre estimado"
            description={"Aplica el modelo " + (data.model === "lineal" ? "lineal" : "plano") +
              " a importes y a unidades Trade-in. AR y ECO conservan los valores observados."}
          />
          <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="mb-1 font-semibold text-slate-900">Personal activo · avance por caja</h2>
            <p className="mb-4 text-xs text-slate-500">
              {data.sellers.length} colaboradores activos con cuota en el ciclo. La salida de una persona no modifica el resultado global ni redistribuye cuotas asignadas.
            </p>
            <table className="w-full min-w-[600px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr><th className="p-3">Promotor</th><th className="p-3 text-right">AMT real</th>
                  <th className="p-3 text-right">Cuota AMT</th>
                  <th className="p-3 text-right">SC+ (und.)</th>
                  <th className="p-3 text-right">SC+ (S/)</th>
                  <th className="p-3 text-right">Ponderado parcial</th>
                  <th className="p-3 text-right">Ponderado simulado</th></tr>
              </thead>
              <tbody>
                {data.sellers.length === 0 ? <tr><td colSpan={7} className="p-5 text-center text-xs text-slate-500">No hay colaboradores activos con cuota asignada en este ciclo. Revisa el personal de la tienda y la cuota mensual.</td></tr> : null}
                {data.sellers.map((seller) => (
                  <tr key={seller.id} className="border-t border-slate-100">
                    <th scope="row" className="p-3 text-left font-medium text-slate-800">{seller.name}</th>
                    <td className="p-3 text-right">{pen(seller.forecast.actual.amt)}</td>
                    <td className="p-3 text-right">{pen(seller.forecast.targets.amt)}</td>
                    <td className="p-3 text-right">{seller.scPlusUnits}</td>
                    <td className="p-3 text-right">{pen(seller.scPlusAmount)}</td>
                    <td className="p-3 text-right">{pct(seller.commission.knownPoints)}</td>
                    <td className="p-3 text-right">{pct(seller.projectedCommission.knownPoints)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="mb-3 font-semibold text-slate-900">Comisiones por indicador y promotor</h2>
            <div className="space-y-2">
              {data.sellers.length === 0 ? <p className="rounded-lg bg-slate-50 p-4 text-xs text-slate-500">No hay colaboradores activos con cuota asignada para mostrar el avance por indicador.</p> : null}
              {data.sellers.map((seller) => (
                <details key={seller.id} className="rounded-lg border border-slate-200">
                  <summary className="cursor-pointer bg-slate-50 px-4 py-3 text-sm font-medium text-slate-900">
                    {seller.name} · Ponderado conocido {pct(seller.commission.knownPoints)}
                    {" · "}Simulado {pct(seller.projectedCommission.knownPoints)}
                  </summary>
                  <div className="overflow-x-auto p-3">
                    <table className="w-full min-w-[480px] text-xs">
                      <thead className="bg-slate-50 text-slate-500">
                        <tr><th className="p-2 text-left">Caja</th><th className="p-2 text-right">Peso</th>
                          <th className="p-2 text-right">Cumplimiento real</th>
                          <th className="p-2 text-right">Puntos reales</th>
                          <th className="p-2 text-right">Puntos simulados</th></tr>
                      </thead>
                      <tbody>
                        {seller.commission.rows.map((row, index) => (
                          <tr key={row.key} className="border-t border-slate-100">
                            <th className="p-2 text-left font-semibold">{row.label}</th>
                            <td className="p-2 text-right">{row.weight}%</td>
                            <td className="p-2 text-right">{pct(row.raw)}</td>
                            <td className="p-2 text-right">{pct(row.points)}</td>
                            <td className="p-2 text-right">
                              {pct(seller.projectedCommission.rows[index]?.points ?? null)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <PromoterBonusEstimate result={seller.commission} />
                  </div>
                </details>
              ))}
            </div>
          </section>
          <PromoterBonusTable />
          <p className="text-xs leading-5 text-slate-500">
            Trade-in conserva la cuota en unidades HHP Premium y cuenta también los pagos mixtos.
            Las columnas de caja muestran la base de cada tipo de promotor multiplicada por el peso del indicador.
            Los cierres fuera de los intervalos del Excel requieren confirmar el tramo.
          </p>
        </>
      )}
    </div>
  );
}
