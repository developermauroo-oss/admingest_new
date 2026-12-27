"use client";
import { ResponsiveContainer,BarChart,Bar,LineChart,Line,XAxis,YAxis,CartesianGrid,Tooltip,Legend } from "recharts";
type Day={label:string;date:string;total:number;amt:number;quota:number|null;transactions:number};
const fmt=(value:number)=>value.toLocaleString("es-PE",{style:"currency",currency:"PEN",maximumFractionDigits:0});
const short=(value:number)=>new Intl.NumberFormat("es-PE",{notation:"compact",maximumFractionDigits:1}).format(value);
const axis={fontSize:10,fill:"#64748b"};
function QuotaTooltip({day}:{day:Day}){
 const cuota=day.quota!==null&&day.quota>0?day.quota:null;
 const avance=cuota===null?0:day.amt/cuota*100;
 const color=avance>=100?"text-emerald-600":avance>=80?"text-amber-600":"text-rose-600";
 return <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs shadow-lg">
  <p className="mb-1 font-semibold text-slate-800">{day.label}</p>
  <p className="text-indigo-600">AMT real: <strong>{fmt(day.amt)}</strong></p>
  {cuota===null?<p className="text-slate-500">Sin cuota este día</p>:<>
   <p className="text-amber-600">Cuota: <strong>{fmt(cuota)}</strong></p>
   <p className={"mt-1 border-t border-slate-100 pt-1 font-semibold "+color}>{avance.toLocaleString("es-PE",{maximumFractionDigits:1})}% · {day.amt>=cuota?"superó por "+fmt(day.amt-cuota):"faltó "+fmt(cuota-day.amt)}</p>
  </>}
 </div>;
}
export function DashboardTrend({days,mode}:{days:Day[];mode:"total"|"quota"}){
 return <div className="h-64 min-w-0 w-full"><ResponsiveContainer width="100%" height="100%">
 {mode==="total"?<BarChart data={days}><CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e2e8f0"/><XAxis dataKey="label" tick={axis} minTickGap={18}/><YAxis tick={axis} tickFormatter={short} width={48}/><Tooltip formatter={v=>fmt(Number(v))}/><Bar dataKey="total" name="Venta total" fill="#4f46e5" radius={[4,4,0,0]} maxBarSize={30}/></BarChart>:<LineChart data={days}><CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e2e8f0"/><XAxis dataKey="label" tick={axis} minTickGap={18}/><YAxis tick={axis} tickFormatter={short} width={48}/><Tooltip content={({active,payload})=>active&&payload?.length?<QuotaTooltip day={payload[0].payload as Day}/>:null}/><Legend wrapperStyle={{fontSize:12}}/><Line dataKey="amt" name="AMT real" stroke="#4f46e5" strokeWidth={2.5} dot={{r:2}} activeDot={{r:5}}/><Line dataKey="quota" name="Cuota AMT" stroke="#f59e0b" strokeDasharray="5 4" strokeWidth={2} dot={{r:2}} connectNulls={false}/></LineChart>}
 </ResponsiveContainer></div>;
}