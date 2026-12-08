import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { saveMonthlyCommercialCycle, deleteMonthlyCommercialCycle } from "@/features/cuotas/server/monthly-mutations";

const schema = z.object({
  cycleId: z.string().uuid().nullable().optional(),
  startDate: z.iso.date(),
  weeks: z.union([z.literal(4), z.literal(5)]),
  hhpFp: z.number().min(0),
  hhpMass: z.number().min(0),
  tabs: z.number().min(0),
  acc: z.number().min(0),
  scPlus: z.number().min(0),
  laminas: z.number().min(0),
  arPct: z.number().min(0).max(100),
  ecoPct: z.number().min(0).max(100),
  tradeInUnits: z.number().int().min(0),
  people: z
    .array(
      z.object({
        personId: z.string().uuid(),
        days: z.number().int().min(0).max(35),
      }),
    )
    .min(1),
});

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));

  if (!parsed.success) {
    return NextResponse.json(
      { message: "Revisa el ciclo, las cuotas y los días del equipo." },
      { status: 400 },
    );
  }

  try {
    const result = await saveMonthlyCommercialCycle(parsed.data);
    if (result.ok) { revalidatePath("/cuotas/mensual"); revalidatePath("/cuotas/seguimiento-mensual"); }
    return NextResponse.json(result.ok ? result : { message: result.message }, { status: result.ok ? 200 : 409 });
  } catch (error) {
    console.error("monthly quota request", error);
    return NextResponse.json({ message: "No se pudo confirmar el guardado. Recarga la cuota antes de volver a intentar." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const parsed = z.object({ cycleId: z.string().uuid() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ message: "Selecciona un ciclo válido." }, { status: 400 });
  try {
    const result = await deleteMonthlyCommercialCycle(parsed.data.cycleId);
    if (result.ok) { revalidatePath("/cuotas/mensual"); revalidatePath("/cuotas/seguimiento-mensual"); }
    return NextResponse.json(result.ok ? result : { message: result.message }, { status: result.ok ? 200 : 409 });
  } catch (error) {
    console.error("monthly quota delete request", error);
    return NextResponse.json({ message: "No se pudo confirmar la eliminación. Recarga la vista." }, { status: 500 });
  }
}
