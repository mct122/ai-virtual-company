// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import { StatusDot, StatusLegend } from "@/components/agent-status";
import { AGENT_STATUSES, agentKeyOf, normalizeStatus, statusOf } from "@/lib/agent-status";
import { setLang } from "@/lib/i18n";

beforeEach(() => localStorage.clear());

describe("Agent status lights", () => {
  it.each([
    ["working", "Working", "bg-neon"],
    ["needs_you", "Needs you", "bg-amber"],
    ["idle", "Idle", "bg-line-strong"],
    ["sleeping", "Idle", "bg-line-strong"],
    [undefined, "Idle", "bg-line-strong"],
  ])("UT-UI-125 StatusDot %s → role=img named %s, colour %s", (status, label, cls) => {
    render(<StatusDot status={status} />);
    const dot = screen.getByRole("img", { name: label });
    expect(dot).toHaveClass(cls);
    expect(dot).toHaveAttribute("title", label);
    expect(dot).toHaveAttribute("data-status", normalizeStatus(status));
  });

  it("UT-UI-126 legend lists the three states and both dot and legend follow the language", () => {
    render(<><StatusDot status="needs_you" /><StatusLegend /></>);
    const legend = screen.getByTestId("status-legend");
    expect(within(legend).getAllByRole("listitem").map(li => li.textContent)).toEqual(["Working", "Needs you", "Idle"]);
    act(() => setLang("ja"));
    expect(within(legend).getAllByRole("listitem").map(li => li.textContent)).toEqual(["作業中", "あなたの判断待ち", "待機中"]);
    expect(screen.getByRole("img", { name: "あなたの判断待ち" })).toBeInTheDocument();
  });

  it("UT-UI-127 normalizeStatus / statusOf / agentKeyOf map every input to a known state", () => {
    expect(AGENT_STATUSES).toEqual(["working", "needs_you", "idle"]);
    for (const s of AGENT_STATUSES) expect(normalizeStatus(s)).toBe(s);
    for (const v of ["WORKING", "", null, 3, {}]) expect(normalizeStatus(v)).toBe("idle");
    expect(statusOf({ Alex: "working", Kai: "bogus" }, "Alex")).toBe("working");
    expect(statusOf({ Alex: "working", Kai: "bogus" }, "Kai")).toBe("idle");
    expect(statusOf({ Alex: "working" }, "Nobody")).toBe("idle");
    expect(statusOf(null, "Alex")).toBe("idle");
    expect(statusOf(["working"], "0")).toBe("idle");
    expect(agentKeyOf("Morgan（PM）")).toBe("Morgan");
    expect(agentKeyOf("Morgan (Project Manager)")).toBe("Morgan");
    expect(agentKeyOf(" Alex ")).toBe("Alex");
  });
});
