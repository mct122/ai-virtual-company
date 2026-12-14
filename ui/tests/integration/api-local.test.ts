// Integration: API route handlers in normal (non-demo) mode against a temp copy of the
// Python backend's data folders. child_process is mocked: no Python is ever started.
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { ALL_ROUTES, ctx, makeFixture, readJson, req, resetFixture, route, setMode, type RouteName } from "./helpers";

type FakeProc = EventEmitter & { stdout: EventEmitter; stderr: EventEmitter; unref: ReturnType<typeof vi.fn> };
const { spawn, execSync, procs } = vi.hoisted(() => {
  const procs: FakeProc[] = [];
  // EventEmitter is only used when spawn is called, after the imports have run.
  const spawn = vi.fn(() => {
    const p = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), unref: vi.fn() }) as FakeProc;
    procs.push(p);
    return p;
  });
  const execSync = vi.fn(() => { throw new Error("execSync must not be called"); });
  return { spawn, execSync, procs };
});
vi.mock("child_process", () => ({ spawn, execSync, default: { spawn, execSync } }));

const saved = { ...process.env };
let tmp = "";
let root = "";
const J = (...p: string[]) => path.join(root, ...p);
const inboxFiles = () => fs.readdirSync(J("inbox")).filter(f => f.endsWith(".txt"));

beforeAll(async () => {
  ({ tmp, root } = makeFixture());
  setMode("local", root);
  // upload/route.ts computes its folder from process.cwd() at import time: point it at the temp ui/.
  const cwd = vi.spyOn(process, "cwd").mockReturnValue(path.join(tmp, "ui"));
  try { await route("upload"); } finally { cwd.mockRestore(); }
  for (const r of ALL_ROUTES) await route(r);
});
beforeEach(() => {
  resetFixture(root);
  spawn.mockClear();
  procs.length = 0;
});
afterAll(() => {
  process.env = { ...saved };
  fs.rmSync(tmp, { recursive: true, force: true });
});

const json = async (res: Response) => ({ status: res.status, body: res.status === 204 ? null : await res.json() });

