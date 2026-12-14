import { demoGuard } from "@/lib/demo";
import { INVALID_ID, INVALID_JSON, badRequest, isSafeSegment, isStringArray, readJsonObject } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { PATHS } from "@/lib/paths";

export type ChatMessage = {
  id: string;
  role: "ceo" | "agent";
  agent?: string;
  department?: string;
  content: string;
  mentions?: string[];
  createdAt: string;
};

function chatFile(name: string) {
  return path.join(PATHS.projects, name, "chat.json");
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!isSafeSegment(name)) return badRequest(INVALID_ID);
  try {
    return NextResponse.json(JSON.parse(fs.readFileSync(chatFile(name), "utf-8")));
  } catch {
    return NextResponse.json([]);
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const demo = demoGuard();
  if (demo) return demo;
  const { name } = await params;
  if (!isSafeSegment(name)) return badRequest(INVALID_ID);
  const body = await readJsonObject(req);
  if (!body) return badRequest(INVALID_JSON);
  const { content, mentions = [] } = body as { content?: unknown; mentions?: unknown };
  if (!isStringArray(mentions)) return badRequest("mentions must be an array of strings");
  if (typeof content !== "string" || !content.trim()) return NextResponse.json({ ok: false }, { status: 400 });

  // Append to the chat history
  let messages: ChatMessage[] = [];
  try { messages = JSON.parse(fs.readFileSync(chatFile(name), "utf-8")); } catch { /* new */ }

  const msg: ChatMessage = {
    id: Date.now().toString(),
    role: "ceo",
    content: content.trim(),
    mentions,
    createdAt: new Date().toISOString(),
  };
  messages.push(msg);
  const dir = path.join(PATHS.projects, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(chatFile(name), JSON.stringify(messages, null, 2), "utf-8");

  // Drop into the inbox
  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const filename = `task_${name}_${ts}.txt`;

  // Change the header depending on @all or a specific mention
  const isAll = mentions.includes("all") || mentions.length === 0;
  const directAgent = !isAll && mentions.length === 1 ? mentions[0] : null;

  let inboxContent = `【プロジェクト: ${name}】\n`;
  if (directAgent) inboxContent += `【直接担当: ${directAgent}】\n`;
  inboxContent += `\n${content.trim()}`;

  fs.mkdirSync(PATHS.inbox, { recursive: true });
  fs.writeFileSync(path.join(PATHS.inbox, filename), inboxContent, "utf-8");

  return NextResponse.json({ ok: true, msg });
}
