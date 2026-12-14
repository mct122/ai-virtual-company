// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { RouteHint } from "@/components/board-replay/route-hint";
import { setLang } from "@/lib/i18n";

beforeEach(() => localStorage.clear());

describe("RouteHint", () => {
  it("UT-UI-227 suggests the board meeting with its reasons, labelled rule-based and non-blocking", () => {
    render(<RouteHint instruction="Next month we want to start selling a reservation-site package for small local shops. Please decide on a plan." />);
    const hint = screen.getByRole("complementary", { name: "Suggested route" });
    expect(hint).toHaveAttribute("data-route", "board");
    expect(hint).toHaveTextContent("SUGGESTED ROUTE · RULE-BASED");
    expect(screen.getByTestId("route-hint-text")).toHaveTextContent(
      "Suggested: board meeting — mentions engineering and marketing / sales; client (shops); launch (start selling).");
    expect(hint).toHaveTextContent(/No AI call, and the meeting you picked plays either way/);
  });

  it("UT-UI-228 suggests a single answer; three functions read 'a, b and c'; Japanese labels", () => {
    const { rerender } = render(<RouteHint instruction="We want to cut our monthly SaaS tool costs by 20%. Please decide where to start." />);
    expect(screen.getByTestId("route-hint")).toHaveAttribute("data-route", "single");
    expect(screen.getByTestId("route-hint-text")).toHaveTextContent("Suggested: single answer — mentions finance; money (costs).");
    rerender(<RouteHint instruction="Engineering and marketing should agree on the launch budget for the new app." />);
    expect(screen.getByTestId("route-hint-text")).toHaveTextContent(/mentions engineering, marketing \/ sales and finance; money \(budget\); launch \(launch\)\.$/);
    act(() => setLang("ja"));
    rerender(<RouteHint instruction="来月から小さなお店向けに予約サイトのパッケージを販売したい。" />);
    expect(screen.getByTestId("route-hint-text")).toHaveTextContent("おすすめ: 取締役会議 — 関わる部門: 開発、マーケ・営業。顧客（店）。");
    expect(screen.getByRole("complementary", { name: "進め方の提案" })).toHaveTextContent(/AI は使わず/);
    rerender(<RouteHint instruction="" />);
    expect(screen.getByTestId("route-hint-text")).toHaveTextContent("おすすめ: 1 回の回答 — 指示が空です。");
    rerender(<RouteHint instruction={"要約して".repeat(50)} />);
    expect(screen.getByTestId("route-hint-text")).toHaveTextContent("部門の名前がありません。長い指示（200 文字）。");
    act(() => setLang("en"));
    expect(screen.getByTestId("route-hint-text")).toHaveTextContent("no department named; long instruction (200 characters).");
  });
});
