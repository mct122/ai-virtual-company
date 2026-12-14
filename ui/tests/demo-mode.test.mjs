// Smoke tests for demo mode (DEMO_MODE=true): start the built app and call the real API routes.
// Run after `DEMO_MODE=true npm run build`:  npm run test:demo
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";

const PORT = process.env.DEMO_TEST_PORT || "3199";
const BASE = `http://127.0.0.1:${PORT}`;
let server;

before(async () => {
  server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", PORT], {
    env: { ...process.env, DEMO_MODE: "true", ANTHROPIC_API_KEY: "" },
    stdio: "ignore",
  });
  for (let i = 0; i < 60; i++) {
    try { if ((await fetch(`${BASE}/api/roster`)).ok) return; } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error("next start did not come up");
});

after(() => server?.kill());

const get = async (p) => {
  const r = await fetch(BASE + p);
  return { status: r.status, body: r.status === 204 ? null : await r.json() };
};

test("roster lists the 21 fictional staff", async () => {
  const { status, body } = await get("/api/roster");
  assert.equal(status, 200);
  assert.equal(body.length, 21);
  assert.ok(body.some(a => a.key === "Morgan" && a.department === "PM"));
});

test("channels come from demo data, including the sample project", async () => {
  const { body } = await get("/api/channels");
  const ids = body.map(c => c.id);
  for (const id of ["general", "escalations", "maple-bakery"]) assert.ok(ids.includes(id), id);
});

test("project channel has the seeded conversation", async () => {
  const { status, body } = await get("/api/channels/maple-bakery/messages");
  assert.equal(status, 200);
  const list = Array.isArray(body) ? body : body.messages;
  assert.ok(list.length >= 4);
  assert.ok(list.some(m => m.author === "Morgan"));
});

test("projects and state are served", async () => {
  const projects = await get("/api/projects");
  assert.ok(projects.body.some(p => p.name === "maple-bakery"));
  const state = await get("/api/state");
  assert.equal(state.status, 200);
});

test("sample board meeting has COO, CTO, CMO, CFO and a final plan", async () => {
  const { status, body } = await get("/api/board-meeting");
  assert.equal(status, 200);
  const roles = new Set(body.steps.map(s => s.role));
  for (const r of ["COO", "CTO", "CMO", "CFO"]) assert.ok(roles.has(r), r);
  assert.ok(body.steps.some(s => s.phase === "最終方針"));
});

test("the recorded Finance staff run is served in the demo build (local model, verbatim reply)", async () => {
  const { status, body } = await get("/api/board-meeting?staff=finance-expense-check");
  assert.equal(status, 200);
  assert.equal(body.model, "qwen2.5:7b-instruct");
  assert.match(body.replies[0], /^\{"assignments": \[/);
  assert.match(body.report, /figures computed by code/);
});

test("escalations are readable", async () => {
  const { status, body } = await get("/api/escalations");
  assert.equal(status, 200);
  assert.equal(body.length, 1);
});

test("write and agent actions are blocked with a demo notice", async () => {
  const calls = [
    ["POST", "/api/channels/maple-bakery/messages", { content: "hi", mentions: [] }],
    ["POST", "/api/dispatch"],
    ["POST", "/api/proactive"],
    ["POST", "/api/channels", { name: "x", description: "", members: [] }],
    ["DELETE", "/api/channels/maple-bakery"],
    ["POST", "/api/dm/Morgan", { content: "hi" }],
  ];
  for (const [method, path, body] of calls) {
    const r = await fetch(BASE + path, {
      method, headers: { "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(r.status, 403, `${method} ${path}`);
    assert.equal((await r.json()).demo, true);
  }
});

test("live updates stream is disabled", async () => {
  const { status } = await get("/api/sse");
  assert.equal(status, 204);
});
