import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { vi } from "vitest";
import { NextRequest } from "next/server";

export const BASE = "http://localhost:3000";

/** A NextRequest with an optional JSON (object) or raw string body. */
export function req(urlPath: string, method = "GET", body?: unknown, init: { signal?: AbortSignal } = {}): NextRequest {
  const hasBody = body !== undefined;
  return new NextRequest(BASE + urlPath, {
    method,
    headers: hasBody ? { "content-type": "application/json" } : undefined,
    body: hasBody ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
    signal: init.signal,
  });
}

/** Route context for dynamic segments, as Next 16 passes it (params is a Promise). */
export function ctx<T extends Record<string, string>>(params: T): { params: Promise<T> } {
  return { params: Promise.resolve(params) };
}

/** Load route modules fresh for a mode (paths.ts reads the env at import time). */
export function setMode(mode: "demo" | "local", root?: string) {
  vi.resetModules();
  if (mode === "demo") {
    process.env.DEMO_MODE = "true";
    delete process.env.COMPANY_ROOT;
  } else {
    delete process.env.DEMO_MODE;
    process.env.COMPANY_ROOT = root;
    process.env.PYTHON_PATH = "python-test-double";
  }
}

const write = (file: string, content: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content, null, 2), "utf-8");
};

export const ROSTER_PY = `AGENTS = {
    "Morgan": {
        "full_name": "Morgan（プロジェクトマネージャー）",
        "department": "PM",
    },
    "Kai": {
        "full_name": "Kai（インフラリード）",
        "department": "インフラ",
    },
    "Nova": {
        "full_name": "Nova（謎の役職）",
        "department": "総務",
    },
    "Plain": {
        "full_name": "Plain",
        "department": "開発",
    },
}
`;

/** Build a minimal company tree (as the Python backend writes it) under root/company. */
export function makeFixture(): { tmp: string; root: string } {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vc-api-"));
  const root = path.join(tmp, "company-root");
  resetFixture(root);
  fs.mkdirSync(path.join(tmp, "ui"), { recursive: true });
  return { tmp, root };
}

export function resetFixture(root: string) {
  fs.rmSync(root, { recursive: true, force: true });
  const j = (...p: string[]) => path.join(root, ...p);
  write(j("channels", "channels.json"), [
    { id: "general", name: "general", type: "general", description: "全社", members: ["all"], createdAt: "2026-11-01T00:00:00.000Z" },
    { id: "escalations", name: "escalations", type: "escalation", description: "緊急", members: ["all"], createdAt: "2026-11-01T00:00:00.000Z" },
    { id: "proj-a", name: "proj-a", type: "project", description: "A", members: ["Morgan"], createdAt: "2026-11-02T00:00:00.000Z" },
    { id: "proj-b", name: "proj-b", type: "project", description: "B", members: [], createdAt: "2026-11-02T00:00:00.000Z" },
  ]);
  write(j("channels", "_deleted.json"), []);
  write(j("channels", "general", "messages.json"), [
    { id: "m1", role: "ceo", author: "CEO", emoji: "👔", content: "おはよう", mentions: ["all"], createdAt: "2026-12-01T09:00:00.000Z" },
    { id: "m2", role: "agent", author: "Morgan", emoji: "📋", department: "PM", content: "了解です", content_en: "Got it", mentions: [], createdAt: "2026-12-01T09:05:00.000Z" },
  ]);
  write(j("channels", "proj-a", "messages.json"), [
    { id: "p1", role: "agent", author: "Kai", emoji: "🖥️", content: "x".repeat(200), mentions: [], createdAt: "2026-12-02T10:00:00.000Z" },
  ]);
  write(j("channels", "proj-a", "pins.json"), ["p1"]);
  write(j("channels", "broken", "messages.json"), "{not json");
  write(j("projects", "proj-a", "brief.md"), "# 予約サイト\n\n本文");
  write(j("projects", "proj-a", "brief.en.md"), "# Reservation site\n\nBody");
  write(j("projects", "proj-a", "tasks.md"), "# タスク\n- [x] 設計 @Morgan\n- [ ] 実装 @Kai\n");
  write(j("projects", "proj-a", "tasks.en.md"), "# Tasks\n- [x] Design @Morgan\n- [ ] Build @Kai\n");
  write(j("projects", "proj-a", "scope.md"), "スコープ");
  write(j("projects", "proj-a", "members.json"), ["Morgan"]);
  write(j("projects", "proj-a", "chat.json"), [{ id: "c1", role: "ceo", content: "進捗は？", createdAt: "2026-12-01T00:00:00.000Z" }]);
  write(j("projects", "proj-a", "deliverables", "report.md"), "報告");
  write(j("projects", "proj-a", "deliverables", "report.en.md"), "Report");
  write(j("projects", "proj-a", "deliverables", "image.png"), "png");
  write(j("projects", "proj-b", "tasks.md"), "- [ ] 作業 @Kai\n");
  write(j("projects", "_archived", "brief.md"), "# old");
  write(j("company", "agents", "roster.py"), ROSTER_PY);
  write(j("company", "agents", "state", "company_state.json"), { projects: [{ id: "P1", name: "A" }], escalations: [] });
  write(j("company", "agents", "dm", "Morgan.json"), [
    { id: "d1", role: "ceo", content: "やあ", createdAt: "2026-12-01T00:00:00.000Z" },
    { id: "d2", role: "agent", agent: "Morgan", content: "はい", createdAt: "2026-12-03T00:00:00.000Z" },
  ]);
  write(j("company", "agents", "dm", "Empty.json"), []);
  write(j("company", "agents", "dm", "Broken.json"), "{");
  write(j("escalations", "urgent", "2026-12-01_down.txt"), "サーバー停止");
  write(j("escalations", "normal", "2026-12-02_size.txt"), "枠のサイズ");
  write(j("escalations", "normal", "2026-12-02_size.en.txt"), "Slot size");
  write(j("inbox", "task_hello.txt"), "こんにちは");
  write(j("inbox", "urgent_fire.txt"), "火事");
  write(j("inbox", "policy_rule.txt"), "規則");
  write(j("inbox", "policy_rule.en.txt"), "Rule");
  write(j("workspace.json"), {});
  write(j("board", "sample_board_meeting.json"), { instruction: "方針", instruction_en: "Plan", steps: [] });
  // A file outside the data folders that traversal attempts would try to reach.
  write(j("secret", "messages.json"), [{ id: "s", content: "SECRET" }]);
  write(j("secret", "pins.json"), ["SECRET"]);
  write(j("secret", "members.json"), ["SECRET"]);
  write(j("secret", "chat.json"), [{ content: "SECRET" }]);
  write(j("secret.json"), [{ content: "SECRET" }]);
}

