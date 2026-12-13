import { demoGuard } from "@/lib/demo";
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
  // channels.json の members も同期（dispatch はこちらを唯一の真実として参照する）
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
  return NextResponse.json(readMembers(name));
}

// POST: メンバーを追加 { key: "agentKey" }
export async function POST(req: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const demo = demoGuard();
  if (demo) return demo;
  const { name } = await params;
  const { key }: { key: string } = await req.json();
  if (!key) return NextResponse.json({ ok: false }, { status: 400 });
  const members = readMembers(name);
  if (!members.includes(key)) members.push(key);
  writeMembers(name, members);
  return NextResponse.json({ ok: true, members });
}

// DELETE: メンバーを削除 { key: "agentKey" }
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const demo = demoGuard();
  if (demo) return demo;
  const { name } = await params;
  const { key }: { key: string } = await req.json();
  if (!key) return NextResponse.json({ ok: false }, { status: 400 });
  writeMembers(name, readMembers(name).filter(m => m !== key));
  return NextResponse.json({ ok: true });
}

// PUT: メンバーを一括セット { members: ["key1","key2",...] }
export async function PUT(req: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const demo = demoGuard();
  if (demo) return demo;
  const { name } = await params;
  const { members }: { members: string[] } = await req.json();
  writeMembers(name, members ?? []);
  return NextResponse.json({ ok: true });
}
