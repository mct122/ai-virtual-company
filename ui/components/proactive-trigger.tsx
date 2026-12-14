"use client";
import { useEffect } from "react";

// Post proactively every 8 minutes
const PROACTIVE_INTERVAL_MS = 8 * 60 * 1000;
// Run the autonomous PDCA cycle every 24 hours (the Python side prevents duplicate runs)
const PDCA_INTERVAL_MS = 24 * 60 * 60 * 1000;

export function ProactiveTrigger() {
  useEffect(() => {
    async function runProactive() {
      try {
        await fetch("/api/proactive", { method: "POST" });
      } catch { /* silent */ }
    }
    async function runPdca() {
      try {
        await fetch("/api/pdca", { method: "POST" });
      } catch { /* silent */ }
    }

    // Wait 3 minutes after startup before the first proactive run
    const firstProactive = setTimeout(runProactive, 3 * 60 * 1000);
    const proactiveTimer = setInterval(runProactive, PROACTIVE_INTERVAL_MS);

    // Wait 10 minutes after startup before the first PDCA run (the Python side already checks the 24h interval)
    const firstPdca = setTimeout(runPdca, 10 * 60 * 1000);
    const pdcaTimer = setInterval(runPdca, PDCA_INTERVAL_MS);

    return () => {
      clearTimeout(firstProactive);
      clearInterval(proactiveTimer);
      clearTimeout(firstPdca);
      clearInterval(pdcaTimer);
    };
  }, []);
  return null;
}
