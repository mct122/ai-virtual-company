"use client";
import { useEffect, useState } from "react";
import { useLang } from "@/lib/i18n";

// Shown on every page when DEMO_MODE=true (the flag is read on the server and passed in).
export function DemoBanner({ enabled }: { enabled: boolean }) {
  const { tr } = useLang();
  if (!enabled) return null;
  return (
    <div data-testid="demo-banner" className="flex-shrink-0 bg-panel border-b border-line text-soft text-xs px-4 py-1.5 flex items-center gap-2">
      <span className="bg-neon text-ink font-mono font-bold text-[10px] px-1.5 rounded leading-4 shrink-0">DEMO</span>
      <span>{tr(
        "デモモード：データは読み取り専用で、AIエージェントは呼び出されません。社員と取引先はすべて架空です。",
        "Demo mode: data is read-only and AI agents are not called. All staff and clients are fictional.",
      )}</span>
    </div>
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
        <div data-testid="demo-notice" className="pointer-events-auto max-w-md bg-panel border border-neon text-soft text-sm px-4 py-3 rounded-[14px] shadow-[0_0_24px_rgba(198,255,0,0.25)] flex items-start gap-3">
          <span className="bg-neon text-ink font-mono font-bold text-[10px] px-1.5 rounded leading-4 mt-0.5 shrink-0">DEMO</span>
          <span className="flex-1">{tr(
            "デモモードのため、この操作は保存されません（読み取り専用・AIエージェントは呼び出されません）。",
            "This is a read-only demo, so this action was not saved and no AI agent was called.",
          )}</span>
          <button type="button" onClick={() => setShownAt(null)} aria-label={tr("閉じる", "Dismiss")}
            className="text-dim hover:text-neon leading-none font-mono text-base transition-colors">×</button>
        </div>
      )}
    </div>
  );
}
