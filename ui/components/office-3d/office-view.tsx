"use client";
import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ChevronsRight, LayoutList, Pause, Play, RotateCcw, SkipForward } from "lucide-react";
import { useLang } from "@/lib/i18n";
import { DEPARTMENT_EN } from "@/lib/i18n-core";
import { STAGES, TOTAL_MS, deriveView, initialState, replayReducer, toScript, type Meeting } from "@/lib/replay";
import { bubblesAt, liveSpeaker, planFlight, pmHasPlan, walkProgress } from "@/lib/office-3d";
import { useReducedMotion } from "@/components/board-replay/use-reduced-motion";
import type { OfficeScene, SceneDept } from "./office-scene";

/** Timer resolution while playing (the scene draws at the screen's own rate in between). */
export const OFFICE_TICK_MS = 50;
export const MOTION_KEY = "vc_office_motion";

export type OfficeAgent = { key: string; department: string };

// "Motion" switch, remembered per browser. Off = the finished meeting, still (like prefers-reduced-motion).
const SMALL = "(max-width: 640px)";
function subscribeSmall(f: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const mq = window.matchMedia(SMALL);
  mq.addEventListener("change", f);
  return () => mq.removeEventListener("change", f);
}
const readSmall = () => typeof window.matchMedia === "function" && window.matchMedia(SMALL).matches;

const motionListeners = new Set<() => void>();
function readMotionOff(): boolean {
  try { return localStorage.getItem(MOTION_KEY) === "off"; } catch { return false; }
}
function setMotionOff(off: boolean) {
  try { localStorage.setItem(MOTION_KEY, off ? "off" : "on"); } catch { /* private mode: this visit only */ }
  motionListeners.forEach(f => f());
}
function subscribeMotion(f: () => void) { motionListeners.add(f); return () => { motionListeners.delete(f); }; }

/** Department desks in a fixed order, the members' names on each. */
export function departmentsOf(agents: OfficeAgent[], label: (dept: string) => string): SceneDept[] {
  return Object.keys(DEPARTMENT_EN)
    .map(dept => ({ id: dept, label: label(dept), members: agents.filter(a => a.department === dept).map(a => a.key) }))
    .filter(d => d.members.length > 0);
}

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * The 3D board-room view of a board meeting. The timeline is the same state machine as the card
 * replay (lib/replay.ts); lib/office-3d.ts turns it into positions and bubbles, and the Three.js
 * scene (loaded on its own, after first paint) draws them.
 */
