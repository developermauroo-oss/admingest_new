import { cn } from "@/lib/utils";
import { faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

type ActionState = {
  ok: boolean;
  message: string;
};

export function ActionMessage({
  state,
  className,
  tone = state.ok ? "success" : "error",
}: {
  state: ActionState;
  className?: string;
  tone?: "success" | "error" | "warning";
}) {
  if (!state.message) return null;

  return (
    <div
      role={tone === "success" ? "status" : "alert"}
      className={cn(
        "rounded-[9px] border px-4 py-3 text-sm",
        tone === "success"
          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
          : tone === "warning"
            ? "flex items-start gap-2 border-amber-200 bg-amber-50 text-amber-900"
            : "border-rose-200 bg-rose-50 text-rose-700",
        className,
      )}
    >
      {tone === "warning" ? (
        <FontAwesomeIcon icon={faTriangleExclamation} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
      ) : null}
      {state.message}
    </div>
  );
}