// ---------------------------------------------------------------- reads
describe("API (local data) — reads", () => {
  it("IT-API-030 GET /api/roster parses roster.py, maps titles to English and refreshes on a new mtime", async () => {
    const { GET } = await route("roster");
    const { status, body } = await json(await GET());
    expect(status).toBe(200);
    expect(body).toEqual([
      { key: "Morgan", full_name: "Morgan（プロジェクトマネージャー）", full_name_en: "Morgan (Project Manager)", department: "PM", emoji: "📋" },
      { key: "Kai", full_name: "Kai（インフラリード）", full_name_en: "Kai (Infrastructure Lead)", department: "インフラ", emoji: "🖥️" },
      { key: "Nova", full_name: "Nova（謎の役職）", full_name_en: "Nova (謎の役職)", department: "総務", emoji: "👤" },
      { key: "Plain", full_name: "Plain", full_name_en: "Plain", department: "開発", emoji: "💻" },
    ]);
    fs.writeFileSync(J("company", "agents", "roster.py"), `AGENTS = {\n    "Solo": {\n        "full_name": "Solo",\n        "department": "QA",\n    },\n}\n`);
    fs.utimesSync(J("company", "agents", "roster.py"), new Date(), new Date(Date.now() + 5000));
    expect((await json(await GET())).body.map((a: { key: string }) => a.key)).toEqual(["Solo"]);
    fs.rmSync(J("company", "agents", "roster.py"));
    expect((await json(await GET())).body).toEqual([]);
  });

  it("IT-API-031 GET /api/channels adds channels for new project folders, skipping _ folders and deleted ones", async () => {
    fs.mkdirSync(J("projects", "proj-c"));
    fs.mkdirSync(J("projects", "proj-gone"));
    fs.writeFileSync(J("channels", "_deleted.json"), JSON.stringify(["proj-gone"]));
    const { body } = await json(await (await route("channels")).GET());
    expect(body.map((c: { id: string }) => c.id)).toEqual(["general", "escalations", "proj-a", "proj-b", "proj-c"]);
    expect(body[4]).toMatchObject({ type: "project", description_en: "proj-c project channel", members: [] });
    expect(readJson(J("channels", "channels.json"))).toHaveLength(5);
    expect(fs.existsSync(J("channels", "proj-c"))).toBe(true);
  });

  it("IT-API-032 GET /api/channels creates general and escalations when channels.json is missing", async () => {
    fs.rmSync(J("channels", "channels.json"));
    fs.rmSync(J("projects"), { recursive: true });
    const { body } = await json(await (await route("channels")).GET());
    expect(body.map((c: { id: string }) => c.id)).toEqual(["general", "escalations"]);
    expect(body[0].description_en).toBe("Company-wide announcements and casual chat");
  });

  it("IT-API-033 GET /api/channels/[id] adds projectMembers from members.json or from tasks.md + roster", async () => {
    const { GET } = await route("channels/[id]");
    expect((await json(await GET(req("/x"), ctx({ id: "proj-a" })))).body.projectMembers).toEqual(["Morgan"]);
    expect((await json(await GET(req("/x"), ctx({ id: "proj-b" })))).body.projectMembers).toEqual(["Kai"]);
    expect((await json(await GET(req("/x"), ctx({ id: "general" })))).body.projectMembers).toBeUndefined();
    expect((await GET(req("/x"), ctx({ id: "missing" }))).status).toBe(404);
    fs.rmSync(J("channels", "channels.json"));
    expect((await GET(req("/x"), ctx({ id: "general" }))).status).toBe(404);
  });

  it("IT-API-034 GET /api/channels/[id]/messages returns messages, [] for unknown or corrupt files", async () => {
    const { GET } = await route("channels/[id]/messages");
    expect((await json(await GET(req("/x"), ctx({ id: "general" })))).body.map((m: { id: string }) => m.id)).toEqual(["m1", "m2"]);
    expect((await json(await GET(req("/x"), ctx({ id: "nope" })))).body).toEqual([]);
    expect((await json(await GET(req("/x"), ctx({ id: "broken" })))).body).toEqual([]);
  });

  it("IT-API-035 GET /api/activity lists agent messages only, newest first, truncated to 120 chars", async () => {
    const { GET } = await route("activity");
    const { body } = await json(await GET(req("/api/activity")));
    expect(body.map((a: { author: string }) => a.author)).toEqual(["Kai", "Morgan"]);
    expect(body[0].content).toHaveLength(120);
    expect(body[1]).toMatchObject({ channelId: "general", content_en: "Got it", department: "PM" });
    expect((await json(await GET(req("/api/activity?limit=1")))).body).toHaveLength(1);
  });

  it("IT-API-036 GET /api/activity treats invalid, zero and negative limits as the default", async () => {
    const { GET } = await route("activity");
    for (const l of ["abc", "0", "-5"]) {
      expect((await json(await GET(req(`/api/activity?limit=${l}`)))).body, l).toHaveLength(2);
    }
    fs.rmSync(J("channels", "channels.json"));
    expect((await json(await GET(req("/api/activity")))).body).toEqual([]);
  });

  it("IT-API-037 GET /api/projects builds projects with English siblings, deliverables and docs", async () => {
    fs.writeFileSync(J("channels", "_deleted.json"), JSON.stringify(["proj-b"]));
    const { body } = await json(await (await route("projects")).GET());
    expect(body.map((p: { name: string }) => p.name)).toEqual(["proj-a"]);
    const p = body[0];
    expect(p).toMatchObject({ brief: "予約サイト", brief_en: "Reservation site", totalTasks: 2, doneTasks: 1 });
    expect(p.tasks).toEqual([{ text: "設計 @Morgan", text_en: "Design @Morgan", done: true }, { text: "実装 @Kai", text_en: "Build @Kai", done: false }]);
    expect(p.deliverables.map((d: { name: string; content_en?: string }) => [d.name, d.content_en])).toEqual([["report.md", "Report"]]);
    expect(p.docs.map((d: { name: string }) => d.name)).toEqual(["brief.md", "scope.md"]);
    expect(p.docs[1].content_en).toBeUndefined();
  });

  it("IT-API-038 GET /api/projects keeps Japanese tasks when the English list does not line up; [] without projects/", async () => {
    fs.writeFileSync(J("projects", "proj-a", "tasks.en.md"), "- [x] Only one\n");
    const { body } = await json(await (await route("projects")).GET());
    expect(body[0].tasks[0].text_en).toBeUndefined();
    expect(body[1]).toMatchObject({ name: "proj-b", brief: "", totalTasks: 1 });
    fs.rmSync(J("projects"), { recursive: true });
    expect((await json(await (await route("projects")).GET())).body).toEqual([]);
  });

  it("IT-API-039 GET /api/escalations merges urgent and normal with content_en from .en.txt", async () => {
    const { body } = await json(await (await route("escalations")).GET());
    expect(body).toHaveLength(2);
    const byName = Object.fromEntries(body.map((e: { name: string }) => [e.name, e]));
    expect(byName["2026-12-01_down.txt"]).toMatchObject({ level: "urgent", content: "サーバー停止" });
    expect(byName["2026-12-01_down.txt"].content_en).toBeUndefined();
    expect(byName["2026-12-02_size.txt"]).toMatchObject({ level: "normal", content_en: "Slot size" });
  });

  it("IT-API-040 GET /api/inbox lists task/urgent/policy files without .en. siblings", async () => {
    const { body } = await json(await (await route("inbox")).GET());
    const types = Object.fromEntries(body.map((f: { name: string; type: string }) => [f.name, f.type]));
    expect(types).toEqual({ "task_hello.txt": "task", "urgent_fire.txt": "urgent", "policy_rule.txt": "policy" });
    expect(body.find((f: { name: string }) => f.name === "policy_rule.txt").content_en).toBe("Rule");
  });

  it("IT-API-041 GET /api/dm summarises the last message per employee, skipping empty and corrupt files", async () => {
    const { body } = await json(await (await route("dm")).GET());
    expect(body).toEqual({ Morgan: { lastMessageAt: "2026-12-03T00:00:00.000Z" } });
    fs.rmSync(J("company", "agents", "dm"), { recursive: true });
    expect((await json(await (await route("dm")).GET())).body).toEqual({});
  });

  it("IT-API-042 GET dm/[employee], state, board-meeting, workspace, pins, chat and members", async () => {
    expect((await json(await (await route("dm/[employee]")).GET(req("/x"), ctx({ employee: "Morgan" })))).body).toHaveLength(2);
    expect((await json(await (await route("dm/[employee]")).GET(req("/x"), ctx({ employee: "Nobody" })))).body).toEqual([]);
    expect((await json(await (await route("state")).GET())).body.projects[0].id).toBe("P1");
    expect((await json(await (await route("board-meeting")).GET())).body.instruction_en).toBe("Plan");
    expect((await json(await (await route("workspace")).GET())).body).toEqual({});
    expect((await json(await (await route("channels/[id]/pins")).GET(req("/x"), ctx({ id: "proj-a" })))).body).toEqual(["p1"]);
    expect((await json(await (await route("projects/[name]/chat")).GET(req("/x"), ctx({ name: "proj-a" })))).body[0].id).toBe("c1");
    expect((await json(await (await route("projects/[name]/chat")).GET(req("/x"), ctx({ name: "proj-b" })))).body).toEqual([]);
    expect((await json(await (await route("projects/[name]/members")).GET(req("/x"), ctx({ name: "proj-a" })))).body).toEqual(["Morgan"]);
  });

  it("IT-API-043 missing state / board meeting files fall back to defaults / 404", async () => {
    fs.rmSync(J("company", "agents", "state"), { recursive: true });
    fs.rmSync(J("board"), { recursive: true });
    expect((await json(await (await route("state")).GET())).body).toEqual({ projects: [], escalations: [] });
    expect((await (await route("board-meeting")).GET()).status).toBe(404);
  });
});

