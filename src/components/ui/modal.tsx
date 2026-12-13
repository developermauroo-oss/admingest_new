"use client";

import { useId, useRef, useState, type ReactNode, type Ref } from "react";
import { Button } from "@/components/ui/button";
import { useModalEscape } from "@/components/ui/use-modal-escape";

type ModalProps = {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  canClose?: boolean;
  /** Confirm accidental dismissal only for forms that can change data. */
  confirmOnClose?: boolean;
  children: ReactNode;
  maxWidthClassName?: string;
  variant?: "default" | "report";
  role?: "dialog" | "alertdialog";
};

export function useModalDismiss(open: boolean, onClose: () => void, canClose = true, confirmOnClose = false) {
  const [confirming, setConfirming] = useState(false);
  const previousFocus = useRef<HTMLElement | null>(null);

  if ((!open || !confirmOnClose) && confirming) setConfirming(false);

  function requestClose() {
    if (!canClose || confirming) return;
    if (!confirmOnClose) {
      onClose();
      return;
    }
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setConfirming(true);
  }

  function cancelClose() {
    setConfirming(false);
    const target = previousFocus.current;
    requestAnimationFrame(() => target?.focus());
  }

  function confirmClose() {
    setConfirming(false);
    if (canClose) onClose();
  }

  const layerRef = useModalEscape(open, requestClose);
  return {
    layerRef,
    requestClose,
    confirmation: { open: open && confirmOnClose && confirming, onCancel: cancelClose, onConfirm: confirmClose },
  };
}

export function ModalCloseConfirmation({
  open,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const layerRef = useModalEscape(open, onCancel);
  if (!open) return null;

  return (
    <ModalFrame
      layerRef={layerRef}
      role="alertdialog"
      title="¿Cerrar esta ventana?"
      description="Puedes volver a la ventana o confirmar el cierre."
      maxWidthClassName="max-w-sm"
      onClose={onCancel}
      onDismiss={onCancel}
    >
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onCancel}>No</Button>
        <Button autoFocus onClick={onConfirm}>Sí, cerrar</Button>
      </div>
    </ModalFrame>
  );
}

export function Modal({ open, onClose, canClose = true, confirmOnClose = false, ...props }: ModalProps) {
  const { layerRef, requestClose, confirmation } = useModalDismiss(open, onClose, canClose, confirmOnClose);
  if (!open) return null;

  return (
    <>
      <ModalFrame
        {...props}
        layerRef={layerRef}
        inactive={confirmation.open}
        onClose={requestClose}
        onDismiss={requestClose}
      />
      <ModalCloseConfirmation {...confirmation} />
    </>
  );
}

function ModalFrame({
  title,
  description,
  onClose,
  children,
  maxWidthClassName = "max-w-2xl",
  variant = "default",
  role = "dialog",
  layerRef,
  inactive,
  onDismiss,
}: Omit<ModalProps, "open"> & {
  layerRef: Ref<HTMLDivElement>;
  inactive?: boolean;
  onDismiss: () => void;
}) {
  const titleId = useId();
  const descriptionId = useId();

  const report = variant === "report";

  return (
    <div
      ref={layerRef}
      data-modal-layer
      inert={inactive}
      className="fixed inset-0 z-[70] grid place-items-center bg-slate-950/40 p-4 backdrop-blur-[2px]"
      role={role}
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={!report && description ? descriptionId : undefined}
    >
      <button
        type="button"
        aria-label="Salir de la ventana"
        tabIndex={-1}
        className="absolute inset-0"
        onMouseDown={(event) => event.preventDefault()}
        onClick={onDismiss}
      />
      <section
        className={
          "relative z-10 max-h-[90vh] w-full rounded-xl border border-slate-200 bg-white shadow-[0_20px_60px_rgba(15,23,42,0.18)] " +
          (report ? "overflow-hidden " : "overflow-y-auto p-5 ") +
          maxWidthClassName
        }
      >
        {report ? (
          <>
            <div className="flex min-h-12 items-center justify-between gap-4 bg-[#203c87] px-4 py-2 text-white">
              <h2 id={titleId} className="text-lg font-bold uppercase tracking-tight">
                {title}
              </h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar reporte"
                className="grid size-8 shrink-0 place-items-center rounded-md text-white/80 transition hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="size-5" stroke="currentColor" strokeWidth="1.8">
                  <path strokeLinecap="round" d="M5 5l14 14M19 5L5 19" />
                </svg>
              </button>
            </div>
            <div className="max-h-[calc(90vh-3rem)] overflow-y-auto p-4">
              {children}
            </div>
          </>
        ) : (
          <>
            <div className="mb-5">
              <h2 id={titleId} className="text-lg font-semibold text-slate-900">
                {title}
              </h2>
              {description ? (
                <p id={descriptionId} className="mt-1 text-sm leading-6 text-slate-500">{description}</p>
              ) : null}
            </div>
            {children}
          </>
        )}
      </section>
    </div>
  );
}
