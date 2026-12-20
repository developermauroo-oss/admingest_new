import { quotaDateOffset } from "@/features/cuotas/domain/daily-quota-dates";
import type { SalesQuotas } from "@/features/ventas/domain/types";

export type Metric = keyof SalesQuotas;
export type Category = "hhpFp" | "hhpMass" | "tabs" | "acc" | "laminas" | "scPlus";
export type CategoryValues = Record<Category,number>;
export type ChartCycle = { id:string; start:string; end:string; targets:CategoryValues & {amt:number} };
export type SellerDay = { id:string; actual:SalesQuotas; target:SalesQuotas|null; minutes:number|null };
export type ChartDay = { date:string; closed:boolean; actual:SalesQuotas|null; quota:SalesQuotas|null; categories:CategoryValues; sellers:SellerDay[] };
export type SalesChartsData = { today:string; cycles:ChartCycle[]; cycle:ChartCycle|null; days:ChartDay[]; people:{id:string;name:string}[]; error?:string };
export const categories: {key:Category;label:string}[] = [
 {key:"hhpFp",label:"FP"},{key:"hhpMass",label:"MASS"},{key:"tabs",label:"TABS"},{key:"acc",label:"ACC"},{key:"laminas",label:"Láminas"},{key:"scPlus",label:"SC+"}
];
export const emptyQuotas = ():SalesQuotas => ({amt:0,laminas:0,scPlus:0});
export const emptyCategories = ():CategoryValues => ({hhpFp:0,hhpMass:0,tabs:0,acc:0,laminas:0,scPlus:0});
export function cycleDates(start:string,end:string) {
 const result:string[]=[];
 for(let day=start;day<=end && result.length<35;day=quotaDateOffset(day,1)) result.push(day);
 return result;
}
export function percentage(actual:number,target:number) {return target>0?actual/target*100:null;}
export function contribution(actual:number,total:number) {return percentage(actual,total);}
export function projectedClose(actual:number,elapsed:number,total:number) {return elapsed>0?actual/elapsed*total:null;}
export function dateLabel(date:string) {return date.slice(8,10)+"/"+date.slice(5,7);}
export function cumulativeSeries(days:ChartDay[],metric:Metric) {
 let target=0, actual=0;
 return days.map(day=>{
  if(day.quota)target+=day.quota[metric];
  if(day.actual)actual+=day.actual[metric];
  return {date:dateLabel(day.date),quota:day.quota?target:null,sales:day.actual?actual:null};
 });
}
export function weekdayAverages(days:ChartDay[],metric:Metric) {
 const groups=Array.from({length:7},(_,i)=>({day:["Lun","Mar","Mié","Jue","Vie","Sáb","Dom"][i],total:0,count:0}));
 for(const day of days) {
  if(!day.closed||!day.actual)continue;
  const index=(new Date(day.date+"T00:00:00Z").getUTCDay()+6)%7;
  groups[index].total+=day.actual[metric];groups[index].count++;
 }
 return groups.map(group=>({day:group.day,average:group.count?group.total/group.count:null,count:group.count}));
}
