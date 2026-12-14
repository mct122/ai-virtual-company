// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render } from "@testing-library/react";

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

import { NotificationManager } from "@/components/notification-manager";

type NotifyArgs = [string, NotificationOptions | undefined];
const shown: NotifyArgs[] = [];
let permission: NotificationPermission = "granted";
const requestPermission = vi.fn(async () => permission);

class FakeNotification {
  static get permission() { return permission; }
  static requestPermission = requestPermission;
  constructor(title: string, opts?: NotificationOptions) { shown.push([title, opts]); }
}

function mockApi(channels: unknown, dm: unknown) {
  globalThis.fetch = vi.fn(async (url: RequestInfo | URL) =>
    new Response(JSON.stringify(String(url).includes("/api/channels") ? channels : dm))) as typeof fetch;
}

beforeEach(() => {
  vi.useFakeTimers();
  shown.length = 0;
  pathname = "/";
  permission = "granted";
  requestPermission.mockClear();
  localStorage.clear();
  vi.stubGlobal("Notification", FakeNotification);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("NotificationManager", () => {
  it("UT-UI-095 asks for permission once when it is still 'default' and renders nothing", () => {
    permission = "default";
    mockApi([], {});
    const { container } = render(<NotificationManager />);
    expect(container).toBeEmptyDOMElement();
    expect(requestPermission).toHaveBeenCalledTimes(1);
  });

  it("UT-UI-096 notifies once per new channel message and DM, skipping the open page and read items", async () => {
    pathname = "/channels/open";
    localStorage.setItem("vc_lastRead", JSON.stringify({ read: "2026-12-02T00:00:00Z" }));
    mockApi([
      { id: "new", name: "営業", name_en: "Sales", type: "custom", lastMessageAt: "2026-12-03T00:00:00Z" },
      { id: "open", name: "open", type: "custom", lastMessageAt: "2026-12-03T00:00:00Z" },
      { id: "read", name: "read", type: "custom", lastMessageAt: "2026-12-01T00:00:00Z" },
      { id: "quiet", name: "quiet", type: "custom" },
    ], { Morgan: { lastMessageAt: "2026-12-03T00:00:00Z" }, Empty: { lastMessageAt: "" } });
    render(<NotificationManager />);
    await vi.advanceTimersByTimeAsync(3000);
    expect(shown.map(s => s[0])).toEqual(["# Sales — New message", "DM — Morgan"]);
    expect(shown[0][1]?.tag).toBe("ch-new");
    expect(shown[1][1]?.body).toBe("You have a new direct message");
    await vi.advanceTimersByTimeAsync(3000);
    expect(shown).toHaveLength(2); // no duplicates
  });

  it("UT-UI-097 does nothing without permission and survives API errors", async () => {
    permission = "denied";
    mockApi([{ id: "x", name: "x", type: "custom", lastMessageAt: "2026-12-03T00:00:00Z" }], {});
    render(<NotificationManager />);
    await vi.advanceTimersByTimeAsync(3000);
    expect(shown).toHaveLength(0);
    expect(globalThis.fetch).not.toHaveBeenCalled();

    permission = "granted";
    globalThis.fetch = vi.fn(async () => { throw new Error("offline"); }) as typeof fetch;
    render(<NotificationManager />);
    await vi.advanceTimersByTimeAsync(3000);
    expect(shown).toHaveLength(0);
  });

  it("UT-UI-098 uses Japanese titles when the language is ja and skips the open DM", async () => {
    localStorage.setItem("vc_lang", "ja");
    pathname = "/dm/Morgan";
    mockApi([{ id: "c", name: "営業", name_en: "Sales", type: "custom", lastMessageAt: "2026-12-03T00:00:00Z" }],
      { Morgan: { lastMessageAt: "2026-12-03T00:00:00Z" } });
    render(<NotificationManager />);
    await vi.advanceTimersByTimeAsync(3000);
    expect(shown.map(s => s[0])).toEqual(["# 営業 — 新着メッセージ"]);
  });
});
