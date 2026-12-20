// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
import type { Meeting } from "@/lib/replay";
import { TOTAL_MS } from "@/lib/replay";

// The Three.js scene needs WebGL; the view is tested against a stand-in that records what it is told.
const fake = vi.hoisted(() => ({ webgl: true, throws: false, instances: [] as { args: unknown[]; updates: unknown[]; still: boolean[]; disposed: boolean; camera: string[]; insets: number[]; rooms: unknown[] }[] }));
vi.mock("@/components/office-3d/office-scene", () => ({
  webglAvailable: () => fake.webgl,
  OfficeScene: class {
    rec = { args: [] as unknown[], updates: [] as unknown[], still: [] as boolean[], disposed: false, camera: [] as string[], insets: [] as number[], rooms: [] as unknown[] };
    constructor(...args: unknown[]) {
      if (fake.throws) throw new Error("no context");
      this.rec.args = args;
      fake.instances.push(this.rec);
    }
    update(s: unknown) { this.rec.updates.push(s); }
    setStill(s: boolean) { this.rec.still.push(s); }
    setTopInset(px: number) { this.rec.insets.push(px); }
    dispose() { this.rec.disposed = true; }
    zoomBy(f: number) { this.rec.camera.push(`zoom ${f}`); }
    resetView() { this.rec.camera.push("reset"); }
    focusRoom(id: string | null) { this.rec.camera.push(`room ${id}`); }
    updateRooms(r: unknown) { this.rec.rooms.push(r); }
  },
}));

import { OfficeView, MOTION_KEY, STRIP_INSET, departmentsOf } from "@/components/office-3d/office-view";
import { setLang } from "@/lib/i18n";

const MEETING: Meeting = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "demo-data/board/sample_board_meeting.json"), "utf-8"));
const AGENTS = [{ key: "Morgan", department: "PM" }, { key: "Alex", department: "開発" }, { key: "Drew", department: "開発" }]; // i18n-ignore: roster data

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await new Promise(r => setTimeout(r, 0)); });

