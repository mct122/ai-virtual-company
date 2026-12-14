import { demoGuard } from "@/lib/demo";
import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";

const UPLOAD_DIR = path.join(process.cwd(), "public", "uploads");
const MAX_SIZE = 20 * 1024 * 1024; // 20MB

// Allowed extensions and their MIME types (enforced server-side)
const ALLOWED_EXTS = new Set([
  ".jpg", ".jpeg", ".png", ".gif", ".webp",
  ".pdf", ".txt", ".md", ".csv", ".json",
  ".xlsx", ".xls", ".docx", ".doc",
  ".py", ".ts", ".tsx", ".js", ".jsx",
]);
const ALLOWED_MIME_PREFIXES = [
  "image/", "text/", "application/pdf",
  "application/json",
  "application/vnd.openxmlformats",
  "application/vnd.ms-excel",
  "application/msword",
  "application/octet-stream",  // Some text files arrive with this type
];

export async function POST(req: NextRequest) {
  const demo = demoGuard();
  if (demo) return demo;
  try {
    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return NextResponse.json({ ok: false, error: "multipart/form-data required" }, { status: 400 });
    }
    const file = formData.get("file") as File | null;
    if (!file) return NextResponse.json({ ok: false, error: "ファイルなし" }, { status: 400 });
    if (file.size > MAX_SIZE) return NextResponse.json({ ok: false, error: "20MB以下にしてください" }, { status: 413 });

    const ext = path.extname(file.name).toLowerCase();
    if (!ALLOWED_EXTS.has(ext)) {
      return NextResponse.json({ ok: false, error: `この形式は送信できません: ${ext || "(拡張子なし)"}` }, { status: 415 });
    }
    const mimeOk = ALLOWED_MIME_PREFIXES.some(p => file.type.startsWith(p)) || file.type === "";
    if (!mimeOk) {
      return NextResponse.json({ ok: false, error: `このファイル種別は送信できません: ${file.type}` }, { status: 415 });
    }

    const bytes = await file.arrayBuffer();
    const buffer = Buffer.from(bytes);

    const ts = Date.now();
    const base = path.basename(file.name, ext).replace(/[^a-zA-Z0-9_\-]/g, "_").slice(0, 40);
    const filename = `${ts}_${base}${ext}`;

    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), buffer);

    return NextResponse.json({ ok: true, url: `/uploads/${filename}`, name: file.name, type: file.type, size: file.size });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}
