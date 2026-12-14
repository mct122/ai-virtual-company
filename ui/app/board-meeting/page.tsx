"use client";
import { useEffect, useState } from "react";
import { useLang } from "@/lib/i18n";

type Step = { role: string; name: string; phase: string; content: string };
type Meeting = { _note: string; instruction: string; steps: Step[] };

const ROLE_COLOR: Record<string, string> = {
  COO: "text-indigo-300", CTO: "text-sky-300", CMO: "text-pink-300", CFO: "text-amber-300",
};

function Card({ s }: { s: Step }) {
  const { pick } = useLang();
  return (
    <div className="rounded-xl border border-[#2a2d3a] bg-[#161922] p-4">
      <p className={`text-sm font-bold ${ROLE_COLOR[s.role] ?? "text-white"}`}>{pick(s, "name")}</p>
      <p className="text-[11px] text-[#5d6270] mb-2">{pick(s, "phase")}</p>
      <p className="text-sm text-[#d5d7de] whitespace-pre-wrap leading-relaxed">{pick(s, "content")}</p>
    </div>
  );
}

export default function BoardMeetingPage() {
  const { tr, pick } = useLang();
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch("/api/board-meeting")
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(setMeeting)
      .catch(() => setFailed(true));
  }, []);

  if (failed) return <div className="p-8 text-gray-400">{tr("サンプルの取締役会議が見つかりません。", "Sample board meeting not found.")}</div>;
  if (!meeting) return <div className="p-8 text-gray-500">{tr("読み込み中...", "Loading...")}</div>;

  const parallel = meeting.steps.filter(s => s.phase.includes("並列")); // i18n-ignore
  const others = meeting.steps.filter(s => !s.phase.includes("並列")); // i18n-ignore

  return (
    <div className="h-full overflow-auto p-8">
      <h1 className="text-2xl font-bold mb-1">{tr("取締役会議", "Board meeting")}</h1>
      <p className="text-xs text-[#9ea3b0] mb-6">{pick(meeting, "_note")}</p>

      <div className="rounded-xl bg-indigo-600/20 border border-indigo-500/40 p-4 mb-6">
        <p className="text-xs text-indigo-300 mb-1">{tr("CEO の指示", "CEO instruction")}</p>
        <p className="text-sm">{pick(meeting, "instruction")}</p>
      </div>

      <div className="space-y-4 max-w-5xl">
        {others.slice(0, 1).map((s, i) => <Card key={`o${i}`} s={s} />)}
        <p className="text-xs text-[#5d6270]">{tr("↓ CTO・CMO・CFO が同時に意見を出す（anyio で並列実行）", "↓ CTO, CMO and CFO give their views at the same time (run in parallel with anyio)")}</p>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {parallel.map((s, i) => <Card key={`p${i}`} s={s} />)}
        </div>
        <p className="text-xs text-[#5d6270]">{tr("↓ COO が1つの方針にまとめる", "↓ COO merges them into one plan")}</p>
        {others.slice(1).map((s, i) => <Card key={`f${i}`} s={s} />)}
      </div>
    </div>
  );
}
