export type EmployeeColor = { accent: string; fill: string; row: string; text: string };
const PALETTE: EmployeeColor[] = [
  {
    "accent": "#2563EB",
    "fill": "#DBEAFE",
    "row": "#EFF6FF",
    "text": "#1E3A8A"
  },
  {
    "accent": "#0D9488",
    "fill": "#CCFBF1",
    "row": "#F0FDFA",
    "text": "#134E4A"
  },
  {
    "accent": "#9333EA",
    "fill": "#F3E8FF",
    "row": "#FAF5FF",
    "text": "#581C87"
  },
  {
    "accent": "#CA8A04",
    "fill": "#FEF3C7",
    "row": "#FFFBEB",
    "text": "#78350F"
  },
  {
    "accent": "#16A34A",
    "fill": "#DCFCE7",
    "row": "#F0FDF4",
    "text": "#14532D"
  },
  {
    "accent": "#DB2777",
    "fill": "#FCE7F3",
    "row": "#FDF2F8",
    "text": "#831843"
  },
  {
    "accent": "#4F46E5",
    "fill": "#E0E7FF",
    "row": "#EEF2FF",
    "text": "#312E81"
  },
  {
    "accent": "#EA580C",
    "fill": "#FFEDD5",
    "row": "#FFF7ED",
    "text": "#7C2D12"
  },
  {
    "accent": "#0891B2",
    "fill": "#CFFAFE",
    "row": "#ECFEFF",
    "text": "#164E63"
  },
  {
    "accent": "#65A30D",
    "fill": "#ECFCCB",
    "row": "#F7FEE7",
    "text": "#365314"
  },
  {
    "accent": "#A21CAF",
    "fill": "#FAE8FF",
    "row": "#FDF4FF",
    "text": "#701A75"
  },
  {
    "accent": "#475569",
    "fill": "#E2E8F0",
    "row": "#F8FAFC",
    "text": "#1E293B"
  }
];
export const DEFAULT_EMPLOYEE_COLOR = PALETTE[0];

export function assignEmployeeColors(ids: string[]): Map<string, EmployeeColor>{
  const result = new Map<string, EmployeeColor>(), occupied = new Set<number>();
  for(const id of [...new Set(ids)].sort()){
    let hash=2166136261;
    for(let i=0;i<id.length;i++) hash=Math.imul(hash^id.charCodeAt(i),16777619)>>>0;
    let index=hash%PALETTE.length;
    if(occupied.size<PALETTE.length){
      while(occupied.has(index)) index=(index+1)%PALETTE.length;
      occupied.add(index);
      result.set(id,PALETTE[index]);
    }else{
      const hue=(hash%360+137.508*(result.size-PALETTE.length))%360;
      result.set(id,{accent:`hsl(${hue} 65% 38%)`,fill:`hsl(${hue} 75% 89%)`,row:`hsl(${hue} 75% 96%)`,text:`hsl(${hue} 65% 22%)`});
    }
  }
  return result;
}

export const SHIFT_COLORS: Record<string, { label: string; color: string; fill: string }> = {
  "A": {
    "label": "Apertura",
    "color": "#075985",
    "fill": "#E0F2FE"
  },
  "C": {
    "label": "Cierre",
    "color": "#6D28D9",
    "fill": "#EDE9FE"
  },
  "AC": {
    "label": "Apertura y cierre",
    "color": "#92400E",
    "fill": "#FDE68A"
  },
  "P": {
    "label": "Personalizado",
    "color": "#3730A3",
    "fill": "#E0E7FF"
  },
  "D": {
    "label": "Descanso",
    "color": "#475569",
    "fill": "#E2E8F0"
  },
  "VAC": {
    "label": "Vacaciones",
    "color": "#115E59",
    "fill": "#CCFBF1"
  },
  "F": { "label": "Feriado", "color": "#9A3412", "fill": "#FFEDD5" },
  "LIC": {
    "label": "Licencia",
    "color": "#475569",
    "fill": "#F1F5F9"
  }
};
export function shiftColor(kind: string) { return SHIFT_COLORS[kind] ?? SHIFT_COLORS.P; }
