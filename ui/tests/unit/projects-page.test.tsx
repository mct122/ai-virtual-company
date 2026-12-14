// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installFetch, json, lastBody, stubBrowserApis, type Handler } from "./fetch-mock";

import ProjectsPage from "@/app/projects/page";

const md = ["# Title", "## Section", "### Sub", "- [x] done", "- [ ] todo", "- item", "| a | b |", "", "plain"].join("\n");
const projects = [
  {
    name: "maple-bakery", name_en: "Maple Bakery", brief: "Bread", tasks: [{ text: "Bake", done: true }, { text: "Sell", done: false }],
    totalTasks: 2, doneTasks: 1,
    deliverables: [{ name: "plan.md", content: md, updatedAt: "2026-12-01T00:00:00Z" }, { name: "data.csv", content: "a,b", updatedAt: "2026-12-01T00:00:00Z" }],
    docs: [{ name: "brief.md", content: "# Brief", updatedAt: "2026-12-01T00:00:00Z" }],
  },
  { name: "empty", brief: "", tasks: [], totalTasks: 0, doneTasks: 0, deliverables: [], docs: [] },
];
const roster = [{ key: "Morgan", full_name: "Morgan（PM）", full_name_en: "Morgan (PM)", emoji: "📋", department: "PM" }];
const chat = [
  { id: "c1", role: "ceo", content: "go", mentions: ["Morgan"], createdAt: "2026-12-01T10:00:00Z" },
  { id: "c2", role: "agent", agent: "Morgan", department: "PM", content: "on it", createdAt: "2026-12-01T10:01:00Z" },
];

let fetchMock: ReturnType<typeof installFetch>;
function setup(overrides: Record<string, Handler> = {}) {
  fetchMock = installFetch({
    "GET /api/projects": () => projects,
    "GET /api/roster": () => roster,
    "GET /api/projects/maple-bakery/chat": () => chat,
    "GET /api/projects/empty/chat": () => [],
    "GET /api/workspace": () => ({}),
    ...overrides,
  });
}

beforeEach(() => { localStorage.clear(); stubBrowserApis(); setup(); });
afterEach(() => vi.unstubAllGlobals());

async function openProject(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(await screen.findByRole("button", { name: new RegExp(label) }));
}

describe("ProjectsPage", () => {
  it("UT-UI-188 lists projects, opens one and shows tasks, deliverables (with preview) and docs", async () => {
    const user = userEvent.setup();
    render(<ProjectsPage />);
    expect(await screen.findByText("2 projects")).toBeInTheDocument();
    expect(screen.getByText("Select a project")).toBeInTheDocument();
    expect(screen.getByText("1/2 done")).toBeInTheDocument();
    await openProject(user, "Maple Bakery");
    expect(screen.getByRole("heading", { level: 2, name: "Maple Bakery" })).toBeInTheDocument();
    expect(screen.getByText("Bake")).toBeInTheDocument();
    expect(screen.getByText("Pending")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /Deliverables/ }));
    await user.click(screen.getByRole("button", { name: /plan\.md/ }));
    expect(screen.getByText("Section")).toBeInTheDocument();
    expect(screen.getByText("✓ done")).toBeInTheDocument();
    expect(screen.getByText("○ todo")).toBeInTheDocument();
    expect(screen.getByText("• item")).toBeInTheDocument();
    expect(screen.getByText("| a | b |")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /plan\.md/ }));
    expect(screen.queryByText("Section")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /data\.csv/ }));
    await user.click(screen.getByRole("button", { name: "Close" }));

    await user.click(screen.getByRole("tab", { name: /Docs/ }));
    await user.click(screen.getByRole("button", { name: /brief\.md/ }));
    expect(screen.getAllByText("Brief").length).toBeGreaterThan(0);
    await user.click(screen.getByTestId("mobile-back"));
    expect(screen.getByText("Select a project")).toBeInTheDocument();
  });

  it("UT-UI-189 an empty project shows the empty states", async () => {
    const user = userEvent.setup();
    render(<ProjectsPage />);
    await openProject(user, "empty");
    expect(screen.getByText("tasks.md not found")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Deliverables/ }));
    expect(screen.getByText("No deliverables yet")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Docs/ }));
    expect(screen.getByText("No documents found")).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: /Chat/ }));
    expect(await screen.findByText("Enter instructions for the project")).toBeInTheDocument();
  });

  it("UT-UI-190 project chat: mention picker, Enter to send, draft kept when refused", async () => {
    const user = userEvent.setup();
    let ok = true;
    setup({ "POST /api/projects/maple-bakery/chat": () => json({ ok }, ok ? 200 : 403) });
    render(<ProjectsPage />);
    await openProject(user, "Maple Bakery");
    await user.click(screen.getByRole("tab", { name: /Chat/ }));
    expect(await screen.findByText("on it")).toBeInTheDocument();
    expect(screen.getByText("@Morgan")).toBeInTheDocument();
    const input = screen.getByTestId("message-input");
    await user.type(input, "@");
    expect(screen.getByText("all (everyone)")).toBeInTheDocument();
    await user.keyboard("{ArrowDown}{ArrowUp}{ArrowDown}{Enter}");
    expect(input).toHaveValue("@Morgan ");
    await user.type(input, "@zz{Escape}");
    await user.type(input, " @Mo");
    await user.click(screen.getByText("Morgan (PM)"));
    await user.type(input, "go{Enter}");
    await waitFor(() => expect(input).toHaveValue(""));
    expect(lastBody(fetchMock, "POST", "/api/projects/maple-bakery/chat")).toEqual({ content: "@Morgan @zz @Morgan go", mentions: ["Morgan", "zz", "Morgan"] });
    ok = false;
    await user.type(input, "again");
    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(lastBody(fetchMock, "POST", "/api/projects/maple-bakery/chat")).toMatchObject({ content: "again" }));
    expect(input).toHaveValue("again");
  });

  it("UT-UI-191 workspace path: register, show errors, remove (refused, then accepted)", async () => {
    const user = userEvent.setup();
    let saveOk = false;
    let removeOk = false;
    setup({
      "POST /api/workspace": () => saveOk ? { ok: true, externalPath: "/srv/app" } : { ok: false, error: "not a folder" },
      "DELETE /api/workspace?projectId=maple-bakery": () => removeOk ? json({ ok: true }) : json({ demo: true }, 403),
    });
    render(<ProjectsPage />);
    await openProject(user, "Maple Bakery");
    await user.click(screen.getByRole("tab", { name: "Path" }));
    expect(screen.getByText("Not registered")).toBeInTheDocument();
    const input = screen.getByRole("textbox", { name: "Workspace path" });
    await user.type(input, "/srv/app{Enter}");
    expect(await screen.findByText("not a folder")).toBeInTheDocument();
    saveOk = true;
    await user.click(screen.getByRole("button", { name: "Register" }));
    expect(await screen.findByText("/srv/app")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Update" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(await screen.findByText("Read-only demo: this change was not saved.")).toBeInTheDocument();
    removeOk = true;
    await user.click(screen.getByRole("button", { name: "Remove" }));
    expect(await screen.findByText("Not registered")).toBeInTheDocument();
  });

  it("UT-UI-192 loading failure and an empty list", async () => {
    setup({ "GET /api/projects": () => json({}, 500) });
    const first = render(<ProjectsPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load projects");
    first.unmount();
    setup({ "GET /api/projects": () => ({ not: "a list" }) });
    render(<ProjectsPage />);
    expect(await screen.findByText("No projects yet")).toBeInTheDocument();
    expect(within(screen.getByRole("banner")).getByText("0 projects")).toBeInTheDocument();
  });
});
