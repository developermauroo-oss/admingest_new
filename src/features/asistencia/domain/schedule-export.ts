import * as XLSX from "xlsx";

type Shift = { kind: string; start?: string; end?: string; minutes: number };
type Person = { name: string; document: string; role: string; shifts: Shift[]; capaMinutes: number; totalMinutes: number; extraMinutes: number; missingMinutes: number };
export type ScheduleExport = { storeName: string; storeCode: string; dates: string[]; holidays?: string[]; employees: Person[] };

export function weekNumber(date: string) {
  const day = new Date(date + "T00:00:00Z");
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const yearStart = Date.UTC(day.getUTCFullYear(),0,1);
  return Math.ceil(((day.getTime()-yearStart)/86400000+1)/7);
}
export function displayClock(value: string) {
  const [hour, minute] = value.split(":").map(Number);
  return (hour % 12 || 12) + ":" + String(minute).padStart(2,"0") + (hour >= 12 && hour !== 24 ? " PM" : " AM");
}
function displayShift(shift: Shift) {
  if (shift.start && shift.end && ["A","C","AC","P"].includes(shift.kind)) return displayClock(shift.start) + " - " + displayClock(shift.end);
  return shift.kind === "F" ? "FERIADO" : shift.kind;
}
const hours = (minutes: number) => Number((minutes/60).toFixed(2));
const isSupervisor = (person: Person) => /supervisor/i.test(person.role);
const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";

// SheetJS CE creates the workbook and ZIP. Apply explicit OOXML cell styles,
// because CE does not serialize custom font/fill/border styling.
const STYLE_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="' + NS + '">' +
  '<fonts count="4">' +
  '<font><sz val="10"/><name val="Arial"/><color rgb="FF000000"/></font>' +
  '<font><b/><sz val="10"/><name val="Arial"/><color rgb="FF000000"/></font>' +
  '<font><b/><sz val="10"/><name val="Arial"/><color rgb="FFFFFFFF"/></font>' +
  '<font><b/><sz val="10"/><name val="Arial"/><color rgb="FFB91C1C"/></font>' +
  '</fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  ['FF08245B','FFD9E7F2','FFFFE89C'].map(rgb => '<fill><patternFill patternType="solid"><fgColor rgb="'+rgb+'"/><bgColor indexed="64"/></patternFill></fill>').join("") +
  '</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>' +
  ['left','right','top','bottom'].map(side=>'<'+side+' style="thin"><color rgb="FF000000"/></'+side+'>').join("") +
  '<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="12"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  [
    [2,2,"center"], // 1 week
    [1,3,"center"], // 2 day headers
    [1,3,"left"],   // 3 store headers
    [1,0,"left"],   // 4 employee data
    [0,0,"center"], // 5 shift
    [1,4,"left"],   // 6 supervisor data
    [0,4,"center"], // 7 supervisor shift
    [3,0,"center"], // 8 day off
    [3,4,"center"], // 9 supervisor day off
    [0,0,"right"],  // 10 hours
    [1,0,"right"],  // 11 totals
  ].map(([font,fill,align])=>'<xf numFmtId="0" fontId="'+font+'" fillId="'+fill+'" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="'+align+'" vertical="center"/></xf>').join("") +
  '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

