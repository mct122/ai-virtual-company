// @vitest-environment jsdom
// Motion for the demo pages: timing rules (lib/motion.ts), the lazy MotionProvider, message arrivals in
// channels / DMs, and the board-replay thinking state and hand-off. Reduced motion = final state at once.
// No test waits on the wall clock: timers are fake and motion's frames run on a virtual clock
// (runFrames), so a busy CPU in the parallel run cannot change what a test sees.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { installFetch, stubBrowserApis } from "./fetch-mock";
import {
  EASE_OUT, MAX_TRANSITION_MS, MOTION, chipDelayMs, handoffState, trackArrivals, tween,
} from "@/lib/motion";
import { MotionProvider, loadFeatures, useMotionReady, useStill } from "@/components/motion/motion-provider";
import { Arrival, useArrivals } from "@/components/motion/arrival";
import { BoardReplay } from "@/components/board-replay/board-replay";
import { STAGE_START, TOTAL_MS, type Meeting } from "@/lib/replay";
import { MotionGlobalConfig, frameData, processFrame } from "motion/react";

const nav = vi.hoisted(() => ({ params: { employee: "Morgan" } as Record<string, string> }));
vi.mock("next/navigation", () => ({ useParams: () => nav.params }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));
import DmPage from "@/app/dm/[employee]/page";

const MEETING: Meeting = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "demo-data/board/sample_board_meeting.json"), "utf-8"));

