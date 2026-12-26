"use client";
import { ResponsiveContainer,BarChart,Bar,LineChart,Line,XAxis,YAxis,CartesianGrid,Tooltip,Legend } from "recharts";
type Day={label:string;date:string;total:number;amt:number;quota:number|null;transactions:number};
const fmt=(value:number)=>value.toLocaleString("es-PE",{style:"currency",currency:"PEN",maximumFractionDigits:0});
const short=(value:number)=>new Intl.NumberFormat("es-PE",{notation:"compact",maximumFractionDigits:1}).format(value);
const axis={fontSize:10,fill:"#64748b"};
export function DashboardTrend({days,mode}:{days:Day[];mode:"total"|"quota"}){
 return <div className="h-64 min-w-0 w-full"><ResponsiveContainer width="100%" height="100%">
 {mode==="total"?<BarChart data={days}><CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e2e8f0"/><XAxis dataKey="label" tick={axis} minTickGap={18}/><YAxis tick={axis} tickFormatter={short} width={48}/><Tooltip formatter={v=>fmt(Number(v))}/><Bar dataKey="total" name="Venta total" fill="#4f46e5" radius={[4,4,0,0]} maxBarSize={30}/></BarChart>:<LineChart data={days}><CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e2e8f0"/><XAxis dataKey="label" tick={axis} minTickGap={18}/><YAxis tick={axis} tickFormatter={short} width={48}/><Tooltip formatter={v=>fmt(Number(v))}/><Legend/><Line dataKey="amt" name="AMT real" stroke="#4f46e5" strokeWidth={2.5} dot={{r:2}}/><Line dataKey="quota" name="Cuota AMT" stroke="#94a3b8" strokeDasharray="5 4" strokeWidth={2} dot={{r:2}} connectNulls={false}/></LineChart>}
 </ResponsiveContainer></div>;
}
