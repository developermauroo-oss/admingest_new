import { NextResponse } from "next/server";
import { z } from "zod";
import { settlementTotals, type SavedSettlement, type SettlementReadResult } from "@/features/ventas/domain/sales-day-settlement";
import { loadClosedSettlementDay, loadSalesDaySettlement, SettlementDayNotClosedError } from "@/features/ventas/server/sales-day-settlement";
import { generateSettlementPdf, refreshArchivedSettlementPdf, SettlementPdfLayoutError } from "@/features/ventas/server/sales-day-settlement-pdf";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
const privateHeaders = { "Cache-Control": "private, no-store" };
const id = z.string().uuid();
const cents = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const draftSchema = z.object({
  revision: z.number().int().positive().max(2_147_483_646).nullable(),
  promoter: z.string().trim().min(1).max(85),
  notes: z.string().trim().max(1000),
  salesCents: cents,
  methods: z.array(z.object({
    code: z.string().min(1).max(80),
    expectedCents: cents,
    collectedCents: cents.max(999_999_999_999),
  })).max(200),
});

function failure(message: string, status: number) {
  return NextResponse.json({ message }, { status, headers: privateHeaders });
}

async function authorizeSettlement(request: Request) {
  const params = new URL(request.url).searchParams;
  const supabase = await createClient();
  const { data: claims, error } = await supabase.auth.getClaims();
  if (error || !claims?.claims?.sub) return failure("La sesión expiró.", 401);

  const { data: authorization, error: authorizationError } = await supabase.rpc("current_employee_authorization");
  const actor = authorization?.[0];
  if (authorizationError || !actor?.persona_active || !actor.authorization_active ||
      !["owner", "supervisor"].includes(actor.role)) {
    return failure("Tu cuenta no puede generar liquidaciones.", 403);
  }

  const journeyId = id.safeParse(params.get("jornada"));
  if (!journeyId.success) return failure("Selecciona una jornada válida.", 400);
  try {
    const journey = await loadClosedSettlementDay(supabase, journeyId.data);
    if (!journey) return failure("No se encontró una jornada configurada.", 404);
    return { supabase, params, journeyId: journeyId.data, date: journey.fecha, userId: claims.claims.sub };
  } catch (error) {
    if (error instanceof SettlementDayNotClosedError) return failure(error.message, 409);
    return failure("No se pudo consultar la jornada.", 500);
  }
}

export async function GET(request: Request) {
  const context = await authorizeSettlement(request);
  if (context instanceof Response) return context;
  const { supabase, params, journeyId, date } = context;
  try {
    const table = createAdminClient().from("jornada_liquidaciones");
    if (params.get("pdf") === "1") {
      const { data, error } = await table.select("pdf_base64, promotor, sustento, montos").eq("jornada_id", journeyId).maybeSingle();
      if (error) throw error;
      let pdf: Uint8Array;
      if (data) {
        const catalog = await supabase.from("metodos_pago").select("codigo, nombre").order("sort_order");
        if (catalog.error) throw catalog.error;
        // Regenera solo la presentación: el PDF archivado y su revisión quedan intactos.
        pdf = await refreshArchivedSettlementPdf({
          original: Buffer.from(data.pdf_base64, "base64"),
          date,
          promoter: data.promotor,
          amounts: data.montos,
          notes: data.sustento,
          catalog: catalog.data ?? [],
        });
      } else {
        const snapshot = await loadSalesDaySettlement(supabase, journeyId, date);
        pdf = await generateSettlementPdf({
          snapshot,
          promoter: "",
          amounts: Object.fromEntries(snapshot.methods.map(({ code, expectedCents }) => [code, expectedCents])),
          notes: "Vista preliminar. Importes de los pagos registrados, pendientes de confirmar.",
        });
      }
      const filename = data ? `liquidacion-${date}` : `liquidacion-preliminar-${date}`;
      return new Response(Uint8Array.from(pdf).buffer, {
        headers: {
          ...privateHeaders,
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${filename}.pdf"`,
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    const { data, error } = await table.select("revision, promotor, sustento, montos").eq("jornada_id", journeyId).maybeSingle();
    if (error) throw error;
    const result: SettlementReadResult = {
      saved: data ? { revision: data.revision, promoter: data.promotor, notes: data.sustento, amounts: data.montos } : null,
      snapshot: params.get("editar") === "1" ? await loadSalesDaySettlement(supabase, journeyId, date) : null,
    };
    return NextResponse.json(result, { headers: privateHeaders });
  } catch (error) {
    if (error instanceof SettlementPdfLayoutError) return failure(error.message, 422);
    return failure("No se pudo consultar la liquidación de la jornada.", 500);
  }
}

export async function POST(request: Request) {
  const context = await authorizeSettlement(request);
  if (context instanceof Response) return context;
  const { supabase, journeyId, date, userId } = context;

  const parsed = draftSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return failure("Revisa los datos y montos de la liquidación.", 400);
  const draft = parsed.data;
  const snapshot = await loadSalesDaySettlement(supabase, journeyId, date).catch(() => null);
  if (!snapshot) return failure("No se pudieron consultar las ventas y los medios de pago.", 500);
  const entries = new Map(draft.methods.map((method) => [method.code, method]));
  if (snapshot.salesCents !== draft.salesCents || entries.size !== draft.methods.length ||
    snapshot.methods.length !== entries.size ||
    snapshot.methods.some(({ code, expectedCents }) => entries.get(code)?.expectedCents !== expectedCents)) {
    return failure("Las ventas o los pagos cambiaron. Vuelve a cargar la liquidación y revisa los montos.", 409);
  }
  const amounts = Object.fromEntries(draft.methods.map(({ code, collectedCents }) => [code, collectedCents]));
  if (settlementTotals(snapshot, amounts).hasDifference && !draft.notes) {
    return failure("Sustenta la diferencia antes de generar el PDF.", 422);
  }

  try {
    const pdf = await generateSettlementPdf({ promoter: draft.promoter, notes: draft.notes, snapshot, amounts });
    const revision = (draft.revision ?? 0) + 1;
    const fields = {
      revision,
      promotor: draft.promoter,
      sustento: draft.notes,
      montos: amounts,
      pdf_base64: Buffer.from(pdf).toString("base64"),
      actualizado_por: userId,
      actualizado_en: new Date().toISOString(),
    };
    const table = createAdminClient().from("jornada_liquidaciones");
    const write = draft.revision === null
      ? table.insert({ ...fields, jornada_id: journeyId })
      : table.update(fields).eq("jornada_id", journeyId).eq("revision", draft.revision);
    const { data, error } = await write.select("revision").maybeSingle();
    if (error?.code === "23505" || (!error && !data)) {
      return failure("La liquidación cambió. Vuelve a abrirla para cargar los datos guardados.", 409);
    }
    if (error) throw error;
    const saved: SavedSettlement = { revision, promoter: draft.promoter, notes: draft.notes, amounts };
    return NextResponse.json(saved, { headers: privateHeaders });
  } catch (error) {
    if (error instanceof SettlementPdfLayoutError) return failure(error.message, 422);
    return failure("No se pudo guardar la liquidación.", 500);
  }
}
