import { demoGuard } from "@/lib/demo";
import { INVALID_ID, INVALID_JSON, badRequest, isSafeSegment, readJsonObject } from "@/lib/api";
import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { PATHS } from "@/lib/paths";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isSafeSegment(id)) return badRequest(INVALID_ID);
  try {
    const channels = JSON.parse(fs.readFileSync(path.join(PATHS.channels, "channels.json"), "utf-8"));
    const channel = channels.find((c: { id: string }) => c.id === id);
    if (!channel) return NextResponse.json(null, { status: 404 });

    // For project channels, get members from members.json (or fallback to tasks.md)
    if (channel.type === "project") {
      const membersFile = path.join(PATHS.projects, id, "members.json");
      if (fs.existsSync(membersFile)) {
        try {
          channel.projectMembers = JSON.parse(fs.readFileSync(membersFile, "utf-8"));
        } catch { /* ok */ }
      } else {
        try {
          const tasksContent = fs.readFileSync(path.join(PATHS.projects, id, "tasks.md"), "utf-8");
          const rosterContent = fs.readFileSync(PATHS.roster, "utf-8");
          const allKeys = [...rosterContent.matchAll(/"([^"]+)":\s*\{/g)].map(m => m[1]);
          const projectMembers = allKeys.filter(k => tasksContent.includes(k));
          if (projectMembers.length > 0) channel.projectMembers = projectMembers;
        } catch { /* no tasks.md */ }
      }
    }

    return NextResponse.json(channel);
  } catch {
    return NextResponse.json(null, { status: 404 });
  }
}

// DELETE: delete a channel (general/escalation cannot be deleted)
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const demo = demoGuard();
  if (demo) return demo;
  const { id } = await params;
  if (!isSafeSegment(id)) return badRequest(INVALID_ID);
  if (id === "general" || id === "escalations") {
    return NextResponse.json({ ok: false, error: "このチャンネルは削除できません" }, { status: 403 });
  }
  try {
    const channelsFile = path.join(PATHS.channels, "channels.json");
    const channels = JSON.parse(fs.readFileSync(channelsFile, "utf-8"));
    const filtered = channels.filter((c: { id: string }) => c.id !== id);
    if (filtered.length === channels.length) {
      return NextResponse.json({ ok: false, error: "チャンネルが見つかりません" }, { status: 404 });
    }
    fs.writeFileSync(channelsFile, JSON.stringify(filtered, null, 2), "utf-8");

    // Add to _deleted.json (reliable; does not depend on renaming the folder)
    const deletedFile = path.join(PATHS.channels, "_deleted.json");
    try {
      const existing: string[] = fs.existsSync(deletedFile)
        ? JSON.parse(fs.readFileSync(deletedFile, "utf-8")) : [];
      if (!existing.includes(id)) existing.push(id);
      fs.writeFileSync(deletedFile, JSON.stringify(existing, null, 2), "utf-8");
    } catch { /* ok */ }

    // Try to rename the folder (the delete still succeeds if this fails)
    try {
      const projDir = path.join(PATHS.projects, id);
      if (fs.existsSync(projDir))
        fs.renameSync(projDir, path.join(PATHS.projects, `_deleted_${id}`));
    } catch { /* Already covered by _deleted.json even if the folder is locked */ }
    try {
      const chDir = path.join(PATHS.channels, id);
      if (fs.existsSync(chDir))
        fs.renameSync(chDir, path.join(PATHS.channels, `_deleted_${id}`));
    } catch { /* ok */ }

    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}

// PATCH: update the channel name and description
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const demo = demoGuard();
  if (demo) return demo;
  const { id } = await params;
  if (!isSafeSegment(id)) return badRequest(INVALID_ID);
  const body = await readJsonObject(req) as { name?: unknown; description?: unknown } | null;
  if (!body) return badRequest(INVALID_JSON);
  if ((body.name !== undefined && typeof body.name !== "string") || (body.description !== undefined && typeof body.description !== "string")) {
    return badRequest("name and description must be strings");
  }
  try {
    const channelsFile = path.join(PATHS.channels, "channels.json");
    const channels = JSON.parse(fs.readFileSync(channelsFile, "utf-8"));
    const ch = channels.find((c: { id: string }) => c.id === id);
    if (!ch) return NextResponse.json({ ok: false, error: "チャンネルが見つかりません" }, { status: 404 });
    if (typeof body.name === "string") ch.name = body.name.trim() || ch.name;
    if (typeof body.description === "string") ch.description = body.description.trim();
    fs.writeFileSync(channelsFile, JSON.stringify(channels, null, 2), "utf-8");
    return NextResponse.json({ ok: true, channel: ch });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}
