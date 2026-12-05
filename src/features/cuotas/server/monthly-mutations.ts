import "server-only";

import { createClient } from "@/lib/supabase/server";

export type MonthlyQuotaMutationResult =
  | { ok: true; id: string }
  | { ok: false; message: string };

function friendlyError(message: string) {
  const rules: Array<[string, string]> = [
    ["QUOTA_WRITE_REQUIRED", "Tu perfil no tiene permiso para editar cuotas."],
    [
      "COMMERCIAL_CYCLE_OVERLAP",
      "El rango seleccionado se cruza con otro ciclo comercial.",
    ],
    [
      "INVALID_COMMERCIAL_CYCLE",
      "Selecciona una fecha válida y un ciclo de 4 o 5 semanas.",
    ],
    ["INVALID_TRADE_IN_TARGET", "La cuota Trade-in debe ser un entero no negativo."],
    ["INVALID_MONTHLY_TARGETS", "Revisa los valores de la cuota mensual."],
    [
      "MONTHLY_TEAM_REQUIRED",
      "No hay personal elegible para distribuir la cuota.",
    ],
    [
      "INVALID_MONTHLY_PERSON_DAYS",
      "Los días de una persona exceden la duración del ciclo.",
    ],
    [
      "PERSON_NOT_ELIGIBLE_FOR_MONTHLY_QUOTA",
      "Una persona ya no está activa o habilitada para vender.",
    ],
    [
      "MONTHLY_TEAM_DAYS_REQUIRED",
      "La suma de días planificados debe ser mayor a cero.",
    ],
    ["COMMERCIAL_CYCLE_NOT_FOUND", "El ciclo comercial ya no existe."],
  ];

  return (
    rules.find(([code]) => message.includes(code))?.[1] ??
    "No se pudo guardar la cuota mensual."
  );
}

export async function saveMonthlyCommercialCycle(input: {
  cycleId?: string | null;
  startDate: string;
  weeks: 4 | 5;
  hhpFp: number;
  hhpMass: number;
  tabs: number;
  acc: number;
  scPlus: number;
  laminas: number;
  arPct: number;
  ecoPct: number;
  tradeInUnits: number;
  people: Array<{ personId: string; days: number }>;
}): Promise<MonthlyQuotaMutationResult> {
  const supabase = await createClient();
  const { data: claims, error: authError } = await supabase.auth.getClaims();

  if (authError || !claims?.claims?.sub) {
    return { ok: false, message: "La sesión expiró." };
  }

  const { data, error } = await supabase.rpc(
    "save_monthly_commercial_cycle_with_trade_in",
    {
      p_ciclo_id: input.cycleId ?? null,
      p_fecha_inicio: input.startDate,
      p_semanas: input.weeks,
      p_cuota_hhp_fp: input.hhpFp,
      p_cuota_hhp_mass: input.hhpMass,
      p_cuota_tabs: input.tabs,
      p_cuota_acc: input.acc,
      p_cuota_sc_plus: input.scPlus,
      p_cuota_laminas: input.laminas,
      p_cuota_ar_pct: input.arPct,
      p_cuota_eco_pct: input.ecoPct,
      p_cuota_trade_in_unds: input.tradeInUnits,
      p_personal: input.people.map((person) => ({
        persona_id: person.personId,
        dias: person.days,
      })),
    },
  );

  if (error) {
    return { ok: false, message: friendlyError(error.message) };
  }

  return { ok: true, id: data as string };
}
