"use client";
import { BarChart, Bar, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import type { stockAlertTrend } from "@/features/inventario/domain/stock-alerts";

export function StockAlertTrendChart({data}: {data:ReturnType<typeof stockAlertTrend>}) {
  return <div className="h-56 min-w-0 w-full">
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{top:10,right:8,bottom:0,left:0}}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0"/>
        <XAxis dataKey="label" tick={{fontSize:10,fill:"#64748b"}} minTickGap={22} tickLine={false} axisLine={false}/>
        <YAxis allowDecimals={false} tick={{fontSize:10,fill:"#64748b"}} width={34} tickLine={false} axisLine={false}/>
        <Tooltip cursor={{fill:"#f1f5f9"}} content={({active,payload})=>{
          if(!active||!payload?.length)return null;
          const row=payload[0].payload as ReturnType<typeof stockAlertTrend>[number];
          return <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs shadow-sm"><p className="text-slate-500">{row.date}{row.date!==row.end?" a "+row.end:""}</p><p className="mt-1 font-semibold text-slate-800">{row.sold} unidades</p></div>;
        }}/>
        <Bar dataKey="sold" name="Vendidos" fill="#4f46e5" radius={[4,4,0,0]} maxBarSize={28}/>
      </BarChart>
    </ResponsiveContainer>
  </div>;
}
