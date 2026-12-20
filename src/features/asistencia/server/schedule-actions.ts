"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { grossMinutes, defaultBreakMinutes, storedBreakMinutes, formatHours, coverageGaps, coverageMessage, minutesLabel, weeklyHourBalance, isWorkShift, missingWeeklyRest, closingCoverage, closingCoverageMessage } from "@/features/asistencia/domain/schedule-time";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const entrySchema = z.object({ personaId: z.string().uuid(), date: z.string().date(), kind: z.enum(["A","C","AC","D","P","VAC","LIC","F"]), start: z.string().regex(/^\d{2}:\d{2}$/).nullable(), end: z.string().regex(/^\d{2}:\d{2}$/).nullable(), hasBreak: z.boolean(), breakMinutes: z.number().int().min(0).max(1439).optional(), hours: z.number().min(0).max(12) });
const scheduleSchema = z.object({ storeId: z.string().uuid(), weekStart: z.string().date(), hasCapa: z.boolean(), holidays: z.array(z.string().date()).max(7).default([]), singleClosingExceptions: z.array(z.string().date()).max(7).default([]), entries: z.array(entrySchema) });

export async function saveWeeklySchedule(input: unknown) {
 const parsed = scheduleSchema.safeParse(input); if (!parsed.success) return { ok:false, message:"Datos de horario inválidos." };
 const session = await createClient(); const { data } = await session.auth.getClaims(); const userId = data?.claims?.sub;
 if (typeof userId !== "string") return { ok:false, message:"La sesión expiró." };
 const admin = createAdminClient();
 const { data: profile } = await admin.from("user_profiles").select("persona_id,role,is_active").eq("user_id",userId).maybeSingle();
 if (!profile?.is_active || !["owner","supervisor"].includes(profile.role)) return { ok:false, message:"No tienes permiso para crear horarios." };
 if (profile.role === "supervisor") { const { data: assignment } = await admin.from("tienda_supervisores").select("id").eq("tienda_id",parsed.data.storeId).is("valid_to",null).or(`persona_id.eq.${profile.persona_id},user_id.eq.${userId}`).maybeSingle(); if (!assignment) return {ok:false,message:"No tienes acceso a esta tienda."}; }
 const monday = new Date(`${parsed.data.weekStart}T12:00:00`).getDay() === 1; if (!monday) return {ok:false,message:"La semana debe comenzar en lunes."};
 for (const row of parsed.data.entries) {
   const off = ["D","VAC","LIC","F"].includes(row.kind);
   const gross = grossMinutes(row.start, row.end);
   const pause = row.kind === "P" && row.hasBreak
     ? row.breakMinutes ?? defaultBreakMinutes(gross)
     : row.hasBreak ? defaultBreakMinutes(gross) : 0;
   const net = off ? 0 : gross - pause;
   if ((off && (row.start !== null || row.end !== null || row.hasBreak)) ||
       (!off && (net <= 0 || net > 720)) ||
       (row.hasBreak && pause <= 0) ||
       (row.breakMinutes !== undefined && row.breakMinutes !== pause) ||
       Math.round(row.hours * 60) !== net) return {ok:false,message:"Revisa las horas y la duración del descanso."};
   row.hours = formatHours(net);
 }
 const dates = Array.from({length:7}, (_, index) => {
   const day = new Date(`${parsed.data.weekStart}T00:00:00Z`);
   day.setUTCDate(day.getUTCDate() + index);
   return day.toISOString().slice(0,10);
 });
 const holidays = [...new Set(parsed.data.holidays)];
 if (holidays.some(date => !dates.includes(date))) return {ok:false,message:"Hay feriados fuera de la semana."};
 const seen = new Set<string>();
 for (const row of parsed.data.entries) {
   const key = `${row.personaId}:${row.date}`;
   if (!dates.includes(row.date) || seen.has(key)) return {ok:false,message:"Hay fechas fuera de la semana o turnos duplicados."};
   if ((holidays.includes(row.date) && isWorkShift(row.kind)) || (row.kind === "F" && !holidays.includes(row.date))) return {ok:false,message:"Los feriados deben corresponder a días de cierre sin turnos."};
   seen.add(key);
 }
 const exceptionalDates = new Set(parsed.data.singleClosingExceptions);
 if ([...exceptionalDates].some(date => !dates.includes(date) || holidays.includes(date))) return {ok:false,message:"Las excepciones de cierre deben corresponder a días abiertos de la semana."};
 for (const date of dates) {
   const rows = parsed.data.entries.filter(row => row.date === date);
   const gaps = coverageGaps(rows, holidays.includes(date));
   if (gaps.length) return {ok:false,message:`${date}: ${gaps.map(coverageMessage).join(" · ")}.`};
   const closing = closingCoverage(rows, holidays.includes(date));
   if (closing && closing.count === 0) return {ok:false,message:`${date}: ${closingCoverageMessage(closing)}.`};
   if (closing?.count === 1 && !exceptionalDates.has(date)) return {ok:false,message:`${date}: se requieren dos personas al cierre o una excepción confirmada.`};
 }
 const byPerson = new Map<string, typeof parsed.data.entries>(); for (const item of parsed.data.entries) byPerson.set(item.personaId,[...(byPerson.get(item.personaId)??[]),item]);
 for (const [personId, rows] of byPerson) {
   if (rows.length !== 7) return {ok:false,message:`El horario de ${personId} debe contener los siete días de la semana.`};
   const onLeave=rows.every(row=>row.kind==="VAC" || row.kind==="LIC");
   const rest=rows.filter(row=>row.kind==="D").length, ac=rows.filter(row=>row.kind==="AC").length;
   const totalMinutes=rows.reduce((sum,row)=>sum+Math.round(row.hours*60),0)+(parsed.data.hasCapa?120:0);
   if (onLeave) continue;
   const { missingMinutes } = weeklyHourBalance(totalMinutes);
   if (holidays.length === 0 && missingMinutes > 0) return {ok:false,message:`El horario de ${personId} tiene un déficit de ${minutesLabel(missingMinutes)} respecto a las 48 h semanales.`};
   if (rest>1 || ac>1) return {ok:false,message:`El horario de ${personId} no cumple los límites semanales de descanso o turno AC.`};
 }
 const { data: schedule, error } = await admin.from("horarios_semanales").upsert({tienda_id:parsed.data.storeId,semana_inicio:parsed.data.weekStart,tiene_capa:parsed.data.hasCapa,feriados:holidays,created_by:userId,updated_at:new Date().toISOString()},{onConflict:"tienda_id,semana_inicio"}).select("id").single();
 if (error || !schedule) return {ok:false,message:"No se pudo guardar el horario."};
 await admin.from("horarios_semanales_detalles").delete().eq("horario_id",schedule.id);
 const { error: detailError } = await admin.from("horarios_semanales_detalles").insert(parsed.data.entries.map((row)=>({horario_id:schedule.id,persona_id:row.personaId,fecha:row.date,tipo:row.kind,hora_ingreso:row.start,hora_salida:row.end,tiene_descanso:row.hasBreak,horas_programadas:row.hours})));
 if (detailError) return {ok:false,message:"El horario principal se guardó, pero fallaron sus detalles."};
 const withoutRest = [...byPerson.values()].filter(rows => missingWeeklyRest(rows.map(row => row.kind))).length;
 revalidatePath("/asistencia/horario"); return {ok:true,message:withoutRest ? `Horario guardado. Advertencia: ${withoutRest} colaborador(es) sin descanso semanal.` : "Horario guardado."};
}

