// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { StaffRun, yen, type StaffRunData } from "@/components/board-replay/staff-run";
import { setLang } from "@/lib/i18n";
import { installFetch, json } from "./fetch-mock";

const URL_ = "GET /api/board-meeting?staff=finance-expense-check";
const RUN: StaffRunData = {
  id: "finance-expense-check", title: "経費チェック（経理スタッフ）", title_en: "Finance expense check (staff task)",
  agent: "Reese", department: "経理", model: "qwen2.5:7b-instruct", provider: "Ollama", date: "2026-12-14",
  hardware: "ノート PC の CPU", hardware_en: "a laptop CPU", latency_s: 98.8, calls: 1,
  prompt_tokens: 2791, completion_tokens: 155, task: "Routine monthly expense check (fictional data).",
  replies: ['{"assignments": [{"id": 1, "category": "Software"}]}'],
  report: "## Monthly expense check (figures computed by code)",
  categories: [
    { category: "Software", budget: 30000, spent: 33300, status: "over", difference: 3300 },
    { category: "Travel", budget: 40000, spent: 26900, status: "under", difference: -13100 },
    { category: "Marketing", budget: 50000, spent: 50000, status: "at", difference: 0 },
  ],
  uncategorized: 0, input_total: 129300, source: "eval/local-staff/2026-12-14T144313Z/run.json",
};

beforeEach(() => localStorage.clear());
afterEach(() => { vi.unstubAllGlobals(); act(() => setLang("en")); });

describe("StaffRun", () => {
  it("UT-UI-231 shows the real run: labelled local model (not Claude) with timing, the reply verbatim and the code's table", async () => {
    installFetch({ [URL_]: () => RUN });
    render(<StaffRun />);
    const section = await screen.findByRole("region", { name: "Finance expense check (staff task)" });
    expect(section).toHaveTextContent("STAFF TASK · FINANCE EXPENSE CHECK · REAL RUN");
    expect(screen.getByTestId("staff-run-model")).toHaveTextContent(
      "Model: qwen2.5:7b-instruct (Ollama, local) — not Claude. Staff member: Reese (Finance).");
    expect(screen.getByTestId("staff-run-timing")).toHaveTextContent(
      "Run on 2026-12-14 on a laptop CPU: 1 model call, 98.8 s of model time, 2,946 tokens. Shown as recorded, not replayed.");
    expect(screen.getByTestId("staff-run-reply").textContent).toBe(RUN.replies[0]);
    const rows = screen.getAllByRole("row").slice(1).map(r => r.textContent);
    expect(rows).toEqual(["Software¥30,000¥33,300OVER budget¥3,300", "Travel¥40,000¥26,900within budget-¥13,100",
      "Marketing¥50,000¥50,000exactly at budget¥0"]);
    expect(screen.getByTestId("staff-run-check")).toHaveTextContent("Uncategorized: 0. Input total ¥129,300 (reconciled by code).");
    expect(section).toHaveTextContent(RUN.report);
    expect(screen.getByRole("link", { name: "Raw recording (JSON, GitHub)" })).toHaveAttribute(
      "href", "https://github.com/mct122/ai-virtual-company/blob/main/eval/local-staff/2026-12-14T144313Z/run.json");
  });

  it("UT-UI-232 Japanese labels around the verbatim reply; several attempts are numbered; no hardware or source is left out", async () => {
    installFetch({ [URL_]: () => ({ ...RUN, replies: ["not json", RUN.replies[0]], hardware: undefined, hardware_en: undefined, source: undefined }) });
    act(() => setLang("ja"));
    render(<StaffRun />);
    const section = await screen.findByRole("region", { name: "経費チェック（経理スタッフ）" });
    expect(section).toHaveTextContent("スタッフの作業 · 経費チェック · 実録");
    expect(screen.getByTestId("staff-run-model")).toHaveTextContent("Claude ではありません");
    expect(screen.getByTestId("staff-run-timing")).toHaveTextContent(/^2026-12-14 に実行: モデル呼び出し 1 回、モデルの時間 98.8 秒、2,946 トークン/);
    expect(screen.getAllByTestId("staff-run-reply").map(e => e.textContent)).toEqual(["not json", RUN.replies[0]]);
    expect(section).toHaveTextContent(/1 回目.*2 回目/);
    expect(screen.getAllByRole("row")[1]).toHaveTextContent("予算超過");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("UT-UI-233 renders nothing when the recording is missing or malformed; yen() formats like the code's report", async () => {
    const f = installFetch({ [URL_]: () => json({ error: "staff run not found" }, 404) });
    const { container, unmount } = render(<StaffRun />);
    await waitFor(() => expect(f).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
    unmount();
    installFetch({ [URL_]: () => ({ id: "finance-expense-check" }) });
    const second = render(<StaffRun />);
    await new Promise(r => setTimeout(r, 0));
    expect(second.container).toBeEmptyDOMElement();
    expect([yen(0), yen(1234), yen(-13100)]).toEqual(["¥0", "¥1,234", "-¥13,100"]);
  });

  it("UT-UI-234 'Needs review' lists the code's flags in English: near-budget categories (±5%), uncategorized items, low-confidence labels", async () => {
    installFetch({ [URL_]: () => ({ ...RUN, review: {
      near_budget_pct: 5, confidence_requested: true,
      near_budget: [{ category: "Marketing", budget: 50000, spent: 50000, difference: 0 },
        { category: "Travel", budget: 12000, spent: 12600, difference: 600 }],
      uncategorized: [{ id: 7, description: "Toner", amount: 7400, reason: "omitted by the model" }],
      low_confidence: [{ id: 3, description: "Refund: returned keyboard", amount: -4500, category: "Software" }],
    } }) });
    render(<StaffRun />);
    const box = await screen.findByTestId("staff-run-review");
    expect(box).toHaveTextContent("Needs review (flagged by code)");
    expect(box).toHaveTextContent("within ±5% of the budget (exactly 5% included; a ¥0 budget is never flagged)");
    expect(screen.getAllByRole("listitem").map(li => li.textContent)).toEqual([
      "Marketing: spent ¥50,000 is within ±5% of the ¥50,000 budget (¥0)",
      "Travel: spent ¥12,600 is within ±5% of the ¥12,000 budget (¥600)",
      "#7 Toner (¥7,400): uncategorized",
      "#3 Refund: returned keyboard (-¥4,500): the model marked its label (Software) low confidence",
    ]);
    expect(screen.queryByTestId("staff-run-review-none")).not.toBeInTheDocument();
    expect(screen.queryByTestId("staff-run-review-noconf")).not.toBeInTheDocument();
  });

  it("UT-UI-235 'Needs review' in Japanese with nothing flagged, and the note that an older recording has no confidence marks; no review data shows no box", async () => {
    installFetch({ [URL_]: () => ({ ...RUN, review: { near_budget_pct: 5, confidence_requested: false,
      near_budget: [], uncategorized: [], low_confidence: [] } }) });
    act(() => setLang("ja"));
    const { unmount } = render(<StaffRun />);
    const box = await screen.findByTestId("staff-run-review");
    expect(box).toHaveTextContent("要確認（コードが判定）");
    expect(screen.getByTestId("staff-run-review-none")).toHaveTextContent("印の付いたものはありません。");
    expect(screen.getByTestId("staff-run-review-noconf")).toHaveTextContent("確信度を尋ねる前");
    unmount();
    installFetch({ [URL_]: () => RUN });
    render(<StaffRun />);
    await screen.findByTestId("staff-run");
    expect(screen.queryByTestId("staff-run-review")).not.toBeInTheDocument();
  });
});
