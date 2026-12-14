"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { markRead } from "@/lib/chat-format";
import type { Agent, DmMessage } from "./types";
import { useInitialAgent } from "./initial-agent";

const POLL_MS = 3_000; // Polling interval (ms)

/** The DM partner from the roster (null until known), and whether the URL names nobody. */
export function useDmAgent(employee: string) {
  const initial = useInitialAgent();
  const [agentInfo, setAgentInfo] = useState<Agent | null>(initial?.key === employee ? initial : null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [missingKey, setMissingKey] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/roster").then(r => r.json()).then((allAgents: Agent[]) => {
      if (!Array.isArray(allAgents)) return;
      setAgents(allAgents);
      const found = allAgents.find(a => a.key === employee) ?? null;
      setAgentInfo(found);
      setMissingKey(found === null ? employee : null);
    }).catch(() => { /* keep the page usable; the header falls back to the URL name */ });
    // Mark this DM as read
    markRead(`dm_${employee}`, new Date().toISOString());
  }, [employee]);

  return { agentInfo, agents, agentMissing: missingKey === employee };
}

/** Polls the DM thread, keeps the last-read marker current and scrolls to new messages. */
export function useDmMessages(employee: string) {
  const [messages, setMessages] = useState<DmMessage[]>([]);
  // The DM whose messages have been fetched at least once (the skeleton shows until then).
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const lastCountRef = useRef(0);

  const loadMessages = useCallback(async () => {
    const data: DmMessage[] = await fetch(`/api/dm/${employee}`)
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .catch(() => null);
    if (data === null) {
      setLoadedFor(employee); // Clear the initial loading state on error too (avoids infinite loading)
      return;
    }
    setMessages(data);
    setLoadedFor(employee);
    const countChanged = data.length !== lastCountRef.current;
    lastCountRef.current = data.length;
    // Keep marking as read while the page is open
    markRead(`dm_${employee}`, data.length > 0 ? data[data.length - 1].createdAt : new Date().toISOString());
    if (countChanged) {
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    }
  }, [employee]);

  useEffect(() => {
    lastCountRef.current = 0;
    loadMessages();
    const timer = setInterval(loadMessages, POLL_MS);
    return () => clearInterval(timer);
  }, [loadMessages]);

  return { messages, initialLoading: loadedFor !== employee, loadMessages, bottomRef };
}
