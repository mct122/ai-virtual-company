// Integration: API route handlers in demo mode (DEMO_MODE=true) against the bundled ui/demo-data.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { ctx, req, route, setMode, type RouteName } from "./helpers";

const spawn = vi.fn();
vi.mock("child_process", () => ({ spawn, execSync: vi.fn(), default: { spawn, execSync: vi.fn() } }));

const saved = { ...process.env };
const DEMO_DIR = path.resolve(process.cwd(), "demo-data");
let notice = "";
let snapshot: Map<string, number>;

function listFiles(dir: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (e.isFile()) {
      const p = path.join(e.parentPath, e.name);
      out.set(p, fs.statSync(p).mtimeMs);
    }
  }
  return out;
}

beforeAll(async () => {
  snapshot = listFiles(DEMO_DIR);
  setMode("demo");
  notice = (await import("@/lib/demo")).DEMO_NOTICE;
});
afterAll(() => { process.env = { ...saved }; });

describe("API in demo mode — reads", () => {
  it("IT-API-001 GET /api/roster lists the 21 fictional staff with English names", async () => {
    const res = await (await route("roster")).GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toHaveLength(21);
    const morgan = body.find((a: { key: string }) => a.key === "Morgan");
    expect(morgan).toMatchObject({ department: "PM", emoji: "📋" });
    expect(morgan.full_name_en).toMatch(/^Morgan \(.+\)$/);
    expect(morgan.full_name_en).not.toMatch(/[（）]/);
  });

  it("IT-API-002 GET /api/channels returns the demo channels with description_en and writes nothing", async () => {
    const res = await (await route("channels")).GET();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.map((c: { id: string }) => c.id)).toEqual(["general", "escalations", "maple-bakery"]);
    for (const c of body) expect(typeof c.description_en).toBe("string");
  });

  it("IT-API-003 GET /api/channels/[id] returns a project channel with its members", async () => {
    const { GET } = await route("channels/[id]");
    const res = await GET(req("/api/channels/maple-bakery"), ctx({ id: "maple-bakery" }));
    const body = await res.json();
    expect(body).toMatchObject({ id: "maple-bakery", type: "project" });
    expect(body.projectMembers).toContain("Morgan");
    expect((await GET(req("/api/channels/nope"), ctx({ id: "nope" }))).status).toBe(404);
  });

  it("IT-API-004 GET /api/channels/[id]/messages returns the seeded conversation with content_en", async () => {
    const { GET } = await route("channels/[id]/messages");
    const body = await (await GET(req("/api/channels/maple-bakery/messages"), ctx({ id: "maple-bakery" }))).json();
    expect(body.length).toBeGreaterThanOrEqual(4);
    expect(body.some((m: { author: string }) => m.author === "Morgan")).toBe(true);
    expect(body.every((m: { content_en?: string }) => typeof m.content_en === "string")).toBe(true);
  });

  it("IT-API-005 GET /api/channels/[id]/pins returns an array", async () => {
    const { GET } = await route("channels/[id]/pins");
    expect(Array.isArray(await (await GET(req("/x"), ctx({ id: "general" }))).json())).toBe(true);
  });

  it("IT-API-006 GET /api/activity returns agent messages newest first with content_en, honouring limit", async () => {
    const { GET } = await route("activity");
    const body = await (await GET(req("/api/activity?limit=3"))).json();
    expect(body).toHaveLength(3);
    expect(body[0].createdAt >= body[1].createdAt).toBe(true);
    for (const a of body) {
      expect(a.channelId).toBeTruthy();
      expect(typeof a.content_en).toBe("string");
      expect(a.content.length).toBeLessThanOrEqual(120);
    }
  });

  it("IT-API-007 GET /api/projects returns maple-bakery with brief_en, text_en tasks and docs content_en", async () => {
    const body = await (await (await route("projects")).GET()).json();
    const p = body.find((x: { name: string }) => x.name === "maple-bakery");
    expect(p.brief).toBeTruthy();
    expect(p.brief_en).toBeTruthy();
    expect(p.totalTasks).toBe(p.tasks.length);
    expect(p.tasks.every((t: { text_en?: string }) => typeof t.text_en === "string")).toBe(true);
    const brief = p.docs.find((d: { name: string }) => d.name === "brief.md");
    expect(typeof brief.content_en).toBe("string");
    expect(p.docs.some((d: { name: string }) => d.name.includes(".en."))).toBe(false);
  });

  it("IT-API-008 GET /api/projects/[name]/members and /chat", async () => {
    const members = await (await (await route("projects/[name]/members")).GET(req("/x"), ctx({ name: "maple-bakery" }))).json();
    expect(members).toContain("Morgan");
    const chat = await (await (await route("projects/[name]/chat")).GET(req("/x"), ctx({ name: "maple-bakery" }))).json();
    expect(Array.isArray(chat)).toBe(true);
  });

  it("IT-API-009 GET /api/state returns projects with name_en", async () => {
    const body = await (await (await route("state")).GET()).json();
    expect(body.projects[0].name_en).toBe("Maple Bakery Reservation Site");
  });

  it("IT-API-010 GET /api/escalations returns the sample escalation with content_en and no .en. duplicates", async () => {
    const body = await (await (await route("escalations")).GET()).json();
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({ level: "normal", name: "2026-12-02_slot-size.txt" });
    expect(typeof body[0].content_en).toBe("string");
  });

  it("IT-API-011 GET /api/inbox, /api/dm, /api/dm/[employee], /api/workspace return empty collections", async () => {
    expect(await (await (await route("inbox")).GET()).json()).toEqual([]);
    expect(await (await (await route("dm")).GET()).json()).toEqual({});
    expect(await (await (await route("dm/[employee]")).GET(req("/x"), ctx({ employee: "Morgan" }))).json()).toEqual([]);
    expect(await (await (await route("workspace")).GET()).json()).toEqual({});
  });

  it("IT-API-012 GET /api/board-meeting returns the sample transcript with instruction_en", async () => {
    const body = await (await (await route("board-meeting")).GET()).json();
    expect(body.instruction_en).toBeTruthy();
    const roles = new Set(body.steps.map((s: { role: string }) => s.role));
    for (const r of ["COO", "CTO", "CMO", "CFO"]) expect(roles.has(r)).toBe(true);
  });

  it("IT-API-110 GET /api/board-meeting lists the Ask-the-board scenarios and flags demo mode", async () => {
    const body = await (await (await route("board-meeting")).GET(req("/api/board-meeting"))).json();
    expect(body.demo).toBe(true);
    expect(body.scenarios.map((s: { id: string }) => s.id)).toEqual(["hire-designer", "cut-costs", "vancouver", "recorded-saas-costs", "recorded-saas-costs-cap700"]);
    for (const s of body.scenarios) {
      expect(Object.keys(s).sort()).toEqual(s.id.startsWith("recorded-") ? ["id", "label", "label_en", "recorded"] : ["id", "label", "label_en"]);
      expect(s.label_en).toBeTruthy();
    }
    expect(body.scenarios[3].recorded).toBe(true);
    expect(body.scenarios[4].recorded).toBe(true);
  });

  it("IT-API-115 GET /api/board-meeting?scenario=recorded-saas-costs returns the real run: its own note, run facts, six verbatim steps", async () => {
    const res = await (await route("board-meeting")).GET(req("/api/board-meeting?scenario=recorded-saas-costs"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body._note_en).toBe("Recorded from a real run on qwen2.5:7b-instruct (local, 2026-12-14) — unedited.");
    expect(body._note_en).not.toMatch(/fictional/i);
    expect(body.recorded).toMatchObject({ model: "qwen2.5:7b-instruct", provider: "Ollama", date: "2026-12-14", calls: 6,
      latency_s: 1291.82, max_tokens: 1500, source: "eval/local/2026-12-14T131922Z/p1-r0-board.json" });
    expect(body.steps.map((s: { role: string }) => s.role)).toEqual(["COO", "CTO", "CMO", "CFO", "COO", "PM"]);
    for (const s of body.steps) expect(s.content).toBe(s.content_en);
  });

  it("IT-API-117 GET /api/board-meeting?scenario=recorded-saas-costs-cap700 returns the first run (700-token cap) with its cut-off note", async () => {
    const res = await (await route("board-meeting")).GET(req("/api/board-meeting?scenario=recorded-saas-costs-cap700"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.recorded).toMatchObject({ latency_s: 1037.88, max_tokens: 700, cap_note_en: "First run, 700-token cap — some answers cut off.",
      source: "eval/local/2026-12-14T104955Z/p1-r0-board.json" });
    expect(body.steps).toHaveLength(6);
    for (const s of body.steps) expect(s.content).toBe(s.content_en);
  });

  it.each(["hire-designer", "cut-costs", "vancouver"])("IT-API-111 GET /api/board-meeting?scenario=%s returns that transcript (200, JA + EN)", async id => {
    const res = await (await route("board-meeting")).GET(req(`/api/board-meeting?scenario=${id}`));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.id).toBe(id);
    expect(body.instruction).toBeTruthy();
    expect(body.instruction_en).toBeTruthy();
    expect(body._note_en).toMatch(/fictional/i);
    expect(body.steps.map((s: { role: string }) => s.role)).toEqual(["COO", "CTO", "CMO", "CFO", "COO"]);
    for (const s of body.steps) expect(s.content_en).toBeTruthy();
  });

  it("IT-API-118 GET /api/board-meeting?staff=finance-expense-check returns the real Finance run: local model, timing, verbatim reply, code-computed figures", async () => {
    const res = await (await route("board-meeting")).GET(req("/api/board-meeting?staff=finance-expense-check"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ id: "finance-expense-check", title_en: "Finance expense check (staff task)", agent: "Reese",
      model: "qwen2.5:7b-instruct", provider: "Ollama", date: "2026-12-14", latency_s: 98.8, calls: 1,
      prompt_tokens: 2791, completion_tokens: 155, uncategorized: 0, input_total: 129300,
      source: "eval/local-staff/2026-12-14T144313Z/run.json" });
    const run = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), "..", body.source), "utf-8"));
    expect(body.replies).toEqual(run.attempts.map((a: { reply: string }) => a.reply));
    expect(body.report).toBe(run.report);
    expect(body.categories.map((c: { category: string; status: string }) => `${c.category}:${c.status}`))
      .toEqual(["Software:over", "Travel:under", "Office supplies:over", "Marketing:over"]);
    expect(body._note_en).toMatch(/real local-model runs/);
    expect((await (await route("board-meeting")).GET(req("/api/board-meeting?staff=no-such-run"))).status).toBe(404);
  });

  it("IT-API-120 the Finance staff run carries the code's 'needs review' flags: ±5% rule matches the figures, no uncategorized item, no confidence asked in that recording", async () => {
    const body = await (await (await route("board-meeting")).GET(req("/api/board-meeting?staff=finance-expense-check"))).json();
    expect(body.review).toMatchObject({ near_budget_pct: 5, confidence_requested: false, uncategorized: [], low_confidence: [] });
    const near = body.categories.filter((c: { budget: number; difference: number }) => c.budget > 0 && Math.abs(c.difference) * 100 <= 5 * c.budget)
      .map((c: { category: string }) => c.category);
    expect(body.review.near_budget.map((c: { category: string }) => c.category)).toEqual(near);
    expect(near).toEqual([]);
  });

  it("IT-API-112 an unknown scenario is 404; malformed / traversal-like ids are 400 and leak nothing", async () => {
    const { GET } = await route("board-meeting");
    const unknown = await GET(req("/api/board-meeting?scenario=no-such-scenario"));
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toEqual({ error: "scenario not found" });
    for (const bad of ["", "..%2Fsample_board_meeting", "../board/scenarios", "..", "%2E%2E", "a/b", "a\\b", "Hire-Designer",
      "x".repeat(41), "-x", "scenarios.json", "%00", "hire designer"]) {
      const res = await GET(req(`/api/board-meeting?scenario=${bad}`));
      expect(res.status, bad).toBe(400);
      const text = await res.text();
      expect(text).not.toMatch(/instruction|[A-Za-z]:\\|demo-data/);
    }
  });

  it("IT-API-013 GET /api/sse returns 204 (nothing to stream)", async () => {
    const res = await (await route("sse")).GET(req("/api/sse"));
    expect(res.status).toBe(204);
    expect(res.body).toBeNull();
  });
});

