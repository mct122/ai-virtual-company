"use client";
import { useCallback, useEffect, useState } from "react";
import type { AgentStatusMap } from "@/lib/agent-status";
import { safeDecode } from "./unread";
import type { DmSummary, SidebarAgent, SidebarChannel } from "./types";

const SIDEBAR_POLL_MS = 5_000; // サイドバーのポーリング間隔（ms）
const COLLAPSED_KEY = "vc_collapsed";

function loadCollapsed(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem(COLLAPSED_KEY) || "{}"); } catch { return {}; }
}

/** Which sidebar sections are folded, remembered in localStorage. */
export function useCollapsedSections() {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  useEffect(() => { setCollapsed(loadCollapsed()); }, []);

  function toggleSection(key: string) {
    setCollapsed(prev => {
      const next = { ...prev, [key]: !prev[key] };
      try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }

  return { collapsed, toggleSection };
}

/**
 * Channels, roster, DM summary and agent status for the sidebar: refreshed on server-sent
 * "update" events, with polling as the fallback. Also keeps the open channel / DM marked as read.
 */
export function useSidebarData(pathname: string) {
  const [channels, setChannels] = useState<SidebarChannel[]>([]);
  const [agents, setAgents] = useState<SidebarAgent[]>([]);
  const [dmSummary, setDmSummary] = useState<DmSummary>({});
  const [statuses, setStatuses] = useState<AgentStatusMap>({});
  // Unread dots read localStorage directly; this state only triggers a re-render when it changes.
  const [, setLastRead] = useState<Record<string, string>>({});

  const refreshLastRead = useCallback(() => {
    try { setLastRead(JSON.parse(localStorage.getItem("vc_lastRead") || "{}")); } catch {}
  }, []);

  const fetchData = useCallback(async () => {
    const [chs, dmS, st] = await Promise.all([
      fetch("/api/channels").then(r => r.json()).catch(() => []),
      fetch("/api/dm").then(r => r.json()).catch(() => ({})),
      fetch("/api/agent-status").then(r => r.json()).catch(() => ({})),
    ]);
    // APIがエラーオブジェクトや非配列を返した場合の防御（TypeError防止）
    if (Array.isArray(chs)) setChannels(chs);
    if (dmS && typeof dmS === "object" && !Array.isArray(dmS)) setDmSummary(dmS);
    if (st && typeof st === "object" && !Array.isArray(st)) setStatuses(st);
    refreshLastRead();
  }, [refreshLastRead]);

  useEffect(() => {
    fetch("/api/roster").then(r => r.json()).then(a => { if (Array.isArray(a)) setAgents(a); }).catch(() => {});
    fetchData(); // 初回ロード

    let es: EventSource | null = null;
    let fallbackTimer: ReturnType<typeof setInterval> | null = null;
    // 再接続試行のタイムアウトID
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;

    function connectSSE() {
      es = new EventSource("/api/sse");

      // ファイル変化通知を受信したらデータを再取得
      es.addEventListener("update", () => {
        fetchData();
      });

      // SSE接続成功 → フォールバックのポーリングタイマーを停止
      es.addEventListener("connected", () => {
        if (fallbackTimer) {
          clearInterval(fallbackTimer);
          fallbackTimer = null;
        }
      });

      // ping は接続維持用なので特に何もしない

      es.onerror = () => {
        // SSE失敗 → ポーリングにフォールバック
        es?.close();
        es = null;
        if (!fallbackTimer) {
          fallbackTimer = setInterval(fetchData, SIDEBAR_POLL_MS);
        }
        // 5秒後に SSE 再接続を試みる
        reconnectTimeout = setTimeout(connectSSE, 5_000);
      };
    }

    if (typeof EventSource !== "undefined") {
      // SSE対応環境
      connectSSE();
    } else {
      // SSE非対応環境（古いブラウザ等）はポーリングにフォールバック
      fallbackTimer = setInterval(fetchData, SIDEBAR_POLL_MS);
    }

    return () => {
      es?.close();
      if (fallbackTimer) clearInterval(fallbackTimer);
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
    };
  }, [fetchData]);

  useEffect(() => { refreshLastRead(); }, [pathname, refreshLastRead]);

  // 現在開いているチャンネル/DMを既読としてlocalStorageに即時反映
  // （チャンネルページの3秒ポーリングを待たず、サイドバーのchannels更新(5秒)に合わせて書き込む）
  useEffect(() => {
    // 日本語チャンネル名/エージェント名がURLエンコードされる場合があるためデコードして使用
    const decoded = safeDecode(pathname);

    const chMatch = decoded.match(/^\/channels\/([^/]+)$/);
    if (chMatch) {
      const currentId = chMatch[1];
      const ch = channels.find(c => c.id === currentId);
      if (ch?.lastMessageAt) {
        try {
          const stored: Record<string, string> = JSON.parse(localStorage.getItem("vc_lastRead") || "{}");
          if (!stored[currentId] || new Date(ch.lastMessageAt) > new Date(stored[currentId])) {
            stored[currentId] = ch.lastMessageAt;
            localStorage.setItem("vc_lastRead", JSON.stringify(stored));
            setLastRead(prev => ({ ...prev, [currentId]: ch.lastMessageAt! }));
          }
        } catch {}
      }
      return;
    }
    const dmMatch = decoded.match(/^\/dm\/([^/]+)$/);
    if (dmMatch) {
      const agentKey = dmMatch[1];
      const s = dmSummary[agentKey];
      if (s?.lastMessageAt) {
        try {
          const stored: Record<string, string> = JSON.parse(localStorage.getItem("vc_lastRead") || "{}");
          const key = `dm_${agentKey}`;
          if (!stored[key] || new Date(s.lastMessageAt) > new Date(stored[key])) {
            stored[key] = s.lastMessageAt;
            localStorage.setItem("vc_lastRead", JSON.stringify(stored));
            setLastRead(prev => ({ ...prev, [key]: s.lastMessageAt }));
          }
        } catch {}
      }
    }
  }, [pathname, channels, dmSummary]);

  return { channels, setChannels, agents, dmSummary, statuses };
}
