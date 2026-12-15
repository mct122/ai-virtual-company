// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

import { CompanySidebar } from "@/components/company-sidebar";

const channels = [
  { id: "general", name: "general", type: "general", description: "", lastMessageAt: "2026-12-01T00:00:00Z" },
  { id: "escalations", name: "escalations", type: "escalation", description: "" },
  { id: "maple-bakery", name: "maple-bakery", type: "project", description: "" },
  { id: "random", name: "random", type: "custom", description: "" },
];
const roster = [{ key: "Morgan", full_name: "Morgan（プロジェクトマネージャー）", full_name_en: "Morgan (Project Manager)", emoji: "📋", department: "PM" }];
let statuses: Record<string, unknown> = {};
let escalations: unknown[] = [];

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  localStorage.clear();
  // The team list starts folded (see UT-UI-239); these tests look inside it.
  localStorage.setItem("vc_collapsed", JSON.stringify({ dms: false }));
  statuses = {};
  escalations = [];
  fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/channels" && init?.method === "POST") {
      return new Response(JSON.stringify({ ok: true, channel: { id: "new-ch", name: "new-ch", type: "custom", description: "" } }));
    }
    const body = url === "/api/channels" ? channels : url === "/api/dm" ? { Morgan: { lastMessageAt: "2026-12-02T00:00:00Z" } }
      : url === "/api/roster" ? roster : url === "/api/agent-status" ? statuses : url === "/api/escalations" ? escalations : {};
    return new Response(JSON.stringify(body));
  });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("Notification", { permission: "default", requestPermission: vi.fn(async () => "granted") });
  // jsdom has no EventSource: the sidebar falls back to polling.
});
afterEach(() => vi.unstubAllGlobals());

