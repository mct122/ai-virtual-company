// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import fs from "node:fs";
import path from "node:path";
import { BoardMeetingView, type SampleMeeting } from "@/components/board-meeting/board-meeting-view";
import { installFetch } from "./fetch-mock";

const read = (f: string) => JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "demo-data/board", f), "utf-8"));
const SAMPLE: SampleMeeting = {
  ...read("sample_board_meeting.json"),
  scenarios: [{ id: "hire-designer", label: "デザイナー", label_en: "Hire a designer?" }],
};
const SCENARIO = { ...SAMPLE, instruction_en: "Hire a part-time designer for the bakery site?", _note_en: "Scenario note." };

beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("BoardMeetingView", () => {
  it("UT-UI-236 renders the server-provided sample at once (heading, note, chips, route hint, replay, transcript) without fetching it", () => {
    const fetchMock = installFetch({});
    render(<BoardMeetingView initial={SAMPLE} />);
    expect(screen.getByRole("heading", { level: 1, name: "Board meeting" })).toBeInTheDocument();
    expect(screen.getByText(SAMPLE._note_en as string)).toBeInTheDocument();
    for (const id of ["ask-the-board", "route-hint", "board-replay", "full-transcript"]) expect(screen.getByTestId(id)).toBeInTheDocument();
    expect(screen.getByTestId("board-replay").dataset.status).toBe("idle");
    expect(fetchMock).not.toHaveBeenCalledWith("/api/board-meeting", expect.anything());
  });

  it("UT-UI-237 picking a scenario fetches and plays it; a failed fetch shows an alert; the sample chip comes back without a fetch", async () => {
    let fail = false;
    const fetchMock = installFetch({ "GET /api/board-meeting?scenario=hire-designer": () => { if (fail) throw new Error("offline"); return SCENARIO; } });
    const user = userEvent.setup();
    render(<BoardMeetingView initial={SAMPLE} />);
    await user.click(screen.getByRole("button", { name: "Hire a designer?" }));
    await waitFor(() => expect(screen.getByText("Scenario note.")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Hire a designer?" })).toHaveAttribute("aria-pressed", "true");
    fail = true;
    await user.click(screen.getByRole("button", { name: "Hire a designer?" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the answer to that question.");
    const calls = fetchMock.mock.calls.length;
    await user.click(screen.getByRole("button", { name: "Reservation-site package (sample)" }));
    expect(screen.getByText(SAMPLE._note_en as string)).toBeInTheDocument();
    expect(fetchMock.mock.calls.length).toBe(calls);
  });

  it("UT-UI-238 with no sample from the server it shows a reload message; ?autoplay=1 starts the replay", () => {
    installFetch({});
    const { unmount } = render(<BoardMeetingView initial={null} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load the sample board meeting.");
    unmount();
    render(<BoardMeetingView initial={SAMPLE} initialAutoplay />);
    expect(screen.getByTestId("board-replay").dataset.status).toBe("playing");
  });
});
