"use client";
import { useCallback, useEffect, useState } from "react";
import type { AgentStatusMap } from "@/lib/agent-status";
import { safeDecode } from "./unread";
import type { DmSummary, SidebarAgent, SidebarChannel } from "./types";

const SIDEBAR_POLL_MS = 5_000; // Sidebar polling interval (ms)
const COLLAPSED_KEY = "vc_collapsed";

// The 21-agent team list starts folded so the sidebar stays short; a visitor's own choice is remembered.
const DEFAULT_COLLAPSED: Record<string, boolean> = { dms: true };

function loadCollapsed(): Record<string, boolean> {
  try { return { ...DEFAULT_COLLAPSED, ...JSON.parse(localStorage.getItem(COLLAPSED_KEY) || "{}") }; } catch { return { ...DEFAULT_COLLAPSED }; }
}

/** Which sidebar sections are folded, remembered in localStorage. */
export function useCollapsedSections() {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(DEFAULT_COLLAPSED);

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
  // Open escalations (one file each in escalations/urgent|normal): the sidebar's escalation links are
  // red with a count only while this is above zero.
  const [openEscalations, setOpenEscalations] = useState(0);
  // False until the first channel list has arrived: the sidebar shows fixed-height placeholder rows
  // until then, so the sections below do not jump down when the list loads (layout shift).
  const [channelsLoaded, setChannelsLoaded] = useState(false);
  // Unread dots read localStorage directly; this state only triggers a re-render when it changes.
  const [, setLastRead] = useState<Record<string, string>>({});

  const refreshLastRead = useCallback(() => {
    try { setLastRead(JSON.parse(localStorage.getItem("vc_lastRead") || "{}")); } catch {}
  }, []);

  const fetchData = useCallback(async () => {
    const [chs, dmS, st, esc] = await Promise.all([
      fetch("/api/channels").then(r => r.json()).catch(() => []),
      fetch("/api/dm").then(r => r.json()).catch(() => ({})),
      fetch("/api/agent-status").then(r => r.json()).catch(() => ({})),
      fetch("/api/escalations").then(r => r.json()).catch(() => null),
    ]);
    // Guard against the API returning an error object or a non-array (prevents TypeError)
    if (Array.isArray(chs)) setChannels(chs);
    setChannelsLoaded(true);
    if (dmS && typeof dmS === "object" && !Array.isArray(dmS)) setDmSummary(dmS);
    if (st && typeof st === "object" && !Array.isArray(st)) setStatuses(st);
    setOpenEscalations(Array.isArray(esc) ? esc.length : 0);
    refreshLastRead();
  }, [refreshLastRead]);

  useEffect(() => {
    fetch("/api/roster").then(r => r.json()).then(a => { if (Array.isArray(a)) setAgents(a); }).catch(() => {});
    fetchData(); // Initial load

    let es: EventSource | null = null;
    let fallbackTimer: ReturnType<typeof setInterval> | null = null;
    // Timeout ID for the reconnect attempt
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;

    function connectSSE() {
      es = new EventSource("/api/sse");

      // Refetch data when a file-change notification arrives
      es.addEventListener("update", () => {
        fetchData();
      });

      // SSE connected: stop the fallback polling timer
      es.addEventListener("connected", () => {
        if (fallbackTimer) {
          clearInterval(fallbackTimer);
          fallbackTimer = null;
        }
      });

      // ping only keeps the connection alive, so do nothing

      es.onerror = () => {
        // SSE failed: fall back to polling
        es?.close();
        es = null;
        if (!fallbackTimer) {
          fallbackTimer = setInterval(fetchData, SIDEBAR_POLL_MS);
        }
        // Try to reconnect SSE after 5 seconds
        reconnectTimeout = setTimeout(connectSSE, 5_000);
      };
    }

    if (typeof EventSource !== "undefined") {
      // Environment with SSE support
      connectSSE();
    } else {
      // Environments without SSE (e.g. old browsers) fall back to polling
      fallbackTimer = setInterval(fetchData, SIDEBAR_POLL_MS);
    }

    return () => {
      es?.close();
      if (fallbackTimer) clearInterval(fallbackTimer);
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
    };
  }, [fetchData]);

  useEffect(() => { refreshLastRead(); }, [pathname, refreshLastRead]);

  // Immediately write the currently open channel/DM to localStorage as read
  // (Write in step with the sidebar channels refresh (5s) instead of waiting for the channel page's 3s polling)
  useEffect(() => {
    // Japanese channel/agent names may be URL-encoded, so decode before use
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

  return { channels, setChannels, channelsLoaded, agents, dmSummary, statuses, openEscalations };
}
