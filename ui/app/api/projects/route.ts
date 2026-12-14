import { demoGuard } from "@/lib/demo";
import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { PATHS } from "@/lib/paths";

type Task = { text: string; done: boolean };
type FileItem = { name: string; content: string; updatedAt: string };
type Project = {
  name: string;
  brief: string;
  tasks: Task[];
  totalTasks: number;
  doneTasks: number;
  deliverables: FileItem[];   // deliverables/ の成果物（社員が作ったもの）
  docs: FileItem[];           // brief/scope/wbs/etc の文書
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

    // 削除済みプロジェクトを除外（_deleted.json）
    let deleted: Set<string> = new Set();
    try {
      const deletedFile = path.join(PATHS.channels, "_deleted.json");
      if (fs.existsSync(deletedFile))
        deleted = new Set(JSON.parse(fs.readFileSync(deletedFile, "utf-8")));
    } catch { /* ok */ }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith("_") || entry.name.startsWith(".")) continue;
      if (deleted.has(entry.name)) continue; // 削除済みはスキップ

      const dir = path.join(projectsDir, entry.name);
      let brief = "";
      let tasks: Task[] = [];

      const briefFile = readFile(path.join(dir, "brief.md"));
      if (briefFile) brief = parseBrief(briefFile.content);

      const tasksFile = readFile(path.join(dir, "tasks.md"));
      if (tasksFile) tasks = parseTasks(tasksFile.content);

      // 成果物: deliverables/ 内のファイル（社員がプログラムで作ったアウトプット）
      const deliverables: FileItem[] = [];
      const deliverablesDir = path.join(dir, "deliverables");
      try {
        const files = fs.readdirSync(deliverablesDir).filter(f =>
          !f.startsWith(".") && (f.endsWith(".md") || f.endsWith(".txt"))
        );
        for (const f of files) {
          const r = readFile(path.join(deliverablesDir, f));
          if (r) deliverables.push({ name: f, content: r.content, updatedAt: r.updatedAt });
        }
        deliverables.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      } catch { /* no deliverables dir */ }

      // ドキュメント: 固定MDファイル群
      const docs: FileItem[] = [];
      for (const docName of DOC_FILES) {
        const r = readFile(path.join(dir, docName));
        if (r) docs.push({ name: docName, content: r.content, updatedAt: r.updatedAt });
      }

      projects.push({
        name: entry.name,
        brief,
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
  try {
    const { name, description } = await req.json();
    if (!name || typeof name !== "string") return NextResponse.json({ ok: false, error: "名前は必須です" }, { status: 400 });
    if (name.trim().length > 50) return NextResponse.json({ ok: false, error: "プロジェクト名は50文字以内にしてください" }, { status: 400 });

    // folder-safe ID: lowercase, alphanumeric + hyphens
    const id = name.trim().toLowerCase().replace(/[^\w\u3040-\u9fff\u30a0-\u30ff\u4e00-\u9fff-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
    if (!id) return NextResponse.json({ ok: false, error: "無効な名前です" }, { status: 400 });

    // _deleted.json を先に確認（ソフト削除済みなら再作成を許可）
    // ※ Windowsでフォルダリネームが失敗した場合もフォルダが残るため、
    //   _deleted.json が正として既存フォルダを無視する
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
    // 削除済み再作成の場合、残っている古いコンテンツを完全に削除してからフレッシュに作る
    if (wasDeleted && fs.existsSync(projectDir)) {
      try { fs.rmSync(projectDir, { recursive: true, force: true }); } catch { /* ok */ }
    }
    fs.mkdirSync(projectDir, { recursive: true });

    // create channels/{id}/ directory（古いメッセージも削除）
    const channelDir = path.join(PATHS.channels, id);
    if (wasDeleted && fs.existsSync(channelDir)) {
      try { fs.rmSync(channelDir, { recursive: true, force: true }); } catch { /* ok */ }
    }
    fs.mkdirSync(channelDir, { recursive: true });

    // add to channels.json
    const channelsFile = path.join(PATHS.channels, "channels.json");
    let channels: object[] = [];
    try { channels = JSON.parse(fs.readFileSync(channelsFile, "utf-8")); } catch { /* ok */ }
    // members は kickoff 後に PM が設定するため初期は空（全員に通知しない）
    const newChannel = { id, name: name.trim(), type: "project", description: (description || "").trim(), members: [] as string[], createdAt: new Date().toISOString() };
    channels.push(newChannel);
    fs.writeFileSync(channelsFile, JSON.stringify(channels, null, 2), "utf-8");

    return NextResponse.json({ ok: true, channel: newChannel });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}
