"use client";

import { useEffect, useRef } from "react";

export function useModalEscape(open: boolean, onClose: () => void) {
  const layerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.repeat || event.isComposing) return;

      let topLayer: HTMLElement | undefined;
      let topZIndex = -Infinity;
      for (const layer of document.querySelectorAll<HTMLElement>("[data-modal-layer]")) {
        const zIndex = Number(getComputedStyle(layer).zIndex) || 0;
        if (zIndex >= topZIndex) {
          topLayer = layer;
          topZIndex = zIndex;
        }
      }

      if (!topLayer || topLayer !== layerRef.current) return;
      event.preventDefault();
      onClose();
    }

    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [open, onClose]);

  return layerRef;
}
