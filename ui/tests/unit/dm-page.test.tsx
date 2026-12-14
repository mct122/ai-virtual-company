// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { installFetch, json, lastBody, stubBrowserApis, type Handler } from "./fetch-mock";

const nav = vi.hoisted(() => ({ params: { employee: "Morgan" } as Record<string, string> }));
vi.mock("next/navigation", () => ({ useParams: () => nav.params }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a>,
}));

import DmPage from "@/app/dm/[employee]/page";

const roster = [{ key: "Morgan", full_name: "Morgan（PM）", full_name_en: "Morgan (PM)", emoji: "📋", department: "PM" }];
const messages = [
  {
    id: "d1", role: "agent", agent: "Morgan", content: "status update", createdAt: "2026-12-01T10:00:00Z",
    attachments: [
      { url: "/u/p.png", name: "p.png", type: "image/png", size: 1 },
      { url: "/u/r.txt", name: "r.txt", type: "text/plain", size: 1500 },
      { url: "/u/s.xlsx", name: "s.xlsx", type: "application/spreadsheet", size: 1 },
      { url: "/u/w.docx", name: "w.docx", type: "application/word", size: 1 },
      { url: "/u/z.zip", name: "z.zip", type: "application/zip", size: 1 },
    ],
  },
  { id: "d2", role: "ceo", content: "thanks", createdAt: "2026-12-03T10:00:00Z", editedAt: "2026-12-03T10:01:00Z" },
  { id: "d3", role: "agent", content: "", department: "QA", createdAt: "2026-12-03T10:02:00Z" },
];

let fetchMock: ReturnType<typeof installFetch>;
function setup(overrides: Record<string, Handler> = {}) {
  fetchMock = installFetch({
    "GET /api/roster": () => roster,
    "GET /api/dm/Morgan": () => messages,
    ...overrides,
  });
}

beforeEach(() => {
  localStorage.clear();
  nav.params = { employee: "Morgan" };
  stubBrowserApis();
  setup();
});
afterEach(() => vi.unstubAllGlobals());

function openMenu(text: string) {
  const row = screen.getByText(text).closest(".relative") as HTMLElement;
  fireEvent.mouseEnter(row);
  fireEvent.click(within(row).getByRole("button", { name: "More actions" }));
  return row;
}

