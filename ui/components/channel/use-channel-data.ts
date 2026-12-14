"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { markRead } from "@/lib/chat-format";
import type { Agent, Channel, Message } from "./types";

const POLL_MS = 3_000; // Polling interval (ms)

const jsonPost = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

/** Channel metadata, roster, pins and local bookmarks for one channel. */
export function useChannelData(id: string) {
  const [channel, setChannel] = useState<Channel | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const [bookmarkedIds, setBookmarkedIds] = useState<string[]>([]);
  const [missingId, setMissingId] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/channels/${id}`)
      .then(r => {
        if (r.status === 404) { setMissingId(id); return null; }
        return r.ok ? r.json() : null;
      })
      .then(ch => setChannel(ch && typeof ch === "object" ? ch : null))
      .catch(() => setChannel(null));
    fetch("/api/roster").then(r => r.json()).then(a => { if (Array.isArray(a)) setAgents(a); }).catch(() => {});
    fetch(`/api/channels/${id}/pins`).then(r => r.json()).then(p => { if (Array.isArray(p)) setPinnedIds(p); }).catch(() => {});
    markRead(id, new Date().toISOString());
    // Load bookmarks
    try {
      const bm = JSON.parse(localStorage.getItem("vc_bookmarks") || "{}");
      setBookmarkedIds(bm[id] || []);
    } catch {}
  }, [id]);

  function toggleBookmark(msgId: string) {
    setBookmarkedIds(prev => {
      const next = prev.includes(msgId) ? prev.filter(b => b !== msgId) : [...prev, msgId];
      try {
        const bm = JSON.parse(localStorage.getItem("vc_bookmarks") || "{}");
        bm[id] = next;
        localStorage.setItem("vc_bookmarks", JSON.stringify(bm));
      } catch {}
      return next;
    });
  }

  async function togglePin(msgId: string, isPinned: boolean) {
    // Only reflect the change once the server accepted it (the read-only demo refuses).
    if (isPinned) {
      const res = await fetch(`/api/channels/${id}/pins`, jsonPost("DELETE", { msgId })).catch(() => null);
      if (res?.ok) setPinnedIds(prev => prev.filter(p => p !== msgId));
    } else {
      const res = await fetch(`/api/channels/${id}/pins`, jsonPost("POST", { msgId })).catch(() => null);
      if (res?.ok) setPinnedIds(prev => [msgId, ...prev.filter(p => p !== msgId)]);
    }
  }

  /** Drop a deleted message from the pin list. */
  function forgetPin(msgId: string) {
    setPinnedIds(prev => prev.filter(p => p !== msgId));
  }

  return {
    channel, setChannel, agents, pinnedIds, bookmarkedIds, channelMissing: missingId === id,
    toggleBookmark, togglePin, forgetPin,
  };
}

/** Polls the channel's messages, keeps the last-read marker current and scrolls to new ones. */
export function useChannelMessages(id: string) {
  const [messages, setMessages] = useState<Message[]>([]);
  // The channel whose messages have been loaded at least once (the skeleton shows until then).
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const lastCountRef = useRef(0);

  const loadMessages = useCallback(async () => {
    const data: Message[] | null = await fetch(`/api/channels/${id}/messages`)
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(d => (Array.isArray(d) ? d : null))
      .catch(() => null);
    setLoadedId(id);
    // Keep what we already show; surface the failure instead of a blank / misleading empty state.
    setLoadFailed(data === null);
    if (data === null) return;
    setMessages(data);
    const countChanged = data.length !== lastCountRef.current;
    lastCountRef.current = data.length;
    // Keep marking as read while the page is open (updating on every poll clears the unread badge reliably)
    markRead(id, data.length > 0 ? data[data.length - 1].createdAt : new Date().toISOString());
    if (countChanged) {
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    }
  }, [id]);

  useEffect(() => {
    lastCountRef.current = 0;
    loadMessages();
    const timer = setInterval(loadMessages, POLL_MS);
    return () => clearInterval(timer);
  }, [loadMessages]);

  return { messages, initialLoading: loadedId !== id, loadFailed, loadMessages, bottomRef };
}

export async function postJson(url: string, method: string, body: unknown) {
  return fetch(url, jsonPost(method, body)).catch(() => null);
}
