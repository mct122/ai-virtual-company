"use client";
import { useEffect, useState } from "react";
import { preload } from "react-dom";
import { useLang } from "@/lib/i18n";
import type { Meeting } from "@/lib/replay";
import { BoardReplay } from "@/components/board-replay/board-replay";
import { AskTheBoard, DEFAULT_SCENARIO, type ScenarioChip } from "@/components/board-replay/ask-the-board";
import { FullTranscript } from "@/components/board-replay/full-transcript";
import { RecordedNote, type Recorded } from "@/components/board-replay/recorded-note";
import { RouteHint } from "@/components/board-replay/route-hint";
import { StaffRun } from "@/components/board-replay/staff-run";

type SampleMeeting = Meeting & { _note?: string; scenarios?: ScenarioChip[]; demo?: boolean };

export default function BoardMeetingPage() {
  // Start downloading the transcript with the HTML (not after hydration): it is the page's LCP content.
  preload("/api/board-meeting", { as: "fetch", crossOrigin: "anonymous" });
  const { tr, pick } = useLang();
  const [sample, setSample] = useState<SampleMeeting | null>(null);
  const [failed, setFailed] = useState(false);
  // The scenario on screen ("" = the sample meeting), its transcript and a counter that remounts
  // the replay so picking a chip (even the same one again) plays it from the start.
  const [scenario, setScenario] = useState(DEFAULT_SCENARIO);
  const [current, setCurrent] = useState<(Meeting & { recorded?: Recorded }) | null>(null);
  const [run, setRun] = useState(0);
  const [loading, setLoading] = useState(false);
  const [scenarioFailed, setScenarioFailed] = useState(false);
  // ?autoplay=1 (linked from the start page) plays the sample meeting on load.
  const [autoplay, setAutoplay] = useState(false);

  useEffect(() => {
    fetch("/api/board-meeting")
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then((m: SampleMeeting) => {
        setAutoplay(new URLSearchParams(window.location.search).get("autoplay") === "1");
        setSample(m); setCurrent(m);
      })
      .catch(() => setFailed(true));
  }, []);

  const show = (id: string, m: Meeting) => {
    setScenario(id); setCurrent(m); setAutoplay(true); setRun(r => r + 1);
  };

  const pickScenario = (id: string) => {
    setScenarioFailed(false);
    if (id === DEFAULT_SCENARIO) { if (sample) show(id, sample); return; }
    setLoading(true);
    fetch(`/api/board-meeting?scenario=${encodeURIComponent(id)}`)
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then((m: Meeting) => show(id, m))
      .catch(() => setScenarioFailed(true))
      .finally(() => setLoading(false));
  };

  if (failed) return <div role="alert" className="px-5 md:px-10 py-10 text-soft">{tr("サンプルの取締役会議を読み込めませんでした。時間をおいて再読み込みしてください。", "Couldn't load the sample board meeting. Please reload the page in a moment.")}</div>;
  if (!sample || !current) return <div role="status" className="px-5 md:px-10 py-10 label-mono text-xs text-dim">{tr("読み込み中...", "Loading...")}</div>;

  return (
    <div className="h-full overflow-auto overflow-x-hidden" tabIndex={0} role="region" aria-label={tr("取締役会議", "Board meeting")}>
      <div className="max-w-6xl mx-auto px-5 md:px-10 py-8 md:py-10 min-w-0">
        <header className="mb-8">
          <p className="label-mono text-xs text-neon mb-3">{tr("// 01 · 取締役会", "// 01 · BOARD")}</p>
          <h1 className="page-title text-[36px] md:text-[52px] text-fg">{tr("取締役会議", "Board meeting")}</h1>
          <p className="text-dim mt-4 max-w-3xl leading-relaxed">{pick(current, "_note")}</p>
        </header>

        <AskTheBoard scenarios={sample.scenarios ?? []} selected={scenario} onPick={pickScenario} disabled={loading} />
        {scenarioFailed && (
          <p role="alert" className="text-sm text-soft -mt-5 mb-8">{tr("この質問の回答を読み込めませんでした。もう一度お試しください。", "Couldn't load the answer to that question. Please try again.")}</p>
        )}

        {/* Rule-based hint (board meeting or a single answer?) for the instruction on screen; never blocks the replay. */}
        <RouteHint instruction={pick(current, "instruction")} />
        {current.recorded && <RecordedNote recorded={current.recorded} />}
        <BoardReplay key={`${scenario}-${run}`} meeting={current} autoplay={autoplay} />
        <FullTranscript meeting={current} />
        {/* A routine staff task recorded from a real local-model run; loads on its own, below the replay. */}
        <StaffRun />
      </div>
    </div>
  );
}
