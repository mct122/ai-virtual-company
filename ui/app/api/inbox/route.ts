import { demoGuard } from "@/lib/demo";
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
  try {
    const { type, title, content } = await req.json();
    const prefix = type === "urgent" ? "urgent" : type === "policy" ? "policy" : "task";
    const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const filename = `${prefix}_${title || ts}.txt`;
    fs.mkdirSync(PATHS.inbox, { recursive: true });
    fs.writeFileSync(path.join(PATHS.inbox, filename), content, "utf-8");
    return NextResponse.json({ ok: true, filename });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}
