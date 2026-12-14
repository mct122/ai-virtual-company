import { demoGuard } from "@/lib/demo";
import { INVALID_JSON, badRequest, readJsonObject } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { PATHS } from "@/lib/paths";

type Workspace = Record<string, string>; // projectId -> absolutePath

function read(): Workspace {
  try { return JSON.parse(fs.readFileSync(PATHS.workspace, "utf-8")); }
  catch { return {}; }
}

function write(ws: Workspace) {
  const tmp = PATHS.workspace + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(ws, null, 2), "utf-8");
  fs.renameSync(tmp, PATHS.workspace);
}

// GET /api/workspace — fetch all entries
export async function GET() {
  return NextResponse.json(read());
}

// POST /api/workspace — register/update a path { projectId, externalPath }
export async function POST(req: NextRequest) {
  const demo = demoGuard();
  if (demo) return demo;
  const body = await readJsonObject(req);
  if (!body) return badRequest(INVALID_JSON);
  const { projectId, externalPath } = body as { projectId?: unknown; externalPath?: unknown };
  if (typeof projectId !== "string" || !projectId || typeof externalPath !== "string" || !externalPath) {
    return NextResponse.json({ ok: false, error: "projectId と externalPath は必須です" }, { status: 400 });
  }

  // Check that the path exists
  const resolved = path.resolve(externalPath);
  if (!fs.existsSync(resolved)) {
    return NextResponse.json({ ok: false, error: `パスが存在しません: ${resolved}` }, { status: 400 });
  }

  const ws = read();
  ws[projectId] = resolved;
  write(ws);
  return NextResponse.json({ ok: true, projectId, externalPath: resolved });
}

// DELETE /api/workspace?projectId=xxx — delete an entry
export async function DELETE(req: NextRequest) {
  const demo = demoGuard();
  if (demo) return demo;
  const { searchParams } = new URL(req.url);
  const projectId = searchParams.get("projectId");
  if (!projectId) return NextResponse.json({ ok: false, error: "projectId は必須です" }, { status: 400 });

  const ws = read();
  delete ws[projectId];
  write(ws);
  return NextResponse.json({ ok: true });
}
