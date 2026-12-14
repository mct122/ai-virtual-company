// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render } from "@testing-library/react";
import { ProactiveTrigger } from "@/components/proactive-trigger";

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.useFakeTimers();
  fetchMock = vi.fn(async () => new Response("{}"));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

const calls = () => fetchMock.mock.calls.map(c => c[0]);

describe("ProactiveTrigger", () => {
  it("UT-UI-100 posts /api/proactive after 3 minutes and every 8 minutes, /api/pdca after 10 minutes", async () => {
    render(<ProactiveTrigger />);
    expect(fetchMock).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(calls()).toEqual(["/api/proactive"]);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(calls()).toEqual(["/api/proactive", "/api/proactive"]);
    await vi.advanceTimersByTimeAsync(2 * 60_000);
    expect(calls()).toContain("/api/pdca");
    expect(fetchMock.mock.calls[0][1]).toEqual({ method: "POST" });
  });

  it("UT-UI-101 stops all timers on unmount and swallows fetch errors", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    const { unmount } = render(<ProactiveTrigger />);
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    unmount();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
