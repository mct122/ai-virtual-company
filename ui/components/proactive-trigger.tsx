"use client";
import { useEffect } from "react";

// 8分ごとにproactive投稿
const PROACTIVE_INTERVAL_MS = 8 * 60 * 1000;
// 24時間ごとにPDCA自走サイクル（ただしPython側で重複実行を防ぐ）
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

    // 起動後3分待ってから初回proactive実行
    const firstProactive = setTimeout(runProactive, 3 * 60 * 1000);
    const proactiveTimer = setInterval(runProactive, PROACTIVE_INTERVAL_MS);

    // 起動後10分待ってから初回PDCA実行（Python側で24h間隔チェック済み）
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
