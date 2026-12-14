"use client";
import { useEffect, useReducer, useRef } from "react";
import { ChevronsRight, Pause, Play, RotateCcw, SkipForward } from "lucide-react";
import { useLang } from "@/lib/i18n";
import { Avatar } from "@/components/avatar";
import {
  SCROLL_KEYS, STAGES, TOTAL_MS, deriveView, initialState, isTopVisible, replayReducer, scrollTargetForStage, stageIndexAt, toScript,
  type CardView, type Meeting, type Step,
} from "@/lib/replay";
import { useReducedMotion } from "./use-reduced-motion";

/** Timer resolution: how often the elapsed time is advanced while playing. */
export const TICK_MS = 50;

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function PhaseChip({ phase }: { phase: CardView["phase"] }) {
  const { tr } = useLang();
  const label = {
    waiting: tr("待機中", "WAITING"),
    thinking: tr("考え中", "THINKING"),
    writing: tr("書いています…", "WRITING…"),
    done: tr("完了", "DONE"),
  }[phase];
  const tone = phase === "done" ? "bg-neon text-ink border-neon"
    : phase === "waiting" ? "text-dim border-line" : "text-neon border-neon";
  return (
    <span data-testid="phase-chip"
      className={`label-mono text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 ${tone}`}>
      {label}
    </span>
  );
}

function Skeleton() {
  return (
    <div data-testid="thinking-skeleton" aria-hidden="true" className="space-y-2.5 py-1 motion-safe:animate-pulse">
      <div className="h-2.5 rounded bg-line w-11/12" />
      <div className="h-2.5 rounded bg-line w-9/12" />
      <div className="h-2.5 rounded bg-line w-10/12" />
    </div>
  );
}

function AgentCard({ step, view, testId = "agent-card" }: { step: Step; view: CardView; testId?: string }) {
  const { pick } = useLang();
  const live = view.phase === "thinking" || view.phase === "writing";
  return (
    <article data-testid={testId} data-role={step.role} data-phase={view.phase}
      data-active={live ? "true" : undefined} aria-busy={live}
      className={`card-glow bg-panel border border-line rounded-[14px] p-5 min-w-0`}>
      <div className="flex items-center gap-3 mb-4">
        <Avatar name={pick(step, "name")} highlight={view.phase !== "waiting"} />
        <div className="min-w-0 flex-1">
          <p className="font-sans font-semibold text-fg truncate">{pick(step, "name")}</p>
          <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-dim truncate">{pick(step, "phase")}</p>
        </div>
        <PhaseChip phase={view.phase} />
      </div>
      {view.phase === "thinking" ? <Skeleton /> : (
        <p className="text-sm text-soft whitespace-pre-wrap break-words leading-relaxed min-h-[1.5rem]">
          {view.text}
          {view.phase === "writing" && <span aria-hidden="true" className="text-neon motion-safe:animate-pulse">▍</span>}
        </p>
      )}
    </article>
  );
}

/**
 * Replays a board meeting transcript: CEO → COO agenda → CTO · CMO · CFO in parallel → final plan.
 * The timeline itself is the pure state machine in lib/replay.ts; this component owns the timer.
 * With prefers-reduced-motion the finished meeting is shown at once.
 */