describe("API (local data) — board meeting scenarios", () => {
  it("IT-API-113 without a scenarios file the sample meeting is unchanged (scenarios: [], demo: false) and ?scenario is 404", async () => {
    const { GET } = await route("board-meeting");
    const { status, body } = await json(await GET(req("/api/board-meeting")));
    expect(status).toBe(200);
    expect(body).toMatchObject({ instruction: "方針", instruction_en: "Plan", steps: [], scenarios: [], demo: false });
    expect((await GET()).status).toBe(200);
    expect((await GET(req("/api/board-meeting?scenario=hire-designer"))).status).toBe(404);
    expect((await GET(req("/api/board-meeting?scenario=..%2F..%2Fsecret"))).status).toBe(400);
  });

  it("IT-API-114 a local scenarios file is served; invalid ids in it are hidden; a corrupt file counts as none", async () => {
    const { GET } = await route("board-meeting");
    fs.writeFileSync(J("board", "scenarios.json"), JSON.stringify({ _note: "注", _note_en: "Note", scenarios: [
      { id: "ok-1", label: "良い", label_en: "OK", instruction: "指示", instruction_en: "Do", steps: [] },
      { id: "../bad", label: "悪い", label_en: "Bad", steps: [] },
    ] }));
    const list = (await json(await GET(req("/api/board-meeting")))).body.scenarios;
    expect(list).toEqual([{ id: "ok-1", label: "良い", label_en: "OK" }]);
    const one = await json(await GET(req("/api/board-meeting?scenario=ok-1")));
    expect(one.status).toBe(200);
    expect(one.body).toMatchObject({ id: "ok-1", _note_en: "Note", instruction_en: "Do" });
    fs.writeFileSync(J("board", "scenarios.json"), "{");
    expect((await json(await GET(req("/api/board-meeting")))).body.scenarios).toEqual([]);
    expect((await GET(req("/api/board-meeting?scenario=ok-1"))).status).toBe(404);
    fs.writeFileSync(J("board", "scenarios.json"), JSON.stringify({ scenarios: "nope" }));
    expect((await GET(req("/api/board-meeting?scenario=ok-1"))).status).toBe(404);
  });

  it("IT-API-116 recorded meetings (board/recorded.json) follow the pre-written ones, flagged, with their own note; alone they still work", async () => {
    const { GET } = await route("board-meeting");
    fs.writeFileSync(J("board", "scenarios.json"), JSON.stringify({ _note: "注", _note_en: "Note", scenarios: [
      { id: "ok-1", label: "良い", label_en: "OK", steps: [] },
    ] }));
    fs.writeFileSync(J("board", "recorded.json"), JSON.stringify({ _note: "記録", _note_en: "Recorded file", scenarios: [
      { id: "rec-1", label: "実録", label_en: "Rec", _note_en: "Recorded from a real run", recorded: { model: "m" }, steps: [] },
    ] }));
    const list = (await json(await GET(req("/api/board-meeting")))).body.scenarios;
    expect(list).toEqual([{ id: "ok-1", label: "良い", label_en: "OK" }, { id: "rec-1", label: "実録", label_en: "Rec", recorded: true }]);
    const one = await json(await GET(req("/api/board-meeting?scenario=rec-1")));
    expect(one.body).toMatchObject({ id: "rec-1", _note: "記録", _note_en: "Recorded from a real run", recorded: { model: "m" } });
    fs.rmSync(J("board", "scenarios.json"));
    expect((await json(await GET(req("/api/board-meeting")))).body.scenarios.map((s: { id: string }) => s.id)).toEqual(["rec-1"]);
    expect((await GET(req("/api/board-meeting?scenario=ok-1"))).status).toBe(404);
    fs.rmSync(J("board", "recorded.json"));
  });

  it("IT-API-119 ?staff=<id> serves a local staff-runs file with its note; missing, corrupt or shapeless files and unknown ids are 404, bad ids 400", async () => {
    const { GET } = await route("board-meeting");
    expect((await GET(req("/api/board-meeting?staff=finance-expense-check"))).status).toBe(404);
    fs.writeFileSync(J("board", "staff-runs.json"), JSON.stringify({ _note: "記録", _note_en: "Staff runs", runs: [
      { id: "finance-expense-check", model: "m", replies: ["{}"] },
    ] }));
    const one = await json(await GET(req("/api/board-meeting?staff=finance-expense-check")));
    expect(one.status).toBe(200);
    expect(one.body).toEqual({ _note: "記録", _note_en: "Staff runs", id: "finance-expense-check", model: "m", replies: ["{}"] });
    expect((await GET(req("/api/board-meeting?staff=other"))).status).toBe(404);
    expect((await GET(req("/api/board-meeting?staff=..%2Fstaff-runs"))).status).toBe(400);
    expect((await GET(req("/api/board-meeting?staff="))).status).toBe(400);
    fs.writeFileSync(J("board", "staff-runs.json"), JSON.stringify({ runs: "nope" }));
    expect((await GET(req("/api/board-meeting?staff=finance-expense-check"))).status).toBe(404);
    fs.writeFileSync(J("board", "staff-runs.json"), "{");
    expect((await GET(req("/api/board-meeting?staff=finance-expense-check"))).status).toBe(404);
    fs.rmSync(J("board", "staff-runs.json"));
  });
});

