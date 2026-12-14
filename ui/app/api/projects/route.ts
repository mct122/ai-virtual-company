import { demoGuard } from "@/lib/demo";
import { INVALID_JSON, badRequest, readJsonObject } from "@/lib/api";
import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { PATHS } from "@/lib/paths";
import { isEnSibling, readEnSibling } from "@/lib/en-sibling";

// *_en fields: English text from an ".en." sibling file (demo data only), for the JA/EN switch.
type Task = { text: string; text_en?: string; done: boolean };
type FileItem = { name: string; content: string; content_en?: string; updatedAt: string };
type Project = {
  name: string;
  brief: string;
  brief_en?: string;
  tasks: Task[];
  totalTasks: number;
  doneTasks: number;
  deliverables: FileItem[];   // Deliverables in deliverables/ (things the employees made)
  docs: FileItem[];           // Documents such as brief/scope/wbs
};

const DOC_FILES = ["brief.md", "scope.md", "wbs.md", "test_spec.md"];

function parseTasks(md: string): Task[] {
  return md.split("\n").flatMap(line => {
    const m = line.match(/^\s*-\s*\[([ xX])\]\s*(.+)/);
    return m ? [{ text: m[2].trim(), done: m[1].toLowerCase() === "x" }] : [];
  });
}

function parseBrief(md: string): string {
  for (const line of md.split("\n")) {
    const s = line.replace(/^#+\s*/, "").trim();
    if (s) return s;
  }
  return "";
}

function readFile(fp: string): { content: string; updatedAt: string } | null {
  try {
    return {
      content: fs.readFileSync(fp, "utf-8"),
      updatedAt: fs.statSync(fp).mtime.toISOString(),
    };
  } catch { return null; }
}

export async function GET() {
  try {
    const projectsDir = PATHS.projects;
    const entries = fs.readdirSync(projectsDir, { withFileTypes: true });
    const projects: Project[] = [];

    // Exclude deleted projects (_deleted.json)
    let deleted: Set<string> = new Set();
    try {
      const deletedFile = path.join(PATHS.channels, "_deleted.json");
      if (fs.existsSync(deletedFile))
        deleted = new Set(JSON.parse(fs.readFileSync(deletedFile, "utf-8")));
    } catch { /* ok */ }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith("_") || entry.name.startsWith(".")) continue;
      if (deleted.has(entry.name)) continue; // Skip deleted ones

      const dir = path.join(projectsDir, entry.name);
      let brief = "";
      let briefEn: string | undefined;
      let tasks: Task[] = [];

      const briefPath = path.join(dir, "brief.md");
      const briefFile = readFile(briefPath);
      if (briefFile) {
        brief = parseBrief(briefFile.content);
        const en = readEnSibling(briefPath);
        if (en !== undefined) briefEn = parseBrief(en) || undefined;
      }

      const tasksPath = path.join(dir, "tasks.md");
      const tasksFile = readFile(tasksPath);
      if (tasksFile) {
        tasks = parseTasks(tasksFile.content);
        // English task lines pair up with the Japanese ones by position (only when the counts match).
        const en = readEnSibling(tasksPath);
        const enTasks = en !== undefined ? parseTasks(en) : [];
        if (enTasks.length === tasks.length) {
          tasks = tasks.map((t, i) => ({ ...t, text_en: enTasks[i].text }));
        }
      }

      // Deliverables: files in deliverables/ (output the employees produced with programs)
      const deliverables: FileItem[] = [];
      const deliverablesDir = path.join(dir, "deliverables");
      try {
        const files = fs.readdirSync(deliverablesDir).filter(f =>
          !f.startsWith(".") && !isEnSibling(f) && (f.endsWith(".md") || f.endsWith(".txt"))
        );
        for (const f of files) {
          const fp = path.join(deliverablesDir, f);
          const r = readFile(fp);
          if (r) deliverables.push({ name: f, content: r.content, content_en: readEnSibling(fp), updatedAt: r.updatedAt });
        }
        deliverables.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      } catch { /* no deliverables dir */ }

      // Documents: the fixed set of MD files
      const docs: FileItem[] = [];
      for (const docName of DOC_FILES) {
        const fp = path.join(dir, docName);
        const r = readFile(fp);
        if (r) docs.push({ name: docName, content: r.content, content_en: readEnSibling(fp), updatedAt: r.updatedAt });
      }

      projects.push({
        name: entry.name,
        brief,
        brief_en: briefEn,
        tasks,
        totalTasks: tasks.length,
        doneTasks: tasks.filter(t => t.done).length,
        deliverables,
        docs,
      });
    }

    return NextResponse.json(projects);
  } catch {
    return NextResponse.json([]);
  }
}

