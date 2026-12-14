"use client";
import { useEffect, useRef, useCallback } from "react";
import { usePathname } from "next/navigation";
import { useLang } from "@/lib/i18n";

type Channel = { id: string; name: string; type: string; lastMessageAt?: string };
type DmSummary = Record<string, { lastMessageAt: string }>;

/**
 * NotificationManager
 * - Request Notification API permission on first mount
 * - Every 3 seconds, check channels and DMs and show a browser notification for new messages on pages that are not currently open
 */
export function NotificationManager() {
  const pathname = usePathname();
  const { tr, pick } = useLang();
  // Record notified timestamps (prevents duplicate notifications within a session)
  const notifiedRef = useRef<Record<string, string>>({});
  const permissionRef = useRef<NotificationPermission>("default");

  // Request permission on startup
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

      // Check channels for new messages
      for (const ch of channels) {
        if (!ch.lastMessageAt) continue;
        // Do not notify for the currently open channel
        if (pathname === `/channels/${ch.id}`) continue;
        const lr = lastRead[ch.id];
        const notified = notifiedRef.current[ch.id];
        // Notify only when newer than lastRead and newer than the last notified
        if ((!lr || ch.lastMessageAt > lr) && (!notified || ch.lastMessageAt > notified)) {
          notifiedRef.current[ch.id] = ch.lastMessageAt;
          new Notification(tr(`# ${pick(ch, "name")} — 新着メッセージ`, `# ${pick(ch, "name")} — New message`), {
            body: tr("チャンネルに新しいメッセージがあります", "There is a new message in this channel"),
            icon: "/favicon.ico",
            tag: `ch-${ch.id}`,
          });
        }
      }

      // Check DMs for new messages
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
      // Ignore network errors and the like
    }
  }, [pathname, tr, pick]);

  useEffect(() => {
    const timer = setInterval(check, 3000);
    return () => clearInterval(timer);
  }, [check]);

  // The UI renders nothing (background functionality only)
  return null;
}