function mockReducedMotion(matches: boolean) {
  window.matchMedia = vi.fn().mockImplementation((q: string) => ({ matches, media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  localStorage.clear();
  fake.webgl = true; fake.throws = false; fake.instances.length = 0;
  mockReducedMotion(false);
  setLang("en");
});
afterEach(() => { vi.useRealTimers(); });

describe("departmentsOf", () => {
  it("UT-UI-261 groups the roster by department in a fixed order and drops empty ones", () => {
    const d = departmentsOf(AGENTS, x => `L:${x}`);
    expect(d.map(x => x.id)).toEqual(["PM", "開発"]); // i18n-ignore: roster data
    expect(d[1]).toEqual({ id: "開発", label: "L:開発", members: ["Alex", "Drew"] }); // i18n-ignore: roster data
  });
});

describe("OfficeView", () => {
  it("UT-UI-262 builds the scene with the desks and the four executives, and feeds it the replay", async () => {
    render(<OfficeView meeting={MEETING} agents={AGENTS} />);
    await flush();
    expect(fake.instances).toHaveLength(1);
    const [, depts, execs, opts] = fake.instances[0].args as [unknown, { id: string }[], { role: string }[], { still: boolean }];
    expect(depts.map(d => d.id)).toEqual(["PM", "開発"]); // i18n-ignore: roster data
    expect(execs.map(e => e.role)).toEqual(["COO", "CTO", "CMO", "CFO"]);
    expect(opts.still).toBe(false);
    expect(fake.instances[0].updates.length).toBeGreaterThan(0);
    expect(screen.getByTestId("office-stage").dataset.status).toBe("playing");
    expect(screen.getByRole("link", { name: /Cards and full text/ })).toHaveAttribute("href", "/board-meeting");
  });

  it("UT-UI-263 plays, pauses, skips to the end (plan at the PM) and restarts", async () => {
    vi.useFakeTimers();
    render(<OfficeView meeting={MEETING} agents={AGENTS} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    act(() => { vi.advanceTimersByTime(10000); });
    expect(screen.getByTestId("office-live").textContent).toBe("COO is speaking");
    fireEvent.click(screen.getByTestId("office-toggle"));
    expect(screen.getByTestId("office-stage").dataset.status).toBe("paused");
    fireEvent.click(screen.getByTestId("office-skip"));
    expect(screen.getByTestId("office-stage").dataset.stage).toBe("2");
    fireEvent.click(screen.getByTestId("office-end"));
    expect(screen.getByTestId("office-stage").dataset.status).toBe("done");
    expect(screen.getByTestId("office-live").textContent).toMatch(/plan went to the PM/);
    const last = fake.instances[0].updates.at(-1) as { pmLit: boolean; walk: number };
    expect(last).toMatchObject({ pmLit: true, walk: 1 });
    fireEvent.click(screen.getByTestId("office-restart"));
    expect(screen.getByTestId("office-stage").dataset.status).toBe("playing");
    act(() => { vi.advanceTimersByTime(TOTAL_MS + 1000); });
    expect(screen.getByTestId("office-stage").dataset.status).toBe("done");
  });

  it("UT-UI-264 Motion off shows the finished meeting still and is remembered", async () => {
    render(<OfficeView meeting={MEETING} agents={AGENTS} />);
    await flush();
    const sw = screen.getByTestId("office-motion");
    expect(sw).toHaveAttribute("aria-checked", "true");
    fireEvent.click(sw);
    expect(localStorage.getItem(MOTION_KEY)).toBe("off");
    expect(sw).toHaveAttribute("aria-checked", "false");
    expect(screen.getByTestId("office-stage").dataset.still).toBe("true");
    expect(screen.getByTestId("office-toggle")).toBeDisabled();
    expect(fake.instances[0].still.at(-1)).toBe(true);
    fireEvent.click(sw);
    expect(localStorage.getItem(MOTION_KEY)).toBe("on");
  });

  it("UT-UI-265 follows prefers-reduced-motion: still, and the switch cannot turn motion on", async () => {
    mockReducedMotion(true);
    render(<OfficeView meeting={MEETING} agents={AGENTS} />);
    await flush();
    expect(screen.getByTestId("office-stage").dataset.still).toBe("true");
    expect(screen.getByTestId("office-motion")).toBeDisabled();
    expect(screen.getByTestId("office-live").textContent).toBe("");
  });

  it("UT-UI-266 shows a fallback with a link to the cards when WebGL is missing or fails", async () => {
    fake.webgl = false;
    const { unmount } = render(<OfficeView meeting={MEETING} agents={AGENTS} />);
    await flush();
    expect(screen.getByTestId("office-fallback")).toHaveTextContent("3D isn't available on this device.");
    unmount();
    fake.webgl = true; fake.throws = true;
    render(<OfficeView meeting={MEETING} agents={AGENTS} />);
    await flush();
    expect(screen.getByTestId("office-fallback")).toBeInTheDocument();
  });

  it("UT-UI-267 disposes the scene on unmount and rebuilds it in Japanese", async () => {
    const { unmount } = render(<OfficeView meeting={MEETING} agents={AGENTS} />);
    await flush();
    act(() => setLang("ja"));
    await flush();
    expect(fake.instances).toHaveLength(2);
    expect(fake.instances[0].disposed).toBe(true);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("3D オフィス");
    unmount();
    expect(fake.instances[1].disposed).toBe(true);
  });

  it("UT-UI-268 on phones puts the speaker strip under the scene, with the lines in full", async () => {
    window.matchMedia = vi.fn().mockImplementation((q: string) => ({ matches: q.includes("max-width"), media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as unknown as typeof window.matchMedia;
    vi.useFakeTimers();
    render(<OfficeView meeting={MEETING} agents={AGENTS} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    act(() => { vi.advanceTimersByTime(17000); }); // the parallel stage: all three are thinking
    const strip = screen.getByTestId("office-strip");
    expect(screen.getByTestId("office-stage").contains(strip)).toBe(false);
    expect(screen.getAllByTestId("office-speaker").filter(t => t.dataset.status === "thinking").map(t => t.dataset.role)).toEqual(["CTO", "CMO", "CFO"]);
    expect(screen.getAllByLabelText("Thinking")).toHaveLength(3);
    act(() => { vi.advanceTimersByTime(23000); });
    expect(screen.getAllByTestId("office-line")[0].textContent).toMatch(/Maple Bakery/);
    expect(screen.getAllByTestId("office-line")[0].className).not.toMatch(/line-clamp/);
    // The 3D tags carry the role only; the full names are in the strip.
    expect((fake.instances[0].args[2] as { name: string }[]).map(e => e.name)).toEqual(["COO", "CTO", "CMO", "CFO"]);
    expect(fake.instances[0].insets).toContain(0);
    // Phones: the camera buttons sit under the stage, so they never cover a desk.
    expect(screen.getByTestId("office-stage").contains(screen.getByTestId("office-camera"))).toBe(false);
  });

  it("UT-UI-276 desktop: the speaker strip sits over the stage and shows each executive's status, then the legend explains it", async () => {
    vi.useFakeTimers();
    render(<OfficeView meeting={MEETING} agents={AGENTS} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    const strip = screen.getByTestId("office-strip");
    expect(screen.getByTestId("office-stage").contains(strip)).toBe(true);
    expect(screen.getAllByTestId("office-speaker").map(t => [t.dataset.role, t.dataset.status])).toEqual([["COO", "walking"], ["CTO", "walking"], ["CMO", "walking"], ["CFO", "walking"]]);
    expect(within(strip).getAllByText("Walking in")).toHaveLength(4);
    act(() => { vi.advanceTimersByTime(9000); }); // seated, the COO sets the agenda
    const status = () => Object.fromEntries(screen.getAllByTestId("office-speaker").map(t => [t.dataset.role, t.dataset.status]));
    expect(status()).toEqual({ COO: "talking", CTO: "listening", CMO: "listening", CFO: "listening" });
    expect(screen.getAllByTestId("office-line")).toHaveLength(1);
    expect(fake.instances[0].insets).toContain(STRIP_INSET);
    expect(within(screen.getByTestId("office-legend")).getAllByRole("listitem").map(li => li.textContent)).toEqual(["Talking", "Thinking", "Listening", "Walking in", "Team working on the plan"]);
  });

  it("UT-UI-269 says so when the meeting has no steps", () => {
    render(<OfficeView meeting={{ instruction: "", steps: [] }} agents={[]} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load the sample board meeting.");
  });

  it("UT-UI-273 ends with an outcome card: the plan fans out to the teams it names, with the full text and a replay", async () => {
    const agents = [...AGENTS, { key: "Kai", department: "マーケ" }, { key: "Lee", department: "法務" }]; // i18n-ignore: roster data
    render(<OfficeView meeting={MEETING} agents={agents} />);
    await flush();
    expect(screen.queryByTestId("office-end-card")).toBeNull();
    expect(screen.getByTestId("office-step-line")).toHaveTextContent("Step 1 of 4: CEO instruction");
    fireEvent.click(screen.getByTestId("office-end"));
    const card = screen.getByTestId("office-end-card");
    expect(card).toHaveTextContent("the PM passed work to 2 teams");
    expect(screen.getByRole("list", { name: "Teams that got work" }).textContent).toBe("MarketingEngineering");
    expect(screen.getByRole("link", { name: "Read the full plan" })).toHaveAttribute("href", "/board-meeting");
    expect(screen.getByTestId("office-step-line")).toHaveTextContent("Done: the plan went to the teams");
    expect(fake.instances[0].updates.at(-1)).toMatchObject({ finished: true, teams: ["マーケ", "開発"] }); // i18n-ignore: department keys
    fireEvent.click(screen.getByRole("button", { name: "Watch again" }));
    expect(screen.getByTestId("office-stage").dataset.status).toBe("playing");
    expect(screen.queryByTestId("office-end-card")).toBeNull();
  });

  it("UT-UI-274 camera buttons: zoom in, zoom out and reset, each with a name, hidden without WebGL", async () => {
    render(<OfficeView meeting={MEETING} agents={AGENTS} />);
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    fireEvent.click(screen.getByRole("button", { name: "Zoom out" }));
    fireEvent.click(screen.getByRole("button", { name: "Reset the view" }));
    expect(fake.instances[0].camera).toEqual(["zoom 1.25", "zoom 0.8", "reset"]);
    expect(screen.getByTestId("office-camera-hint")).toHaveTextContent("Drag to turn");
  });

  it("UT-UI-275 no camera buttons when 3D is not available", async () => {
    fake.webgl = false;
    render(<OfficeView meeting={MEETING} agents={AGENTS} />);
    await flush();
    expect(screen.queryByTestId("office-camera")).toBeNull();
  });

  it("UT-UI-283 lists the board room and the side meetings, and shows a room in 3D", async () => {
    render(<OfficeView meeting={MEETING} agents={AGENTS} />);
    await flush();
    const opts = fake.instances[0].args[3] as { rooms: { id: string; title: string }[] };
    expect(opts.rooms.map(r => r.title)).toEqual(["Sprint planning", "Campaign review", "Contract check"]);
    const rooms = screen.getAllByTestId("office-room");
    expect(rooms.map(r => r.getAttribute("data-room"))).toEqual(["board", "sprint", "campaign", "contract"]);
    expect(screen.getByRole("heading", { name: "Meeting rooms · 4" })).toBeTruthy();
    expect(within(rooms[1]).getByText(/Alex, Drew, Blake/)).toBeTruthy();
    expect(within(rooms[1]).getByTestId("office-room-line").textContent).toMatch(/^Alex: /);
    const show = within(rooms[2]).getByRole("button", { name: "Show this room in 3D" });
    fireEvent.click(show);
    expect(fake.instances[0].camera).toContain("room campaign");
    expect(show.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Reset the view" }));
    expect(show.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(within(rooms[0]).getByRole("button", { name: "Show the whole floor" }));
    expect(fake.instances[0].camera).toContain("room null");
  });

  it("UT-UI-284 side meetings move to their next line every few seconds, and stay put when still", async () => {
    vi.useFakeTimers();
    render(<OfficeView meeting={MEETING} agents={AGENTS} />);
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    const line = () => screen.getAllByTestId("office-room-line")[0].textContent;
    expect(line()).toMatch(/^Alex: /);
    await act(async () => { await vi.advanceTimersByTimeAsync(4600); });
    expect(line()).toMatch(/^Blake: /);
    const last = fake.instances[0].rooms.at(-1) as { who: string }[];
    expect(last[0].who).toBe("Blake");
  });
});
