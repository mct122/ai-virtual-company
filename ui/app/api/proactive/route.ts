import { demoGuard } from "@/lib/demo";
import { NextResponse } from "next/server";
import { spawn } from "child_process";
import path from "path";
import { PYTHON } from "@/lib/paths";

const AGENTS_DIR = path.resolve(process.cwd(), "..", "company", "agents");

export async function POST() {
  const demo = demoGuard();
  if (demo) return demo;
  // Run in the background (window hidden)
  const proc = spawn(
    PYTHON,
    ["-X", "utf8", "company.py", "proactive"],
    { cwd: AGENTS_DIR, detached: true, stdio: "ignore", windowsHide: true }
  );
  proc.unref();
  return NextResponse.json({ ok: true });
}
