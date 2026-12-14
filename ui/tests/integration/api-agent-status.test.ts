// Integration: GET /api/agent-status (sidebar status lights) in demo mode (bundled ui/demo-data,
// or a temp copy for the malformed-file case) and in local mode (derived from the backend's files).
import { describe, it, expect, afterAll, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makeFixture, setMode } from "./helpers";

vi.mock("child_process", () => ({ spawn: vi.fn(), execSync: vi.fn(), default: { spawn: vi.fn(), execSync: vi.fn() } }));

const saved = { ...process.env };
const temps: string[] = [];
afterEach(() => { vi.restoreAllMocks(); });
afterAll(() => {
  process.env = { ...saved };
  for (const t of temps) fs.rmSync(t, { recursive: true, force: true });
});

async function getStatuses(): Promise<{ status: number; body: Record<string, string> }> {
  const { GET } = await import("@/app/api/agent-status/route");
  const res = await GET();
  return { status: res.status, body: await res.json() };
}

const write = (file: string, content: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content), "utf-8");
};

describe("GET /api/agent-status — demo mode", () => {
  it("IT-API-100 returns a status for all 21 roster agents: Alex and Kai working, Morgan needs you, the rest idle", async () => {
    setMode("demo");
    const { status, body } = await getStatuses();
    expect(status).toBe(200);
    expect(Object.keys(body)).toHaveLength(21);
    expect(body).toMatchObject({ Alex: "working", Kai: "working", Morgan: "needs_you" });
    const others = Object.entries(body).filter(([k]) => !["Alex", "Kai", "Morgan"].includes(k));
    expect(others.length).toBe(18);
    for (const [, s] of others) expect(s).toBe("idle");
  });

  it("IT-API-101 unknown values become idle; a missing or malformed agent_status.json means everyone is idle", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vc-status-"));
    temps.push(tmp);
    const demo = path.join(tmp, "demo-data");
    fs.cpSync(path.resolve(process.cwd(), "demo-data", "company", "agents", "roster.py"), path.join(demo, "company", "agents", "roster.py"));
    const file = path.join(demo, "company", "agents", "state", "agent_status.json");
    vi.spyOn(process, "cwd").mockReturnValue(tmp);

    write(file, { statuses: { Alex: "on-fire", Kai: "working", Ghost: "working" } });
    setMode("demo");
    let { body } = await getStatuses();
    expect(body.Alex).toBe("idle");
    expect(body.Kai).toBe("working");
    expect(body.Ghost).toBeUndefined(); // not on the roster

    for (const bad of ["{not json", JSON.stringify({ statuses: ["working"] }), JSON.stringify({})]) {
      write(file, bad);
      setMode("demo");
      ({ body } = await getStatuses());
      expect(new Set(Object.values(body))).toEqual(new Set(["idle"]));
    }
    fs.rmSync(file);
    setMode("demo");
    ({ body } = await getStatuses());
    expect(Object.keys(body)).toHaveLength(21);
    expect(new Set(Object.values(body))).toEqual(new Set(["idle"]));
  });
});

describe("GET /api/agent-status — local mode", () => {
  it("IT-API-102 derives working from in_progress tasks and needs_you from escalations (which wins); others idle", async () => {
    const { tmp, root } = makeFixture();
    temps.push(tmp);
    const J = (...p: string[]) => path.join(root, ...p);
    write(J("company", "agents", "state", "company_state.json"), {
      projects: [
        { id: "P1", tasks: [{ owner: "Kai", status: "in_progress" }, { owner: "Plain", status: "pending" }] },
        { id: "P2", tasks: [{ owner: "Morgan", status: "in_progress" }, null, { owner: 7, status: "in_progress" }] },
        { id: "P3" },
      ],
    });
    // The fixture's escalations have no filer line; add one in Japanese and an English-only one.
    write(J("escalations", "normal", "2026-12-03_q.txt"), "【確認依頼】枠\n起票: Morgan（PM）\n\n本文");
    write(J("escalations", "normal", "2026-12-03_q.en.txt"), "[Request]\nFiled by: Plain (Dev)\n"); // .en sibling: ignored
    write(J("escalations", "urgent", "2026-12-04_n.txt"), "[Urgent]\nFiled by: Nova (Ops)\n");
    setMode("local", root);
    const { status, body } = await getStatuses();
    expect(status).toBe(200);
    expect(body).toEqual({ Morgan: "needs_you", Kai: "working", Nova: "needs_you", Plain: "idle" });
  });

  it("IT-API-103 without state or escalation folders everyone is idle; without a roster the map is empty", async () => {
    const { tmp, root } = makeFixture();
    temps.push(tmp);
    fs.rmSync(path.join(root, "company", "agents", "state"), { recursive: true, force: true });
    fs.rmSync(path.join(root, "escalations"), { recursive: true, force: true });
    setMode("local", root);
    expect((await getStatuses()).body).toEqual({ Morgan: "idle", Kai: "idle", Nova: "idle", Plain: "idle" });
    fs.rmSync(path.join(root, "company", "agents", "roster.py"));
    setMode("local", root);
    expect((await getStatuses()).body).toEqual({});
  });
});
