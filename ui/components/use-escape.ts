"use client";
import { useEffect, useRef } from "react";

/** Call `onEscape` when Escape is pressed (dialogs, side panels). */
export function useEscape(onEscape: () => void, active = true) {
  const cb = useRef(onEscape);
  useEffect(() => { cb.current = onEscape; });
  useEffect(() => {
    if (!active) return;
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") cb.current(); }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);
}
