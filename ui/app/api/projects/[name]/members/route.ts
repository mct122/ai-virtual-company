import { demoGuard } from "@/lib/demo";
import { INVALID_ID, INVALID_JSON, badRequest, isSafeSegment, isStringArray, readJsonObject } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { PATHS } from "@/lib/paths";

function membersFile(name: string) {
  return path.join(PATHS.projects, name, "members.json");
}
function readMembers(name: string): string[] {
  try { return JSON.parse(fs.readFileSync(membersFile(name), "utf-8")); }
  catch { return []; }
}
function writeMembers(name: string, members: string[]) {
  const dir = path.join(PATHS.projects, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(membersFile(name), JSON.stringify(members, null, 2), "utf-8");
  // Keep members in channels.json in sync too (dispatch treats it as the single source of truth)
  syncChannelMembers(name, members);
}

function syncChannelMembers(channelId: string, members: string[]) {
  const channelsFile = path.join(PATHS.channels, "channels.json");
  try {
    const channels = JSON.parse(fs.readFileSync(channelsFile, "utf-8"));
    const ch = channels.find((c: { id: string }) => c.id === channelId);
    if (ch) {
      ch.members = members;
      fs.writeFileSync(channelsFile, JSON.stringify(channels, null, 2), "utf-8");
    }
  } catch { /* ok */ }
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  if (!isSafeSegment(name)) return badRequest(INVALID_ID);
  return NextResponse.json(readMembers(name));
}

// POST: add a member { key: "agentKey" }
export async function POST(req: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const demo = demoGuard();
  if (demo) return demo;
  const { name } = await params;
  if (!isSafeSegment(name)) return badRequest(INVALID_ID);
  const body = await readJsonObject(req);
  if (!body) return badRequest(INVALID_JSON);
  const { key } = body as { key?: unknown };
  if (typeof key !== "string" || !key) return NextResponse.json({ ok: false }, { status: 400 });
  const members = readMembers(name);
  if (!members.includes(key)) members.push(key);
  writeMembers(name, members);
  return NextResponse.json({ ok: true, members });
}

// DELETE: remove a member { key: "agentKey" }
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const demo = demoGuard();
  if (demo) return demo;
  const { name } = await params;
  if (!isSafeSegment(name)) return badRequest(INVALID_ID);
  const body = await readJsonObject(req);
  if (!body) return badRequest(INVALID_JSON);
  const { key } = body as { key?: unknown };
  if (typeof key !== "string" || !key) return NextResponse.json({ ok: false }, { status: 400 });
  writeMembers(name, readMembers(name).filter(m => m !== key));
  return NextResponse.json({ ok: true });
}

// PUT: set the members in bulk { members: ["key1","key2",...] }
export async function PUT(req: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const demo = demoGuard();
  if (demo) return demo;
  const { name } = await params;
  if (!isSafeSegment(name)) return badRequest(INVALID_ID);
  const body = await readJsonObject(req);
  if (!body) return badRequest(INVALID_JSON);
  const { members } = body as { members?: unknown };
  if (members !== undefined && !isStringArray(members)) return badRequest("members must be an array of strings");
  writeMembers(name, members ?? []);
  return NextResponse.json({ ok: true });
}
