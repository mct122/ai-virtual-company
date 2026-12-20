// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installFetch, json, lastBody, stubBrowserApis, type Handler } from "./fetch-mock";

const nav = vi.hoisted(() => ({ params: { id: "proj" } as Record<string, string> }));
vi.mock("next/navigation", () => ({ useParams: () => nav.params }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

import ChannelPage from "@/app/channels/[id]/page";

const roster = [
  { key: "Morgan", full_name: "Morgan（PM）", full_name_en: "Morgan (PM)", emoji: "📋", department: "PM" },
  { key: "Kai", full_name: "Kai", emoji: "🖥️", department: "QA" },
];
const projectChannel = { id: "proj", name: "proj", type: "project", description: "Proj desc", members: ["Morgan"], projectMembers: ["Morgan"] };
const messages = [
  {
    id: "m1", role: "agent", author: "Morgan", emoji: "📋", department: "PM", content: "hello team", mentions: [],
    createdAt: "2026-12-01T10:00:00Z",
    reactions: [{ emoji: "👍", users: ["ceo", "Kai"] }, { emoji: "🎉", users: ["Kai"] }],
    attachments: [
      { url: "/u/pic.png", name: "pic.png", type: "image/png", size: 10 },
      { url: "/u/a.pdf", name: "a.pdf", type: "application/pdf", size: 2048 },
      { url: "/u/b.xlsx", name: "b.xlsx", type: "application/vnd.ms-excel", size: 3 * 1024 * 1024 },
      { url: "/u/c.docx", name: "c.docx", type: "application/msword", size: 5 },
      { url: "/u/d.bin", name: "d.bin", type: "application/octet-stream", size: 5 },
    ],
  },
  { id: "m2", role: "ceo", author: "CEO", emoji: "", content: "ship it", mentions: [], createdAt: "2026-12-02T10:00:00Z", editedAt: "2026-12-02T11:00:00Z" },
];

let routes: Record<string, Handler>;
let fetchMock: ReturnType<typeof installFetch>;

function setup(overrides: Record<string, Handler> = {}) {
  routes = {
    "GET /api/channels/proj": () => projectChannel,
    "GET /api/roster": () => roster,
    "GET /api/channels/proj/pins": () => [],
    "GET /api/channels/proj/messages": () => messages,
    ...overrides,
  };
  fetchMock = installFetch(routes);
}

beforeEach(() => {
  localStorage.clear();
  nav.params = { id: "proj" };
  stubBrowserApis();
  setup();
});
afterEach(() => vi.unstubAllGlobals());

// Hover + menu clicks use fireEvent: user-event's pointer moves can fire mouseleave on the row.
async function openActions(_user: unknown, text: string) {
  const row = (await screen.findByText(text)).closest(".group") as HTMLElement;
  fireEvent.mouseEnter(row);
  fireEvent.click(within(row).getByRole("button", { name: "Message actions" }));
  return row;
}
const menuClick = (row: HTMLElement, name: string) => fireEvent.click(within(row).getByRole("button", { name }));

describe("ChannelPage", () => {
  it("UT-UI-170 shows the header, day separators, attachments and reactions, and marks the channel read", async () => {
    render(<ChannelPage />);
    expect(await screen.findByText("hello team")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "proj" })).toBeInTheDocument();
    expect(screen.getByText("Proj desc")).toBeInTheDocument();
    expect(screen.getByText("ship it")).toBeInTheDocument();
    expect(screen.getByText("(edited)")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "pic.png" })).toBeInTheDocument();
    expect(screen.getByText("2.0KB")).toBeInTheDocument();
    expect(screen.getByText("3.0MB")).toBeInTheDocument();
    // 👍 count: read once as plain text; the rolling digits are hidden from screen readers.
    expect(screen.getByText("2", { selector: ".sr-only" })).toBeInTheDocument();
    expect(document.querySelector("number-flow-react")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("button", { name: "Manage members 1" })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem("vc_lastRead")!).proj).toBe("2026-12-02T10:00:00Z");
  });

  it("UT-UI-171 search filters messages, shows the count and clears with the button and Escape", async () => {
    const user = userEvent.setup();
    render(<ChannelPage />);
    await screen.findByText("hello team");
    await user.click(screen.getByRole("button", { name: "Search messages" }));
    const input = await screen.findByRole("searchbox", { name: "Search messages" });
    await user.type(input, "ship");
    expect(screen.getByText("1 results", { selector: ".sr-only" })).toBeInTheDocument();
    expect(screen.queryByText("hello team")).not.toBeInTheDocument();
    await user.clear(input);
    await user.type(input, "zzz");
    expect(screen.getByText('No messages match "zzz"')).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Clear search" }));
    expect(screen.getByText("hello team")).toBeInTheDocument();
    await user.type(input, "x{Escape}");
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Search messages" }));
    await user.click(screen.getByRole("button", { name: "Search messages", expanded: true }));
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });

  it("UT-UI-172 pins and unpins a message only when the server accepts it, and lists pins in the panel", async () => {
    const user = userEvent.setup();
    let accept = true;
    setup({
      "POST /api/channels/proj/pins": () => json({ ok: accept }, accept ? 200 : 403),
      "DELETE /api/channels/proj/pins": () => json({ ok: true }),
    });
    render(<ChannelPage />);
    let row = await openActions(user, "hello team");
    menuClick(row, "Pin");
    expect(lastBody(fetchMock, "POST", "/api/channels/proj/pins")).toEqual({ msgId: "m1" });
    await screen.findByRole("button", { name: "Pinned messages 1" });

    await user.click(screen.getByRole("button", { name: "Pinned messages 1" }));
    const panel = screen.getByRole("complementary", { name: "Pinned messages" });
    expect(within(panel).getByText("hello team")).toBeInTheDocument();
    await user.click(within(panel).getByRole("button", { name: "📌 Unpin" }));
    await waitFor(() => expect(within(panel).getByText("No pinned messages")).toBeInTheDocument());
    await user.click(within(panel).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();

    accept = false;
    row = await openActions(user, "hello team");
    menuClick(row, "Pin");
    await waitFor(() => expect(fetchMock.mock.calls.filter(c => c[1]?.method === "POST").length).toBe(2));
    expect(screen.getByRole("button", { name: "Pinned messages" })).toBeInTheDocument();
  });

  it("UT-UI-173 bookmarks are stored per channel in localStorage", async () => {
    const user = userEvent.setup();
    localStorage.setItem("vc_bookmarks", JSON.stringify({ proj: ["m2"] }));
    render(<ChannelPage />);
    let row = await openActions(user, "hello team");
    menuClick(row, "Bookmark");
    expect(JSON.parse(localStorage.getItem("vc_bookmarks")!).proj).toEqual(["m2", "m1"]);
    row = await openActions(user, "hello team");
    menuClick(row, "Remove bookmark");
    expect(JSON.parse(localStorage.getItem("vc_bookmarks")!).proj).toEqual(["m2"]);
  });

  it("UT-UI-174 edits a CEO message (with a server error first) and deletes it after confirmation", async () => {
    const user = userEvent.setup();
    let saveOk = false;
    setup({
      "PATCH /api/channels/proj/messages": () => json(saveOk ? { ok: true } : { ok: false, error: "nope" }, saveOk ? 200 : 400),
      "DELETE /api/channels/proj/messages": () => json({ ok: true }),
    });
    render(<ChannelPage />);
    let row = await openActions(user, "ship it");
    menuClick(row, "Edit");
    const dialog = screen.getByRole("dialog", { name: "Edit message" });
    const box = within(dialog).getByRole("textbox");
    await user.clear(box);
    await user.type(box, "ship it now");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("nope")).toBeInTheDocument();
    saveOk = true;
    await user.type(box, "!{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(lastBody(fetchMock, "PATCH", "/api/channels/proj/messages")).toEqual({ msgId: "m2", content: "ship it now!" });

    row = await openActions(user, "ship it");
    menuClick(row, "Edit");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    row = await openActions(user, "ship it");
    menuClick(row, "Delete");
    const confirm = screen.getByRole("dialog", { name: "Delete this message?" });
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));
    row = await openActions(user, "ship it");
    menuClick(row, "Delete");
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(lastBody(fetchMock, "DELETE", "/api/channels/proj/messages")).toEqual({ msgId: "m2" });
  });

  it("UT-UI-175 reactions: toggles an existing one and picks a new one from the picker", async () => {
    const user = userEvent.setup();
    render(<ChannelPage />);
    await screen.findByText("hello team");
    await user.click(screen.getByRole("button", { name: /👍/ }));
    expect(lastBody(fetchMock, "POST", "/api/channels/proj/react")).toEqual({ msgId: "m1", emoji: "👍", user: "ceo" });
    const add = screen.getAllByRole("button", { name: "Add reaction" })[0];
    await user.click(add);
    await user.click(screen.getByRole("button", { name: "🚀" }));
    expect(lastBody(fetchMock, "POST", "/api/channels/proj/react")).toMatchObject({ emoji: "🚀" });
    await user.click(add);
    expect(screen.getByRole("button", { name: "🚀" })).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("button", { name: "🚀" })).not.toBeInTheDocument();
  });

  it("UT-UI-176 composer: @-mention picker with keyboard, attachments and Shift+Enter send", async () => {
    const user = userEvent.setup();
    setup({
      "POST /api/upload": () => ({ ok: true, url: "/u/x.png", name: "x.png", type: "image/png", size: 4 }),
      "POST /api/channels/proj/messages": () => json({ ok: true }),
    });
    render(<ChannelPage />);
    await screen.findByText("hello team");
    const input = screen.getByTestId("message-input");
    await user.type(input, "hi @");
    // project channel → only "all" and the project members are offered
    expect(screen.getByText("@all")).toBeInTheDocument();
    expect(screen.queryByText("Kai")).not.toBeInTheDocument();
    await user.keyboard("{ArrowDown}{ArrowUp}{ArrowDown}{Enter}");
    expect(input).toHaveValue("hi @Morgan ");
    await user.type(input, "@zz");
    await user.keyboard("{Escape}");
    await user.clear(input);
    await user.type(input, "@Mor");
    await user.click(screen.getByText("Morgan (PM)"));
    expect(input).toHaveValue("@Morgan ");

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const img = new File(["x"], "x.png", { type: "image/png" });
    const txt = new File(["y"], "notes.txt", { type: "text/plain" });
    fireEvent.change(fileInput, { target: { files: [img, txt] } });
    expect(screen.getByRole("img", { name: "x.png" })).toBeInTheDocument();
    expect(screen.getByText("notes.txt")).toBeInTheDocument();
    const removeButtons = screen.getByText("notes.txt").closest(".group")!.querySelectorAll("button");
    await user.click(removeButtons[0]);
    expect(screen.queryByText("notes.txt")).not.toBeInTheDocument();

    await user.type(input, "{Shift>}{Enter}{/Shift}");
    await waitFor(() => expect(input).toHaveValue(""));
    expect(lastBody(fetchMock, "POST", "/api/channels/proj/messages")).toEqual({
      content: "@Morgan", mentions: ["Morgan"], attachments: [{ url: "/u/x.png", name: "x.png", type: "image/png", size: 4 }],
    });
  });

  it("UT-UI-177 composer keeps the draft when the upload or the send is refused", async () => {
    const user = userEvent.setup();
    setup({
      "POST /api/upload": () => json({ ok: false, error: "too big" }, 413),
      "POST /api/channels/proj/messages": () => json({ demo: true }, 403),
    });
    render(<ChannelPage />);
    await screen.findByText("hello team");
    const input = screen.getByTestId("message-input");
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "big.png", { type: "image/png" })] } });
    await user.type(input, "draft");
    await user.click(screen.getByTestId("send-button"));
    expect(await screen.findByText("too big")).toBeInTheDocument();
    await user.click(within(screen.getByRole("img", { name: "big.png" }).closest(".group") as HTMLElement).getByRole("button"));
    await user.click(screen.getByTestId("send-button"));
    await waitFor(() => expect(lastBody(fetchMock, "POST", "/api/channels/proj/messages")).toMatchObject({ content: "draft" }));
    expect(input).toHaveValue("draft");
  });

  it("UT-UI-178 members panel adds and removes members, rolling back when the server refuses", async () => {
    const user = userEvent.setup();
    let ok = true;
    setup({
      "POST /api/projects/proj/members": () => json({ ok }, ok ? 200 : 403),
      "DELETE /api/projects/proj/members": () => json({ ok }, ok ? 200 : 403),
    });
    render(<ChannelPage />);
    await screen.findByText("hello team");
    await user.click(screen.getByRole("button", { name: "Manage members 1" }));
    const panel = screen.getByRole("complementary", { name: "Project members" });
    expect(within(panel).getByText("Assigned (1)")).toBeInTheDocument();
    await user.click(within(panel).getByRole("button", { name: /Kai/ }));
    expect(await within(panel).findByText("Assigned (2)")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Manage members 2" })).toBeInTheDocument();
    ok = false;
    await user.click(within(panel).getAllByRole("button", { name: "Remove" })[0]);
    await waitFor(() => expect(within(panel).getByText("Assigned (2)")).toBeInTheDocument());
    ok = true;
    await user.click(within(panel).getAllByRole("button", { name: "Remove" })[0]);
    await user.click(within(panel).getAllByRole("button", { name: "Remove" })[0]);
    expect(await within(panel).findByText("No members")).toBeInTheDocument();
    ok = false;
    await user.click(within(panel).getByRole("button", { name: /Kai/ }));
    await waitFor(() => expect(within(panel).getByText("Assigned (0)")).toBeInTheDocument());
    // opening the pins panel closes the members panel and vice versa
    await user.click(screen.getByRole("button", { name: "Pinned messages" }));
    expect(screen.queryByRole("complementary", { name: "Project members" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Manage members" }));
    expect(screen.queryByRole("complementary", { name: "Pinned messages" })).not.toBeInTheDocument();
    await user.click(within(screen.getByRole("complementary")).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
  });

  it("UT-UI-179 channel settings validate the name length and save the new name", async () => {
    const user = userEvent.setup();
    let ok = false;
    setup({
      "PATCH /api/channels/proj": () => ok
        ? json({ ok: true, channel: { ...projectChannel, name: "renamed" } })
        : json({ ok: false, error: "taken" }, 409),
    });
    render(<ChannelPage />);
    await screen.findByText("hello team");
    await user.click(screen.getByRole("button", { name: "Channel settings" }));
    const dialog = screen.getByRole("dialog", { name: "Channel settings" });
    const [name, desc] = within(dialog).getAllByRole("textbox");
    await user.clear(name);
    await user.type(name, "x".repeat(51));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText("Channel name must be 50 characters or fewer")).toBeInTheDocument();
    await user.clear(name);
    await user.type(name, "renamed");
    await user.type(desc, "!");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("taken")).toBeInTheDocument();
    ok = true;
    await user.type(name, "{Enter}");
    expect(await screen.findByRole("heading", { level: 1, name: "renamed" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Channel settings" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("UT-UI-180 empty general channel shows the welcome state; no settings button for #general", async () => {
    nav.params = { id: "general" };
    setup({
      "GET /api/channels/general": () => ({ id: "general", name: "general", type: "general", description: "", members: ["all"] }),
      "GET /api/channels/general/pins": () => [],
      "GET /api/channels/general/messages": () => [],
    });
    render(<ChannelPage />);
    expect(await screen.findByText("Welcome to # general")).toBeInTheDocument();
    expect(screen.getByText("Send a message to start the conversation")).toBeInTheDocument();
    expect(screen.getByText("Everyone")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Channel settings" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Manage members/ })).not.toBeInTheDocument();
    // everyone can be mentioned in #general
    await userEvent.setup().type(screen.getByTestId("message-input"), "@");
    expect(screen.getByText("Kai")).toBeInTheDocument();
  });

  it("UT-UI-181 unknown channel shows the 404 view; a failed message load shows a retry notice", async () => {
    nav.params = { id: "nope" };
    setup({ "GET /api/channels/nope": () => json({ error: "not found" }, 404) });
    const { unmount } = render(<ChannelPage />);
    expect(await screen.findByTestId("channel-not-found")).toHaveTextContent('There is no channel called "#nope".');
    unmount();

    nav.params = { id: "proj" };
    setup({ "GET /api/channels/proj/messages": () => json({ error: "boom" }, 500), "GET /api/roster": () => { throw new Error("offline"); } });
    render(<ChannelPage />);
    expect(await screen.findByTestId("load-error")).toBeInTheDocument();
  });
});
