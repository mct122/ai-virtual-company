import { NextResponse } from "next/server";

/**
 * Demo mode: the UI runs from the read-only fictional data in ui/demo-data/,
 * with no Python process, no Anthropic API key and no external calls.
 * Turn it on with DEMO_MODE=true (e.g. on Vercel).
 */
export function isDemoMode(): boolean {
  return process.env.DEMO_MODE === "true";
}

export const DEMO_NOTICE =
  "Demo mode: data is read-only and AI agents are not called. / デモモードのため、書き込みとAIエージェントの実行は無効です。"; // i18n-ignore: API message, already bilingual

/** Return a 403 response for write/agent actions in demo mode, otherwise null. */
export function demoGuard(): NextResponse | null {
  if (!isDemoMode()) return null;
  return NextResponse.json({ ok: false, demo: true, error: DEMO_NOTICE }, { status: 403 });
}
