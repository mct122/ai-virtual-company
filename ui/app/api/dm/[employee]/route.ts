import { demoGuard } from "@/lib/demo";
import { INVALID_ID, INVALID_JSON, badRequest, isSafeSegment, readJsonObject } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { PATHS, PYTHON } from "@/lib/paths";

export type Attachment = { url: string; name: string; type: string; size: number };

export type DmMessage = {
  id: string;
  role: "ceo" | "agent";
  agent?: string;
  emoji?: string;
  department?: string;
  content: string;
  attachments?: Attachment[];
  createdAt: string;
};

const AGENTS_DIR = path.resolve(process.cwd(), "..", "company", "agents");

function dmFile(employee: string) {
  return path.join(PATHS.dm, `${employee}.json`);
}

function triggerDispatch() {
  const proc = spawn(PYTHON, ["-X", "utf8", "company.py", "dispatch"], {
    cwd: AGENTS_DIR, detached: true, stdio: "ignore", windowsHide: true,
  });
  proc.unref();
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ employee: string }> }) {
  const { employee } = await params;
  if (!isSafeSegment(employee)) return badRequest(INVALID_ID);
  try {
    return NextResponse.json(JSON.parse(fs.readFileSync(dmFile(employee), "utf-8")));
  } catch {
    return NextResponse.json([]);
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ employee: string }> }) {
  const demo = demoGuard();
  if (demo) return demo;
  const { employee } = await params;
  if (!isSafeSegment(employee)) return badRequest(INVALID_ID);
  const body = await readJsonObject(req);
  if (!body) return badRequest(INVALID_JSON);
  const { msgId, content } = body as { msgId?: unknown; content?: unknown };
  if (typeof msgId !== "string" || !msgId || typeof content !== "string") return NextResponse.json({ ok: false }, { status: 400 });
  let messages: DmMessage[] = [];
  try { messages = JSON.parse(fs.readFileSync(dmFile(employee), "utf-8")); } catch { return NextResponse.json({ ok: false }, { status: 404 }); }
  const idx = messages.findIndex(m => m.id === msgId);
  if (idx === -1) return NextResponse.json({ ok: false }, { status: 404 });
  messages[idx] = { ...messages[idx], content: content.trim(), editedAt: new Date().toISOString() } as DmMessage & { editedAt: string };
  fs.writeFileSync(dmFile(employee), JSON.stringify(messages, null, 2), "utf-8");
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ employee: string }> }) {
  const demo = demoGuard();
  if (demo) return demo;
  const { employee } = await params;
  if (!isSafeSegment(employee)) return badRequest(INVALID_ID);
  const body = await readJsonObject(req);
  if (!body) return badRequest(INVALID_JSON);
  const { msgId } = body as { msgId?: unknown };
  if (typeof msgId !== "string" || !msgId) return NextResponse.json({ ok: false }, { status: 400 });
  let messages: DmMessage[] = [];
  try { messages = JSON.parse(fs.readFileSync(dmFile(employee), "utf-8")); } catch { return NextResponse.json({ ok: false }, { status: 404 }); }
  fs.writeFileSync(dmFile(employee), JSON.stringify(messages.filter(m => m.id !== msgId), null, 2), "utf-8");
  return NextResponse.json({ ok: true });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ employee: string }> }) {
  const demo = demoGuard();
  if (demo) return demo;
  const { employee } = await params;
  if (!isSafeSegment(employee)) return badRequest(INVALID_ID);
  const body = await readJsonObject(req);
  if (!body) return badRequest(INVALID_JSON);
  const { content, attachments = [] } = body as { content?: string; attachments?: Attachment[] };
  if ((content !== undefined && typeof content !== "string") || !Array.isArray(attachments)) {
    return badRequest("content must be a string and attachments an array");
  }
  if (!content?.trim() && attachments.length === 0) return NextResponse.json({ ok: false }, { status: 400 });

  let messages: DmMessage[] = [];
  fs.mkdirSync(PATHS.dm, { recursive: true });
  try { messages = JSON.parse(fs.readFileSync(dmFile(employee), "utf-8")); } catch { /* new */ }

  const msg: DmMessage = {
    id: Date.now().toString(),
    role: "ceo",
    content: content?.trim() ?? "",
    attachments,
    createdAt: new Date().toISOString(),
  };
  messages.push(msg);
  fs.writeFileSync(dmFile(employee), JSON.stringify(messages, null, 2), "utf-8");

  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const filename = `task_dm_${employee}_${ts}.txt`;
  let inboxContent = `【DM宛先: ${employee}】\n`;
  if (attachments.length > 0) inboxContent += `【添付JSON: ${JSON.stringify(attachments)}】\n`;
  inboxContent += `\n${content?.trim() ?? ""}`;
  fs.mkdirSync(PATHS.inbox, { recursive: true });
  fs.writeFileSync(path.join(PATHS.inbox, filename), inboxContent, "utf-8");

  triggerDispatch();

  return NextResponse.json({ ok: true, msg });
}
