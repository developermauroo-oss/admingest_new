import { PhysicalCountView } from "@/features/inventario/components/physical-count-view";
import { listPhysicalCounts } from "@/features/inventario/server/physical-count";

export default async function PhysicalCountPage() {
  const result = await listPhysicalCounts();
  return <PhysicalCountView initialHistory={result.data ?? []} initialError={result.error} />;
}