describe("CompanySidebar (smoke)", () => {
  it("UT-UI-106 loads channels, projects, custom channels and staff from the API", async () => {
    render(<CompanySidebar />);
    expect((await screen.findAllByText("maple-bakery")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("general").length).toBeGreaterThan(0);
    expect(screen.getAllByText("random").length).toBeGreaterThan(0);
    expect((await screen.findAllByText(/Morgan \(Project Manager\)/)).length).toBeGreaterThan(0);
    const urls = fetchMock.mock.calls.map(c => c[0]);
    for (const u of ["/api/channels", "/api/dm", "/api/roster"]) expect(urls).toContain(u);
  });

  it("UT-UI-107 opens the create-channel dialog and posts the new channel", async () => {
    const user = userEvent.setup();
    render(<CompanySidebar />);
    await screen.findAllByText("maple-bakery");
    await user.click(screen.getAllByRole("button", { name: "Create channel" })[0]);
    const input = screen.getByPlaceholderText("e.g. marketing-2026");
    await user.type(input, "new-ch");
    const createButtons = screen.getAllByRole("button", { name: "Create" });
    await user.click(createButtons[createButtons.length - 1]);
    const post = fetchMock.mock.calls.find(c => c[0] === "/api/channels" && c[1]?.method === "POST");
    expect(post).toBeDefined();
    expect(JSON.parse(post![1].body)).toMatchObject({ name: "new-ch", members: ["all"] });
  });

  it("UT-UI-108 shows the language toggle inside the sidebar", async () => {
    render(<CompanySidebar />);
    await screen.findAllByText("maple-bakery");
    const toggles = screen.getAllByTestId("language-toggle");
    expect(toggles.length).toBeGreaterThan(0);
    expect(within(toggles[0]).getAllByRole("radio")).toHaveLength(2);
  });

  it("UT-UI-128 'Start here' is the first navigation link and the product is named AI Virtual Company", async () => {
    render(<CompanySidebar />);
    await screen.findAllByText("maple-bakery");
    const nav = screen.getByRole("navigation");
    const links = within(nav).getAllByRole("link");
    expect(links[0]).toHaveAttribute("href", "/start");
    expect(links[0]).toHaveTextContent("Start here");
    expect(screen.getAllByText("AI Virtual Company").length).toBe(2); // mobile top bar + sidebar header
    expect(screen.queryByText("Company Chat")).not.toBeInTheDocument();
  });

  it("UT-UI-129 the team heading counts the agents and each agent has a status light from /api/agent-status", async () => {
    statuses = { Morgan: "needs_you" };
    render(<CompanySidebar />);
    expect(await screen.findByRole("button", { name: /Team · 1 agents/ })).toBeInTheDocument();
    expect(screen.getByTestId("status-legend")).toHaveTextContent("WorkingNeeds youIdle");
    const dm = (await screen.findAllByRole("link", { name: /Morgan \(Project Manager\)/ }))[0];
    expect(dm).toHaveAttribute("href", "/dm/Morgan");
    expect(await within(dm).findByRole("img", { name: "Needs you" })).toBeInTheDocument();
    expect(fetchMock.mock.calls.map(c => c[0])).toContain("/api/agent-status");
  });

  it("UT-UI-239 the team list starts folded; the heading then says how many agents need you", async () => {
    localStorage.clear();
    statuses = { Morgan: "needs_you" };
    render(<CompanySidebar />);
    const heading = await screen.findByRole("button", { name: /Team · 1 agents/, expanded: false });
    expect(await screen.findByTestId("team-needs-you")).toHaveTextContent("1 needs you");
    expect(screen.queryByTestId("status-legend")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Morgan \(Project Manager\)/ })).not.toBeInTheDocument();
    await userEvent.setup().click(heading);
    expect(screen.getByTestId("status-legend")).toBeInTheDocument();
    expect(screen.queryByTestId("team-needs-you")).not.toBeInTheDocument();
  });

  it("UT-UI-130 an agent missing from the status map (or a failed status request) shows Idle", async () => {
    statuses = { Someone: "working" };
    render(<CompanySidebar />);
    const dm = (await screen.findAllByRole("link", { name: /Morgan \(Project Manager\)/ }))[0];
    expect(within(dm).getByRole("img", { name: "Idle" })).toBeInTheDocument();
  });

  it("UT-UI-216 holds the channel and project rows' place with fixed-height placeholders until the list arrives", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>(r => { release = r; });
    const plain = fetchMock.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/channels") await gate;
      return plain(url, init);
    });
    render(<CompanySidebar />);
    const rows = screen.getAllByTestId("sidebar-skeleton");
    expect(rows).toHaveLength(3); // #general + #escalations, one project
    for (const r of rows) {
      expect(r).toHaveClass("h-7"); // the height of a link row
      expect(r).toHaveAttribute("aria-hidden", "true");
    }
    release();
    expect((await screen.findAllByText("maple-bakery")).length).toBeGreaterThan(0);
    expect(screen.queryAllByTestId("sidebar-skeleton")).toHaveLength(0);
  });

  it("UT-UI-217 a failed channel request still removes the placeholders", async () => {
    const plain = fetchMock.getMockImplementation() as (url: string, init?: RequestInit) => Promise<Response>;
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url === "/api/channels") throw new Error("offline");
      return plain(url, init);
    });
    render(<CompanySidebar />);
    expect(await screen.findByRole("button", { name: /Team · 1 agents/ })).toBeInTheDocument();
    await vi.waitFor(() => expect(screen.queryAllByTestId("sidebar-skeleton")).toHaveLength(0));
  });

  // The escalation links (#escalations and Workspace › Escalations) are red with a count only while
  // /api/escalations lists open items; with none they look like every other link.
  const escalationLinks = async () => {
    const nav = screen.getByRole("navigation");
    await within(nav).findAllByText("maple-bakery");
    return [within(nav).getByRole("link", { name: /^escalations/ }), within(nav).getByRole("link", { name: /^Escalations/ })];
  };

  it("UT-UI-240 escalation links are neutral, with no badge, when nothing is open", async () => {
    render(<CompanySidebar />);
    const links = await escalationLinks();
    await vi.waitFor(() => expect(fetchMock.mock.calls.map(c => c[0])).toContain("/api/escalations"));
    for (const link of links) {
      expect(link.className).not.toMatch(/red/);
      expect(link.querySelector("[class*=red]")).toBeNull();
      expect(within(link).queryByTestId("nav-count")).not.toBeInTheDocument();
    }
    expect(screen.queryByText(/open escalation/)).not.toBeInTheDocument();
  });

  it("UT-UI-241 escalation links turn red with a count badge while items are open", async () => {
    escalations = [{ name: "a.txt", level: "urgent" }, { name: "b.txt", level: "normal" }];
    render(<CompanySidebar />);
    await vi.waitFor(() => expect(screen.getAllByTestId("nav-count")).toHaveLength(2));
    for (const link of await escalationLinks()) {
      expect(link).toHaveClass("text-red-700");
      const badge = within(link).getByTestId("nav-count");
      expect(badge).toHaveTextContent("2");
      expect(badge).toHaveClass("tabular-nums");
      expect(link).toHaveAccessibleName(/2 open escalations/);
    }
    // Other links stay neutral.
    expect(within(screen.getByRole("navigation")).getByRole("link", { name: /^general/ }).className).not.toMatch(/red/);
  });
});
