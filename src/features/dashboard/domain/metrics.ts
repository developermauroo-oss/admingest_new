export type DashboardSale={id:string;fecha:string;promotor_id:string;total:number|string};
export type DashboardMetric={fecha:string;promotor_id:string;subtotal:number|string;cantidad:number|string;componente_amt:string;es_sc_plus:boolean;es_lamina:boolean};
export type DashboardQuota={fecha:string;cuota_amt:number|string;cuota_laminas:number|string;cuota_sc_plus:number|string};
export type DashboardJourney=DashboardQuota & {configurada:boolean;estado:string};
export function offsetDay(date:string,offset:number){return new Date(Date.parse(date+"T00:00:00Z")+offset*86400000).toISOString().slice(0,10);}
export function limaDay(date=new Date()){return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Lima",year:"numeric",month:"2-digit",day:"2-digit"}).format(date);}
export function dashboardPeriod(value:unknown){return value==="7"?7:value==="30"?30:14;}
export function aggregateDashboard(date:string,days:number,sales:DashboardSale[],metrics:DashboardMetric[],quotas:DashboardQuota[],journeys:DashboardJourney[],names:Record<string,string>){
 const q=new Map(quotas.map(row=>[row.fecha,row]));
 const j=new Map(journeys.map(row=>[row.fecha,row]));
 const first=offsetDay(date,1-days);
 const daily=Array.from({length:days},(_,i)=>{
  const day=offsetDay(first,i);const journey=j.get(day);const quota=journey?.configurada?journey:q.get(day);
  return {date:day,label:day.slice(8)+"/"+day.slice(5,7),total:0,transactions:0,amt:0,laminas:0,scPlus:0,quota:quota?Number(quota.cuota_amt):null,laminasQuota:quota?Number(quota.cuota_laminas):null,scPlusQuota:quota?Number(quota.cuota_sc_plus):null,configured:Boolean(journey?.configurada),closed:journey?.estado==="cerrada"};
 });
 const byDay=new Map(daily.map(row=>[row.date,row]));
 const sellers=new Map<string,{id:string;name:string;total:number;transactions:number}>();
 for(const sale of sales){
  const day=byDay.get(limaDay(new Date(sale.fecha)));if(!day)continue;
  const amount=Number(sale.total);day.total+=amount;day.transactions++;
  if(day.date===date){const person=sellers.get(sale.promotor_id)??{id:sale.promotor_id,name:names[sale.promotor_id]||"Colaborador",total:0,transactions:0};person.total+=amount;person.transactions++;sellers.set(person.id,person);}
 }
 const categories=new Map<string,{name:string;amount:number;units:number}>();
 for(const row of metrics){
  const day=byDay.get(row.fecha);if(!day)continue;const amount=Number(row.subtotal);
  const component=["HHP_FP","HHP_MASS","TABS","ACC"].includes(row.componente_amt)?row.componente_amt:null;
  if(component)day.amt+=amount;
  if(row.es_lamina)day.laminas+=amount;
  if(row.es_sc_plus)day.scPlus+=amount;
  const category=row.es_sc_plus?"SC+":row.es_lamina?"Láminas":component==="HHP_FP"?"HHP Premium":component==="HHP_MASS"?"HHP Mass":component==="TABS"?"Tablets":component==="ACC"?"ACC + WEA":"Otros";
  const current=categories.get(category)??{name:category,amount:0,units:0};current.amount+=amount;current.units+=Number(row.cantidad);categories.set(category,current);
 }
 const today=daily[daily.length-1];const yesterday=daily[daily.length-2];
 const total=daily.reduce((s,r)=>s+r.total,0);const transactions=daily.reduce((s,r)=>s+r.transactions,0);
 const quotaDays=daily.filter(r=>r.quota!==null&&r.quota>0);
 const quotaTotal=quotaDays.reduce((s,r)=>s+(r.quota??0),0);const matchedAmt=quotaDays.reduce((s,r)=>s+r.amt,0);
 return {daily,today,yesterday,total,transactions,quotaDays:quotaDays.length,quotaTotal,matchedAmt,sellers:[...sellers.values()].sort((a,b)=>b.total-a.total),categories:[...categories.values()].sort((a,b)=>b.amount-a.amount)};
}
