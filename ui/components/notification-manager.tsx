"use client";
import { useEffect, useRef, useCallback } from "react";
import { usePathname } from "next/navigation";
import { useLang } from "@/lib/i18n";

type Channel = { id: string; name: string; type: string; lastMessageAt?: string };
type DmSummary = Record<string, { lastMessageAt: string }>;

/**
 * NotificationManager
 * - 初回マウント時に Notification API の許可を要求
 * - 3秒ごとにチャンネル・DM を監視し、現在開いていないページに新着があればブラウザ通知を出す
 */
export function NotificationManager() {
  const pathname = usePathname();
  const { tr, pick } = useLang();
  // 通知済みタイムスタンプを記録（セッション内での重複通知防止）
  const notifiedRef = useRef<Record<string, string>>({});
  const permissionRef = useRef<NotificationPermission>("default");

  // 起動時に許可を要求
  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    permissionRef.current = Notification.permission;
    if (Notification.permission === "default") {
      Notification.requestPermission().then(p => {
        permissionRef.current = p;
      });
    }
  }, []);

  const check = useCallback(async () => {
    if (permissionRef.current !== "granted") return;

    try {
      const [channels, dmSummary, lastReadRaw]: [Channel[], DmSummary, string] = await Promise.all([
        fetch("/api/channels").then(r => r.json()).catch(() => []),
        fetch("/api/dm").then(r => r.json()).catch(() => ({})),
        Promise.resolve(typeof window !== "undefined" ? (localStorage.getItem("vc_lastRead") || "{}") : "{}"),
      ]);
      const lastRead: Record<string, string> = JSON.parse(lastReadRaw);

      // チャンネルの新着チェック
      for (const ch of channels) {
        if (!ch.lastMessageAt) continue;
        // 現在開いているチャンネルは通知しない
        if (pathname === `/channels/${ch.id}`) continue;
        const lr = lastRead[ch.id];
        const notified = notifiedRef.current[ch.id];
        // lastReadより新しく、かつ通知済みより新しいときのみ通知
        if ((!lr || ch.lastMessageAt > lr) && (!notified || ch.lastMessageAt > notified)) {
          notifiedRef.current[ch.id] = ch.lastMessageAt;
          new Notification(tr(`# ${pick(ch, "name")} — 新着メッセージ`, `# ${pick(ch, "name")} — New message`), {
            body: tr("チャンネルに新しいメッセージがあります", "There is a new message in this channel"),
            icon: "/favicon.ico",
            tag: `ch-${ch.id}`,
          });
        }
      }

      // DMの新着チェック
      for (const [agentKey, summary] of Object.entries(dmSummary)) {
        if (!summary.lastMessageAt) continue;
        if (pathname === `/dm/${agentKey}`) continue;
        const lr = lastRead[`dm_${agentKey}`];
        const notified = notifiedRef.current[`dm_${agentKey}`];
        if ((!lr || summary.lastMessageAt > lr) && (!notified || summary.lastMessageAt > notified)) {
          notifiedRef.current[`dm_${agentKey}`] = summary.lastMessageAt;
          new Notification(`DM — ${agentKey}`, {
            body: tr("新しいダイレクトメッセージがあります", "You have a new direct message"),
            icon: "/favicon.ico",
            tag: `dm-${agentKey}`,
          });
        }
      }
    } catch {
      // ネットワークエラーなどは無視
    }
  }, [pathname, tr, pick]);

  useEffect(() => {
    const timer = setInterval(check, 3000);
    return () => clearInterval(timer);
  }, [check]);

  // UIは何も表示しない（バックグラウンド機能のみ）
  return null;
}
