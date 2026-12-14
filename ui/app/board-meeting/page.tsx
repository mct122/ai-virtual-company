"use client";
import { useEffect, useState } from "react";
import { preload } from "react-dom";
import { useLang } from "@/lib/i18n";
import { Avatar } from "@/components/avatar";

type Step = { role: string; name: string; phase: string; content: string };
type Meeting = { _note: string; instruction: string; steps: Step[] };

function Card({ s, active = false }: { s: Step; active?: boolean }) {
  const { pick } = useLang();
  return (
    <div data-active={active ? "true" : undefined}
      className="card-glow bg-panel border border-line rounded-[14px] p-5">
      <div className="flex items-center gap-3 mb-4">
        <Avatar name={pick(s, "name")} highlight={active} />
        <div className="min-w-0">
          <p className="font-sans font-semibold text-fg truncate">{pick(s, "name")}</p>
          <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-dim truncate">{pick(s, "phase")}</p>
        </div>
      </div>
      <p className="text-sm text-soft whitespace-pre-wrap leading-relaxed">{pick(s, "content")}</p>
    </div>
  );
}

function FlowNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="label-mono text-[11px] text-dim border-l-2 border-line ml-5 py-1.5 pl-4">{children}</p>
  );
}

export default function BoardMeetingPage() {
  // Start downloading the transcript with the HTML (not after hydration): it is the page's LCP content.
  preload("/api/board-meeting", { as: "fetch", crossOrigin: "anonymous" });
  const { tr, pick } = useLang();
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch("/api/board-meeting")
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(setMeeting)
      .catch(() => setFailed(true));
  }, []);

  if (failed) return <div role="alert" className="px-5 md:px-10 py-10 text-soft">{tr("サンプルの取締役会議を読み込めませんでした。時間をおいて再読み込みしてください。", "Couldn't load the sample board meeting. Please reload the page in a moment.")}</div>;
  if (!meeting) return <div role="status" className="px-5 md:px-10 py-10 label-mono text-xs text-dim">{tr("読み込み中...", "Loading...")}</div>;

  const parallel = meeting.steps.filter(s => s.phase.includes("並列")); // i18n-ignore
  const others = meeting.steps.filter(s => !s.phase.includes("並列")); // i18n-ignore
  const finals = others.slice(1);

  return (
    <div className="h-full overflow-auto" tabIndex={0} role="region" aria-label={tr("取締役会議", "Board meeting")}>
      <div className="max-w-6xl mx-auto px-5 md:px-10 py-8 md:py-10">
        <header className="mb-10">
          <p className="label-mono text-xs text-neon mb-3">{tr("// 01 · 取締役会", "// 01 · BOARD")}</p>
          <h1 className="page-title text-[36px] md:text-[52px] text-fg">{tr("取締役会議", "Board meeting")}</h1>
          <p className="text-dim mt-4 max-w-3xl leading-relaxed">{pick(meeting, "_note")}</p>
        </header>

        <div className="bg-neon text-ink rounded-[14px] p-6 mb-10">
          <p className="label-mono text-[11px] font-bold mb-2">{tr("CEO の指示", "CEO instruction")}</p>
          <p className="font-sans font-semibold text-xl md:text-2xl leading-snug tracking-[-0.02em]">{pick(meeting, "instruction")}</p>
        </div>

        <div className="space-y-5">
          {others.slice(0, 1).map((s, i) => <Card key={`o${i}`} s={s} />)}
          <FlowNote>{tr("↓ CTO・CMO・CFO が同時に意見を出す（anyio で並列実行）", "↓ CTO, CMO and CFO give their views at the same time (run in parallel with anyio)")}</FlowNote>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {parallel.map((s, i) => <Card key={`p${i}`} s={s} />)}
          </div>
          <FlowNote>{tr("↓ COO が1つの方針にまとめる", "↓ COO merges them into one plan")}</FlowNote>
          {finals.map((s, i) => <Card key={`f${i}`} s={s} active={i === finals.length - 1} />)}
        </div>
      </div>
    </div>
  );
}
