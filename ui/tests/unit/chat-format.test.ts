// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import { formatDate, formatSize, formatTime, isSameDay, markRead } from "@/lib/chat-format";

beforeEach(() => localStorage.clear());

describe("chat-format", () => {
  it("UT-UI-202 formats sizes, times and dates and compares days", () => {
    expect(formatSize(512)).toBe("512B");
    expect(formatSize(1536)).toBe("1.5KB");
    expect(formatSize(5 * 1024 * 1024)).toBe("5.0MB");
    expect(formatTime("2026-12-01T10:05:00", "en-US")).toMatch(/10:05/);
    expect(formatDate("2026-12-01T10:05:00", "en-US")).toMatch(/December 1, 2026/);
    expect(isSameDay("2026-12-01T01:00:00", "2026-12-01T23:00:00")).toBe(true);
    expect(isSameDay("2026-12-01T01:00:00", "2026-12-02T01:00:00")).toBe(false);
  });

  it("UT-UI-203 markRead stores the time per key and ignores broken storage", () => {
    markRead("general", "2026-12-01T00:00:00Z");
    markRead("dm_Kai", "2026-12-02T00:00:00Z");
    expect(JSON.parse(localStorage.getItem("vc_lastRead")!)).toEqual({ general: "2026-12-01T00:00:00Z", dm_Kai: "2026-12-02T00:00:00Z" });
    localStorage.setItem("vc_lastRead", "{bad");
    expect(() => markRead("x", "y")).not.toThrow();
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => null);
    markRead("z", "t");
    spy.mockRestore();
    expect(JSON.parse(localStorage.getItem("vc_lastRead")!)).toEqual({ z: "t" });
  });
});
