// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { RecordedNote, minSec, type Recorded } from "@/components/board-replay/recorded-note";
import { setLang } from "@/lib/i18n";

const REC: Recorded = {
  model: "qwen2.5:7b-instruct", date: "2026-12-14", hardware: "ノート PC の CPU", hardware_en: "a laptop CPU",
  latency_s: 1037.88, calls: 6, prompt_tokens: 6315, completion_tokens: 4040, max_tokens: 700,
  source: "eval/local/run/p1-r0-board.json",
};

beforeEach(() => localStorage.clear());

describe("RecordedNote", () => {
  it("UT-UI-222 states the real duration (replay sped up), calls, tokens, the token cap and links the raw output", () => {
    expect(minSec(1037.88)).toEqual([17, 18]);
    expect(minSec(59.6)).toEqual([1, 0]);
    render(<RecordedNote recorded={REC} />);
    const note = screen.getByRole("complementary", { name: "Recorded from a real run" });
    expect(note).toHaveTextContent("REAL RUN · UNEDITED");
    expect(screen.getByTestId("recorded-timing")).toHaveTextContent(
      "The meeting took 17 min 18 s on a laptop CPU: 6 model calls, 10,355 tokens. The replay is sped up to 1 minute.");
    expect(note).toHaveTextContent(/exactly as the model wrote them, in English.*capped at 700 tokens.*WBS/);
    const link = screen.getByRole("link", { name: "Raw output (JSON, GitHub)" });
    expect(link).toHaveAttribute("href", "https://github.com/mct122/ai-virtual-company/blob/main/eval/local/run/p1-r0-board.json");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("UT-UI-223 Japanese; without hardware, cap or source those parts are left out", () => {
    const { rerender } = render(<RecordedNote recorded={REC} />);
    act(() => setLang("ja"));
    expect(screen.getByTestId("recorded-timing")).toHaveTextContent(
      "この会議は ノート PC の CPU で 17 分 18 秒かかりました。モデル呼び出し 6 回、10,355 トークン。リプレイは 1 分に早送りしています。");
    expect(screen.getByTestId("recorded-note")).toHaveTextContent(/英語の原文.*700 トークン/);
    act(() => setLang("en"));
    rerender(<RecordedNote recorded={{ ...REC, hardware: undefined, hardware_en: undefined, max_tokens: undefined, source: undefined }} />);
    expect(screen.getByTestId("recorded-timing")).toHaveTextContent(/^The meeting took 17 min 18 s: 6 model calls/);
    expect(screen.getByTestId("recorded-note")).not.toHaveTextContent(/capped/);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("UT-UI-230 a recording's own cap note (EN / JA) replaces the generic 'capped' sentence", () => {
    const rec = { ...REC, cap_note: "初回の実行（上限 700 トークン）のため、途中で切れている回答があります。", cap_note_en: "First run, 700-token cap — some answers cut off." };
    render(<RecordedNote recorded={rec} />);
    const note = screen.getByTestId("recorded-note");
    expect(note).toHaveTextContent(/Markdown marks included\. First run, 700-token cap — some answers cut off\. The PM's work breakdown/);
    expect(note).not.toHaveTextContent(/so some stop mid-sentence/);
    act(() => setLang("ja"));
    expect(note).toHaveTextContent(/そのまま）。 初回の実行（上限 700 トークン）のため、途中で切れている回答があります。 PM の WBS/);
  });
});
