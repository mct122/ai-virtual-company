"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { LazyMotion } from "motion/react";
import { useReducedMotion } from "@/components/board-replay/use-reduced-motion";

// The animation features are a separate chunk, requested once the page is idle after its first
// render (never before it), so they do not compete with the first paint. Until they are in, every
// `m.*` component renders its final state with no transition (see useStill).
type Features = typeof import("./motion-features").default;
let features: Promise<Features> | null = null;
export const loadFeatures = () => (features ??= import("./motion-features").then(mod => mod.default));

/** How long to wait for an idle moment before loading the features anyway (ms). */
const IDLE_TIMEOUT_MS = 1500;

const ReadyContext = createContext(false);

export function MotionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    const start = () => { void loadFeatures().then(() => { if (live) setReady(true); }); };
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(start, { timeout: IDLE_TIMEOUT_MS });
      return () => { live = false; window.cancelIdleCallback(id); };
    }
    const id = setTimeout(start, 200);
    return () => { live = false; clearTimeout(id); };
  }, []);
  return (
    <ReadyContext.Provider value={ready}>
      <LazyMotion features={loadFeatures} strict>{children}</LazyMotion>
    </ReadyContext.Provider>
  );
}

/** True once the motion features have loaded (false outside a MotionProvider). */
export function useMotionReady(): boolean {
  return useContext(ReadyContext);
}

/**
 * True when motion must be skipped and the final state shown at once: the visitor prefers reduced
 * motion, or the features have not loaded yet (or there is no MotionProvider).
 */
export function useStill(): boolean {
  const reduced = useReducedMotion();
  const ready = useContext(ReadyContext);
  return reduced || !ready;
}
