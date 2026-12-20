"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Box } from "lucide-react";
import { useLang } from "@/lib/i18n";
import type { Meeting } from "@/lib/replay";
import { BoardReplay } from "@/components/board-replay/board-replay";
import { AskTheBoard, DEFAULT_SCENARIO, type ScenarioChip } from "@/components/board-replay/ask-the-board";
import { FullTranscript } from "@/components/board-replay/full-transcript";
import { InfoNote } from "@/components/info-note";
import { RecordedNote, type Recorded } from "@/components/board-replay/recorded-note";
import { RouteHint } from "@/components/board-replay/route-hint";

// Below the fold and fetched on its own: its code loads after the page is interactive.
const StaffRun = dynamic(() => import("@/components/board-replay/staff-run").then(m => m.StaffRun), { ssr: false });

export type SampleMeeting = Meeting & { _note?: string; scenarios?: ScenarioChip[]; demo?: boolean };

/**
 * The board meeting page body. The sample meeting comes from the server (rendered into the HTML, no
 * client fetch before first paint); picking another scenario fetches it from /api/board-meeting.
 */
export function BoardMeetingView({ initial, initialAutoplay = false }: { initial: SampleMeeting | null; initialAutoplay?: boolean }) {
  const { tr, pick } = useLang();
  const sample = initial;
  // The scenario on screen ("" = the sample meeting), its transcript and a counter that remounts
  // the replay so picking a chip (even the same one again) plays it from the start.
  const [scenario, setScenario] = useState(DEFAULT_SCENARIO);
  const [current, setCurrent] = useState<(Meeting & { recorded?: Recorded }) | null>(initial);
  const [run, setRun] = useState(0);
  const [loading, setLoading] = useState(false);
  const [scenarioFailed, setScenarioFailed] = useState(false);
  // ?autoplay=1 (linked from the start page) plays the sample meeting on load.
  const [autoplay, setAutoplay] = useState(initialAutoplay);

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

  if (!sample || !current) return <div role="alert" className="px-5 md:px-10 py-10 text-soft">{tr("サンプルの取締役会議を読み込めませんでした。時間をおいて再読み込みしてください。", "Couldn't load the sample board meeting. Please reload the page in a moment.")}</div>;

  return (
    <div className="h-full overflow-auto overflow-x-hidden" tabIndex={0} role="region" aria-label={tr("取締役会議", "Board meeting")}>
      <div className="max-w-6xl mx-auto px-5 md:px-10 py-8 md:py-10 min-w-0">
        <header className="mb-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h1 className="page-title text-[32px] md:text-[44px] text-fg">{tr("取締役会議", "Board meeting")}</h1>
            <Link href="/board-meeting/office" data-testid="open-office"
              className="inline-flex items-center gap-1.5 h-11 md:h-9 px-4 rounded-full bg-neon text-ink border border-neon text-sm font-semibold hover:bg-neon-hover">
              <Box size={14} aria-hidden="true" />{tr("3D オフィスで見る", "Watch in the 3D office")}
            </Link>
          </div>
          {pick(current, "_note") && <InfoNote label={tr("このデータについて", "About this data")} className="mt-3">{pick(current, "_note")}</InfoNote>}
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
