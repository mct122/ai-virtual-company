// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installFetch, json, type Handler } from "./fetch-mock";

const nav = vi.hoisted(() => ({ pathname: "/", push: (href: string) => { void href; } }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname, useRouter: () => ({ push: nav.push }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

import { CompanySidebar } from "@/components/company-sidebar";
import { getStoredLastRead, isChannelUnread, isDmUnread, safeDecode, sortAgentsByLatest, sortByLatest } from "@/components/sidebar/unread";

const channels = [
  { id: "general", name: "general", type: "general", description: "", lastMessageAt: "2026-12-05T00:00:00Z" },
  { id: "old-proj", name: "old-proj", type: "project", description: "" },
  { id: "new-proj", name: "new-proj", type: "project", description: "", lastMessageAt: "2026-12-04T00:00:00Z" },
  { id: "mid-proj", name: "mid-proj", type: "project", description: "", lastMessageAt: "2026-12-02T00:00:00Z" },
];
const roster = [
  { key: "Morgan", full_name: "Morgan", emoji: "📋", department: "PM" },
  { key: "Kai", full_name: "Kai", emoji: "🖥️", department: "QA" },
];

let fetchMock: ReturnType<typeof installFetch>;
let push: ReturnType<typeof vi.fn<(href: string) => void>>;
function setup(overrides: Record<string, Handler> = {}) {
  fetchMock = installFetch({
    "GET /api/channels": () => channels,
    "GET /api/dm": () => ({ Kai: { lastMessageAt: "2026-12-03T00:00:00Z" } }),
    "GET /api/agent-status": () => ({}),
    "GET /api/roster": () => roster,
    ...overrides,
  });
}

beforeEach(() => {
  localStorage.clear();
  nav.pathname = "/";
  push = vi.fn<(href: string) => void>();
  nav.push = push;
  vi.stubGlobal("Notification", { permission: "default", requestPermission: vi.fn(async () => "granted") });
  setup();
});
afterEach(() => vi.unstubAllGlobals());

describe("sidebar unread helpers", () => {
  it("UT-UI-193 unread, decoding and newest-first sorting", () => {
    expect(safeDecode("/channels/%E3%81%82")).toBe("/channels/あ"); // i18n-ignore: test data
    expect(safeDecode("%E0%A4%A")).toBe("%E0%A4%A");
    localStorage.setItem("vc_lastRead", "{bad json");
    expect(getStoredLastRead()).toEqual({});
    localStorage.setItem("vc_lastRead", JSON.stringify({ a: "2026-12-02T00:00:00Z", dm_k: "2026-12-02T00:00:00Z" }));
    const ch = (id: string, lastMessageAt?: string) => ({ id, name: id, type: "custom", description: "", lastMessageAt });
    expect(isChannelUnread(ch("a"), "/")).toBe(false);
    expect(isChannelUnread(ch("a", "2026-12-03T00:00:00Z"), "/channels/a")).toBe(false);
    expect(isChannelUnread(ch("a", "2026-12-03T00:00:00Z"), "/")).toBe(true);
    expect(isChannelUnread(ch("a", "2026-12-01T00:00:00Z"), "/")).toBe(false);
    expect(isChannelUnread(ch("b", "2026-12-01T00:00:00Z"), "/")).toBe(true);
    const dm = { k: { lastMessageAt: "2026-12-03T00:00:00Z" }, j: { lastMessageAt: "2026-12-01T00:00:00Z" } };
    expect(isDmUnread("none", dm, "/")).toBe(false);
    expect(isDmUnread("k", dm, "/dm/k")).toBe(false);
    expect(isDmUnread("k", dm, "/")).toBe(true);
    expect(isDmUnread("j", dm, "/")).toBe(true);
    expect(sortByLatest([ch("x"), ch("y", "2026-01-01"), ch("z"), ch("w", "2026-02-01")]).map(c => c.id)).toEqual(["w", "y", "x", "z"]);
    const agents = [{ key: "k", full_name: "", emoji: "", department: "" }, { key: "n", full_name: "", emoji: "", department: "" }, { key: "j", full_name: "", emoji: "", department: "" }];
    expect(sortAgentsByLatest(agents, dm).map(a => a.key)).toEqual(["k", "j", "n"]);
  });
});

describe("CompanySidebar (interactions)", () => {
  it("UT-UI-194 project channels are newest first; collapsing a section hides it and is remembered", async () => {
    const user = userEvent.setup();
    localStorage.setItem("vc_collapsed", JSON.stringify({ dms: false }));
    render(<CompanySidebar />);
    await screen.findByText("new-proj");
    const nav_ = screen.getByRole("navigation");
    const hrefs = within(nav_).getAllByRole("link").map(a => a.getAttribute("href"));
    expect(hrefs.indexOf("/channels/new-proj")).toBeLessThan(hrefs.indexOf("/channels/mid-proj"));
    expect(hrefs.indexOf("/channels/mid-proj")).toBeLessThan(hrefs.indexOf("/channels/old-proj"));
    expect(hrefs.indexOf("/dm/Kai")).toBeLessThan(hrefs.indexOf("/dm/Morgan"));
    const projects = screen.getByRole("button", { name: /Projects/, expanded: true });
    await user.click(projects);
    expect(screen.queryByText("new-proj")).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem("vc_collapsed")!)).toEqual({ dms: false, projects: true });
    await user.click(screen.getByRole("button", { name: /Projects/, expanded: false }));
    expect(screen.getByText("new-proj")).toBeInTheDocument();
  });

  it("UT-UI-195 deleting a project channel: cancel, failure toast, success redirects away from the open channel", async () => {
    const user = userEvent.setup();
    nav.pathname = "/channels/new-proj";
    let ok = false;
    setup({ "DELETE /api/channels/new-proj": () => ok ? json({ ok: true }) : json({ ok: false, error: "in use" }, 409) });
    render(<CompanySidebar />);
    await screen.findByText("new-proj");
    const row = () => screen.getByText("new-proj").closest(".group") as HTMLElement;
    await user.click(within(row()).getByRole("button", { name: "Delete" }));
    await user.click(within(screen.getByRole("dialog", { name: "Delete channel" })).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(within(row()).getByRole("button", { name: "Delete" }));
    expect(screen.getByText('Delete "new-proj"?')).toBeInTheDocument();
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("in use")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByText("in use")).not.toBeInTheDocument();
    ok = true;
    await user.click(within(row()).getByRole("button", { name: "Delete" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByText("new-proj")).not.toBeInTheDocument());
    expect(push).toHaveBeenCalledWith("/channels/general");
  });

  it("UT-UI-196 create-project dialog validates, shows server errors and opens the new project", async () => {
    const user = userEvent.setup();
    let ok = false;
    setup({
      "POST /api/projects": () => ok
        ? { ok: true, channel: { id: "p2", name: "p2", type: "project", description: "" } }
        : json({ ok: false, error: "exists" }, 409),
    });
    render(<CompanySidebar />);
    await screen.findByText("new-proj");
    await user.click(screen.getByRole("button", { name: "Create project" }));
    const dialog = screen.getByRole("dialog", { name: "New project" });
    const name = within(dialog).getByLabelText("Project name");
    await user.type(name, "x".repeat(51));
    await user.click(within(dialog).getByRole("button", { name: "Create project" }));
    expect(within(dialog).getByText("Project name must be 50 characters or fewer")).toBeInTheDocument();
    await user.clear(name);
    await user.type(name, "p2");
    await user.type(within(dialog).getByLabelText("Summary (optional)"), "why");
    await user.type(name, "{Enter}");
    expect(await within(dialog).findByText("exists")).toBeInTheDocument();
    ok = true;
    await user.click(within(dialog).getByRole("button", { name: "Create project" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/channels/p2"));
    expect(screen.getByText("p2")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Create project" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("UT-UI-197 create-channel dialog: member picking, length check and server error", async () => {
    const user = userEvent.setup();
    setup({ "POST /api/channels": () => json({ ok: false, error: "dup" }, 409) });
    render(<CompanySidebar />);
    await screen.findByText("new-proj");
    await user.click(screen.getByRole("button", { name: "Create channel" }));
    const dialog = screen.getByRole("dialog", { name: "Create channel" });
    await user.click(within(dialog).getByRole("button", { name: /Kai/ }));
    await user.click(within(dialog).getByRole("button", { name: /Morgan/ }));
    await user.click(within(dialog).getByRole("button", { name: /Kai/ }));
    const name = within(dialog).getByLabelText("Channel name");
    await user.type(name, "y".repeat(51));
    await user.click(within(dialog).getByRole("button", { name: "Create" }));
    expect(within(dialog).getByText("Channel name must be 50 characters or fewer")).toBeInTheDocument();
    await user.clear(name);
    await user.type(within(dialog).getByLabelText("Description (optional)"), "d");
    await user.type(name, "ok{Enter}");
    expect(await within(dialog).findByText("dup")).toBeInTheDocument();
    const posted = fetchMock.mock.calls.find(c => c[0] === "/api/channels" && c[1]?.method === "POST");
    expect(JSON.parse(String(posted![1]!.body))).toEqual({ name: "ok", description: "d", members: ["Morgan"] });
    await user.click(within(dialog).getByRole("button", { name: /Everyone/ }));
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("UT-UI-198 the open channel / DM is marked read; other unread items get a dot", async () => {
    nav.pathname = "/channels/general";
    const view = render(<CompanySidebar />);
    await screen.findByText("new-proj");
    await waitFor(() => expect(getStoredLastRead().general).toBe("2026-12-05T00:00:00Z"));
    expect(screen.getAllByRole("img", { name: "Unread" }).length).toBeGreaterThan(0);
    view.unmount();
    nav.pathname = "/dm/Kai";
    render(<CompanySidebar />);
    await waitFor(() => expect(getStoredLastRead().dm_Kai).toBe("2026-12-03T00:00:00Z"));
    localStorage.setItem("vc_lastRead", "{bad");
  });

  it("UT-UI-199 mobile drawer opens and closes with the buttons, the backdrop and Escape", async () => {
    const user = userEvent.setup();
    render(<CompanySidebar />);
    await screen.findByText("new-proj");
    const aside = screen.getByRole("complementary", { name: "Sidebar" });
    await user.click(screen.getByTestId("nav-toggle"));
    expect(aside).toHaveAttribute("data-open", "true");
    await user.click(screen.getByTestId("nav-close"));
    expect(aside).toHaveAttribute("data-open", "false");
    await user.click(screen.getByTestId("nav-toggle"));
    await user.keyboard("{Escape}");
    expect(aside).toHaveAttribute("data-open", "false");
    await user.click(screen.getByTestId("nav-toggle"));
    await user.click(document.querySelector(".backdrop-blur-sm.fixed") as HTMLElement);
    expect(aside).toHaveAttribute("data-open", "false");
  });

  it("UT-UI-200 notification bell asks for permission and hides once granted; blocked state has a hint", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<CompanySidebar />);
    await screen.findByText("new-proj");
    await user.click(screen.getByTitle("Enable notifications"));
    expect(screen.queryByTitle("Enable notifications")).not.toBeInTheDocument();
    unmount();
    vi.stubGlobal("Notification", { permission: "denied", requestPermission: vi.fn(async () => "denied") });
    render(<CompanySidebar />);
    expect(await screen.findByTitle(/Notifications are blocked/)).toBeInTheDocument();
  });

  it("UT-UI-201 server-sent updates refetch; on an SSE error it falls back to polling and reconnects", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const sources: FakeSource[] = [];
    class FakeSource {
      listeners: Record<string, () => void> = {};
      onerror: (() => void) | null = null;
      closed = false;
      constructor(public url: string) { sources.push(this); }
      addEventListener(type: string, fn: () => void) { this.listeners[type] = fn; }
      close() { this.closed = true; }
    }
    vi.stubGlobal("EventSource", FakeSource);
    try {
      const { unmount } = render(<CompanySidebar />);
      await screen.findByText("new-proj");
      const channelCalls = () => fetchMock.mock.calls.filter(c => c[0] === "/api/channels").length;
      const before = channelCalls();
      await act(async () => { sources[0].listeners.update(); });
      expect(channelCalls()).toBe(before + 1);
      await act(async () => { sources[0].onerror!(); });
      expect(sources[0].closed).toBe(true);
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      expect(sources.length).toBe(2);
      expect(channelCalls()).toBeGreaterThan(before + 1);
      await act(async () => { sources[1].listeners.connected(); });
      await act(async () => { sources[1].onerror!(); });
      await act(async () => { sources[1].listeners.connected(); });
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});
