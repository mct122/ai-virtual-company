import { demoGuard } from "@/lib/demo";
import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { PATHS } from "@/lib/paths";

function pinsFile(id: string) {
  return path.join(PATHS.channels, id, "pins.json");
}
function readPins(id: string): string[] {
  try { return JSON.parse(fs.readFileSync(pinsFile(id), "utf-8")); }
  catch { return []; }
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return NextResponse.json(readPins(id));
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const demo = demoGuard();
  if (demo) return demo;
  const { id } = await params;
  const { msgId }: { msgId: string } = await req.json();
  if (!msgId) return NextResponse.json({ ok: false }, { status: 400 });
  const pins = readPins(id);
  if (!pins.includes(msgId)) {
    pins.unshift(msgId); // 最新を先頭に
    fs.mkdirSync(path.join(PATHS.channels, id), { recursive: true });
    fs.writeFileSync(pinsFile(id), JSON.stringify(pins, null, 2), "utf-8");
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const demo = demoGuard();
  if (demo) return demo;
  const { id } = await params;
  const { msgId }: { msgId: string } = await req.json();
  if (!msgId) return NextResponse.json({ ok: false }, { status: 400 });
  const pins = readPins(id).filter(p => p !== msgId);
  fs.mkdirSync(path.join(PATHS.channels, id), { recursive: true });
  fs.writeFileSync(pinsFile(id), JSON.stringify(pins, null, 2), "utf-8");
  return NextResponse.json({ ok: true });
}