describe("API in demo mode — writes are blocked", () => {
  const J = { content: "hi", msgId: "1", name: "x", key: "Morgan", members: ["a"], projectId: "p", externalPath: ".", emoji: "👍" };
  const cases: [RouteName, string, string, Record<string, string>?, unknown?][] = [
    ["channels", "POST", "/api/channels", undefined, J],
    ["channels/[id]", "PATCH", "/api/channels/general", { id: "general" }, J],
    ["channels/[id]", "DELETE", "/api/channels/maple-bakery", { id: "maple-bakery" }],
    ["channels/[id]/messages", "POST", "/x", { id: "maple-bakery" }, J],
    ["channels/[id]/messages", "PATCH", "/x", { id: "maple-bakery" }, J],
    ["channels/[id]/messages", "DELETE", "/x", { id: "maple-bakery" }, J],
    ["channels/[id]/pins", "POST", "/x", { id: "general" }, J],
    ["channels/[id]/pins", "DELETE", "/x", { id: "general" }, J],
    ["channels/[id]/react", "POST", "/x", { id: "general" }, J],
    ["dm/[employee]", "POST", "/x", { employee: "Morgan" }, J],
    ["dm/[employee]", "PATCH", "/x", { employee: "Morgan" }, J],
    ["dm/[employee]", "DELETE", "/x", { employee: "Morgan" }, J],
    ["projects", "POST", "/api/projects", undefined, J],
    ["projects/[name]/chat", "POST", "/x", { name: "maple-bakery" }, J],
    ["projects/[name]/members", "POST", "/x", { name: "maple-bakery" }, J],
    ["projects/[name]/members", "PUT", "/x", { name: "maple-bakery" }, J],
    ["projects/[name]/members", "DELETE", "/x", { name: "maple-bakery" }, J],
    ["inbox", "POST", "/api/inbox", undefined, J],
    ["workspace", "POST", "/api/workspace", undefined, J],
    ["workspace", "DELETE", "/api/workspace?projectId=p", undefined],
    ["upload", "POST", "/api/upload", undefined, J],
    ["dispatch", "POST", "/api/dispatch", undefined],
    ["pdca", "POST", "/api/pdca", undefined],
    ["proactive", "POST", "/api/proactive", undefined],
  ];

  it.each(cases)("IT-API-014 %s %s → 403 with the demo notice", async (mod, method, url, params, body) => {
    const handler = (await route(mod))[method];
    const res = await handler(req(url, method, body), params ? ctx(params) : undefined);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ ok: false, demo: true, error: notice });
  });

  it("IT-API-015 no Python process is spawned and demo-data is left untouched", () => {
    expect(spawn).not.toHaveBeenCalled();
    const after = listFiles(DEMO_DIR);
    expect([...after.keys()].sort()).toEqual([...snapshot.keys()].sort());
    for (const [p, m] of snapshot) expect(after.get(p), p).toBe(m);
  });
});