export async function POST(req: Request) {
  const demo = demoGuard();
  if (demo) return demo;
  const body = await readJsonObject(req);
  if (!body) return badRequest(INVALID_JSON);
  try {
    const { name, description } = body as { name?: unknown; description?: unknown };
    if (description !== undefined && typeof description !== "string") return badRequest("description must be a string");
    if (!name || typeof name !== "string") return NextResponse.json({ ok: false, error: "名前は必須です" }, { status: 400 });
    if (name.trim().length > 50) return NextResponse.json({ ok: false, error: "プロジェクト名は50文字以内にしてください" }, { status: 400 });

    // folder-safe ID: lowercase, alphanumeric + hyphens
    const id = name.trim().toLowerCase().replace(/[^\w\u3040-\u9fff\u30a0-\u30ff\u4e00-\u9fff-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
    if (!id) return NextResponse.json({ ok: false, error: "無効な名前です" }, { status: 400 });

    // Check _deleted.json first (allow re-creation if soft-deleted)
    // Note: the folder also remains when the rename fails on Windows, so
    //   _deleted.json is authoritative and the existing folder is ignored
    let wasDeleted = false;
    const deletedFile = path.join(PATHS.channels, "_deleted.json");
    try {
      if (fs.existsSync(deletedFile)) {
        const deleted: string[] = JSON.parse(fs.readFileSync(deletedFile, "utf-8"));
        wasDeleted = deleted.includes(id);
        if (wasDeleted) {
          const updated = deleted.filter(d => d !== id);
          fs.writeFileSync(deletedFile, JSON.stringify(updated, null, 2), "utf-8");
        }
      }
    } catch { /* ok */ }

    // create projects/{id}/ directory
    const projectDir = path.join(PATHS.projects, id);
    if (!wasDeleted && fs.existsSync(projectDir)) {
      return NextResponse.json({ ok: false, error: "同名のプロジェクトが既に存在します" }, { status: 409 });
    }
    // When re-creating a deleted project, fully remove the leftover old content and start fresh
    if (wasDeleted && fs.existsSync(projectDir)) {
      try { fs.rmSync(projectDir, { recursive: true, force: true }); } catch { /* ok */ }
    }
    fs.mkdirSync(projectDir, { recursive: true });

    // create channels/{id}/ directory (old messages are removed too)
    const channelDir = path.join(PATHS.channels, id);
    if (wasDeleted && fs.existsSync(channelDir)) {
      try { fs.rmSync(channelDir, { recursive: true, force: true }); } catch { /* ok */ }
    }
    fs.mkdirSync(channelDir, { recursive: true });

    // add to channels.json
    const channelsFile = path.join(PATHS.channels, "channels.json");
    let channels: object[] = [];
    try { channels = JSON.parse(fs.readFileSync(channelsFile, "utf-8")); } catch { /* ok */ }
    // members starts empty because the PM sets it after kickoff (nobody is notified)
    const newChannel = { id, name: name.trim(), type: "project", description: (description || "").trim(), members: [] as string[], createdAt: new Date().toISOString() };
    channels.push(newChannel);
    fs.writeFileSync(channelsFile, JSON.stringify(channels, null, 2), "utf-8");

    return NextResponse.json({ ok: true, channel: newChannel });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}