describe("DmPage", () => {
  it("UT-UI-182 shows the partner, the thread with attachments and marks the DM read", async () => {
    render(<DmPage />);
    expect(await screen.findByText("status update")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Morgan (PM)" })).toBeInTheDocument();
    expect(screen.getByText("Online")).toBeInTheDocument();
    expect(screen.getByText("1.5KB")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "p.png" })).toBeInTheDocument();
    expect(screen.getByText("(edited)")).toBeInTheDocument();
    expect(screen.getByText("QA")).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem("vc_lastRead")!).dm_Morgan).toBe("2026-12-03T10:02:00Z");
  });

  it("UT-UI-183 search filters the thread and Escape closes it", async () => {
    const user = userEvent.setup();
    render(<DmPage />);
    await screen.findByText("status update");
    await user.click(screen.getByRole("button", { name: "Search messages" }));
    const input = await screen.findByRole("searchbox");
    await user.type(input, "thanks");
    expect(screen.getByText("1 results")).toBeInTheDocument();
    await user.type(input, "zz");
    expect(screen.getByText('No messages match "thankszz"')).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByText("status update")).toBeInTheDocument();
    await user.type(input, "{Escape}");
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Search messages" }));
    await user.click(screen.getByRole("button", { name: "Search messages" }));
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });

  it("UT-UI-184 edits and deletes the CEO's own message", async () => {
    const user = userEvent.setup();
    let ok = false;
    setup({
      "PATCH /api/dm/Morgan": () => json(ok ? { ok: true } : { ok: false }, ok ? 200 : 500),
      "DELETE /api/dm/Morgan": () => { throw new Error("offline"); },
    });
    render(<DmPage />);
    await screen.findByText("thanks");
    let row = openMenu("thanks");
    fireEvent.click(within(row).getByRole("button", { name: "Edit" }));
    const dialog = screen.getByRole("dialog", { name: "Edit message" });
    await user.type(within(dialog).getByRole("textbox"), "!");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByText("Couldn't save")).toBeInTheDocument();
    ok = true;
    await user.type(within(dialog).getByRole("textbox"), "{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(lastBody(fetchMock, "PATCH", "/api/dm/Morgan")).toEqual({ msgId: "d2", content: "thanks!" });

    row = openMenu("thanks");
    fireEvent.click(within(row).getByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    row = openMenu("thanks");
    fireEvent.click(within(row).getByRole("button", { name: "Delete" }));
    await user.click(within(screen.getByRole("dialog", { name: "Delete this message?" })).getByRole("button", { name: "Cancel" }));
    row = openMenu("thanks");
    fireEvent.click(within(row).getByRole("button", { name: "Delete" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("UT-UI-185 composer uploads attachments and sends with Shift+Enter", async () => {
    const user = userEvent.setup();
    setup({
      "POST /api/upload": () => ({ ok: true, url: "/u/a.png", name: "a.png", type: "image/png", size: 2 }),
      "POST /api/dm/Morgan": () => ({ ok: true }),
    });
    render(<DmPage />);
    await screen.findByText("status update");
    const input = screen.getByPlaceholderText("Message Morgan (PM)… (Shift+Enter to send)");
    fireEvent.change(document.querySelector('input[type="file"]')!, {
      target: { files: [new File(["a"], "a.png", { type: "image/png" }), new File(["b"], "b.csv", { type: "text/csv" })] },
    });
    expect(screen.getByText("b.csv")).toBeInTheDocument();
    await user.click(within(screen.getByText("b.csv").closest(".group") as HTMLElement).getByRole("button", { name: "Delete" }));
    await user.type(input, "hello{Shift>}{Enter}{/Shift}");
    await waitFor(() => expect(input).toHaveValue(""));
    expect(lastBody(fetchMock, "POST", "/api/dm/Morgan")).toEqual({
      content: "hello", attachments: [{ url: "/u/a.png", name: "a.png", type: "image/png", size: 2 }],
    });
  });

  it("UT-UI-186 composer reports upload and send failures and keeps the draft", async () => {
    const user = userEvent.setup();
    let upload: Handler = () => json({ ok: false, error: "bad file" }, 400);
    let send: Handler = () => json({ ok: false, error: "refused" }, 403);
    setup({ "POST /api/upload": i => upload(i), "POST /api/dm/Morgan": i => send(i) });
    render(<DmPage />);
    await screen.findByText("status update");
    const input = screen.getByTestId("message-input");
    const attach = () => fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["a"], "a.png", { type: "image/png" })] } });
    attach();
    await user.type(input, "draft");
    await user.click(screen.getByTestId("send-button"));
    expect(await screen.findByText("bad file")).toBeInTheDocument();
    upload = () => { throw new Error("offline"); };
    await user.click(screen.getByTestId("send-button"));
    expect(await screen.findByText("File upload failed")).toBeInTheDocument();
    upload = () => ({ ok: true, url: "/u/a.png", name: "a.png", type: "image/png", size: 2 });
    await user.click(screen.getByTestId("send-button"));
    expect(await screen.findByText("refused")).toBeInTheDocument();
    send = () => { throw new Error("offline"); };
    await user.click(screen.getByTestId("send-button"));
    expect(await screen.findByText("Failed to send message")).toBeInTheDocument();
    expect(input).toHaveValue("draft");
  });

  it("UT-UI-187 empty thread, unknown employee (404 view) and a failed load", async () => {
    setup({ "GET /api/dm/Morgan": () => [] });
    const first = render(<DmPage />);
    expect(await screen.findByText("DM with Morgan (PM)")).toBeInTheDocument();
    first.unmount();

    nav.params = { employee: "Nobody" };
    setup({ "GET /api/dm/Nobody": () => [] });
    const second = render(<DmPage />);
    expect(await screen.findByTestId("dm-not-found")).toHaveTextContent('There is no employee called "Nobody".');
    second.unmount();

    nav.params = { employee: "Morgan" };
    setup({ "GET /api/dm/Morgan": () => json({}, 500), "GET /api/roster": () => { throw new Error("offline"); } });
    render(<DmPage />);
    expect(await screen.findByText("DM with Morgan")).toBeInTheDocument();
  });

  it("UT-UI-218 the header keeps its department line while the roster loads, so it does not grow later", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>(r => { release = r; });
    setup({ "GET /api/roster": async () => { await gate; return roster; } });
    render(<DmPage />);
    expect(screen.getByTestId("dm-department").textContent).toBe("\u00a0");
    release();
    await waitFor(() => expect(screen.getByTestId("dm-department")).toHaveTextContent("PM"));
  });
});