export function OfficeView({ meeting, agents }: { meeting: Meeting; agents: OfficeAgent[] }) {
  const { tr, pick, dept } = useLang();
  const osReduced = useReducedMotion();
  const motionOff = useSyncExternalStore(subscribeMotion, readMotionOff, () => false);
  const still = osReduced || motionOff;
  // Phones: speech bubbles become captions under the scene, so the three parallel answers stay readable.
  const captions = useSyncExternalStore(subscribeSmall, readSmall, () => false);
  const [raw, dispatch] = useReducer(replayReducer, { autoplay: true }, initialState);
  const state = still ? initialState({ reduced: true }) : raw;
  const playing = state.status === "playing";
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<OfficeScene | null>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(0);

  useEffect(() => {
    if (!playing) return;
    let last = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      dispatch({ type: "TICK", dt: now - last });
      last = now;
    }, OFFICE_TICK_MS);
    return () => clearInterval(id);
  }, [playing]);

  const script = toScript(meeting);
  const execs = script ? [script.agenda, ...script.parallel].map(s => ({ role: s.role, name: pick(s, "name") })) : [];
  const depts = departmentsOf(agents, dept);
  const sceneKey = JSON.stringify([execs, depts]);
  const pmLit = tr("PM · 方針を受け取り WBS を作成", "PM · plan received, building the WBS");
  const boardRoom = tr("会議室", "Board room");

  // Build the scene once per language (names and labels are baked into it).
  useEffect(() => {
    const el = host.current;
    if (!el || !script) return;
    let cancelled = false;
    import("./office-scene").then(({ OfficeScene, webglAvailable }) => {
      if (cancelled) return;
      if (!webglAvailable()) { setFailed(true); return; }
      try {
        scene.current = new OfficeScene(el, depts, execs, { still, pmLitLabel: pmLit, boardRoomLabel: boardRoom });
        setReady(r => r + 1);
      } catch { setFailed(true); }
    }).catch(() => setFailed(true));
    return () => { cancelled = true; scene.current?.dispose(); scene.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuilt only when names or labels change
  }, [sceneKey, pmLit, boardRoom]);

  useEffect(() => { scene.current?.setStill(still); }, [still, ready]);

  const view = script ? deriveView(state.t, {
    agenda: pick(script.agenda, "content"),
    parallel: script.parallel.map(s => pick(s, "content")),
    final: pick(script.final, "content"),
  }) : null;

  useEffect(() => {
    if (!view) return;
    const plan = planFlight(state.t);
    scene.current?.update({ walk: walkProgress(state.t), bubbles: bubblesAt(view), plan, pmLit: pmHasPlan(state.t), captions });
  });

  if (!script || !view) return <div role="alert" className="px-5 md:px-10 py-10 text-soft">{tr("サンプルの取締役会議を読み込めませんでした。", "Couldn't load the sample board meeting.")}</div>;

  const stepLabels = [
    tr("CEO の指示", "CEO instruction"),
    tr("COO が議題を設定", "COO sets the agenda"),
    tr("CTO・CMO・CFO（並列）", "CTO · CMO · CFO in parallel"),
    tr("最終方針 → PM", "Final plan → PM"),
  ];
  const bubbles = bubblesAt(view);
  // Announced when a speaker changes, never per typed character.
  const speaker = liveSpeaker(view);
  const announce = still ? "" : view.finished ? tr("リプレイ終了：方針が PM に渡りました。", "Replay finished: the plan went to the PM.")
    : speaker ? tr(`${speaker} が話しています`, `${speaker} is speaking`) : "";
  const btn = "inline-flex items-center gap-1.5 h-11 md:h-9 px-4 rounded-full border text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed";

  return (
    <div className="h-full overflow-auto overflow-x-hidden" tabIndex={0} role="region" aria-label={tr("3D オフィス", "3D office")}>
      <div className="max-w-6xl mx-auto px-4 md:px-10 py-6 md:py-10 min-w-0">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="page-title text-[30px] md:text-[44px] text-fg">{tr("3D オフィス", "3D office")}</h1>
            <p className="text-sm text-soft mt-1 max-w-2xl">{tr(
              "取締役会議を3Dで再生します。役員が会議室に集まって話し、決まった方針が PM に渡ります。",
              "The board meeting, replayed in 3D: the executives meet in the board room, talk it through, and the plan goes to the PM.")}</p>
          </div>
          <Link href="/board-meeting" data-testid="office-to-cards"
            className="inline-flex items-center gap-1.5 h-11 md:h-9 px-4 rounded-full border border-line-strong text-sm font-semibold text-fg hover:border-neon">
            <LayoutList size={14} aria-hidden="true" />{tr("カード表示と全文", "Cards and full text")}
          </Link>
        </header>

        <div className="bg-panel border border-line rounded-[22px] p-3 pl-4 mb-4 flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap gap-2">
            <button type="button" data-testid="office-toggle" onClick={() => dispatch({ type: "TOGGLE" })} disabled={still}
              aria-label={playing ? tr("一時停止", "Pause") : tr("再生", "Play")}
              className={`${btn} ${playing ? "border-neon text-neon-text" : "bg-neon text-ink border-neon hover:bg-neon-hover"}`}>
              {playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
              {playing ? tr("一時停止", "Pause") : tr("再生", "Play")}
            </button>
            <button type="button" data-testid="office-skip" onClick={() => dispatch({ type: "SKIP" })} disabled={still || view.finished}
              aria-label={tr("次へ進む", "Skip to the next step")} className={`${btn} border-line-strong text-fg hover:border-neon`}>
              <SkipForward size={14} aria-hidden="true" />{tr("次へ", "Skip")}
            </button>
            <button type="button" data-testid="office-end" onClick={() => dispatch({ type: "SKIP_END" })} disabled={still || view.finished}
              aria-label={tr("最後へ飛ばす", "Skip to the end")} className={`${btn} border-line-strong text-fg hover:border-neon`}>
              <ChevronsRight size={14} aria-hidden="true" />{tr("最後へ", "End")}
            </button>
            <button type="button" data-testid="office-restart" onClick={() => dispatch({ type: "RESTART" })} disabled={still}
              aria-label={tr("最初から再生", "Restart replay")} className={`${btn} border-line-strong text-fg hover:border-neon`}>
              <RotateCcw size={14} aria-hidden="true" />{tr("最初から", "Restart")}
            </button>
          </div>
          <div className="flex items-center gap-3 flex-1 min-w-[120px]">
            <div className="h-1 flex-1 rounded-full bg-line overflow-hidden" aria-hidden="true">
              <div className="h-full bg-neon" style={{ width: `${(state.t / TOTAL_MS) * 100}%` }} />
            </div>
            <span className="text-xs text-dim tabular-nums">{clock(state.t)} / {clock(TOTAL_MS)}</span>
          </div>
          {/* Motion on / off (kuruma.space-style choice). Disabled when the OS already asks for reduced motion. */}
          <button type="button" role="switch" aria-checked={!still} data-testid="office-motion" disabled={osReduced}
            onClick={() => setMotionOff(!motionOff)}
            className={`${btn} ${still ? "border-line-strong text-dim" : "border-neon text-neon-text"}`}>
            {tr("動き", "Motion")}: {still ? tr("オフ", "Off") : tr("オン", "On")}
          </button>
        </div>

        <ol className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-4">
          {STAGES.map((id, i) => {
            const s = view.stages[id];
            return (
              <li key={id} data-testid="office-step" data-state={s} aria-current={s === "active" ? "step" : undefined}
                className={`rounded-[14px] border px-3 py-2 text-sm font-semibold leading-tight min-w-0 ${
                  s === "active" ? "border-neon bg-neon text-ink" : s === "done" ? "border-line bg-panel text-fg" : "border-line text-dim"}`}>
                {stepLabels[i]}
                <span className="sr-only">{s === "done" ? tr("（完了）", " (done)") : s === "active" ? tr("（進行中）", " (current)") : ""}</span>
              </li>
            );
          })}
        </ol>

        <p data-testid="office-live" aria-live="polite" aria-atomic="true" className="sr-only">{announce}</p>

        <div className="relative rounded-[22px] border border-line overflow-hidden bg-raised h-[62vh] min-h-[380px] max-h-[680px]"
          data-testid="office-stage" data-still={still ? "true" : undefined} data-status={state.status} data-stage={view.stageIndex}>
          <div ref={host} className="absolute inset-0" />
          {failed && (
            <div role="status" data-testid="office-fallback" className="absolute inset-0 grid place-items-center p-6 text-center">
              <div className="max-w-sm">
                <p className="font-semibold text-fg">{tr("この端末では3D表示が使えません。", "3D isn't available on this device.")}</p>
                <p className="text-sm text-soft mt-1">{tr("同じ会議をカード表示で見られます。", "You can watch the same meeting as cards.")}</p>
                <Link href="/board-meeting" className="inline-block mt-3 text-neon-text font-semibold underline">{tr("カード表示を開く", "Open the card view")}</Link>
              </div>
            </div>
          )}
        </div>
        {captions && (
          <ul data-testid="office-captions" className="mt-3 space-y-2">
            {execs.filter(e => bubbles[e.role]?.visible).map(e => (
              <li key={e.role} data-testid="office-caption" data-role={e.role} className="bg-panel border border-line rounded-[14px] px-3 py-2 text-sm">
                <b className="block text-xs text-neon-text">{e.name}</b>
                {bubbles[e.role].thinking ? <span className="vc-dots inline-flex gap-[3px] text-dim" aria-label={tr("考え中", "Thinking")}><span /><span /><span /></span> : bubbles[e.role].text}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-dim mt-3">{tr(
          "吹き出しは要約です。全文はカード表示にあります。役員と社員はデモ用の架空の人物です。",
          "Speech bubbles are shortened; the full text is in the card view. The executives and staff are fictional demo characters.")}</p>
      </div>
    </div>
  );
}
