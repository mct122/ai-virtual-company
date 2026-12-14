import { demoGuard } from "@/lib/demo";
import { INVALID_ID, INVALID_JSON, badRequest, isSafeSegment, isStringArray, readJsonObject } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { PATHS, PYTHON } from "@/lib/paths";

export type Attachment = { url: string; name: string; type: string; size: number };

export type Message = {
  id: string;
  role: "ceo" | "agent";
  author: string;
  emoji: string;
  department?: string;
  content: string;
  mentions: string[];
  attachments?: Attachment[];
  reactions?: { emoji: string; users: string[] }[];
  createdAt: string;
};

const AGENTS_DIR = path.resolve(process.cwd(), "..", "company", "agents");

function messagesFile(id: string) {
  return path.join(PATHS.channels, id, "messages.json");
}

function readMessages(id: string): Message[] {
  try { return JSON.parse(fs.readFileSync(messagesFile(id), "utf-8")); }
  catch { return []; }
}

function atomicWrite(filePath: string, content: string) {
  const tmp = filePath + ".tmp";
  fs.writeFileSync(tmp, content, "utf-8");
  fs.renameSync(tmp, filePath);
}

function writeMessages(id: string, msgs: Message[]) {
  fs.mkdirSync(path.join(PATHS.channels, id), { recursive: true });
  atomicWrite(messagesFile(id), JSON.stringify(msgs, null, 2));
}

function updateLastMessageAt(channelId: string, timestamp: string) {
  const channelsFile = path.join(PATHS.channels, "channels.json");
  try {
    const channels = JSON.parse(fs.readFileSync(channelsFile, "utf-8"));
    const ch = channels.find((c: { id: string }) => c.id === channelId);
    if (ch) { ch.lastMessageAt = timestamp; fs.writeFileSync(channelsFile, JSON.stringify(channels, null, 2), "utf-8"); }
  } catch { /* ok */ }
}

function triggerDispatch() {
  const proc = spawn(PYTHON, ["-X", "utf8", "company.py", "dispatch"], {
    cwd: AGENTS_DIR, detached: true, stdio: "ignore", windowsHide: true,
  });
  proc.unref();
}

function getChannelMembers(channelId: string): string[] {
  try {
    const channels = JSON.parse(fs.readFileSync(path.join(PATHS.channels, "channels.json"), "utf-8"));
    const ch = channels.find((c: { id: string }) => c.id === channelId);
    return ch?.members ?? [];
  } catch { return []; }
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isSafeSegment(id)) return badRequest(INVALID_ID);
  return NextResponse.json(readMessages(id));
}

// PATCH: edit a message
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const demo = demoGuard();
  if (demo) return demo;
  const { id } = await params;
  if (!isSafeSegment(id)) return badRequest(INVALID_ID);
  const body = await readJsonObject(req);
  if (!body) return badRequest(INVALID_JSON);
  const { msgId, content } = body as { msgId?: unknown; content?: unknown };
  if (typeof msgId !== "string" || !msgId || typeof content !== "string") return NextResponse.json({ ok: false }, { status: 400 });
  const msgs = readMessages(id);
  const idx = msgs.findIndex(m => m.id === msgId);
  if (idx === -1) return NextResponse.json({ ok: false }, { status: 404 });
  msgs[idx] = { ...msgs[idx], content: content.trim(), editedAt: new Date().toISOString() } as Message & { editedAt: string };
  writeMessages(id, msgs);
  return NextResponse.json({ ok: true });
}

// DELETE: delete a message
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const demo = demoGuard();
  if (demo) return demo;
  const { id } = await params;
  if (!isSafeSegment(id)) return badRequest(INVALID_ID);
  const body = await readJsonObject(req);
  if (!body) return badRequest(INVALID_JSON);
  const { msgId } = body as { msgId?: unknown };
  if (typeof msgId !== "string" || !msgId) return NextResponse.json({ ok: false }, { status: 400 });
  const msgs = readMessages(id);
  const filtered = msgs.filter(m => m.id !== msgId);
  writeMessages(id, filtered);
  // Also remove it from the pins
  const pinsPath = path.join(PATHS.channels, id, "pins.json");
  try {
    const pins: string[] = JSON.parse(fs.readFileSync(pinsPath, "utf-8"));
    fs.writeFileSync(pinsPath, JSON.stringify(pins.filter(p => p !== msgId), null, 2), "utf-8");
  } catch { /* ok */ }
  return NextResponse.json({ ok: true });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const demo = demoGuard();
  if (demo) return demo;
  const { id } = await params;
  if (!isSafeSegment(id)) return badRequest(INVALID_ID);
  const body = await readJsonObject(req);
  if (!body) return badRequest(INVALID_JSON);
  const { content, mentions = [], attachments = [] } = body as {
    content?: string; mentions?: string[]; attachments?: Attachment[];
  };
  if ((content !== undefined && typeof content !== "string") || !isStringArray(mentions) || !Array.isArray(attachments)) {
    return badRequest("content must be a string, mentions an array of strings and attachments an array");
  }

  if (!content?.trim() && attachments.length === 0) return NextResponse.json({ ok: false }, { status: 400 });
  if (content && content.length > 10000) return NextResponse.json({ ok: false, error: "メッセージが長すぎます（上限10,000文字）" }, { status: 400 });

  const msgs = readMessages(id);
  const msg: Message = {
    id: Date.now().toString(),
    role: "ceo", author: "CEO", emoji: "👔",
    content: content?.trim() ?? "",
    mentions, attachments,
    createdAt: new Date().toISOString(),
  };
  msgs.push(msg);
  writeMessages(id, msgs);
  updateLastMessageAt(id, msg.createdAt);

  // Create the inbox file, then dispatch
  // Dispatch even when no members are set (new project): the Python side decides whether to kick off or skip
  const members = getChannelMembers(id);
  const isSystemChannel = members.includes("all");  // general / escalations hold "all"
  const hasMembers      = members.length > 0;

  if (hasMembers || !isSystemChannel) {
    const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const filename = `task_ch_${id}_${ts}.txt`;
    const directAgent = mentions.length === 1 && mentions[0] !== "all" ? mentions[0] : null;

    let inboxContent = `【チャンネル: ${id}】\n`;
    if (directAgent) inboxContent += `【直接担当: ${directAgent}】\n`;
    if (attachments.length > 0) inboxContent += `【添付JSON: ${JSON.stringify(attachments)}】\n`;
    inboxContent += `\n${content?.trim() ?? ""}`;

    fs.mkdirSync(PATHS.inbox, { recursive: true });
    fs.writeFileSync(path.join(PATHS.inbox, filename), inboxContent, "utf-8");

    triggerDispatch();
  }

  return NextResponse.json({ ok: true, msg });
}