// ---------------------------------------------------------------- writes
describe("API (local data) — channels", () => {
  it("IT-API-050 POST /api/channels creates a custom channel with a slug id and its folder", async () => {
    const { POST } = await route("channels");
    const { status, body } = await json(await POST(req("/api/channels", "POST", { name: "  Sales Team!! ", description: " d ", members: ["Morgan"] })));
    expect(status).toBe(200);
    expect(body.channel).toMatchObject({ id: "sales-team", name: "Sales Team!!", type: "custom", description: "d", members: ["Morgan"] });
    expect(readJson(J("channels", "channels.json")).some((c: { id: string }) => c.id === "sales-team")).toBe(true);
    expect(fs.existsSync(J("channels", "sales-team"))).toBe(true);
    const b2 = (await json(await POST(req("/api/channels", "POST", { name: "営業" })))).body;
    expect(b2.channel).toMatchObject({ id: "営業", members: ["all"], description: "" });
  });

  it("IT-API-051 POST /api/channels validates input (400) and rejects duplicates (409)", async () => {
    const { POST } = await route("channels");
    const bad: unknown[] = ["{bad json", { name: "" }, { name: "   " }, { name: "x".repeat(51) }, { name: "!!!" }, { name: 42 }, { name: "ok", members: "all" }, { name: "ok", description: 1 }, []];
    for (const b of bad) expect((await POST(req("/api/channels", "POST", b))).status, JSON.stringify(b)).toBe(400);
    expect((await POST(req("/api/channels", "POST", { name: "General" }))).status).toBe(409);
  });

  it("IT-API-052 PATCH /api/channels/[id] renames and re-describes; 404 / 400 on bad input", async () => {
    const { PATCH } = await route("channels/[id]");
    const { body } = await json(await PATCH(req("/x", "PATCH", { name: " New ", description: " Desc " }), ctx({ id: "proj-a" })));
    expect(body.channel).toMatchObject({ name: "New", description: "Desc" });
    expect((await json(await PATCH(req("/x", "PATCH", { name: " " }), ctx({ id: "proj-a" })))).body.channel.name).toBe("New");
    expect((await PATCH(req("/x", "PATCH", { name: "a" }), ctx({ id: "nope" }))).status).toBe(404);
    expect((await PATCH(req("/x", "PATCH", "{bad"), ctx({ id: "proj-a" }))).status).toBe(400);
    expect((await PATCH(req("/x", "PATCH", { name: 5 }), ctx({ id: "proj-a" }))).status).toBe(400);
  });

  it("IT-API-053 DELETE /api/channels/[id] soft-deletes project channels; general/escalations are protected", async () => {
    const { DELETE } = await route("channels/[id]");
    expect((await DELETE(req("/x", "DELETE"), ctx({ id: "general" }))).status).toBe(403);
    expect((await DELETE(req("/x", "DELETE"), ctx({ id: "escalations" }))).status).toBe(403);
    expect((await DELETE(req("/x", "DELETE"), ctx({ id: "nope" }))).status).toBe(404);
    expect((await DELETE(req("/x", "DELETE"), ctx({ id: "proj-a" }))).status).toBe(200);
    expect(readJson(J("channels", "channels.json")).map((c: { id: string }) => c.id)).not.toContain("proj-a");
    expect(readJson(J("channels", "_deleted.json"))).toEqual(["proj-a"]);
    // Folder renames are best effort (they can fail on Windows while a file is locked);
    // _deleted.json is what keeps the project from coming back.
    expect(fs.existsSync(J("projects", "_deleted_proj-a")) || fs.existsSync(J("projects", "proj-a"))).toBe(true);
    const channels = (await json(await (await route("channels")).GET())).body.map((c: { id: string }) => c.id);
    expect(channels).not.toContain("proj-a");
    const projects = (await json(await (await route("projects")).GET())).body.map((p: { name: string }) => p.name);
    expect(projects).not.toContain("proj-a");
  });

  it("IT-API-054 POST messages to a project channel stores the CEO message, writes an inbox task and dispatches", async () => {
    const { POST } = await route("channels/[id]/messages");
    const { body } = await json(await POST(req("/x", "POST", { content: " hello ", mentions: ["Morgan"] }), ctx({ id: "proj-a" })));
    expect(body.msg).toMatchObject({ role: "ceo", author: "CEO", content: "hello", mentions: ["Morgan"], attachments: [] });
    expect(readJson(J("channels", "proj-a", "messages.json")).at(-1).content).toBe("hello");
    expect(readJson(J("channels", "channels.json")).find((c: { id: string }) => c.id === "proj-a").lastMessageAt).toBe(body.msg.createdAt);
    const task = inboxFiles().find(f => f.startsWith("task_ch_proj-a_"))!;
    expect(fs.readFileSync(J("inbox", task), "utf-8")).toBe("【チャンネル: proj-a】\n【直接担当: Morgan】\n\nhello");
    expect(spawn).toHaveBeenCalledWith("python-test-double", ["-X", "utf8", "company.py", "dispatch"], expect.objectContaining({ detached: true, windowsHide: true }));
    expect(procs[0].unref).toHaveBeenCalled();
  });

  it("IT-API-055 POST an attachment-only message to #general stores it and dispatches to everyone", async () => {
    const { POST } = await route("channels/[id]/messages");
    const att = [{ url: "/uploads/a.png", name: "a.png", type: "image/png", size: 1 }];
    const { body } = await json(await POST(req("/x", "POST", { content: "", attachments: att }), ctx({ id: "general" })));
    expect(body.msg).toMatchObject({ content: "", attachments: att });
    expect(inboxFiles().some(f => f.startsWith("task_ch_general_"))).toBe(true);
    expect(spawn).toHaveBeenCalledTimes(1);
  });

  it("IT-API-056 POST messages with attachments to a project channel adds the attachment header", async () => {
    const { POST } = await route("channels/[id]/messages");
    const att = [{ url: "/uploads/a.png", name: "a.png", type: "image/png", size: 1 }];
    await POST(req("/x", "POST", { content: "see", mentions: ["all"], attachments: att }), ctx({ id: "proj-b" }));
    const task = inboxFiles().find(f => f.startsWith("task_ch_proj-b_"))!;
    const text = fs.readFileSync(J("inbox", task), "utf-8");
    expect(text).toContain("【添付JSON:");
    expect(text).not.toContain("直接担当");
  });

  it("IT-API-057 POST messages validates input", async () => {
    const { POST } = await route("channels/[id]/messages");
    const bad: unknown[] = [{}, { content: "   " }, { content: "x".repeat(10001) }, "{bad", { content: "a", mentions: "Morgan" }, { content: 1 }, { content: "a", attachments: {} }];
    for (const b of bad) expect((await POST(req("/x", "POST", b), ctx({ id: "proj-a" }))).status, JSON.stringify(b).slice(0, 40)).toBe(400);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("IT-API-058 PATCH/DELETE messages edit (editedAt) and delete (also unpins)", async () => {
    const { PATCH, DELETE } = await route("channels/[id]/messages");
    expect((await PATCH(req("/x", "PATCH", { msgId: "p1", content: " edited " }), ctx({ id: "proj-a" }))).status).toBe(200);
    const m = readJson(J("channels", "proj-a", "messages.json"))[0];
    expect(m.content).toBe("edited");
    expect(m.editedAt).toBeTruthy();
    expect((await PATCH(req("/x", "PATCH", { msgId: "zzz", content: "a" }), ctx({ id: "proj-a" }))).status).toBe(404);
    expect((await PATCH(req("/x", "PATCH", { msgId: "p1" }), ctx({ id: "proj-a" }))).status).toBe(400);
    expect((await DELETE(req("/x", "DELETE", { msgId: "p1" }), ctx({ id: "proj-a" }))).status).toBe(200);
    expect(readJson(J("channels", "proj-a", "messages.json"))).toEqual([]);
    expect(readJson(J("channels", "proj-a", "pins.json"))).toEqual([]);
    expect((await DELETE(req("/x", "DELETE", {}), ctx({ id: "proj-a" }))).status).toBe(400);
  });

  it("IT-API-059 pins: POST adds to the front once, DELETE removes, missing msgId is 400", async () => {
    const { POST, DELETE } = await route("channels/[id]/pins");
    await POST(req("/x", "POST", { msgId: "m2" }), ctx({ id: "proj-a" }));
    await POST(req("/x", "POST", { msgId: "m2" }), ctx({ id: "proj-a" }));
    expect(readJson(J("channels", "proj-a", "pins.json"))).toEqual(["m2", "p1"]);
    await DELETE(req("/x", "DELETE", { msgId: "p1" }), ctx({ id: "proj-a" }));
    expect(readJson(J("channels", "proj-a", "pins.json"))).toEqual(["m2"]);
    await POST(req("/x", "POST", { msgId: "m1" }), ctx({ id: "new-ch" }));
    expect(readJson(J("channels", "new-ch", "pins.json"))).toEqual(["m1"]);
    expect((await POST(req("/x", "POST", {}), ctx({ id: "proj-a" }))).status).toBe(400);
    expect((await DELETE(req("/x", "DELETE", { msgId: 3 }), ctx({ id: "proj-a" }))).status).toBe(400);
  });

  it("IT-API-060 react: toggles a user's reaction on and off; unknown message/channel 404, bad input 400", async () => {
    const { POST } = await route("channels/[id]/react");
    const r = () => readJson(J("channels", "general", "messages.json")).find((m: { id: string }) => m.id === "m2").reactions;
    await POST(req("/x", "POST", { msgId: "m2", emoji: "👍" }), ctx({ id: "general" }));
    expect(r()).toEqual([{ emoji: "👍", users: ["ceo"] }]);
    await POST(req("/x", "POST", { msgId: "m2", emoji: "👍", user: "Morgan" }), ctx({ id: "general" }));
    expect(r()).toEqual([{ emoji: "👍", users: ["ceo", "Morgan"] }]);
    await POST(req("/x", "POST", { msgId: "m2", emoji: "👍", user: "Morgan" }), ctx({ id: "general" }));
    await POST(req("/x", "POST", { msgId: "m2", emoji: "👍" }), ctx({ id: "general" }));
    expect(r()).toEqual([]);
    expect((await POST(req("/x", "POST", { msgId: "zzz", emoji: "👍" }), ctx({ id: "general" }))).status).toBe(404);
    expect((await POST(req("/x", "POST", { msgId: "m2", emoji: "👍" }), ctx({ id: "no-such-channel" }))).status).toBe(404);
    expect((await POST(req("/x", "POST", { msgId: "m2" }), ctx({ id: "general" }))).status).toBe(400);
    // A corrupt messages.json is a server-side problem: 500 is expected.
    expect((await POST(req("/x", "POST", { msgId: "m2", emoji: "👍" }), ctx({ id: "broken" }))).status).toBe(500);
  });
});

describe("API (local data) — DMs, projects, inbox, workspace", () => {
  it("IT-API-061 POST /api/dm/[employee] stores the DM, writes an inbox task and dispatches", async () => {
    const { POST } = await route("dm/[employee]");
    const { body } = await json(await POST(req("/x", "POST", { content: " hi " }), ctx({ employee: "Kai" })));
    expect(body.msg).toMatchObject({ role: "ceo", content: "hi" });
    expect(readJson(J("company", "agents", "dm", "Kai.json"))).toHaveLength(1);
    const task = inboxFiles().find(f => f.startsWith("task_dm_Kai_"))!;
    expect(fs.readFileSync(J("inbox", task), "utf-8")).toBe("【DM宛先: Kai】\n\nhi");
    expect(spawn).toHaveBeenCalledTimes(1);
    await POST(req("/x", "POST", { content: "", attachments: [{ url: "/u", name: "n", type: "t", size: 1 }] }), ctx({ employee: "Kai" }));
    expect(readJson(J("company", "agents", "dm", "Kai.json"))).toHaveLength(2);
  });

  it("IT-API-062 /api/dm/[employee] validation: empty POST, PATCH without content, bad JSON → 400", async () => {
    const h = await route("dm/[employee]");
    expect((await h.POST(req("/x", "POST", { content: " " }), ctx({ employee: "Kai" }))).status).toBe(400);
    expect((await h.POST(req("/x", "POST", "{bad"), ctx({ employee: "Kai" }))).status).toBe(400);
    expect((await h.POST(req("/x", "POST", { content: "a", attachments: "x" }), ctx({ employee: "Kai" }))).status).toBe(400);
    expect((await h.PATCH(req("/x", "PATCH", { msgId: "d1" }), ctx({ employee: "Morgan" }))).status).toBe(400);
    expect((await h.DELETE(req("/x", "DELETE", {}), ctx({ employee: "Morgan" }))).status).toBe(400);
    expect(spawn).not.toHaveBeenCalled();
  });

  it("IT-API-063 PATCH/DELETE /api/dm/[employee] edit and delete messages; unknown file/message 404", async () => {
    const h = await route("dm/[employee]");
    expect((await h.PATCH(req("/x", "PATCH", { msgId: "d1", content: " new " }), ctx({ employee: "Morgan" }))).status).toBe(200);
    expect(readJson(J("company", "agents", "dm", "Morgan.json"))[0]).toMatchObject({ content: "new" });
    expect((await h.PATCH(req("/x", "PATCH", { msgId: "zz", content: "a" }), ctx({ employee: "Morgan" }))).status).toBe(404);
    expect((await h.PATCH(req("/x", "PATCH", { msgId: "d1", content: "a" }), ctx({ employee: "Nobody" }))).status).toBe(404);
    expect((await h.DELETE(req("/x", "DELETE", { msgId: "d1" }), ctx({ employee: "Morgan" }))).status).toBe(200);
    expect(readJson(J("company", "agents", "dm", "Morgan.json")).map((m: { id: string }) => m.id)).toEqual(["d2"]);
    expect((await h.DELETE(req("/x", "DELETE", { msgId: "d1" }), ctx({ employee: "Nobody" }))).status).toBe(404);
  });

  it("IT-API-064 POST /api/projects creates the project and its channel; duplicates 409; bad input 400", async () => {
    const { POST } = await route("projects");
    const { body } = await json(await POST(req("/api/projects", "POST", { name: "New Shop", description: " d " })));
    expect(body.channel).toMatchObject({ id: "new-shop", type: "project", description: "d", members: [] });
    expect(fs.existsSync(J("projects", "new-shop"))).toBe(true);
    expect(fs.existsSync(J("channels", "new-shop"))).toBe(true);
    expect((await POST(req("/api/projects", "POST", { name: "new shop" }))).status).toBe(409);
    for (const b of ["{bad", {}, { name: 3 }, { name: "x".repeat(51) }, { name: "!!!" }, { name: "ok", description: 5 }]) {
      expect((await POST(req("/api/projects", "POST", b))).status, JSON.stringify(b)).toBe(400);
    }
  });

  it("IT-API-065 POST /api/projects re-creates a soft-deleted project from scratch", async () => {
    fs.writeFileSync(J("channels", "_deleted.json"), JSON.stringify(["proj-a"]));
    const { status } = await json(await (await route("projects")).POST(req("/api/projects", "POST", { name: "proj-a" })));
    expect(status).toBe(200);
    expect(readJson(J("channels", "_deleted.json"))).toEqual([]);
    expect(fs.readdirSync(J("projects", "proj-a"))).toEqual([]);
    expect(fs.readdirSync(J("channels", "proj-a"))).toEqual([]);
  });

  it("IT-API-066 POST /api/projects keeps traversal names inside projects/", async () => {
    const { body } = await json(await (await route("projects")).POST(req("/api/projects", "POST", { name: "../../evil" })));
    expect(body.channel.id).toBe("evil");
    expect(fs.existsSync(J("projects", "evil"))).toBe(true);
    expect(fs.existsSync(path.join(root, "..", "evil"))).toBe(false);
  });

  it("IT-API-067 POST /api/projects/[name]/chat stores the message and writes an inbox task", async () => {
    const { POST } = await route("projects/[name]/chat");
    await POST(req("/x", "POST", { content: " go ", mentions: ["Kai"] }), ctx({ name: "proj-a" }));
    expect(readJson(J("projects", "proj-a", "chat.json")).at(-1)).toMatchObject({ role: "ceo", content: "go", mentions: ["Kai"] });
    const task = inboxFiles().find(f => f.startsWith("task_proj-a_"))!;
    expect(fs.readFileSync(J("inbox", task), "utf-8")).toBe("【プロジェクト: proj-a】\n【直接担当: Kai】\n\ngo");
    await POST(req("/x", "POST", { content: "all" }), ctx({ name: "proj-new" }));
    expect(readJson(J("projects", "proj-new", "chat.json"))).toHaveLength(1);
    for (const b of [{ content: "" }, "{bad", { content: "a", mentions: "x" }]) {
      expect((await POST(req("/x", "POST", b), ctx({ name: "proj-a" }))).status).toBe(400);
    }
  });

  it("IT-API-068 /api/projects/[name]/members POST/DELETE/PUT keep members.json and channels.json in sync", async () => {
    const h = await route("projects/[name]/members");
    const ch = () => readJson(J("channels", "channels.json")).find((c: { id: string }) => c.id === "proj-a").members;
    expect((await json(await h.POST(req("/x", "POST", { key: "Kai" }), ctx({ name: "proj-a" })))).body.members).toEqual(["Morgan", "Kai"]);
    await h.POST(req("/x", "POST", { key: "Kai" }), ctx({ name: "proj-a" }));
    expect(ch()).toEqual(["Morgan", "Kai"]);
    await h.DELETE(req("/x", "DELETE", { key: "Morgan" }), ctx({ name: "proj-a" }));
    expect(readJson(J("projects", "proj-a", "members.json"))).toEqual(["Kai"]);
    await h.PUT(req("/x", "PUT", { members: ["A", "B"] }), ctx({ name: "proj-a" }));
    expect(ch()).toEqual(["A", "B"]);
    await h.PUT(req("/x", "PUT", {}), ctx({ name: "proj-a" }));
    expect(ch()).toEqual([]);
    expect((await h.POST(req("/x", "POST", {}), ctx({ name: "proj-a" }))).status).toBe(400);
    expect((await h.DELETE(req("/x", "DELETE", { key: 1 }), ctx({ name: "proj-a" }))).status).toBe(400);
    expect((await h.PUT(req("/x", "PUT", { members: "A" }), ctx({ name: "proj-a" }))).status).toBe(400);
  });

  it("IT-API-069 POST /api/inbox writes a prefixed file; titles cannot leave inbox/; content is required", async () => {
    const { POST } = await route("inbox");
    expect((await json(await POST(req("/api/inbox", "POST", { type: "urgent", title: "fire", content: "!" })))).body.filename).toBe("urgent_fire.txt");
    expect(fs.readFileSync(J("inbox", "urgent_fire.txt"), "utf-8")).toBe("!");
    const { body } = await json(await POST(req("/api/inbox", "POST", { type: "policy", title: "../../escape", content: "x" })));
    expect(body.filename).not.toMatch(/[\\/]/);
    expect(fs.existsSync(J("inbox", body.filename))).toBe(true);
    expect(fs.existsSync(path.join(root, "escape.txt"))).toBe(false);
    expect(fs.existsSync(path.join(root, "..", "policy_escape.txt"))).toBe(false);
    const auto = (await json(await POST(req("/api/inbox", "POST", { content: "x" })))).body.filename;
    expect(auto).toMatch(/^task_\d{4}-\d{2}-\d{2}T/);
    for (const b of ["{bad", {}, { content: 1 }, { content: "x", title: 5 }]) {
      expect((await POST(req("/api/inbox", "POST", b))).status, JSON.stringify(b)).toBe(400);
    }
  });

  it("IT-API-070 /api/workspace POST registers an existing folder, DELETE removes it, bad input 400", async () => {
    const h = await route("workspace");
    const { body } = await json(await h.POST(req("/api/workspace", "POST", { projectId: "proj-a", externalPath: tmp })));
    expect(body).toEqual({ ok: true, projectId: "proj-a", externalPath: path.resolve(tmp) });
    expect(readJson(J("workspace.json"))).toEqual({ "proj-a": path.resolve(tmp) });
    expect((await h.POST(req("/api/workspace", "POST", { projectId: "p", externalPath: path.join(tmp, "nope") }))).status).toBe(400);
    expect((await h.POST(req("/api/workspace", "POST", { projectId: "p" }))).status).toBe(400);
    expect((await h.POST(req("/api/workspace", "POST", "{bad"))).status).toBe(400);
    expect((await h.DELETE(req("/api/workspace?projectId=proj-a", "DELETE"))).status).toBe(200);
    expect(readJson(J("workspace.json"))).toEqual({});
    expect((await h.DELETE(req("/api/workspace", "DELETE"))).status).toBe(400);
  });
});

describe("API (local data) — upload, agents, SSE", () => {
  const upload = async (file?: File) => {
    const fd = new FormData();
    if (file) fd.append("file", file);
    return (await route("upload")).POST(new Request("http://localhost/api/upload", { method: "POST", body: fd }));
  };

  it("IT-API-071 POST /api/upload saves an allowed file under public/uploads with a safe name", async () => {
    const { status, body } = await json(await upload(new File(["hello"], "my report (1).txt", { type: "text/plain" })));
    expect(status).toBe(200);
    expect(body).toMatchObject({ ok: true, name: "my report (1).txt", type: "text/plain", size: 5 });
    expect(body.url).toMatch(/^\/uploads\/\d+_my_report__1_\.txt$/);
    expect(fs.readFileSync(path.join(tmp, "ui", "public", body.url), "utf-8")).toBe("hello");
  });

  it("IT-API-072 POST /api/upload rejects no file (400), bad extension or MIME (415) and >20MB (413)", async () => {
    expect((await upload()).status).toBe(400);
    expect((await upload(new File(["x"], "run.exe", { type: "application/octet-stream" }))).status).toBe(415);
    expect((await upload(new File(["x"], "noext", { type: "text/plain" }))).status).toBe(415);
    expect((await upload(new File(["x"], "a.txt", { type: "application/x-msdownload" }))).status).toBe(415);
    expect((await upload(new File([new Uint8Array(20 * 1024 * 1024 + 1)], "big.txt", { type: "text/plain" }))).status).toBe(413);
    const traversal = await json(await upload(new File(["x"], "../../evil.txt", { type: "text/plain" })));
    expect(traversal.body.url).toMatch(/^\/uploads\/\d+_evil\.txt$/);
  });

  it("IT-API-090 POST /api/upload with a non-multipart body returns 400, not 500", async () => {
    const res = await (await route("upload")).POST(new Request("http://localhost/api/upload", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
    expect(res.status).toBe(400);
  });

  it("IT-API-073 POST /api/dispatch runs company.py dispatch (with the resolved Python) and reports success, failure and spawn errors", async () => {
    const { POST } = await route("dispatch");
    let p = POST();
    procs[0].stdout.emit("data", Buffer.from("done"));
    procs[0].emit("close", 0);
    expect(await json(await p)).toEqual({ status: 200, body: { ok: true, output: "done" } });
    expect(spawn).toHaveBeenLastCalledWith(expect.any(String), ["-X", "utf8", "company.py", "dispatch"], expect.objectContaining({ windowsHide: true }));

    p = POST();
    procs[1].stderr.emit("data", Buffer.from("boom"));
    procs[1].emit("close", 1);
    expect(await json(await p)).toEqual({ status: 500, body: { ok: false, output: "", error: "boom" } });

    p = POST();
    procs[2].emit("error", new Error("ENOENT"));
    expect(await json(await p)).toEqual({ status: 500, body: { ok: false, error: "ENOENT" } });
  });

  it("IT-API-074 POST /api/pdca and /api/proactive start detached background runs", async () => {
    expect((await json(await (await route("pdca")).POST())).body).toEqual({ ok: true });
    expect((await json(await (await route("proactive")).POST())).body).toEqual({ ok: true });
    const calls = spawn.mock.calls as unknown as [string, string[], Record<string, unknown>][];
    expect(calls.map(c => c[1])).toEqual([["-X", "utf8", "company.py", "pdca"], ["-X", "utf8", "company.py", "proactive"]]);
    for (const c of calls) expect(c[2]).toMatchObject({ detached: true, stdio: "ignore", windowsHide: true });
    expect(procs.every(p => p.unref.mock.calls.length === 1)).toBe(true);
  });

  it("IT-API-075 GET /api/sse streams a connected event, pushes update on JSON changes and closes on abort", async () => {
    const ac = new AbortController();
    const res = await (await route("sse")).GET(req("/api/sse", "GET", undefined, { signal: ac.signal }));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/event-stream");
    const reader = res.body!.getReader();
    const dec = new TextDecoder();
    const first = dec.decode((await reader.read()).value);
    expect(first).toMatch(/^event: connected\ndata: \{"ts":".+"\}\n\n$/);

    // Change a watched JSON file; the debounced (300 ms) update should arrive. fs.watch timing varies, so allow time.
    setTimeout(() => fs.writeFileSync(J("channels", "general", "messages.json"), "[]"), 100);
    const next = await Promise.race([
      reader.read().then(r => dec.decode(r.value)),
      new Promise<string>(r => setTimeout(() => r("timeout"), 4000)),
    ]);
    expect(next).toMatch(/^event: update\n/);

    ac.abort();
    expect((await reader.read()).done).toBe(true);
  });
});

// ---------------------------------------------------------------- hardening
describe("API (local data) — path traversal and bad JSON", () => {
  const traversalIds = ["../secret", "..\\secret", "../../../../etc", "..", ".hidden", "a/b", "C:\\Windows", "x\u0000y"];
  const dynamic: [RouteName, string, string, unknown?][] = [
    ["channels/[id]", "id", "GET"],
    ["channels/[id]", "id", "PATCH", { name: "x" }],
    ["channels/[id]", "id", "DELETE"],
    ["channels/[id]/messages", "id", "GET"],
    ["channels/[id]/messages", "id", "POST", { content: "x", mentions: ["Morgan"] }],
    ["channels/[id]/messages", "id", "PATCH", { msgId: "s", content: "x" }],
    ["channels/[id]/messages", "id", "DELETE", { msgId: "s" }],
    ["channels/[id]/pins", "id", "GET"],
    ["channels/[id]/pins", "id", "POST", { msgId: "s" }],
    ["channels/[id]/pins", "id", "DELETE", { msgId: "s" }],
    ["channels/[id]/react", "id", "POST", { msgId: "s", emoji: "x" }],
    ["dm/[employee]", "employee", "GET"],
    ["dm/[employee]", "employee", "POST", { content: "x" }],
    ["dm/[employee]", "employee", "PATCH", { msgId: "s", content: "x" }],
    ["dm/[employee]", "employee", "DELETE", { msgId: "s" }],
    ["projects/[name]/chat", "name", "GET"],
    ["projects/[name]/chat", "name", "POST", { content: "x" }],
    ["projects/[name]/members", "name", "GET"],
    ["projects/[name]/members", "name", "POST", { key: "x" }],
    ["projects/[name]/members", "name", "PUT", { members: ["x"] }],
    ["projects/[name]/members", "name", "DELETE", { key: "x" }],
  ];

  it.each(dynamic)("IT-API-080 %s [%s] %s rejects traversal ids with 400 and touches nothing outside", async (mod, param, method, body) => {
    const handler = (await route(mod))[method];
    const snapshot = () => fs.readdirSync(J("secret")).map(f => fs.readFileSync(J("secret", f), "utf-8"));
    const before = snapshot();
    for (const id of traversalIds) {
      const res = await handler(req("/x", method, body), ctx({ [param]: id }));
      expect(res.status, id).toBe(400);
      expect(JSON.stringify(await res.json())).not.toContain("SECRET");
    }
    expect(snapshot()).toEqual(before);
    expect(fs.existsSync(J("secret.json"))).toBe(true);
    expect(spawn).not.toHaveBeenCalled();
  });

  const jsonWrites: [RouteName, string, Record<string, string>?][] = [
    ["channels", "POST"],
    ["channels/[id]", "PATCH", { id: "proj-a" }],
    ["channels/[id]/messages", "POST", { id: "proj-a" }],
    ["channels/[id]/messages", "PATCH", { id: "proj-a" }],
    ["channels/[id]/messages", "DELETE", { id: "proj-a" }],
    ["channels/[id]/pins", "POST", { id: "proj-a" }],
    ["channels/[id]/pins", "DELETE", { id: "proj-a" }],
    ["channels/[id]/react", "POST", { id: "general" }],
    ["dm/[employee]", "POST", { employee: "Morgan" }],
    ["dm/[employee]", "PATCH", { employee: "Morgan" }],
    ["dm/[employee]", "DELETE", { employee: "Morgan" }],
    ["projects", "POST"],
    ["projects/[name]/chat", "POST", { name: "proj-a" }],
    ["projects/[name]/members", "POST", { name: "proj-a" }],
    ["projects/[name]/members", "PUT", { name: "proj-a" }],
    ["projects/[name]/members", "DELETE", { name: "proj-a" }],
    ["inbox", "POST"],
    ["workspace", "POST"],
  ];

  it.each(jsonWrites)("IT-API-081 %s %s answers malformed / non-object JSON with 400, not 500", async (mod, method, params) => {
    const handler = (await route(mod))[method];
    for (const body of ["{not json", "", "[1,2]", "null", "\"text\""]) {
      const res = await handler(req("/x", method, body === "" ? undefined : body), params ? ctx(params) : undefined);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
  });
});
