import { demoGuard } from "@/lib/demo";
import { INVALID_JSON, badRequest, isStringArray, readJsonObject } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { PATHS } from "@/lib/paths";

export type Channel = {
  id: string;
  name: string;
  type: "general" | "escalation" | "project" | "custom";
  description: string;
  description_en?: string;  // English variant for the JA/EN switch
  members: string[];
  createdAt: string;
  lastMessageAt?: string;
};

const CHANNELS_FILE = path.join(PATHS.channels, "channels.json");
const DELETED_FILE  = path.join(PATHS.channels, "_deleted.json");

function readChannels(): Channel[] {
  try { return JSON.parse(fs.readFileSync(CHANNELS_FILE, "utf-8")); }
  catch { return []; }
}

function readDeleted(): Set<string> {
  try { return new Set(JSON.parse(fs.readFileSync(DELETED_FILE, "utf-8"))); }
  catch { return new Set(); }
}

function addDeleted(id: string) {
  const deleted = readDeleted();
  deleted.add(id);
  fs.writeFileSync(DELETED_FILE, JSON.stringify([...deleted], null, 2), "utf-8");
}

function atomicWrite(filePath: string, content: string) {
  const tmp = filePath + ".tmp";
  fs.writeFileSync(tmp, content, "utf-8");
  fs.renameSync(tmp, filePath);
}

function writeChannels(channels: Channel[]) {
  fs.mkdirSync(PATHS.channels, { recursive: true });
  atomicWrite(CHANNELS_FILE, JSON.stringify(channels, null, 2));
}

function ensureChannelDir(id: string) {
  fs.mkdirSync(path.join(PATHS.channels, id), { recursive: true });
}

function initDefaults(existing: Channel[]): Channel[] {
  const ids     = new Set(existing.map(c => c.id));
  const deleted = readDeleted();
  const defaults: Channel[] = [];

  if (!ids.has("general")) defaults.push({
    id: "general", name: "general", type: "general",
    description: "全社アナウンス・雑談", description_en: "Company-wide announcements and casual chat", members: ["all"],
    createdAt: new Date().toISOString(),
  });
  if (!ids.has("escalations")) defaults.push({
    id: "escalations", name: "escalations", type: "escalation",
    description: "緊急アラート", description_en: "Urgent alerts", members: ["all"],
    createdAt: new Date().toISOString(),
  });

  // Generated automatically from project folders (deleted ones are skipped)
  try {
    const entries = fs.readdirSync(PATHS.projects, { withFileTypes: true });
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith("_") || e.name.startsWith(".")) continue;
      if (deleted.has(e.name)) continue;  // Skip if it is in the deleted list
      if (!ids.has(e.name)) defaults.push({
        id: e.name, name: e.name, type: "project",
        description: `${e.name} プロジェクトチャンネル`, description_en: `${e.name} project channel`, members: [] as string[],
        createdAt: new Date().toISOString(),
      });
    }
  } catch { /* no projects dir */ }

  return defaults;
}

export async function GET() {
  let channels = readChannels();
  const newDefaults = initDefaults(channels);
  if (newDefaults.length > 0) {
    channels = [...channels, ...newDefaults];
    writeChannels(channels);
    for (const ch of newDefaults) ensureChannelDir(ch.id);
  }
  return NextResponse.json(channels);
}

export async function POST(req: NextRequest) {
  const demo = demoGuard();
  if (demo) return demo;
  const body = await readJsonObject(req);
  if (!body) return badRequest(INVALID_JSON);
  const { name, description, members } = body as { name?: unknown; description?: unknown; members?: unknown };
  if (description !== undefined && typeof description !== "string") return badRequest("description must be a string");
  if (members !== undefined && !isStringArray(members)) return badRequest("members must be an array of strings");
  if (typeof name !== "string" || !name.trim()) return NextResponse.json({ ok: false, error: "名前は必須です" }, { status: 400 });
  if (name.trim().length > 50) return NextResponse.json({ ok: false, error: "チャンネル名は50文字以内にしてください" }, { status: 400 });

  const id = name.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^\w\u3040-\u9fff\u30a0-\u30ff\u4e00-\u9fff-]/g, "").replace(/-+/g, "-").replace(/^-|-$/g, "");
  if (!id) return NextResponse.json({ ok: false, error: "有効なチャンネル名を入力してください" }, { status: 400 });
  const channels = readChannels();
  if (channels.find(c => c.id === id)) return NextResponse.json({ ok: false, error: "既存のチャンネルです" }, { status: 409 });

  const ch: Channel = {
    id, name: name.trim(), type: "custom",
    description: description?.trim() || "",
    members: members?.length ? members : ["all"],
    createdAt: new Date().toISOString(),
  };
  channels.push(ch);
  writeChannels(channels);
  ensureChannelDir(id);
  return NextResponse.json({ ok: true, channel: ch });
}
