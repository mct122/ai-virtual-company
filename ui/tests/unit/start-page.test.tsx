// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { act, render, screen, within } from "@testing-library/react";

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

import { StartContent, BOARD_REPLAY_HREF } from "@/components/start-page";
import { PROJECT_STATS, teamStats } from "@/lib/project-stats";
import { setLang } from "@/lib/i18n";

beforeEach(() => localStorage.clear());

describe("Start page", () => {
  it("UT-UI-120 renders the English page: one h1 with the agent count, demo note, buttons and cards with their targets", () => {
    render(<StartContent agents={21} departments={11} demo />);
    const h1s = screen.getAllByRole("heading", { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent("A company run by 21 AI agents. You are the CEO.");
    expect(h1s[0]).toHaveClass("page-title");
    expect(screen.getByText("Start here")).toBeInTheDocument();
    expect(screen.getByTestId("start-demo-note")).toHaveTextContent("Fictional data · read-only · no API key needed");
    expect(screen.getByRole("link", { name: /Watch a board meeting · 60s/ })).toHaveAttribute("href", "/board-meeting?autoplay=1");
    expect(BOARD_REPLAY_HREF).toBe("/board-meeting?autoplay=1");
    expect(screen.getByRole("link", { name: "Meet the team" })).toHaveAttribute("href", "/roster");
    expect(screen.getByRole("link", { name: "How it works" })).toHaveAttribute("href", "#how-it-works");
    expect(document.getElementById("how-it-works")).toHaveTextContent("Board meeting");
    expect(within(document.getElementById("how-it-works")!).getAllByRole("listitem")).toHaveLength(4);
    expect(screen.getByTestId("try-board")).toHaveAttribute("href", "/board-meeting?autoplay=1");
    expect(screen.getByTestId("try-delegation")).toHaveAttribute("href", "/channels/maple-bakery");
    expect(screen.getByTestId("try-escalation")).toHaveAttribute("href", "/escalations");
    expect(screen.getByTestId("try-board")).toHaveTextContent(/^Board/);
    expect(screen.getByTestId("try-delegation")).toHaveTextContent(/^Delegation/);
    expect(screen.getByTestId("try-escalation")).toHaveTextContent(/^Escalation/);
  });

  it("UT-UI-121 renders Japanese when the language is ja, without the English copy", () => {
    render(<StartContent agents={21} departments={11} demo />);
    act(() => setLang("ja"));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("21人のAIエージェントが動かす会社。あなたがCEOです。");
    expect(screen.getByTestId("start-demo-note")).toHaveTextContent("架空のデータ・読み取り専用・APIキー不要");
    expect(screen.getByRole("link", { name: /役員会議を見る/ })).toHaveAttribute("href", "/board-meeting?autoplay=1");
    expect(screen.getByRole("link", { name: "チームを見る" })).toHaveAttribute("href", "/roster");
    expect(screen.queryByText(/You are the CEO/)).not.toBeInTheDocument();
    expect(screen.queryByText("Meet the team")).not.toBeInTheDocument();
  });

  it("UT-UI-122 stats show the roster counts passed in and the numbers from PROJECT_STATS; no demo note outside demo mode", () => {
    render(<StartContent agents={7} departments={3} demo={false} />);
    expect(screen.getByTestId("stat-agents")).toHaveTextContent("7");
    expect(screen.getByTestId("stat-departments")).toHaveTextContent("3");
    expect(screen.getByTestId("stat-tests")).toHaveTextContent(String(PROJECT_STATS.automatedTests));
    expect(screen.getByTestId("stat-coverage")).toHaveTextContent(`${PROJECT_STATS.backendCoveragePct}%`);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("run by 7 AI agents");
    expect(screen.queryByTestId("start-demo-note")).not.toBeInTheDocument();
  });

  it("UT-UI-249 the hero has two columns with the board-meeting preview when there is one, and one column without it", () => {
    const preview = { instruction: "指示", instruction_en: "Instruction", lines: [{ role: "COO", name: "COO", name_en: "COO", phase: "方針", phase_en: "Plan", line: "方針", line_en: "Plan" }] };
    const { unmount } = render(<StartContent agents={21} departments={11} demo preview={preview} />);
    expect(screen.getByTestId("start-hero")).toHaveClass("lg:grid-cols-[1.05fr_0.95fr]");
    expect(screen.getByTestId("start-board-preview")).toBeInTheDocument();
    expect(screen.getByTestId("preview-link")).toHaveAttribute("href", BOARD_REPLAY_HREF);
    unmount();
    render(<StartContent agents={21} departments={11} demo />);
    expect(screen.getByTestId("start-hero").className).toBe("");
    expect(screen.queryByTestId("start-board-preview")).not.toBeInTheDocument();
  });

  it("UT-UI-123 teamStats counts agents and distinct departments; PROJECT_STATS matches docs/testing/TEST_REPORT.md", () => {
    expect(teamStats([])).toEqual({ agents: 0, departments: 0 });
    expect(teamStats([{ department: "PM" }, { department: "QA" }, { department: "PM" }])).toEqual({ agents: 3, departments: 2 });
    const report = fs.readFileSync(path.resolve(process.cwd(), "..", "docs", "testing", "TEST_REPORT.md"), "utf-8");
    expect(report).toContain(`${PROJECT_STATS.automatedTests} automated tests`);
    expect(report).toMatch(new RegExp(`Python, total lines \\| [^|]+\\| \\*\\*${PROJECT_STATS.backendCoveragePct} %\\*\\*`));
  });
});
