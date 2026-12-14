import { demoGuard } from "@/lib/demo";
import { NextResponse } from "next/server";
import { spawn } from "child_process";
import path from "path";
import { PYTHON } from "@/lib/paths";

const AGENTS_DIR = path.resolve(process.cwd(), "..", "company", "agents");

export async function POST() {
  const demo = demoGuard();
  if (demo) return demo;
  return new Promise<NextResponse>(resolve => {
    const proc = spawn(
      PYTHON,
      ["-X", "utf8", "company.py", "dispatch"],
      { cwd: AGENTS_DIR, windowsHide: true }
    );

    let stdout = "";
    let stderr = "";

    proc.stdout.on("data", (d: Buffer) => { stdout += d.toString("utf8"); });
    proc.stderr.on("data", (d: Buffer) => { stderr += d.toString("utf8"); });

    proc.on("close", (code: number) => {
      if (code === 0) {
        resolve(NextResponse.json({ ok: true, output: stdout }));
      } else {
        resolve(NextResponse.json({ ok: false, output: stdout, error: stderr }, { status: 500 }));
      }
    });

    proc.on("error", (err: Error) => {
      resolve(NextResponse.json({ ok: false, error: err.message }, { status: 500 }));
    });
  });
}
