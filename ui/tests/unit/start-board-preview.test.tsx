// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { act, render, screen } from "@testing-library/react";

// The reader looks up the transcript path when it runs, so each test can point it at its own file.
const target = vi.hoisted(() => ({ file: "" }));
vi.mock("@/lib/paths", () => ({ PATHS: { get boardMeeting() { return target.file; } } }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

import { firstLine, readBoardPreview, PREVIEW_MAX_CHARS, type BoardPreview } from "@/lib/board-data";
import { StartBoardPreview, PREVIEW_FIRST_MS, PREVIEW_STEP_MS } from "@/components/start-board-preview";
import { setLang } from "@/lib/i18n";

const meetingFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "avc-preview-")), "sample_board_meeting.json");
target.file = meetingFile;
const SAMPLE = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "demo-data/board/sample_board_meeting.json"), "utf-8"));

const preview: BoardPreview = {
  instruction: "予約サイトのパッケージを売りたい", instruction_en: "We want to sell a booking-site package.",
  lines: [
    { role: "COO", name: "田中（COO）", name_en: "Graham Whitaker (COO)", phase: "議題設定", phase_en: "Agenda", line: "議題を3つに絞ります。", line_en: "Three topics." },
    { role: "CTO", name: "鈴木（CTO）", name_en: "Daniel Okafor (CTO)", phase: "意見", phase_en: "Opinion", line: "既存の実装を再利用します。", line_en: "Reuse the shop." },
    { role: "COO", name: "田中（COO）", name_en: "Graham Whitaker (COO)", phase: "最終方針", phase_en: "Final decision", line: "【方針】来月から販売する。", line_en: "[Decision] Sell from next month." },
  ],
};

const visible = () => screen.getAllByTestId("preview-line").filter(li => li.dataset.visible === "true").length;
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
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

describe("Start page board-meeting preview", () => {
  it("UT-UI-244 firstLine takes the first non-empty line without list markers and cuts long lines at a word with an ellipsis", () => {
    expect(firstLine("\n\n- First point\nsecond")).toBe("First point");
    expect(firstLine("1. Scope and price")).toBe("Scope and price");
    expect(firstLine("・標準：3機能")).toBe("標準：3機能");
    expect(firstLine(undefined)).toBe("");
    const long = "word ".repeat(40).trim();
    const cut = firstLine(long);
    expect(cut.length).toBeLessThanOrEqual(PREVIEW_MAX_CHARS);
    expect(cut.endsWith("word…")).toBe(true);
    expect(firstLine("あ".repeat(200))).toBe(`${"あ".repeat(PREVIEW_MAX_CHARS - 1)}…`);
  });

  it("UT-UI-245 readBoardPreview turns the sample transcript into the instruction plus one line per step, in order; null when missing or empty", () => {
    fs.writeFileSync(meetingFile, JSON.stringify(SAMPLE));
    const p = readBoardPreview()!;
    expect(p.lines.map(l => l.role)).toEqual(SAMPLE.steps.map((s: { role: string }) => s.role));
    expect(p.instruction_en).toBe(firstLine(SAMPLE.instruction_en));
    expect(p.lines[0].line_en).toBe(firstLine(SAMPLE.steps[0].content_en));
    expect(p.lines.at(-1)!.line_en.startsWith("[Decision]")).toBe(true);
    expect(p.lines.at(-1)!.line.startsWith("【方針】")).toBe(true);
    for (const l of p.lines) expect(l.line_en.length).toBeLessThanOrEqual(PREVIEW_MAX_CHARS);
    fs.writeFileSync(meetingFile, JSON.stringify({ steps: [] }));
    expect(readBoardPreview()).toBeNull();
    fs.writeFileSync(meetingFile, "{broken");
    expect(readBoardPreview()).toBeNull();
    fs.rmSync(meetingFile);
    expect(readBoardPreview()).toBeNull();
  });

  it("UT-UI-246 messages arrive one by one; hidden rows keep their space and are hidden from screen readers; the link opens the replay", () => {
    render(<StartBoardPreview preview={preview} href="/board-meeting?autoplay=1" />);
    const rows = screen.getAllByTestId("preview-line");
    expect(rows).toHaveLength(3);
    expect(visible()).toBe(0);
    expect(rows[0]).toHaveAttribute("aria-hidden", "true");
    expect(rows[0].querySelector(".invisible")).not.toBeNull();
    expect(screen.getByTestId("start-board-preview")).toHaveTextContent("Live");
    advance(PREVIEW_FIRST_MS);
    expect(visible()).toBe(1);
    expect(rows[0]).toHaveAttribute("aria-hidden", "false");
    expect(rows[0]).toHaveTextContent("COO AgendaThree topics.");
    advance(PREVIEW_STEP_MS);
    expect(visible()).toBe(2);
    advance(PREVIEW_STEP_MS);
    expect(visible()).toBe(3);
    expect(screen.getByTestId("start-board-preview")).toHaveTextContent("Decided");
    expect(screen.getByTestId("start-board-preview").dataset.shown).toBe("3");
    advance(PREVIEW_STEP_MS * 3);
    expect(visible()).toBe(3);
    expect(screen.getByTestId("preview-instruction")).toHaveTextContent("CEO: We want to sell a booking-site package.");
    expect(screen.getByTestId("preview-link")).toHaveAttribute("href", "/board-meeting?autoplay=1");
    expect(screen.getByTestId("preview-link")).toHaveTextContent("Watch the full meeting");
  });

  it("UT-UI-247 with reduced motion every message shows at once, with no timers", () => {
    mockReducedMotion(true);
    render(<StartBoardPreview preview={preview} href="/board-meeting?autoplay=1" />);
    expect(visible()).toBe(3);
    expect(screen.getByTestId("start-board-preview")).toHaveTextContent("Decided");
  });

  it("UT-UI-248 Japanese shows the Japanese lines and labels, without the English copy", () => {
    render(<StartBoardPreview preview={preview} href="/board-meeting?autoplay=1" />);
    act(() => setLang("ja"));
    advance(PREVIEW_FIRST_MS + PREVIEW_STEP_MS * 2);
    const card = screen.getByTestId("start-board-preview");
    expect(card).toHaveTextContent("役員会議・リプレイ");
    expect(card).toHaveTextContent("【方針】来月から販売する。");
    expect(card).toHaveTextContent("会議を最後まで見る");
    expect(card).not.toHaveTextContent("Decision");
    expect(card).not.toHaveTextContent("Watch the full meeting");
  });
});
