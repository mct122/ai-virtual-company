// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AskTheBoard, DEFAULT_SCENARIO } from "@/components/board-replay/ask-the-board";
import { setLang } from "@/lib/i18n";

const SCENARIOS = [
  { id: "hire-designer", label: "パートのデザイナーを雇う？", label_en: "Hire a part-time designer?" },
  { id: "cut-costs", label: "コストを10%削減", label_en: "Cut costs by 10%" },
];

beforeEach(() => localStorage.clear());

describe("AskTheBoard", () => {
  it("UT-UI-159 shows the heading, the sample chip plus one chip per scenario, the hint, and no text input", () => {
    render(<AskTheBoard scenarios={SCENARIOS} selected={DEFAULT_SCENARIO} onPick={() => {}} />);
    expect(screen.getByRole("heading", { name: "ASK THE BOARD >" })).toBeInTheDocument();
    const chips = screen.getAllByRole("button");
    expect(chips.map(c => c.textContent)).toEqual(["Reservation-site package (sample)", "Hire a part-time designer?", "Cut costs by 10%"]);
    expect(chips[0]).toHaveAttribute("aria-pressed", "true");
    expect(chips[1]).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("ask-hint")).toHaveTextContent(/In the live version .* you can ask the board any question/);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("UT-UI-160 clicking or pressing Enter on a chip calls onPick with its id; disabled chips do nothing", async () => {
    const onPick = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<AskTheBoard scenarios={SCENARIOS} selected="cut-costs" onPick={onPick} />);
    expect(screen.getByRole("button", { name: "Cut costs by 10%" })).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "Hire a part-time designer?" }));
    expect(onPick).toHaveBeenLastCalledWith("hire-designer");
    screen.getByRole("button", { name: "Reservation-site package (sample)" }).focus();
    await user.keyboard("{Enter}");
    expect(onPick).toHaveBeenLastCalledWith(DEFAULT_SCENARIO);
    rerender(<AskTheBoard scenarios={SCENARIOS} selected="cut-costs" onPick={onPick} disabled />);
    await user.click(screen.getByRole("button", { name: "Cut costs by 10%" }));
    expect(onPick).toHaveBeenCalledTimes(2);
  });

  it("UT-UI-161 Japanese labels and hint; renders nothing without scenarios", () => {
    render(<AskTheBoard scenarios={SCENARIOS} selected="" onPick={() => {}} />);
    act(() => setLang("ja"));
    expect(screen.getByRole("heading", { name: "取締役会に聞く >" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "パートのデザイナーを雇う？" })).toBeInTheDocument();
    expect(screen.getByTestId("ask-hint")).toHaveTextContent(/どんな質問でも/);
    const { container } = render(<AskTheBoard scenarios={[]} selected="" onPick={() => {}} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("UT-UI-221 a recorded scenario's chip is marked REAL RUN and the hint says what it is (EN + JA)", () => {
    const rec = { id: "recorded-x", label: "実録の会議", label_en: "A recorded meeting", recorded: true };
    render(<AskTheBoard scenarios={[...SCENARIOS, rec]} selected="recorded-x" onPick={() => {}} />);
    const chip = screen.getByRole("button", { name: "REAL RUN A recorded meeting" });
    expect(chip).toHaveAttribute("data-recorded", "true");
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Hire a part-time designer?" })).not.toHaveAttribute("data-recorded");
    expect(screen.getByTestId("ask-hint")).toHaveTextContent(/the one marked REAL RUN: a meeting recorded from a real model run, unedited/);
    act(() => setLang("ja"));
    expect(screen.getByRole("button", { name: "実録 実録の会議" })).toBeInTheDocument();
    expect(screen.getByTestId("ask-hint")).toHaveTextContent(/実際のモデル実行の記録（無編集）/);
  });
});