function mockReducedMotion(matches: boolean) {
  window.matchMedia = vi.fn().mockImplementation((q: string) => ({
    matches, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

/** One 60 fps animation frame (ms). */
const FRAME_MS = 1000 / 60;

/**
 * Run motion's frame loop on a virtual clock for `ms`, one 60 fps frame at a time. Motion steps its
 * tweens on animation frames, which fake timers do not drive (motion keeps its own reference to
 * requestAnimationFrame), so the test owns the timeline instead: with useManualTiming, motion reads
 * the time only from the frames passed here and never from performance.now(). A busy CPU can delay
 * a real frame but not these, so "done within `ms`" means exactly that.
 */
function runFrames(ms: number) {
  act(() => {
    const start = frameData.timestamp;
    for (let t = FRAME_MS; t < ms + FRAME_MS / 2; t += FRAME_MS) processFrame(start + Math.min(t, ms));
  });
}

/** Let MotionProvider's idle timer fire and the feature chunk resolve (fake or real timers). */
async function featuresIn() {
  await act(async () => {
    if (vi.isFakeTimers()) vi.advanceTimersByTime(250); else await new Promise(r => setTimeout(r, 250));
    await loadFeatures();
  });
}

beforeEach(() => {
  localStorage.clear();
  // @ts-expect-error jsdom has no matchMedia; most tests run without it (= motion allowed)
  delete window.matchMedia;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); MotionGlobalConfig.useManualTiming = false; });

/** Fake timers (the provider's idle timer) and the virtual frame clock for the tween tests. */
function virtualClock() {
  vi.useFakeTimers();
  MotionGlobalConfig.useManualTiming = true;
}

describe("lib/motion timing rules", () => {
  it("UT-UI-204 every transition, delay included, ends within 300 ms; still = no duration, no delay", () => {
    for (const ms of [MOTION.enterMs, MOTION.cardMs]) expect(ms).toBeLessThanOrEqual(MAX_TRANSITION_MS);
    // The last chip of a row of three (or of any length) still ends in time.
    for (const i of [0, 1, 2, 10]) expect(chipDelayMs(i, false) + MOTION.chipMs).toBeLessThanOrEqual(MAX_TRANSITION_MS);
    expect(chipDelayMs(-1, false)).toBe(0);
    expect(chipDelayMs(1, false)).toBe(MOTION.chipStepMs);
    expect(chipDelayMs(2, true)).toBe(0);
    expect(tween(200, false, 40)).toEqual({ duration: 0.2, delay: 0.04, ease: EASE_OUT });
    expect(tween(200, false)).toEqual({ duration: 0.2, delay: 0, ease: EASE_OUT });
    expect(tween(200, true, 40)).toEqual({ duration: 0, delay: 0 });
  });

  it("UT-UI-205 trackArrivals: the first list is the baseline, later ids are fresh, a new key starts over", () => {
    const a = trackArrivals(null, "general", ["m1", "m2"]);
    expect([...a.fresh]).toEqual([]);
    expect(trackArrivals(a, "general", ["m1", "m2"])).toBe(a); // unchanged → same object (no re-render)
    expect(trackArrivals(a, "general", ["m2"])).toBe(a); // a filtered list is not an arrival
    const b = trackArrivals(a, "general", ["m1", "m2", "m3"]);
    expect([...b.fresh]).toEqual(["m3"]);
    expect([...b.seen].sort()).toEqual(["m1", "m2", "m3"]);
    const c = trackArrivals(b, "general", ["m1", "m2", "m3", "m4"]);
    expect([...c.fresh]).toEqual(["m4"]);
    const d = trackArrivals(c, "maple-bakery", ["x1", "m4"]);
    expect([...d.fresh]).toEqual([]);
    expect(d.key).toBe("maple-bakery");
  });

  it("UT-UI-206 handoffState: pending → ready when the answer is in → sent once the COO starts", () => {
    expect(handoffState(false, false)).toBe("pending");
    expect(handoffState(true, false)).toBe("ready");
    expect(handoffState(true, true)).toBe("sent");
    expect(handoffState(false, true)).toBe("sent");
  });
});

function Probe() {
  const still = useStill();
  const ready = useMotionReady();
  return <p data-testid="probe">{`${still ? "still" : "moving"}/${ready ? "ready" : "loading"}`}</p>;
}

describe("MotionProvider", () => {
  it("UT-UI-207 loads the animation features after the first render; until then (and with reduced motion) everything is still", async () => {
    vi.useFakeTimers();
    render(<Probe />);
    expect(screen.getByTestId("probe").textContent).toBe("still/loading"); // no provider: still

    const { unmount } = render(<MotionProvider><Probe /></MotionProvider>);
    const probes = () => screen.getAllByTestId("probe").map(p => p.textContent);
    expect(probes()[1]).toBe("still/loading");
    await featuresIn();
    expect(probes()[1]).toBe("moving/ready");
    unmount();

    mockReducedMotion(true);
    render(<MotionProvider><Probe /></MotionProvider>);
    await featuresIn();
    expect(screen.getAllByTestId("probe").at(-1)!.textContent).toBe("still/ready");
  });

  it("UT-UI-208 waits for an idle moment when the browser offers requestIdleCallback, and cancels it on unmount", async () => {
    const cancel = vi.fn();
    let idle: (() => void) | null = null;
    vi.stubGlobal("requestIdleCallback", vi.fn((cb: () => void) => { idle = cb; return 7; }));
    vi.stubGlobal("cancelIdleCallback", cancel);
    const { unmount } = render(<MotionProvider><Probe /></MotionProvider>);
    expect(screen.getByTestId("probe").textContent).toBe("still/loading");
    expect(window.requestIdleCallback).toHaveBeenCalledWith(expect.any(Function), { timeout: 1500 });
    await act(async () => { idle!(); await loadFeatures(); });
    expect(screen.getByTestId("probe").textContent).toBe("moving/ready");
    unmount();
    expect(cancel).toHaveBeenCalledWith(7);
  });
});

function Thread({ chat, ids, ready = true }: { chat: string; ids: string[]; ready?: boolean }) {
  const fresh = useArrivals(chat, ids, ready);
  return <>{ids.map(id => <Arrival key={id} fresh={fresh.has(id)}><p>{id}</p></Arrival>)}</>;
}
const arrivals = () => screen.getAllByTestId("message-arrival");
const freshTexts = () => arrivals().filter(a => a.dataset.fresh === "true").map(a => a.textContent);

describe("Message arrivals (channels / DMs)", () => {
  it("UT-UI-209 the history a chat opens with stays put; a message that arrives later fades and slides in", async () => {
    virtualClock();
    const ui = (chat: string, ids: string[], ready = true) => <MotionProvider><Thread chat={chat} ids={ids} ready={ready} /></MotionProvider>;
    const { rerender } = render(ui("general", [], false));
    await featuresIn();
    rerender(ui("general", ["m1", "m2"]));
    expect(arrivals()).toHaveLength(2);
    expect(freshTexts()).toEqual([]);
    expect(arrivals().every(a => a.style.opacity === "1")).toBe(true);

    rerender(ui("general", ["m1", "m2", "m3"]));
    expect(freshTexts()).toEqual(["m3"]);
    const m3 = arrivals()[2];
    expect(Number(m3.style.opacity)).toBeLessThan(1); // starts from its entry state
    runFrames(MAX_TRANSITION_MS); // the tween, delay included, ends within the 300 ms cap
    expect(m3.style.opacity).toBe("1");
    expect(m3.style.transform).toBe("none");

    // Switching chats: the new chat's history is a fresh baseline again.
    rerender(ui("maple-bakery", ["x1", "x2"]));
    expect(freshTexts()).toEqual([]);
  });

  it("UT-UI-210 reduced motion: an arriving message is shown in its final state at once", async () => {
    vi.useFakeTimers();
    mockReducedMotion(true);
    const ui = (ids: string[]) => <MotionProvider><Thread chat="general" ids={ids} /></MotionProvider>;
    const { rerender } = render(ui(["m1"]));
    await featuresIn();
    rerender(ui(["m1", "m2"]));
    expect(freshTexts()).toEqual([]);
    expect(arrivals().every(a => a.style.opacity === "1" && !/translate/.test(a.style.transform))).toBe(true);
  });

  it("UT-UI-211 DM page: polled replies slide in, the opening history does not", async () => {
    // No wall-clock waits: the provider's idle moment and the 3 s poll happen when the test says so.
    // Only intervals are fake; setTimeout stays real for Testing Library's own waits.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    let idle: (() => void) | null = null;
    vi.stubGlobal("requestIdleCallback", vi.fn((cb: () => void) => { idle = cb; return 1; }));
    vi.stubGlobal("cancelIdleCallback", vi.fn());
    stubBrowserApis();
    const thread = [{ id: "d1", role: "agent", agent: "Morgan", content: "status update", createdAt: "2026-12-01T10:00:00Z" }];
    installFetch({
      "GET /api/roster": () => [{ key: "Morgan", full_name: "Morgan", emoji: "📋", department: "PM" }],
      "GET /api/dm/Morgan": () => thread,
    });
    const { unmount } = render(<MotionProvider><DmPage /></MotionProvider>);
    expect(await screen.findByText("status update")).toBeInTheDocument();
    await act(async () => { idle!(); await loadFeatures(); });
    expect(freshTexts()).toEqual([]);
    thread.push({ id: "d2", role: "agent", agent: "Morgan", content: "new reply", createdAt: "2026-12-01T10:05:00Z" });
    expect(screen.queryByText("new reply")).not.toBeInTheDocument(); // only the next poll brings it
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); }); // one poll
    // An upper bound for the mocked fetch to land, not a wait: it resolves as soon as the text is there.
    expect(await screen.findByText("new reply", undefined, { timeout: 4000 })).toBeInTheDocument();
    const fresh = arrivals().filter(a => a.dataset.fresh === "true");
    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toHaveTextContent("new reply");
    unmount(); // while cancelIdleCallback is still stubbed
  });
});

