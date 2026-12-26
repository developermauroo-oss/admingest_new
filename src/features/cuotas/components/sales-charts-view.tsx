"use client";
import { useState } from "react";
import type { ReactNode } from "react";
import { ResponsiveContainer,LineChart,Line,BarChart,Bar,CartesianGrid,XAxis,YAxis,Tooltip,Legend,ReferenceLine } from "recharts";
import { categories,cumulativeSeries,weekdayAverages,percentage,projectedClose,dateLabel,type SalesChartsData,type Metric } from "@/features/cuotas/domain/sales-charts";
const palette=["#4f46e5","#0d9488","#d97706","#db2777","#2563eb","#7c3aed","#65a30d","#ea580c","#0891b2","#475569"];
const metrics:{key:Metric;label:string}[]=[{key:"amt",label:"AMT"},{key:"laminas",label:"Láminas"},{key:"scPlus",label:"SC+"}];
const money=(n:number)=>new Intl.NumberFormat("es-PE",{style:"currency",currency:"PEN",maximumFractionDigits:2}).format(n);
const short=(n:number)=>new Intl.NumberFormat("es-PE",{notation:"compact",maximumFractionDigits:1}).format(n);
const fmt=(n:unknown,percent=false)=>typeof n==="number"?(percent?n.toFixed(1)+"%":money(n)):"—";
function Panel({title,description,children,wide=false}:{title:string;description:string;children:ReactNode;wide?:boolean}){
 return <section className={"min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-sm "+(wide?"xl:col-span-2":"")}><h2 className="text-sm font-semibold text-slate-900">{title}</h2><p className="mt-1 text-xs text-slate-500">{description}</p>{children}</section>;
}
function Plot({children}:{children:ReactNode}){return <div className="mt-4 h-[280px] w-full min-w-0 sm:h-[320px]">{children}</div>;}
function Empty({text="Sin datos disponibles para este periodo."}:{text?:string}){return <div className="mt-4 flex min-h-32 items-center justify-center rounded-lg border border-dashed border-slate-200 text-center text-xs text-slate-400">{text}</div>;}
export function SalesChartsView({data}:{data:SalesChartsData}){
 const [metric,setMetric]=useState<Metric>("amt");
 const [week,setWeek]=useState(0);
 const [mode,setMode]=useState<"money"|"share"|"compliance">("money");
 const [hidden,setHidden]=useState<string[]>([]);
 const cycle=data.cycle;
 const days=week?data.days.slice((week-1)*7,week*7):data.days;
 const metricName=metrics.find(row=>row.key===metric)!.label;
 const pct=mode!=="money";
 const actual=days.reduce((sum,day)=>sum+(day.actual?.[metric]??0),0);
 const quota=days.reduce((sum,day)=>sum+(day.quota?.[metric]??0),0);
 const registered=days.filter(day=>day.quota!==null).length;
 const daily=days.map(day=>({date:dateLabel(day.date),quota:day.quota?.[metric]??null,sales:day.actual?.[metric]??null}));
 const cumulative=cumulativeSeries(days,metric);
 const people=data.people.filter(person=>days.some(day=>day.sellers.some(row=>row.id===person.id)));
 const individual=days.map(day=>{
  const point:Record<string,string|number|null>={date:dateLabel(day.date)};
  for(const person of people){
   const row=day.sellers.find(item=>item.id===person.id);
   point[person.id]=!day.actual||!row?null:mode==="money"?row.actual[metric]:mode==="share"?percentage(row.actual[metric],day.actual[metric]):row.target?percentage(row.actual[metric],row.target[metric]):null;
  }
  return point;
 });
 const category=categories.map(item=>{
  const sold=days.reduce((sum,day)=>sum+day.categories[item.key],0);
  const target=(cycle?.targets[item.key]??0)*days.length/Math.max(1,data.days.length);
  return {name:item.label,percent:percentage(sold,target),sold,target};
 });
 const productivity=people.flatMap(person=>{
  const rows=days.filter(day=>day.closed&&day.actual).flatMap(day=>day.sellers.filter(row=>row.id===person.id&&row.minutes!==null&&row.minutes>0));
  const minutes=rows.reduce((sum,row)=>sum+(row.minutes??0),0);
  return minutes?[{name:person.name,value:rows.reduce((sum,row)=>sum+row.actual[metric],0)*60/minutes}]:[];
 }).sort((a,b)=>b.value-a.value);
 const averages=weekdayAverages(days,metric);
 const forecast=data.days.map((day,index)=>{
  const completed=day.date<data.today||day.date===data.today&&day.closed;
  const elapsedDays=data.days.slice(0,index+1).filter(item=>item.date<data.today||item.date===data.today&&item.closed);
  const running=elapsedDays.reduce((sum,item)=>sum+(item.actual?.[metric]??0),0);
  return {date:dateLabel(day.date),goal:cycle?.targets[metric]??null,projection:completed?projectedClose(running,elapsedDays.length,data.days.length):null};
 });
 const axis={fontSize:10,fill:"#64748b"};
 const field="h-10 min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700";
 return <div className="w-full min-w-0 space-y-4">
  <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
   <h1 className="text-lg font-semibold text-slate-900">Gráficos de venta</h1><p className="mt-1 text-xs text-slate-500">Seguimiento comercial, contribución del equipo y tendencias.</p>
   <div className="mt-3 flex flex-wrap items-end gap-2">
    <form method="get" className="flex min-w-0 flex-wrap items-end gap-2">
     <label className="min-w-0"><span className="mb-1 block text-xs text-slate-500">Ciclo comercial</span><select name="ciclo" defaultValue={cycle?.id??""} className={field+" max-w-full"}>{data.cycles.map(item=><option key={item.id} value={item.id}>{item.start} – {item.end}</option>)}</select></label>
     <button className="h-10 rounded-lg bg-indigo-600 px-3 text-sm font-semibold text-white" type="submit">Ver ciclo</button>
    </form>
    {cycle?<><label><span className="mb-1 block text-xs text-slate-500">Periodo</span><select value={week} onChange={e=>setWeek(Number(e.target.value))} className={field}><option value={0}>Ciclo completo</option>{Array.from({length:Math.ceil(data.days.length/7)},(_,i)=><option key={i} value={i+1}>Semana {i+1}</option>)}</select></label><label><span className="mb-1 block text-xs text-slate-500">Indicador</span><select value={metric} onChange={e=>setMetric(e.target.value as Metric)} className={field}>{metrics.map(item=><option key={item.key} value={item.key}>{item.label}</option>)}</select></label></>:null}
   </div>
  </section>
  {data.error?<Empty text={data.error}/>:!cycle?<Empty text="No hay ciclos comerciales registrados."/>:<>
  <div className="grid gap-2 sm:grid-cols-3">
   {[["Venta confirmada",money(actual)],["Cuotas diarias asignadas",money(quota)],["Días con cuota",registered+"/"+days.length]].map(([label,value])=><div key={label} className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-lg font-bold tabular-nums text-slate-900">{value}</p></div>)}
  </div>
  <div className="grid min-w-0 gap-4 xl:grid-cols-2">
   <Panel wide title={"1. Cuota diaria vs. venta real · "+metricName} description="Detecta días por encima o por debajo de su cuota. Fechas sin cuota o sin jornada no se convierten en ceros.">
    <Plot><ResponsiveContainer width="100%" height="100%"><LineChart data={daily}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="date" tick={axis} minTickGap={16}/><YAxis tick={axis} tickFormatter={short} width={52}/><Tooltip formatter={v=>fmt(v)}/><Legend/><Line type="linear" dataKey="quota" name="Cuota diaria" stroke="#94a3b8" strokeWidth={2} strokeDasharray="5 4" dot={{r:3}}/><Line type="linear" dataKey="sales" name="Venta real" stroke="#4f46e5" strokeWidth={2.5} dot={{r:3}}/></LineChart></ResponsiveContainer></Plot>
   </Panel>
   <Panel wide title={"2. Aporte diario por colaborador · "+metricName} description="Compara ventas, participación sobre el total o cumplimiento de la cuota personal asignada en la jornada.">
    <div className="mt-3 flex flex-wrap gap-2">{([["money","Venta S/"],["share","Aporte %"],["compliance","Cumplimiento %"]] as const).map(([key,label])=><button key={key} type="button" aria-pressed={mode===key} onClick={()=>setMode(key)} className={"rounded-md px-3 py-2 text-xs font-semibold "+(mode===key?"bg-indigo-100 text-indigo-700":"bg-slate-100 text-slate-600")}>{label}</button>)}</div>
    <div className="mt-2 flex flex-wrap gap-1">{people.map(person=>{const color=palette[data.people.findIndex(p=>p.id===person.id)%palette.length];return <button key={person.id} type="button" aria-pressed={!hidden.includes(person.id)} onClick={()=>setHidden(current=>current.includes(person.id)?current.filter(id=>id!==person.id):[...current,person.id])} className={"inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-xs "+(hidden.includes(person.id)?"opacity-40":"")}><span className="size-2 rounded-full" style={{background:color}}/>{person.name}</button>;})}</div>
    {people.length?<Plot><ResponsiveContainer width="100%" height="100%"><LineChart data={individual}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="date" tick={axis} minTickGap={16}/><YAxis tick={axis} tickFormatter={n=>pct?n+"%":short(n)} width={52}/><Tooltip formatter={v=>fmt(v,pct)}/>{mode==="compliance"?<ReferenceLine y={100} stroke="#94a3b8" strokeDasharray="4 4"/>:null}{people.filter(person=>!hidden.includes(person.id)).map(person=><Line key={person.id} type="linear" dataKey={person.id} name={person.name} stroke={palette[data.people.findIndex(p=>p.id===person.id)%palette.length]} strokeWidth={2} dot={{r:2}}/>)}</LineChart></ResponsiveContainer></Plot>:<Empty/>}
   </Panel>
   <Panel title="3. Cumplimiento acumulado" description="Suma ventas y cuotas diarias registradas dentro del periodo; no presupone metas para días sin cuota.">
    <Plot><ResponsiveContainer width="100%" height="100%"><LineChart data={cumulative}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="date" tick={axis} minTickGap={16}/><YAxis tick={axis} tickFormatter={short} width={52}/><Tooltip formatter={v=>fmt(v)}/><Legend/><Line dataKey="quota" name="Cuota acumulada" stroke="#94a3b8" strokeDasharray="5 4" dot={false}/><Line dataKey="sales" name="Venta acumulada" stroke="#4f46e5" strokeWidth={2.5} dot={false}/></LineChart></ResponsiveContainer></Plot>
   </Panel>
   <Panel title="4. Cumplimiento por categoría" description={week?"Meta mensual prorrateada por días del periodo.":"Venta confirmada frente a meta del ciclo por categoría."}>
    <Plot><ResponsiveContainer width="100%" height="100%"><BarChart data={category}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="name" tick={axis}/><YAxis tick={axis} tickFormatter={n=>n+"%"} width={48}/><Tooltip formatter={v=>fmt(v,true)}/><ReferenceLine y={100} stroke="#64748b" strokeDasharray="4 4"/><Bar dataKey="percent" name="Cumplimiento" fill="#4f46e5" radius={[4,4,0,0]}/></BarChart></ResponsiveContainer></Plot>
   </Panel>
   <Panel title={"5. Productividad por hora PDV · "+metricName} description="Ventas por hora programada en jornadas cerradas con minutos PDV registrados. No representa horas de asistencia efectiva.">
    {productivity.length?<Plot><ResponsiveContainer width="100%" height="100%"><BarChart data={productivity} layout="vertical" margin={{left:5,right:12}}><CartesianGrid strokeDasharray="3 3" horizontal={false}/><XAxis type="number" tick={axis} tickFormatter={short}/><YAxis type="category" dataKey="name" tick={axis} width={100}/><Tooltip formatter={v=>fmt(v)}/><Bar dataKey="value" name="Venta por hora PDV" fill="#0d9488" radius={[0,4,4,0]}/></BarChart></ResponsiveContainer></Plot>:<Empty text="Sin jornadas cerradas con horas PDV registradas."/>}
   </Panel>
   <Panel title={"6. Rendimiento por día de la semana · "+metricName} description="Venta promedio de las jornadas cerradas por día de la semana en el periodo seleccionado.">
    <Plot><ResponsiveContainer width="100%" height="100%"><BarChart data={averages}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="day" tick={axis}/><YAxis tick={axis} tickFormatter={short} width={52}/><Tooltip formatter={v=>fmt(v)}/><Bar dataKey="average" name="Venta promedio" fill="#2563eb" radius={[4,4,0,0]}/></BarChart></ResponsiveContainer></Plot>
   </Panel>
   <Panel wide title={"7. Proyección de cierre comercial · "+metricName} description="Ciclo completo, independientemente de la semana seleccionada. Extrapolación lineal del ritmo de ventas por día calendario transcurrido; excluye el día actual si aún no cerró. No es una garantía de resultado.">
    <Plot><ResponsiveContainer width="100%" height="100%"><LineChart data={forecast}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="date" tick={axis} minTickGap={16}/><YAxis tick={axis} tickFormatter={short} width={52}/><Tooltip formatter={v=>fmt(v)}/><Legend/><Line dataKey="goal" name="Meta del ciclo" stroke="#94a3b8" strokeDasharray="5 4" dot={false}/><Line dataKey="projection" name="Proyección" stroke="#0d9488" strokeWidth={2.5} dot={{r:2}}/></LineChart></ResponsiveContainer></Plot>
   </Panel>
  </div></>}
 </div>;
}
