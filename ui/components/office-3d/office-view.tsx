"use client";
import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ChevronsRight, LayoutList, Pause, Play, RotateCcw, SkipForward } from "lucide-react";
import { useLang } from "@/lib/i18n";
import { DEPARTMENT_EN } from "@/lib/i18n-core";
import { STAGES, TOTAL_MS, deriveView, initialState, replayReducer, toScript, type Meeting } from "@/lib/replay";
import { MEETING_ROOMS, ROOM_LINE_MS, bubblesAt, execStatus, liveSpeaker, planFlight, pmHasPlan, roomLineAt, teamsInPlan, walkProgress, type ExecStatus } from "@/lib/office-3d";
import { useReducedMotion } from "@/components/board-replay/use-reduced-motion";
import type { OfficeScene, SceneDept, SceneRoom } from "./office-scene";

/** Timer resolution while playing (the scene draws at the screen's own rate in between). */
export const OFFICE_TICK_MS = 50;
export const MOTION_KEY = "vc_office_motion";
/** Height (px) the desktop speaker strip can take over the stage, at most. */
export const STRIP_INSET = 124;
/** Height of the status key and camera hint at the bottom of the stage on wide screens (px). */
export const LEGEND_INSET = 80;

export type OfficeAgent = { key: string; department: string };

