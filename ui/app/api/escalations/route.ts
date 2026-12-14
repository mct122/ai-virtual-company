import { NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import { PATHS } from "@/lib/paths";
import { isEnSibling, readEnSibling } from "@/lib/en-sibling";

export async function GET() {
  const read = (dir: string, level: "urgent" | "normal") => {
    try {
      fs.mkdirSync(dir, { recursive: true });
      return fs.readdirSync(dir)
        .filter(f => f.endsWith(".txt") && !isEnSibling(f))
        .map(f => ({
          name: f,
          content: fs.readFileSync(path.join(dir, f), "utf-8"),
          // English text from "<name>.en.txt" when present (demo data), for the JA/EN switch
          content_en: readEnSibling(path.join(dir, f)),
          level,
          createdAt: fs.statSync(path.join(dir, f)).birthtime,
        }));
    } catch { return []; }
  };

  const urgent = read(PATHS.escalationsUrgent, "urgent");
  const normal = read(PATHS.escalationsNormal, "normal");
  const all = [...urgent, ...normal].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  return NextResponse.json(all);
}