export const readJson = (file: string) => JSON.parse(fs.readFileSync(file, "utf-8"));

// Static import map (Vite cannot resolve variable imports more than one folder deep).
// Each call imports the module fresh after setMode() reset the module registry.
const ROUTES = {
  "activity": () => import("@/app/api/activity/route"),
  "board-meeting": () => import("@/app/api/board-meeting/route"),
  "channels": () => import("@/app/api/channels/route"),
  "channels/[id]": () => import("@/app/api/channels/[id]/route"),
  "channels/[id]/messages": () => import("@/app/api/channels/[id]/messages/route"),
  "channels/[id]/pins": () => import("@/app/api/channels/[id]/pins/route"),
  "channels/[id]/react": () => import("@/app/api/channels/[id]/react/route"),
  "dispatch": () => import("@/app/api/dispatch/route"),
  "dm": () => import("@/app/api/dm/route"),
  "dm/[employee]": () => import("@/app/api/dm/[employee]/route"),
  "escalations": () => import("@/app/api/escalations/route"),
  "inbox": () => import("@/app/api/inbox/route"),
  "pdca": () => import("@/app/api/pdca/route"),
  "proactive": () => import("@/app/api/proactive/route"),
  "projects": () => import("@/app/api/projects/route"),
  "projects/[name]/chat": () => import("@/app/api/projects/[name]/chat/route"),
  "projects/[name]/members": () => import("@/app/api/projects/[name]/members/route"),
  "roster": () => import("@/app/api/roster/route"),
  "sse": () => import("@/app/api/sse/route"),
  "state": () => import("@/app/api/state/route"),
  "upload": () => import("@/app/api/upload/route"),
  "workspace": () => import("@/app/api/workspace/route"),
};
export type RouteName = keyof typeof ROUTES;
// Handlers are called with loosely typed arguments in tests.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyHandler = (...args: any[]) => Promise<Response>;
export async function route(name: RouteName): Promise<Record<string, AnyHandler>> {
  return (await ROUTES[name]()) as unknown as Record<string, AnyHandler>;
}
export const ALL_ROUTES = Object.keys(ROUTES) as RouteName[];
