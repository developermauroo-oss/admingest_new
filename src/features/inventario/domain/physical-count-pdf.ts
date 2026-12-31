import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { reconcileCount, summarizeCountLocations, LOCATION_LABELS, type CountSession, type CountLine } from "./physical-count";

export async function downloadPhysicalCountPdf(session:CountSession) {
  const f=session.finalization;
  if(session.status!=="closed" || !f) throw new Error("Inventario no finalizado");
  const pdf=await PDFDocument.create();
  const normal=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink=rgb(.13,.18,.27), muted=rgb(.35,.41,.49), navy=rgb(.12,.19,.37);
  const W=595.28,H=841.89,M=40,CW=W-2*M;
  // Helvetica estándar usa WinAnsi; conservar caracteres compatibles y sustituir los demás.
  const safe=(value:string,font:PDFFont=normal)=>Array.from(value.normalize("NFC")).map(c=>{try{font.encodeText(c);return c;}catch{return "?";}}).join("");
  const date=(value:string)=>new Date(value).toLocaleString("es-PE",{timeZone:"America/Lima"});
  let page=pdf.addPage([W,H]), y=H-M;
  const line=(value:string,x:number,yy:number,size=10,font=normal,color=ink)=>page.drawText(safe(value,font),{x,y:yy,size,font,color});
  const pageHeader=()=>{
    line("SAMSUNG  /  KIO37",M,H-32,10,bold,navy);
    line("CONTEO FÍSICO  |  "+session.id.slice(0,8),W-205,H-32,9,normal,muted);
    page.drawLine({start:{x:M,y:H-43},end:{x:W-M,y:H-43},color:navy,thickness:1});
    y=H-65;
  };
  pageHeader();
  const ensure=(height:number)=>{if(y-height<54){page=pdf.addPage([W,H]);pageHeader();}};
  function wrap(value:string,width:number,size:number,font:PDFFont){
    const out:string[]=[];
    for(const para of value.replace(/\r/g,"").split("\n")){
      let current="";
      for(const word of safe(para,font).split(/\s+/)){
        if(!word)continue;
        const candidate=current?current+" "+word:word;
        if(font.widthOfTextAtSize(candidate,size)<=width){current=candidate;continue;}
        if(current){out.push(current);current="";}
        for(const char of word){
          if(font.widthOfTextAtSize(current+char,size)>width && current){out.push(current);current="";}
          current+=char;
        }
      }
      out.push(current);
    }
    return out;
  }
  function paragraph(value:string,size=10,font=normal,color=ink){
    for(const text of wrap(value,CW,size,font)){ensure(size+5);line(text,M,y,size,font,color);y-=size+5;}
  }
  function section(title:string){ensure(37);y-=8;line(title,M,y,12,bold,navy);y-=19;}
  const global=reconcileCount(session.baseline,session.scans,true);
  const local=reconcileCount(session.baseline,session.scans);
  const totals=global.totals;
  paragraph("CONSTANCIA DE CONTEO FÍSICO",20,bold,navy);y-=3;
  paragraph("Identificador: "+session.id,9,normal,muted);
  paragraph("Inicio: "+date(session.created_at)+"   |   Cierre físico: "+date(session.closed_at??session.created_at),9);
  paragraph("Finalización: "+date(f.finalized_at),9);
  paragraph("Encargado: "+f.responsible_name);paragraph("Supervisor: "+f.supervisor_name);
  section("Resumen general");
  const stats=[["Sistema",totals.expected],["Contadas",totals.counted],["Conciliadas",totals.matched],["Faltantes",totals.missing],["Sobrantes",totals.surplus]] as const;
  ensure(55);const bw=CW/stats.length;
  stats.forEach(([label,n],i)=>{const x=M+i*bw;page.drawRectangle({x:x+1,y:y-42,width:bw-3,height:48,color:rgb(.94,.96,.98)});line(label,x+6,y-8,9,normal,muted);line(String(n),x+6,y-30,17,bold,ink);});y-=57;
  paragraph("No identificadas: "+totals.unknown+" (incluidas en sobrantes).",9,normal,muted);
  section("Resumen por almacén");
  const xs=[M+5,M+222,M+295,M+365,M+440];
  function row(values:string[],head=false){ensure(24);if(head)page.drawRectangle({x:M,y:y-7,width:CW,height:20,color:rgb(.92,.94,.97)});values.forEach((value,i)=>line(value,xs[i],y,9,head?bold:normal));y-=22;}
  row(["Almacén","Sistema","Contadas","Faltantes","Sobrantes"],true);
  for(const r of summarizeCountLocations(local.lines)) row([LOCATION_LABELS[r.location],String(r.expected),String(r.counted),String(r.missing),String(r.surplus)]);
  paragraph("Las ubicaciones son las registradas en el sistema, no una verificación física. Los SKU con ubicación ambigua se muestran aparte.",9,normal,muted);
  function differences(title:string,lines:CountLine[],showLocation:boolean){
    section(title);
    const diff=lines.filter(r=>r.expected!==r.counted).sort((a,b)=>a.name.localeCompare(b.name,"es")||a.code.localeCompare(b.code));
    if(!diff.length){paragraph("Sin diferencias.");return;}
    for(const r of diff){
      ensure(47);
      paragraph(r.name,10,bold);
      paragraph((showLocation?LOCATION_LABELS[r.location]+" | ":"")+r.kind.toUpperCase()+": "+r.code+(r.sku && r.kind==="imei"?" | SKU: "+r.sku:""),9);
      paragraph("Sistema: "+r.expected+"  |  Contadas: "+r.counted+"  |  "+(r.expected>r.counted?"Faltante: "+(r.expected-r.counted):"Sobrante: "+(r.counted-r.expected)),9);
      y-=5;
    }
  }
  differences("Diferencias globales por código",global.lines,false);
  if(local.lines.some(r=>r.expected!==r.counted))differences("Diferencias por almacén (referencia)",local.lines,true);
  section("Observaciones");paragraph(f.observations);
  ensure(95);y-=35;
  page.drawLine({start:{x:M,y},end:{x:M+225,y},color:muted});
  page.drawLine({start:{x:W-M-225,y},end:{x:W-M,y},color:muted});
  y-=13;line("Firma del encargado",M,y,9);line("Firma del supervisor",W-M-225,y,9);
  const pages=pdf.getPages();pages.forEach((p,i)=>p.drawText("Constancia administrativa  |  Página "+(i+1)+" de "+pages.length,{x:M,y:26,size:8,font:normal,color:muted}));
  const bytes=await pdf.save();
  const blob=new Blob([new Uint8Array(bytes)],{type:"application/pdf"});
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");a.href=url;a.download="constancia-inventario-"+session.id.slice(0,8)+".pdf";a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
