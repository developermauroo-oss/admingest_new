export function packCalendarShifts<T extends { startMinute: number; endMinute: number }>(shifts: T[]) {
  const laneEnds: number[] = [];
  const packed = [...shifts].sort((a,b)=>a.startMinute-b.startMinute || b.endMinute-a.endMinute).map(shift=>{
    let lane=laneEnds.findIndex(end=>end<=shift.startMinute);
    if(lane===-1) lane=laneEnds.length;
    laneEnds[lane]=shift.endMinute;
    return {...shift,lane};
  });
  return {shifts:packed, lanes:Math.max(1,laneEnds.length)};
}