/** Avatar colours in the speaker strip, matching the figures in the scene. */
export const EXEC_SWATCH: Record<string, string> = { COO: "#5b5fc7", CTO: "#3a3d9e", CMO: "#c4157a", CFO: "#3f7a0a" };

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
  // Phones: the speaker strip goes under the scene instead of over it, so the office stays visible.
  const small = useSyncExternalStore(subscribeSmall, readSmall, () => false);
  const [raw, dispatch] = useReducer(replayReducer, { autoplay: true }, initialState);
  const state = still ? initialState({ reduced: true }) : raw;
  const playing = state.status === "playing";
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<OfficeScene | null>(null);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(0);
  // Side meetings move on to their next line every few seconds (they stay on their first line when still).
  const [roomTick, setRoomTick] = useState(0);
  const [focus, setFocus] = useState<string | null>(null);
  useEffect(() => {
    if (still) return;
    const id = setInterval(() => setRoomTick(n => n + 1), ROOM_LINE_MS);
    return () => clearInterval(id);
  }, [still]);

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
  // The 3D name tags show the role only; the full names are in the speaker strip.
  const sceneExecs = execs.map(e => ({ ...e, name: e.role }));
  const depts = departmentsOf(agents, dept);
  const sceneKey = JSON.stringify([sceneExecs, depts]);
  const pmLit = tr("PM · 方針を受け取りました", "PM · plan received");
  const boardRoom = tr("役員会議室", "Board room");
  const rooms: SceneRoom[] = MEETING_ROOMS.map(r => {
    const line = roomLineAt(r, still ? 0 : roomTick);
    return { id: r.id, title: pick(r, "title"), who: line?.who ?? "", line: line ? pick(line, "text") : "" };
  });
  const roomTitles = rooms.map(r => r.title).join("|");

  // Build the scene once per language (names and labels are baked into it).
  useEffect(() => {
    const el = host.current;
    if (!el || !script) return;
    let cancelled = false;
    import("./office-scene").then(({ OfficeScene, webglAvailable }) => {
      if (cancelled) return;
      if (!webglAvailable()) { setFailed(true); return; }
      try {
        scene.current = new OfficeScene(el, depts, sceneExecs, { still, pmLitLabel: pmLit, boardRoomLabel: boardRoom, rooms });
        setFocus(null);
        setReady(r => r + 1);
      } catch { setFailed(true); }
    }).catch(() => setFailed(true));
    return () => { cancelled = true; scene.current?.dispose(); scene.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rebuilt only when names or labels change
  }, [sceneKey, pmLit, boardRoom, roomTitles]);

  useEffect(() => { scene.current?.setStill(still); }, [still, ready]);

  // Desktop: the strip sits over the top of the stage, so the scene frames the office below it. The inset is
  // the strip's tallest size (a tile with a three-line quote), so the camera does not jump as quotes come and go.
  useEffect(() => {
    scene.current?.setTopInset(small ? 0 : STRIP_INSET, small ? 0 : LEGEND_INSET);
  }, [small, ready]);

  const roomsKey = rooms.map(r => r.line).join("|");
  useEffect(() => { scene.current?.updateRooms(rooms); },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rooms follows roomsKey
    [roomsKey, ready]);

  function showRoom(id: string | null) {
    setFocus(id);
    scene.current?.focusRoom(id);
    // On phones the room list is below the stage: bring the stage into view to show the room.
    if (small) host.current?.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
  }

  function cameraAction(key: "in" | "out" | "reset") {
    if (key === "reset") { setFocus(null); scene.current?.resetView(); }
    else scene.current?.zoomBy(key === "in" ? 1.25 : 0.8);
  }

  const finalText = script ? pick(script.final, "content") : "";
  const teams = teamsInPlan(finalText, depts);
  const view = script ? deriveView(state.t, {
    agenda: pick(script.agenda, "content"),
    parallel: script.parallel.map(s => pick(s, "content")),
    final: pick(script.final, "content"),
  }) : null;

  useEffect(() => {
    if (!view) return;
    const plan = planFlight(state.t);
    scene.current?.update({ walk: walkProgress(state.t), bubbles: bubblesAt(view), plan, pmLit: pmHasPlan(state.t), teams, finished: view.finished });
  });

  if (!script || !view) return <div role="alert" className="px-5 md:px-10 py-10 text-soft">{tr("サンプルの取締役会議を読み込めませんでした。", "Couldn't load the sample board meeting.")}</div>;

  const stepLabels = [
    tr("CEO の指示", "CEO instruction"),
    tr("COO が議題を設定", "COO sets the agenda"),
    tr("CTO・CMO・CFO（並列）", "CTO · CMO · CFO in parallel"),
    tr("最終方針 → PM", "Final plan → PM"),
  ];
  const bubbles = bubblesAt(view);
  const walk = walkProgress(state.t);
  const statusText: Record<ExecStatus, string> = {
    walking: tr("入室中", "Walking in"),
    talking: tr("発言中", "Talking"),
    thinking: tr("考え中", "Thinking"),
    listening: tr("聞いている", "Listening"),
  };
  // Announced when a speaker changes, never per typed character.
  const speaker = liveSpeaker(view);
  const announce = still ? "" : view.finished ? tr("リプレイ終了：方針が PM に渡りました。", "Replay finished: the plan went to the PM.")
    : speaker ? tr(`${speaker} が話しています`, `${speaker} is speaking`) : "";
  const btn = "inline-flex items-center justify-center gap-1.5 h-11 md:h-9 min-w-11 px-3 sm:px-4 rounded-full border text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed";

  const endCard = view.finished && !failed ? (
            <div data-testid="office-end-card" className={`${small ? "mt-3" : "absolute left-3 bottom-3 max-w-sm z-20"} bg-panel border border-line rounded-[18px] p-4 shadow-lg`}>
              <p className="text-xs font-semibold text-neon-text">{tr("会議の結果", "Outcome")}</p>
              <p className="font-semibold text-fg mt-0.5">{teams.length
                ? tr(`方針が決まり、PM から ${teams.length} チームに仕事が渡りました`, `Plan decided: the PM passed work to ${teams.length} teams`)
                : tr("方針が決まり、PM に渡りました", "Plan decided and handed to the PM")}</p>
              {teams.length > 0 && (
                <ul className="flex flex-wrap gap-1.5 mt-2" aria-label={tr("仕事を受け取ったチーム", "Teams that got work")}>
                  {teams.map(id => <li key={id} className="text-xs font-semibold rounded-full bg-neon text-ink px-2.5 py-1">{dept(id)}</li>)}
                </ul>
              )}
              <div className="flex flex-wrap gap-3 mt-3 text-sm font-semibold">
                <Link href="/board-meeting" className="text-neon-text underline">{tr("方針の全文を読む", "Read the full plan")}</Link>
                {!still && <button type="button" onClick={() => dispatch({ type: "RESTART" })} className="text-fg underline">{tr("もう一度見る", "Watch again")}</button>}
              </div>
            </div>
  ) : null;

  // How to move the camera, in the gestures of the device: the wheel with a mouse, a pinch on a touch screen.
  const cameraHint = (
    <>
      <span className="pointer-coarse:hidden">{tr("ドラッグで回転・ホイールでズーム", "Drag to turn · scroll to zoom")}</span>
      <span className="hidden pointer-coarse:inline">{tr("ドラッグで回転・ピンチでズーム", "Drag to turn · pinch to zoom")}</span>
    </>
  );

  // Desktop: a column at the bottom right of the stage. Phones: a row under the stage, so no desk is covered, with the hint beside it.
  const cameraButtons = (
    <div className={small ? "mt-2 flex items-center justify-end gap-2" : "absolute z-20 right-3 bottom-3 flex flex-col gap-1.5"} data-testid="office-camera">
      {small && !view.finished && <p className="mr-auto text-xs text-soft" data-testid="office-camera-hint">{cameraHint}</p>}
      {([["in", tr("拡大", "Zoom in"), "+"], ["out", tr("縮小", "Zoom out"), "−"], ["reset", tr("元の視点に戻す", "Reset the view"), "⟲"]] as const).map(([key, label, icon]) => (
        <button key={key} type="button" onClick={() => cameraAction(key)} aria-label={label} title={label}
          data-testid={key === "reset" ? "office-reset-view" : `office-zoom-${key}`}
          className="grid h-10 w-10 sm:h-9 sm:w-9 place-items-center rounded-full bg-panel/90 border border-line text-lg font-bold leading-none text-fg shadow-sm hover:bg-panel">
          <span aria-hidden="true">{icon}</span>
        </button>
      ))}
    </div>
  );

  // MetaLife-style speaker strip: who is in the meeting, what they are doing, and what they say.
  const speakerStrip = (
    <div data-testid="office-strip" aria-label={tr("参加者", "Participants")}
      className={small ? "mt-3 grid gap-2" : "absolute inset-x-0 top-0 z-20 p-2 grid grid-cols-4 items-start gap-2 pointer-events-none"}>
      {execs.map(e => {
        const b = bubbles[e.role];
        const st = execStatus(b, walk);
        return (
          <div key={e.role} data-testid="office-speaker" data-role={e.role} data-status={st}
            className={`min-w-0 rounded-[14px] border px-2.5 py-2 text-sm transition-colors ${
              st === "talking" || st === "thinking" ? "bg-panel border-neon shadow-md" : small ? "bg-panel border-line" : "bg-panel/85 border-line"}`}>
            <div className="flex items-center gap-2 min-w-0">
              <span aria-hidden="true" className="grid place-items-center h-9 w-9 shrink-0 rounded-full text-xs font-bold text-white" style={{ background: EXEC_SWATCH[e.role] ?? "#5b5fc7" }}>{e.role}</span>
              <span className="min-w-0 flex-1">
                <b className="block truncate text-xs text-fg">{e.name}</b>
                <span className="flex items-center gap-1 text-xs text-soft">
                  <span className="office-dot" data-status={st} aria-hidden="true" />{statusText[st]}
                </span>
              </span>
            </div>
            {b?.visible && (
              <p data-testid="office-line" className={`mt-1.5 text-[12.5px] leading-snug text-fg ${small ? "" : "line-clamp-3"}`}>
                {b.thinking ? <span className="vc-dots inline-flex gap-[3px] text-dim" role="img" aria-label={tr("考え中", "Thinking")}><span /><span /><span /></span> : b.text}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );

  const legend = (
    <ul data-testid="office-legend" aria-label={tr("状況の見方", "Status key")}
      className={small ? "mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-soft" : "flex flex-wrap gap-x-3 gap-y-1 rounded-[14px] bg-panel/85 border border-line px-2.5 py-1.5 text-xs text-soft"}>
      {(["talking", "thinking", "listening", "walking"] as const).map(k => (
        <li key={k} className="inline-flex items-center gap-1.5"><span className="office-dot" data-status={k} aria-hidden="true" />{statusText[k]}</li>
      ))}
      <li className="inline-flex items-center gap-1.5"><span className="office-dot" data-status="working" aria-hidden="true" />{tr("方針を受けて作業中のチーム", "Team working on the plan")}</li>
    </ul>
  );

  return (
    <div className="h-full overflow-auto overflow-x-hidden" tabIndex={0} role="region" aria-label={tr("3D オフィス", "3D office")}>
      <div className="max-w-6xl mx-auto px-4 md:px-10 py-6 md:py-10 min-w-0">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h1 className="page-title text-[30px] md:text-[44px] text-fg">{tr("3D オフィス", "3D office")}</h1>
            <p className="hidden md:block text-sm text-soft mt-1 max-w-2xl">{tr(
              "取締役会議を3Dで再生します。役員が役員会議室に集まって話し、決まった方針が PM に渡ります。右側のガラスの会議室では、社員の別の会議が同時に進んでいます。",
              "The board meeting, replayed in 3D: the executives meet in the board room, talk it through, and the plan goes to the PM. In the glass rooms on the right, staff hold their own meetings at the same time.")}</p>
          </div>
          <Link href="/board-meeting" data-testid="office-to-cards"
            className="inline-flex items-center gap-1.5 h-11 md:h-9 px-4 rounded-full border border-line-strong text-sm font-semibold text-fg hover:border-neon">
            <LayoutList size={14} aria-hidden="true" />{tr("カード表示と全文", "Cards and full text")}
          </Link>
        </header>

        <div className="bg-panel border border-line rounded-[22px] p-2 sm:p-3 sm:pl-4 mb-3 sm:mb-4 flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="flex gap-2">
            <button type="button" data-testid="office-toggle" onClick={() => dispatch({ type: "TOGGLE" })} disabled={still}
              aria-label={playing ? tr("一時停止", "Pause") : tr("再生", "Play")}
              className={`${btn} ${playing ? "border-neon text-neon-text" : "bg-neon text-ink border-neon hover:bg-neon-hover"}`}>
              {playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
              <span className="hidden sm:inline">{playing ? tr("一時停止", "Pause") : tr("再生", "Play")}</span>
            </button>
            <button type="button" data-testid="office-skip" onClick={() => dispatch({ type: "SKIP" })} disabled={still || view.finished}
              aria-label={tr("次へ進む", "Skip to the next step")} className={`${btn} border-line-strong text-fg hover:border-neon`}>
              <SkipForward size={14} aria-hidden="true" /><span className="hidden sm:inline">{tr("次へ", "Skip")}</span>
            </button>
            <button type="button" data-testid="office-end" onClick={() => dispatch({ type: "SKIP_END" })} disabled={still || view.finished}
              aria-label={tr("最後へ飛ばす", "Skip to the end")} className={`${btn} border-line-strong text-fg hover:border-neon`}>
              <ChevronsRight size={14} aria-hidden="true" /><span className="hidden sm:inline">{tr("最後へ", "End")}</span>
            </button>
            <button type="button" data-testid="office-restart" onClick={() => dispatch({ type: "RESTART" })} disabled={still}
              aria-label={tr("最初から再生", "Restart replay")} className={`${btn} border-line-strong text-fg hover:border-neon`}>
              <RotateCcw size={14} aria-hidden="true" /><span className="hidden sm:inline">{tr("最初から", "Restart")}</span>
            </button>
          </div>
          <div className="order-last sm:order-none basis-full sm:basis-auto flex items-center gap-3 flex-1 min-w-[120px] px-1 sm:px-0">
            <div className="h-1 flex-1 rounded-full bg-line overflow-hidden" aria-hidden="true">
              <div className="h-full bg-neon" style={{ width: `${(state.t / TOTAL_MS) * 100}%` }} />
            </div>
            <span className="text-xs text-dim tabular-nums">{clock(state.t)} / {clock(TOTAL_MS)}</span>
          </div>
          {/* Motion on / off (kuruma.space-style choice). Disabled when the OS already asks for reduced motion. */}
          <button type="button" role="switch" aria-checked={!still} data-testid="office-motion" disabled={osReduced}
            onClick={() => setMotionOff(!motionOff)}
            className={`${btn} ml-auto sm:ml-0 ${still ? "border-line-strong text-dim" : "border-neon text-neon-text"}`}>
            {tr("動き", "Motion")}: {still ? tr("オフ", "Off") : tr("オン", "On")}
          </button>
        </div>

        {/* Phones: one line for the current step, so the scene is on the first screen. */}
        <p data-testid="office-step-line" className="md:hidden text-sm font-semibold text-fg mb-3">
          {view.finished ? tr("完了：方針が各チームへ", "Done: the plan went to the teams")
            : tr(`ステップ ${Math.min(view.stageIndex, 3) + 1}/4：`, `Step ${Math.min(view.stageIndex, 3) + 1} of 4: `) + stepLabels[Math.min(view.stageIndex, 3)]}
        </p>
        <ol className="hidden md:grid grid-cols-4 gap-2 mb-4">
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

        <div className="relative rounded-[22px] border border-line overflow-hidden bg-raised h-[54vh] sm:h-[62vh] min-h-[400px] max-h-[680px]"
          data-testid="office-stage" data-still={still ? "true" : undefined} data-status={state.status} data-stage={view.stageIndex}>
          <div ref={host} className="absolute inset-0" />
          {!failed && (
            <>
              {!small && speakerStrip}
              {!small && cameraButtons}
              {/* Status key and camera hint sit inside the stage on wide screens, so they are never below the fold. */}
              {!small && <div className="pointer-events-none absolute left-3 bottom-3 z-20 flex flex-col items-start gap-1.5 max-w-[calc(100%-5rem)]">
                {legend}
                {!view.finished && <p className="rounded-full bg-panel/85 border border-line px-2.5 py-1 text-xs text-soft" data-testid="office-camera-hint">
                  {cameraHint}
                </p>}
              </div>}
            </>
          )}
          {!small && endCard}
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
        {small && !failed && cameraButtons}
        {small && !failed && speakerStrip}
        {small && endCard}
        {small && legend}
        {!failed && (
          <section data-testid="office-rooms" aria-labelledby="office-rooms-title" className="mt-4">
            <h2 id="office-rooms-title" className="text-base font-semibold text-fg mb-2">{tr(`会議室 · ${rooms.length + 1}`, `Meeting rooms · ${rooms.length + 1}`)}</h2>
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <li data-testid="office-room" data-room="board" className={`rounded-[16px] border bg-panel p-3 text-sm ${focus === null ? "border-neon" : "border-line"}`}>
                <p className="font-semibold text-fg">{boardRoom}</p>
                <p className="text-xs text-soft mt-0.5">{tr("取締役会議（このリプレイ）", "Board meeting (this replay)")} · {execs.map(e => e.role).join(", ")}</p>
                <p className="text-[12.5px] text-fg mt-1.5 line-clamp-2">{view.finished ? tr("方針が決まり PM に渡りました。", "The plan is decided and with the PM.") : speaker ? tr(`${speaker} が発言中`, `${speaker} is speaking`) : tr("役員が集まっています。", "The executives are gathering.")}</p>
                <button type="button" onClick={() => showRoom(null)} aria-pressed={focus === null} data-testid="office-room-show"
                  className="mt-2 text-xs font-semibold text-neon-text underline">{tr("フロア全体を見る", "Show the whole floor")}</button>
              </li>
              {rooms.map(r => {
                const people = MEETING_ROOMS.find(m => m.id === r.id)?.people ?? [];
                return (
                  <li key={r.id} data-testid="office-room" data-room={r.id} className={`rounded-[16px] border bg-panel p-3 text-sm ${focus === r.id ? "border-neon" : "border-line"}`}>
                    <p className="font-semibold text-fg">{r.title}</p>
                    <p className="text-xs text-soft mt-0.5">{tr(`${people.length}人`, `${people.length} people`)} · {people.join(", ")}</p>
                    <p data-testid="office-room-line" className="text-[12.5px] text-fg mt-1.5 line-clamp-3"><b>{r.who}</b>: {r.line}</p>
                    <button type="button" onClick={() => showRoom(r.id)} aria-pressed={focus === r.id} data-testid="office-room-show"
                      className="mt-2 text-xs font-semibold text-neon-text underline">{tr("3Dでこの部屋を見る", "Show this room in 3D")}</button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        <p className="text-xs text-dim mt-3">{tr(
          "発言は要約です。全文はカード表示にあります。役員と社員、ほかの会議の内容はデモ用の架空のものです。",
          "Lines are shortened; the full text is in the card view. The executives, staff and side meetings are fictional demo content.")}</p>
      </div>
    </div>
  );
}
