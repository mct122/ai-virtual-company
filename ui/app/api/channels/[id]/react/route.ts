import { demoGuard } from "@/lib/demo";
import { INVALID_ID, INVALID_JSON, badRequest, isSafeSegment, readJsonObject } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { PATHS } from "@/lib/paths";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const demo = demoGuard();
  if (demo) return demo;
  const { id } = await params;
  if (!isSafeSegment(id)) return badRequest(INVALID_ID);
  const body = await readJsonObject(req);
  if (!body) return badRequest(INVALID_JSON);
  const { msgId, emoji, user = "ceo" } = body as { msgId?: unknown; emoji?: unknown; user?: unknown };
  if (typeof msgId !== "string" || typeof emoji !== "string" || !emoji || typeof user !== "string") {
    return badRequest("msgId, emoji and user must be strings");
  }

  const msgFile = path.join(PATHS.channels, id, "messages.json");
  if (!fs.existsSync(msgFile)) return NextResponse.json({ ok: false }, { status: 404 });
  try {
    const msgs = JSON.parse(fs.readFileSync(msgFile, "utf-8"));
    const msg = msgs.find((m: { id: string }) => m.id === msgId);
    if (!msg) return NextResponse.json({ ok: false }, { status: 404 });

    if (!msg.reactions) msg.reactions = [];
    const existing = msg.reactions.find((r: { emoji: string }) => r.emoji === emoji);
    if (existing) {
      if (existing.users.includes(user)) {
        existing.users = existing.users.filter((u: string) => u !== user);
        if (existing.users.length === 0) msg.reactions = msg.reactions.filter((r: { emoji: string }) => r.emoji !== emoji);
      } else {
        existing.users.push(user);
      }
    } else {
      msg.reactions.push({ emoji, users: [user] });
    }

    fs.writeFileSync(msgFile, JSON.stringify(msgs, null, 2), "utf-8");
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
