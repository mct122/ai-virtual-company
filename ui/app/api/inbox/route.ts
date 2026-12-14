import { demoGuard } from "@/lib/demo";
import { INVALID_JSON, badRequest, readJsonObject } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { PATHS } from "@/lib/paths";
import { isEnSibling, readEnSibling } from "@/lib/en-sibling";

export async function GET() {
  try {
    fs.mkdirSync(PATHS.inbox, { recursive: true });
    const files = fs.readdirSync(PATHS.inbox)
      .filter(f => f.endsWith(".txt") && !isEnSibling(f))
      .map(f => ({
        name: f,
        content: fs.readFileSync(path.join(PATHS.inbox, f), "utf-8"),
        content_en: readEnSibling(path.join(PATHS.inbox, f)),
        createdAt: fs.statSync(path.join(PATHS.inbox, f)).birthtime,
        type: f.startsWith("urgent_") ? "urgent" : f.startsWith("policy_") ? "policy" : "task",
      }))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return NextResponse.json(files);
  } catch {
    return NextResponse.json([]);
  }
}

export async function POST(req: NextRequest) {
  const demo = demoGuard();
  if (demo) return demo;
  const body = await readJsonObject(req);
  if (!body) return badRequest(INVALID_JSON);
  const { type, title, content } = body as { type?: unknown; title?: unknown; content?: unknown };
  if (typeof content !== "string") return badRequest("content must be a string");
  if (title !== undefined && typeof title !== "string") return badRequest("title must be a string");
  try {
    const prefix = type === "urgent" ? "urgent" : type === "policy" ? "policy" : "task";
    const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    // Keep the title to one safe file name (no directories, no "..").
    const safeTitle = (title || "").replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").replace(/\.{2,}/g, "_").slice(0, 80);
    const filename = `${prefix}_${safeTitle || ts}.txt`;
    fs.mkdirSync(PATHS.inbox, { recursive: true });
    fs.writeFileSync(path.join(PATHS.inbox, filename), content, "utf-8");
    return NextResponse.json({ ok: true, filename });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}