export function buildScheduleWorkbook(data: ScheduleExport) {
  if (data.dates.length !== 7 || data.employees.some(person => person.shifts.length !== 7)) throw new Error("Semana incompleta");
  const people = [...data.employees].sort((a,b)=>Number(isSupervisor(b))-Number(isSupervisor(a)));
  const rows: (string|number)[][] = [];
  const styles = new Map<string,number>();
  const merges: XLSX.Range[] = [];
  function put(values: (string|number)[], styleIds: number[]) {
    const r = rows.length;
    rows.push(values);
    styleIds.forEach((style,c)=>{ if(style) styles.set(XLSX.utils.encode_cell({r,c}),style); });
    return r;
  }
  function block(kind: "time"|"code") {
    const first = put(["","","","W"+weekNumber(data.dates[0]),"","","","","","","H"],[0,0,0,1,1,1,1,1,1,1,1]);
    merges.push({s:{r:first,c:3},e:{r:first,c:9}});
    merges.push({s:{r:first,c:10},e:{r:first+2,c:10}});
    put([data.storeName.toUpperCase()+" ("+people.length+")","","","L","M","M","J","V","S","D",""],[3,0,0,2,2,2,2,2,2,2,1]);
    put([data.storeCode.toUpperCase(),"DNI / CE","CARGO",...data.dates.map(date=>date.split("-").reverse().join("/") + (data.holidays?.includes(date) ? " · F" : "")),""],[3,3,3,2,2,2,2,2,2,2,1]);
    for(const person of people) {
      const supervisor = isSupervisor(person);
      put([person.name.toUpperCase(),person.document,person.role.toUpperCase(),...person.shifts.map(shift=>kind==="time"?displayShift(shift):shift.kind),hours(person.shifts.reduce((sum,shift)=>sum+shift.minutes,0))],[
        ...Array(3).fill(supervisor?6:4),
        ...person.shifts.map(shift=>["D","VAC","LIC","F"].includes(shift.kind)?(supervisor?9:8):(supervisor?7:5)),
        5
      ]);
    }
  }
  block("time");
  put([],[]);
  put([],[]);
  block("code");
  put([],[]);
  put(["HORAS EFECTIVAS","","","L","M","M","J","V","S","D","TIENDA","CAPA","TOTAL","EXTRAS","FALTAN"],[3,3,3,...Array(12).fill(2)]);
  for(const person of people) {
    put([person.name.toUpperCase(),person.document,person.role.toUpperCase(),...person.shifts.map(shift=>hours(shift.minutes)),hours(person.shifts.reduce((sum,shift)=>sum+shift.minutes,0)),hours(person.capaMinutes),hours(person.totalMinutes),hours(person.extraMinutes),hours(person.missingMinutes)],[4,4,4,...Array(7).fill(10),...Array(5).fill(11)]);
  }
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet["!merges"] = merges;
  sheet["!cols"] = [{wch:35},{wch:13},{wch:26},...Array.from({length:7},()=>({wch:23})),...Array.from({length:5},()=>({wch:12}))];
  sheet["!rows"] = rows.map(()=>({hpt:15}));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book,sheet,"Horario");
  return {book,styles};
}

type ZipEntry = {content: Uint8Array | number[]; size: number};
type ZipContainer = {FullPaths: string[]; FileIndex: ZipEntry[]};
type CfbApi = {read: (data: Uint8Array, opts: {type: "array"})=>ZipContainer; write: (data: ZipContainer,opts: {type: "array"; fileType:"zip"; compression:boolean})=>ArrayLike<number> | ArrayBuffer};

export function downloadWeeklySchedule(data: ScheduleExport) {
  const {book,styles} = buildScheduleWorkbook(data);
  const cfb = (XLSX as unknown as {CFB: CfbApi}).CFB;
  const zip = cfb.read(new Uint8Array(XLSX.write(book,{type:"array",bookType:"xlsx"})),{type:"array"});
  const encoder = new TextEncoder(), decoder = new TextDecoder();
  function replaceFile(path:string, transform:(xml:string)=>string) {
    const index = zip.FullPaths.findIndex(name=>name.endsWith("/"+path)||name===path);
    if(index<0) throw new Error("Archivo Excel incompleto: "+path);
    const entry = zip.FileIndex[index];
    const content = encoder.encode(transform(decoder.decode(Uint8Array.from(entry.content))));
    entry.content = content;
    entry.size = content.length;
  }
  replaceFile("xl/styles.xml",()=>STYLE_XML);
  replaceFile("xl/worksheets/sheet1.xml",xml=>xml.replace(/<c\b([^>]*?)>/g,(tag:string,attrs:string)=>{
    const address = /\br="([^"]+)"/.exec(attrs)?.[1];
    const style = address ? styles.get(address) : undefined;
    if(!style) return tag;
    const clean = attrs.replace(/\s+s="[^"]*"/g,"");
    return clean.endsWith("/") ? "<c"+clean.slice(0,-1)+' s="'+style+'"/>' : "<c"+clean+' s="'+style+'">';
  }));
  const output = cfb.write(zip,{type:"array",fileType:"zip",compression:true});
  const bytes = output instanceof ArrayBuffer ? new Uint8Array(output) : Uint8Array.from(output);
  const blob = new Blob([bytes.buffer as ArrayBuffer],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "horario-"+(data.storeCode||data.storeName).replace(/[^a-zA-Z0-9-]+/g,"-")+"-W"+weekNumber(data.dates[0])+"-"+data.dates[0]+".xlsx";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
