import type { DmSummary, SidebarAgent, SidebarChannel } from "./types";

// localStorage を直接読んで判定（Reactステートのタイムラグを回避）
export function getStoredLastRead(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem("vc_lastRead") || "{}"); }
  catch { return {}; }
}

// Next.jsのusePathname()は日本語等をURLエンコードして返す場合があるため安全にデコード
export function safeDecode(pathname: string): string {
  try { return decodeURIComponent(pathname); } catch { return pathname; }
}

export function isChannelUnread(ch: SidebarChannel, pathname: string): boolean {
  if (!ch.lastMessageAt) return false;
  if (safeDecode(pathname) === `/channels/${ch.id}`) return false;
  const lr = getStoredLastRead()[ch.id];
  if (!lr) return true;
  return new Date(ch.lastMessageAt) > new Date(lr);
}

export function isDmUnread(agentKey: string, dmSummary: DmSummary, pathname: string): boolean {
  const summary = dmSummary[agentKey];
  if (!summary?.lastMessageAt) return false;
  if (safeDecode(pathname) === `/dm/${agentKey}`) return false;
  const lr = getStoredLastRead()[`dm_${agentKey}`];
  if (!lr) return true;
  return new Date(summary.lastMessageAt) > new Date(lr);
}

function byLatest(ta: string | undefined, tb: string | undefined) {
  if (!ta && !tb) return 0;
  if (!ta) return 1;
  if (!tb) return -1;
  return new Date(tb).getTime() - new Date(ta).getTime();
}

// 最新順ソート（lastMessageAt降順、なければ末尾）
export function sortByLatest<T extends { lastMessageAt?: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => byLatest(a.lastMessageAt, b.lastMessageAt));
}

export function sortAgentsByLatest(agentList: SidebarAgent[], dmSummary: DmSummary): SidebarAgent[] {
  return [...agentList].sort((a, b) => byLatest(dmSummary[a.key]?.lastMessageAt, dmSummary[b.key]?.lastMessageAt));
}