export async function loadWeeklySchedule(input: { storeId: string; weekStart: string }) {
 const parsed=z.object({storeId:z.string().uuid(),weekStart:z.string().date()}).safeParse(input); if(!parsed.success) return {ok:false as const};
 const session=await createClient(); const {data}=await session.auth.getClaims(); const userId=data?.claims?.sub; if(typeof userId!=="string") return {ok:false as const};
 const admin=createAdminClient(); const {data: profile}=await admin.from("user_profiles").select("persona_id,role,is_active").eq("user_id",userId).maybeSingle(); if(!profile?.is_active || !["owner","supervisor"].includes(profile.role)) return {ok:false as const};
 if(profile.role==="supervisor"){const {data: assigned}=await admin.from("tienda_supervisores").select("id").eq("tienda_id",parsed.data.storeId).is("valid_to",null).or(`persona_id.eq.${profile.persona_id},user_id.eq.${userId}`).maybeSingle(); if(!assigned)return {ok:false as const};}
 const {data: schedule,error: scheduleError}=await admin.from("horarios_semanales").select("id,tiene_capa,feriados").eq("tienda_id",parsed.data.storeId).eq("semana_inicio",parsed.data.weekStart).maybeSingle(); if(scheduleError)return {ok:false as const}; if(!schedule)return {ok:true as const, schedule:null};
 const {data: details,error: detailsError}=await admin.from("horarios_semanales_detalles").select("persona_id,fecha,tipo,hora_ingreso,hora_salida,tiene_descanso,horas_programadas").eq("horario_id",schedule.id);
 if(detailsError)return {ok:false as const};
 return {ok:true as const,schedule:{hasCapa:schedule.tiene_capa,holidays:(schedule.feriados ?? []) as string[],entries:(details??[]).map(row=>({personaId:row.persona_id,date:row.fecha,kind:row.tipo,start:row.hora_ingreso?.slice(0,5),end:row.hora_salida?.slice(0,5),hasBreak:row.tiene_descanso,breakMinutes:row.tipo==="P" ? storedBreakMinutes(row.hora_ingreso?.slice(0,5),row.hora_salida?.slice(0,5),row.tiene_descanso,Number(row.horas_programadas)) : undefined}))}};
}
