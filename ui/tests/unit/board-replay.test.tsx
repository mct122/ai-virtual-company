// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import { BoardReplay } from "@/components/board-replay/board-replay";
import { FullTranscript } from "@/components/board-replay/full-transcript";
import { setLang } from "@/lib/i18n";
import { STAGE_START, TOTAL_MS, type Meeting } from "@/lib/replay";

const MEETING: Meeting = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "demo-data/board/sample_board_meeting.json"), "utf-8"));

/** Testing Library matches whitespace-collapsed text; collapse the multi-line demo text the same way. */
const norm = (s: unknown) => String(s).replace(/\s+/g, " ").trim();
const replay = () => screen.getByTestId("board-replay");
const cards = () => screen.getAllByTestId("agent-card");
const phases = () => cards().map(c => c.dataset.phase);
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const live = () => screen.getByTestId("replay-live").textContent;

function mockReducedMotion(matches: boolean) {
  window.matchMedia = vi.fn().mockImplementation((q: string) => ({
    matches, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  // @ts-expect-error jsdom has no matchMedia; most tests run without it
  delete window.matchMedia;
});
afterEach(() => { vi.useRealTimers(); });

describe("BoardReplay", () => {
  it("UT-UI-151 renders idle in English: controls, 4-step stepper, empty final box, why-parallel note", () => {
    render(<BoardReplay meeting={MEETING} />);
    expect(replay().dataset.status).toBe("idle");
    expect(screen.getByRole("button", { name: "Play replay" })).toBeInTheDocument();
    for (const name of ["Skip to the next step", "Skip to the end", "Restart replay"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    const steps = screen.getAllByTestId("replay-step");
    expect(steps.map(s => s.dataset.state)).toEqual(["active", "pending", "pending", "pending"]);
    expect(steps[0]).toHaveAttribute("aria-current", "step");
    expect(screen.getByText("CTO · CMO · CFO in parallel")).toBeInTheDocument();
    expect(screen.getByText("Final plan appears here")).toBeInTheDocument();
    expect(screen.getByText("Why parallel?")).toBeInTheDocument();
    expect(screen.getByText(MEETING.instruction_en as string)).toBeInTheDocument();
    expect(phases()).toEqual(["waiting", "waiting", "waiting"]);
    expect(live()).toBe(""); // nothing announced before Play
    expect(screen.getByTestId("replay-clock").textContent).toBe("0:00 / 1:00");
  });

  it("UT-UI-152 autoplay plays: agenda types, the three cards overlap (Thinking / Writing…), all reach Done", () => {
    render(<BoardReplay meeting={MEETING} autoplay />);
    expect(screen.getByRole("button", { name: "Pause replay" })).toBeInTheDocument();
    expect(live()).toBe("Step 1 of 4: The CEO gives the instruction");
    advance(STAGE_START.agenda + 3000);
    const agenda = screen.getByTestId("agenda-card");
    expect(agenda.dataset.phase).toBe("writing");
    const typedText = agenda.querySelector("p.whitespace-pre-wrap")!.textContent!;
    expect(typedText.length).toBeGreaterThan(1);
    expect(typedText.length).toBeLessThan((MEETING.steps[0].content_en as string).length);
    expect(live()).toBe("Step 2 of 4: The COO sets the agenda");

    advance(STAGE_START.parallel + 1000 - (STAGE_START.agenda + 3000));
    expect(phases()).toEqual(["thinking", "thinking", "thinking"]);
    expect(screen.getAllByTestId("thinking-skeleton")).toHaveLength(3);
    expect(screen.getAllByText("Thinking")).toHaveLength(3);
    expect(live()).toBe("Step 3 of 4: CTO, CMO and CFO answer in parallel");

    advance(21500 - (STAGE_START.parallel + 1000));
    expect(phases()).toEqual(["writing", "writing", "thinking"]);
    expect(screen.getAllByText("Writing…")).toHaveLength(2);

    advance(STAGE_START.final + 500 - 21500);
    expect(phases()).toEqual(["done", "done", "done"]);
    expect(screen.getByText(norm(MEETING.steps[3].content_en))).toBeInTheDocument();
    expect(screen.getByTestId("final-plan").dataset.phase).toBe("thinking");
    expect(live()).toBe("Step 4 of 4: The COO merges them into the final plan");

    advance(TOTAL_MS);
    expect(replay().dataset.status).toBe("done");
    expect(screen.getByTestId("final-plan").dataset.phase).toBe("done");
    expect(screen.getByTestId("final-plan")).toHaveTextContent("[Decision]");
    expect(live()).toBe("Replay finished: the final plan is ready.");
    expect(screen.getAllByTestId("replay-step").map(s => s.dataset.state)).toEqual(["done", "done", "done", "done"]);
    expect(screen.getByRole("button", { name: "Skip to the end" })).toBeDisabled();
    expect(screen.getByTestId("replay-clock").textContent).toBe("1:00 / 1:00");
  });

  it("UT-UI-153 Pause stops progress, Play resumes, Skip jumps a stage, End and Restart work", () => {
    render(<BoardReplay meeting={MEETING} />);
    fireEvent.click(screen.getByRole("button", { name: "Play replay" }));
    advance(2000);
    fireEvent.click(screen.getByRole("button", { name: "Pause replay" }));
    expect(replay().dataset.status).toBe("paused");
    const clock = screen.getByTestId("replay-clock").textContent;
    advance(10000);
    expect(screen.getByTestId("replay-clock").textContent).toBe(clock);
    expect(replay().dataset.stage).toBe("0");

    fireEvent.click(screen.getByRole("button", { name: "Skip to the next step" }));
    expect(replay().dataset.stage).toBe("1");
    expect(replay().dataset.status).toBe("paused");
    fireEvent.click(screen.getByRole("button", { name: "Play replay" }));
    advance(1000);
    expect(replay().dataset.status).toBe("playing");

    fireEvent.click(screen.getByRole("button", { name: "Skip to the end" }));
    expect(replay().dataset.status).toBe("done");
    expect(phases()).toEqual(["done", "done", "done"]);
    fireEvent.click(screen.getByRole("button", { name: "Restart replay" }));
    expect(replay().dataset.status).toBe("playing");
    expect(replay().dataset.stage).toBe("0");
    expect(screen.getByText("Final plan appears here")).toBeInTheDocument();
  });

  it("UT-UI-154 Japanese: labels, phase chips, announcements and the meeting text switch language", () => {
    localStorage.setItem("vc_lang", "ja");
    render(<BoardReplay meeting={MEETING} autoplay />);
    expect(screen.getByRole("button", { name: "リプレイを一時停止" })).toBeInTheDocument();
    expect(screen.getByText(MEETING.instruction)).toBeInTheDocument();
    expect(screen.getByText("最終方針はここに表示されます")).toBeInTheDocument();
    expect(screen.getByText("なぜ並列？")).toBeInTheDocument();
    expect(live()).toBe("ステップ 1/4：CEO が指示を出します");
    advance(STAGE_START.parallel + 500);
    expect(screen.getAllByText("考え中")).toHaveLength(3);
    advance(TOTAL_MS);
    expect(screen.getAllByText("完了").length).toBeGreaterThanOrEqual(5);
    expect(screen.getByText(norm(MEETING.steps[1].content))).toBeInTheDocument();
    expect(live()).toBe("リプレイ終了：最終方針が出ました。");
    act(() => setLang("en"));
    expect(screen.getByText(norm(MEETING.steps[1].content_en))).toBeInTheDocument();
  });

  it("UT-UI-291 an executive in timed_out ends on a \"No answer\" chip; the others end on Done", () => {
    mockReducedMotion(true);
    render(<BoardReplay meeting={{ ...MEETING, timed_out: ["cfo"] }} autoplay />);
    const chips = cards().map(c => within(c).getByTestId("phase-chip"));
    expect(chips.map(c => c.dataset.state)).toEqual(["done", "done", "no_answer"]);
    expect(chips[2]).toHaveTextContent("No answer (time limit)");
    expect(cards()[2].dataset.phase).toBe("done");
  });

  it("UT-UI-155 prefers-reduced-motion: finished state at once, no typing, controls stay, Restart shows the end", () => {
    mockReducedMotion(true);
    render(<BoardReplay meeting={MEETING} autoplay />);
    expect(replay().dataset.status).toBe("done");
    expect(phases()).toEqual(["done", "done", "done"]);
    expect(screen.queryByTestId("thinking-skeleton")).not.toBeInTheDocument();
    expect(screen.getByTestId("final-plan")).toHaveTextContent("[Decision]");
    expect(live()).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Restart replay" }));
    advance(1000);
    expect(replay().dataset.status).toBe("done");
    expect(screen.getByTestId("final-plan").dataset.phase).toBe("done");
    expect(screen.getByRole("button", { name: "Play replay" })).toBeInTheDocument();
  });

  it("UT-UI-156 renders nothing for a transcript without agenda / parallel / final steps", () => {
    const { container } = render(<BoardReplay meeting={{ instruction: "x", steps: [] }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("UT-UI-157 the timer stops on unmount (no ticks after)", () => {
    const { unmount } = render(<BoardReplay meeting={MEETING} autoplay />);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("FullTranscript", () => {
  it("UT-UI-158 lists the CEO instruction and every step, in the active language", () => {
    render(<FullTranscript meeting={MEETING} />);
    const box = screen.getByTestId("full-transcript");
    expect(within(box).getByText("Full transcript")).toBeInTheDocument();
    expect(within(box).getByText(MEETING.instruction_en as string)).toBeInTheDocument();
    for (const s of MEETING.steps) expect(within(box).getByText(norm(s.content_en))).toBeInTheDocument();
    act(() => setLang("ja"));
    expect(within(box).getByText("会議の全文")).toBeInTheDocument();
    expect(within(box).getByText(norm(MEETING.steps[4].content))).toBeInTheDocument();
  });
});

describe("BoardReplay — auto-scroll", () => {
  let calls: string[];
  beforeEach(() => {
    calls = [];
    // Everything is "below the fold" in this fake layout.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ top: 2000, bottom: 2400, left: 0, right: 0, width: 0, height: 400, x: 0, y: 2000, toJSON: () => ({}) } as DOMRect);
    Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
      calls.push((this as HTMLElement).dataset.testid ?? (this.querySelector("[data-testid=final-plan]") ? "final" : "?"));
    });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  it("UT-UI-167 while playing, brings the executive cards and then the final plan into view, without moving focus", () => {
    render(<BoardReplay meeting={MEETING} autoplay />);
    const focused = document.activeElement;
    advance(STAGE_START.parallel + 200);
    expect(calls).toEqual(["parallel-cards"]);
    advance(STAGE_START.final - STAGE_START.parallel + 200);
    expect(calls).toEqual(["parallel-cards", "final"]);
    expect(document.activeElement).toBe(focused);
  });

  it("UT-UI-168 does not scroll after the user scrolls during playback, and scrolls again after Restart", () => {
    render(<BoardReplay meeting={MEETING} autoplay />);
    advance(1000);
    fireEvent.wheel(window);
    advance(STAGE_START.final);
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByTestId("replay-restart"));
    if (replay().dataset.status !== "playing") fireEvent.click(screen.getByTestId("replay-toggle"));
    advance(STAGE_START.parallel + 200);
    expect(calls).toEqual(["parallel-cards"]);
  });

  it("UT-UI-169 never auto-scrolls with prefers-reduced-motion (the finished meeting is shown at once)", () => {
    mockReducedMotion(true);
    render(<BoardReplay meeting={MEETING} autoplay />);
    advance(TOTAL_MS);
    expect(calls).toEqual([]);
  });
});