export function BoardReplay({ meeting, autoplay = false }: { meeting: Meeting; autoplay?: boolean }) {
  const { tr, pick } = useLang();
  const reduced = useReducedMotion();
  const [raw, dispatch] = useReducer(replayReducer, { autoplay }, initialState);
  // Reduced motion always shows the finished meeting (controls stay, Restart re-shows the end).
  const state = reduced ? initialState({ reduced: true }) : raw;
  const playing = state.status === "playing";

  useEffect(() => {
    if (!playing) return;
    let last = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      dispatch({ type: "TICK", dt: now - last });
      last = now;
    }, TICK_MS);
    return () => clearInterval(id);
  }, [playing]);

  // Auto-scroll: bring the executive cards, then the final plan, into view as the replay reaches
  // them — unless the user has scrolled on their own during playback. Focus is never moved.
  const parallelRef = useRef<HTMLDivElement>(null);
  const finalRef = useRef<HTMLDivElement>(null);
  const userScrolled = useRef(false);
  const prevStage = useRef(-1);
  const stageNow = stageIndexAt(state.t);

  useEffect(() => {
    if (!playing) return;
    const takeOver = () => { userScrolled.current = true; };
    const onKey = (e: KeyboardEvent) => { if (SCROLL_KEYS.has(e.key)) takeOver(); };
    window.addEventListener("wheel", takeOver, { passive: true });
    window.addEventListener("touchmove", takeOver, { passive: true });
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("wheel", takeOver);
      window.removeEventListener("touchmove", takeOver);
      window.removeEventListener("keydown", onKey);
    };
  }, [playing]);

  useEffect(() => {
    const prev = prevStage.current;
    prevStage.current = stageNow;
    if (stageNow < prev || (state.status !== "playing" && stageNow === 0)) userScrolled.current = false; // restart
    if (prev < 0 || reduced || userScrolled.current) return;
    const target = scrollTargetForStage(prev, stageNow);
    const el = target === "parallel" ? parallelRef.current : target === "final" ? finalRef.current : null;
    if (!el || isTopVisible(el.getBoundingClientRect(), window.innerHeight)) return;
    el.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
  }, [stageNow, reduced, state.status]);

  const script = toScript(meeting);
  if (!script) return null;

  const view = deriveView(state.t, {
    agenda: pick(script.agenda, "content"),
    parallel: script.parallel.map(s => pick(s, "content")),
    final: pick(script.final, "content"),
  });

  const stepLabels = [
    tr("CEO の指示", "CEO instruction"),
    tr("COO が議題を設定", "COO sets the agenda"),
    tr("CTO・CMO・CFO（並列）", "CTO · CMO · CFO in parallel"),
    tr("最終方針", "Final plan"),
  ];
  const stepAnnouncements = [
    tr("CEO が指示を出します", "The CEO gives the instruction"),
    tr("COO が議題を設定します", "The COO sets the agenda"),
    tr("CTO・CMO・CFO が並列で回答します", "CTO, CMO and CFO answer in parallel"),
    tr("COO が最終方針にまとめます", "The COO merges them into the final plan"),
  ];
  const n = STAGES.length;
  // Announced once per stage change (never per typed character); silent before the first Play
  // and in reduced-motion mode, where nothing changes over time.
  const announcement = state.status === "idle" || reduced ? ""
    : view.finished ? tr("リプレイ終了：最終方針が出ました。", "Replay finished: the final plan is ready.")
    : tr(`ステップ ${view.stageIndex + 1}/${n}：${stepAnnouncements[view.stageIndex]}`,
      `Step ${view.stageIndex + 1} of ${n}: ${stepAnnouncements[view.stageIndex]}`);

  const ceoActive = view.stages.ceo === "active";
  const finalShown = view.final.phase !== "waiting";
  const btn = "inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border font-mono text-[11px] uppercase tracking-[0.08em] font-bold disabled:opacity-40 disabled:cursor-not-allowed";

  return (
    <section data-testid="board-replay" data-status={state.status} data-stage={view.stageIndex}
      aria-label={tr("取締役会議のリプレイ", "Board meeting replay")} className="min-w-0">
      {/* Controls */}
      <div className="bg-panel border border-line rounded-[14px] p-4 mb-5 flex flex-wrap items-center gap-3">
        <span className="bg-neon text-ink label-mono text-[11px] font-bold px-2 py-1 rounded">{tr("リプレイ", "REPLAY")}</span>
        <div className="flex flex-wrap gap-2">
          <button type="button" data-testid="replay-toggle" onClick={() => dispatch({ type: "TOGGLE" })}
            aria-label={playing ? tr("リプレイを一時停止", "Pause replay") : tr("リプレイを再生", "Play replay")}
            className={`${btn} ${playing ? "border-neon text-neon" : "bg-neon text-ink border-neon hover:bg-neon-hover"}`}>
            {playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
            {playing ? tr("一時停止", "Pause") : tr("再生", "Play")}
          </button>
          <button type="button" data-testid="replay-skip" onClick={() => dispatch({ type: "SKIP" })}
            disabled={view.finished} aria-label={tr("次へ進む", "Skip to the next step")}
            className={`${btn} border-line-strong text-fg hover:border-neon`}>
            <SkipForward size={14} aria-hidden="true" />{tr("次へ", "Skip")}
          </button>
          <button type="button" data-testid="replay-end" onClick={() => dispatch({ type: "SKIP_END" })}
            disabled={view.finished} aria-label={tr("最後へ飛ばす", "Skip to the end")}
            className={`${btn} border-line-strong text-fg hover:border-neon`}>
            <ChevronsRight size={14} aria-hidden="true" />{tr("最後へ", "End")}
          </button>
          <button type="button" data-testid="replay-restart" onClick={() => dispatch({ type: "RESTART" })}
            aria-label={tr("最初から再生", "Restart replay")}
            className={`${btn} border-line-strong text-fg hover:border-neon`}>
            <RotateCcw size={14} aria-hidden="true" />{tr("最初から", "Restart")}
          </button>
        </div>
        <div className="flex items-center gap-3 flex-1 min-w-[140px]">
          <div className="h-1 flex-1 rounded-full bg-line overflow-hidden" aria-hidden="true">
            <div className="h-full bg-neon" style={{ width: `${(state.t / TOTAL_MS) * 100}%` }} />
          </div>
          <span data-testid="replay-clock" className="font-mono text-[11px] text-dim tabular-nums">
            {clock(state.t)} / {clock(TOTAL_MS)}
          </span>
        </div>
      </div>

      <p data-testid="replay-live" aria-live="polite" aria-atomic="true" className="sr-only">{announcement}</p>

      {/* Stepper */}
      <ol data-testid="replay-stepper" className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-6">
        {STAGES.map((id, i) => {
          const s = view.stages[id];
          return (
            <li key={id} data-testid="replay-step" data-state={s} aria-current={s === "active" ? "step" : undefined}
              className={`rounded-[14px] border px-3 py-2.5 min-w-0 ${
                s === "active" ? "border-neon bg-neon text-ink" : s === "done" ? "border-line bg-panel text-fg" : "border-line text-dim"}`}>
              <span className="font-mono text-[10px] font-bold block">
                {s === "done" ? "✓ " : ""}{String(i + 1).padStart(2, "0")}
                <span className="sr-only">{s === "done" ? tr("（完了）", " (done)") : s === "active" ? tr("（進行中）", " (current)") : ""}</span>
              </span>
              <span className="text-sm font-semibold leading-tight block">{stepLabels[i]}</span>
            </li>
          );
        })}
      </ol>

      {/* CEO */}
      <div data-testid="ceo-card" data-active={ceoActive ? "true" : undefined}
        className={`rounded-[14px] p-6 mb-5 border ${ceoActive || view.stageIndex > 0 ? "bg-neon text-ink border-neon" : "bg-panel text-fg border-line"}`}>
        <p className="label-mono text-[11px] font-bold mb-2">{tr("CEO の指示", "CEO instruction")}</p>
        <p className="font-sans font-semibold text-xl md:text-2xl leading-snug tracking-[-0.02em] break-words">{pick(meeting, "instruction")}</p>
      </div>

      <div className="space-y-5">
        <AgentCard step={script.agenda} view={view.agenda} testId="agenda-card" />

        <p className="label-mono text-[11px] text-dim border-l-2 border-line ml-5 py-1.5 pl-4">
          {tr("↓ CTO・CMO・CFO が同時に意見を出す", "↓ CTO, CMO and CFO give their views at the same time")}
        </p>
        <div ref={parallelRef} data-testid="parallel-cards" className="grid grid-cols-1 lg:grid-cols-3 gap-5 scroll-mt-6">
          {script.parallel.map((s, i) => <AgentCard key={`${s.role}-${i}`} step={s} view={view.parallel[i]} />)}
        </div>

        <aside data-testid="why-parallel" className="border border-line rounded-[14px] p-4 text-sm text-soft leading-relaxed">
          <p className="label-mono text-[11px] text-neon mb-1.5">{tr("なぜ並列？", "Why parallel?")}</p>
          <p>{tr(
            "3人は互いの回答を見る前に、それぞれ自分の意見を出します。最初の回答に全員が引きずられるのを防げます。さらに、3つの意見を順番ではなく同時に集めるので速く終わります（main.py では anyio で並列実行）。",
            "Each of the three answers on their own before seeing the others, so nobody anchors on the first answer. It's also faster: three opinions come back at once instead of one after another (main.py runs them in parallel with anyio).",
          )}</p>
        </aside>

        <p className="label-mono text-[11px] text-dim border-l-2 border-line ml-5 py-1.5 pl-4">
          {tr("↓ COO が1つの方針にまとめる", "↓ COO merges them into one plan")}
        </p>
        <div ref={finalRef} className="scroll-mt-6">
        {finalShown ? <AgentCard step={script.final} view={view.final} testId="final-plan" /> : (
          <div data-testid="final-plan" data-phase="waiting"
            className="border-2 border-dashed border-line-strong rounded-[14px] p-8 text-center">
            <p className="label-mono text-xs text-dim">{tr("最終方針はここに表示されます", "Final plan appears here")}</p>
          </div>
        )}
        </div>
      </div>
    </section>
  );
}