const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const chips = () => screen.getAllByTestId("handoff-chip").map(c => c.dataset.state);

describe("Board replay motion", () => {
  it("UT-UI-212 thinking shows pulsing dots and a shimmering skeleton; the answer fades in; the hand-off lights up chip by chip", async () => {
    vi.useFakeTimers();
    render(<MotionProvider><BoardReplay meeting={MEETING} autoplay /></MotionProvider>);
    await featuresIn();
    expect(chips()).toEqual(["pending", "pending", "pending"]);
    expect(screen.getByTestId("handoff")).not.toHaveAttribute("data-flowing");

    advance(STAGE_START.parallel + 1000);
    expect(screen.getAllByTestId("thinking-dots")).toHaveLength(3);
    expect(screen.getAllByTestId("thinking-skeleton")[0].querySelectorAll(".vc-shimmer")).toHaveLength(3);

    advance(19000 - STAGE_START.parallel - 1000); // CTO writes from 18.5 s
    const cto = screen.getAllByTestId("agent-card")[0];
    expect(cto.dataset.phase).toBe("writing");
    expect(cto.querySelector('[data-testid="card-text"]')).toBeInTheDocument();

    advance(31500 - 19000); // CTO done at 31 s, CMO / CFO still writing
    expect(chips()).toEqual(["ready", "pending", "pending"]);
    advance(40000 - 31500);
    expect(chips()).toEqual(["ready", "ready", "ready"]);

    advance(STAGE_START.final + 500 - 40000); // the COO takes the three answers
    expect(chips()).toEqual(["sent", "sent", "sent"]);
    expect(screen.getByTestId("handoff")).toHaveAttribute("data-flowing", "true");
    expect(screen.getAllByTestId("agent-card").every(c => c.dataset.handoff === "sent")).toBe(true);
    const plan = screen.getByTestId("final-plan");
    expect(plan.dataset.phase).toBe("thinking");
    expect(screen.getAllByTestId("merged-chip").map(c => c.textContent)).toEqual(["CTO", "CMO", "CFO"]);
    expect(Number((plan.parentElement as HTMLElement).style.opacity)).toBeLessThan(1); // the plan card is arriving (UT-UI-215)

    advance(TOTAL_MS);
    expect(screen.getByTestId("handoff")).not.toHaveAttribute("data-flowing");
    expect(screen.queryByTestId("thinking-dots")).not.toBeInTheDocument();
  });

  it("UT-UI-215 the merged plan card fades and rises into place within 300 ms of the hand-off", async () => {
    virtualClock();
    render(<MotionProvider><BoardReplay meeting={MEETING} /></MotionProvider>);
    await featuresIn();
    const skip = screen.getByRole("button", { name: "Skip to the next step" });
    for (let i = 0; i < 3; i++) act(() => { skip.click(); }); // straight to the COO's final stage
    const arriving = screen.getByTestId("final-plan").parentElement as HTMLElement;
    expect(Number(arriving.style.opacity)).toBeLessThan(1);
    runFrames(MAX_TRANSITION_MS / 2);
    const mid = Number(arriving.style.opacity);
    expect(mid).toBeGreaterThan(0); // moving, not jumping: part-way through at 150 ms ...
    expect(mid).toBeLessThan(1);
    runFrames(MAX_TRANSITION_MS / 2); // ... and fully in place by 300 ms
    expect(arriving.style.opacity).toBe("1");
    expect(arriving.style.transform).toBe("none");
  });

  it("UT-UI-213 reduced motion: the finished meeting with the hand-off done, nothing mid-transition", async () => {
    vi.useFakeTimers();
    mockReducedMotion(true);
    render(<MotionProvider><BoardReplay meeting={MEETING} autoplay /></MotionProvider>);
    await featuresIn();
    expect(chips()).toEqual(["sent", "sent", "sent"]);
    expect(screen.getByTestId("handoff")).not.toHaveAttribute("data-flowing");
    expect(screen.queryByTestId("thinking-dots")).not.toBeInTheDocument();
    expect(screen.getAllByTestId("merged-chip")).toHaveLength(3);
    const styled = [...document.querySelectorAll<HTMLElement>("[style]")].filter(e => e.style.opacity !== "");
    expect(styled.length).toBeGreaterThan(0);
    expect(styled.every(e => e.style.opacity === "1")).toBe(true);
  });

  it("UT-UI-214 the hand-off chips name each executive's state for screen readers (EN)", async () => {
    vi.useFakeTimers();
    render(<BoardReplay meeting={MEETING} />);
    expect(screen.getByRole("list", { name: "Hand-off to the COO" })).toBeInTheDocument();
    expect(screen.getAllByTestId("handoff-chip")[0]).toHaveTextContent("CTO: working");
    act(() => { screen.getByRole("button", { name: "Skip to the end" }).click(); });
    expect(screen.getAllByTestId("handoff-chip")[0]).toHaveTextContent("CTO: handed to the COO");
  });
});
