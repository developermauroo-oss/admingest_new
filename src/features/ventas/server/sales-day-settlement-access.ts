import "server-only";
import { createClient } from "@/lib/supabase/server";

/** Los accesos del historial conservan los mismos permisos que la API de liquidación. */
export async function canViewSalesDaySettlement(): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("current_employee_authorization");
  const actor = data?.[0];
  return !error && !!actor?.persona_active && !!actor?.authorization_active &&
    ["owner", "supervisor"].includes(actor.role);
}
