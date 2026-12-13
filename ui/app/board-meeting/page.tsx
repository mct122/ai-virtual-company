"use client";
import { useEffect, useState } from "react";

type Step = { role: string; name: string; phase: string; content: string };
type Meeting = { _note: string; instruction: string; steps: Step[] };

const ROLE_COLOR: Record<string, string> = {
  COO: "text-indigo-300", CTO: "text-sky-300", CMO: "text-pink-300", CFO: "text-amber-300",
};

function Card({ s }: { s: Step }) {
  return (
    <div className="rounded-xl border border-[#2a2d3a] bg-[#161922] p-4">
      <p className={`text-sm font-bold ${ROLE_COLOR[s.role] ?? "text-white"}`}>{s.name}</p>
      <p className="text-[11px] text-[#5d6270] mb-2">{s.phase}</p>
      <p className="text-sm text-[#d5d7de] whitespace-pre-wrap leading-relaxed">{s.content}</p>
    </div>
  );
}

export default function BoardMeetingPage() {
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch("/api/board-meeting")
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then(setMeeting)
      .catch(() => setFailed(true));
  }, []);

  if (failed) return <div className="p-8 text-gray-400">サンプルの取締役会議が見つかりません。</div>;
  if (!meeting) return <div className="p-8 text-gray-500">読み込み中...</div>;

  const parallel = meeting.steps.filter(s => s.phase.includes("並列"));
  const others = meeting.steps.filter(s => !s.phase.includes("並列"));

  return (
    <div className="h-full overflow-auto p-8">
      <h1 className="text-2xl font-bold mb-1">取締役会議 / Board meeting</h1>
      <p className="text-xs text-[#9ea3b0] mb-6">{meeting._note}</p>

      <div className="rounded-xl bg-indigo-600/20 border border-indigo-500/40 p-4 mb-6">
        <p className="text-xs text-indigo-300 mb-1">CEO の指示</p>
        <p className="text-sm">{meeting.instruction}</p>
      </div>

      <div className="space-y-4 max-w-5xl">
        {others.slice(0, 1).map((s, i) => <Card key={`o${i}`} s={s} />)}
        <p className="text-xs text-[#5d6270]">↓ CTO・CMO・CFO が同時に意見を出す（anyio で並列実行）</p>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {parallel.map((s, i) => <Card key={`p${i}`} s={s} />)}
        </div>
        <p className="text-xs text-[#5d6270]">↓ COO が1つの方針にまとめる</p>
        {others.slice(1).map((s, i) => <Card key={`f${i}`} s={s} />)}
      </div>
    </div>
  );
}
