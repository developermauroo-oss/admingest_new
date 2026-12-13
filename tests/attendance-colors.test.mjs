import assert from "node:assert/strict";
import test from "node:test";
import { assignEmployeeColors, shiftColor } from "../src/features/asistencia/domain/schedule-colors.ts";

test("Colores diferentes y estables al reordenar los colaboradores", () => {
 const ids = ["person-3","person-1","person-2","employee-0","employee-1","employee-2","employee-3","employee-4","employee-5","employee-6","employee-7","employee-8"];
 const first=assignEmployeeColors(ids), second=assignEmployeeColors([...ids].reverse());
 assert.equal(new Set([...first.values()].map(color=>color.accent)).size,ids.length);
 for(const id of ids) assert.deepEqual(first.get(id),second.get(id));
});
test("Los tipos de turno mantienen colores separados",()=>{
 assert.notEqual(shiftColor("A").color,shiftColor("C").color);
 assert.notEqual(shiftColor("C").color,shiftColor("AC").color);
});
