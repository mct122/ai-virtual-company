"use client";
import { useEffect, useState } from "react";
import { useLang } from "@/lib/i18n";

/**
 * The small "Demo" badge (DEMO_MODE=true; the flag is read on the server and passed in). It sits in
 * the sidebar header and in the mobile top bar, so it is on screen on every page; the details are in
 * its tooltip and for screen readers. The start page explains the demo once in full.
 */
export function DemoBadge({ enabled, className = "" }: { enabled: boolean; className?: string }) {
  const { tr } = useLang();
  if (!enabled) return null;
  const detail = tr("読み取り専用・架空のデータ・AI の呼び出しなし", "read-only, fictional data, no AI calls");
  return (
    <span data-testid="demo-badge" title={detail} className={`pill bg-neon text-ink shrink-0 ${className}`}>
      {tr("デモ", "Demo")}<span className="sr-only">{`: ${detail}`}</span>
    </span>
  );
}

const NOTICE_MS = 6_000;

/**
 * In demo mode every write / agent route answers 403 `{ demo: true }`. Instead of teaching each
 * call site about it, this watches `fetch` once and shows a toast whenever a user action
 * (any non-GET request) is refused that way, so nothing fails silently.
 */
export function DemoWriteNotice({ enabled }: { enabled: boolean }) {
  const { tr } = useLang();
  const [shownAt, setShownAt] = useState<number | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const original = window.fetch;
    const wrapped: typeof window.fetch = async (input, init) => {
      const res = await original(input, init);
      const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
      if (res.status === 403 && method !== "GET") {
        res.clone().json()
          .then(body => { if (body && body.demo) setShownAt(Date.now()); })
          .catch(() => { /* not JSON: not a demo refusal */ });
      }
      return res;
    };
    window.fetch = wrapped;
    return () => { if (window.fetch === wrapped) window.fetch = original; };
  }, [enabled]);

  useEffect(() => {
    if (shownAt === null) return;
    const t = setTimeout(() => setShownAt(null), NOTICE_MS);
    return () => clearTimeout(t);
  }, [shownAt]);

  if (!enabled) return null;
  return (
    <div role="status" aria-live="polite" className="fixed bottom-4 right-4 left-4 md:left-auto z-[55] flex justify-end pointer-events-none">
      {shownAt !== null && (
        <div data-testid="demo-notice" className="pointer-events-auto max-w-md bg-panel border border-neon text-soft text-sm px-4 py-3 rounded-[16px] shadow-[0_0_24px_rgba(91,95,199,0.18)] flex items-start gap-3">
          <span className="pill bg-neon text-ink mt-0.5 shrink-0">{tr("デモ", "Demo")}</span>
          <span className="flex-1">{tr(
            "読み取り専用のデモのため、保存されていません。",
            "Read-only demo: nothing was saved.",
          )}</span>
          <button type="button" onClick={() => setShownAt(null)} aria-label={tr("閉じる", "Dismiss")}
            className="text-dim hover:text-neon-text leading-none tabular-nums text-base transition-colors">×</button>
        </div>
      )}
    </div>
  );
}
