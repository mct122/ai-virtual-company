"use client";
import { useState, type RefObject } from "react";
import { useLang } from "@/lib/i18n";
import type { Agent } from "./types";

export const MENTION_RE = /@([\w぀-鿿゠-ヿ]+)/g;

/**
 * @-mention picker state for the channel composer: which candidates to offer, the highlighted row,
 * and inserting the chosen key at the cursor.
 */
export function useMentions({ agents, channelMembers, value, setValue, textareaRef }: {
  agents: Agent[];
  channelMembers?: string[];
  value: string;
  setValue: (v: string) => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const { tr } = useLang();
  const [mentionQuery, setMentionQuery] = useState("");
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionIdx, setMentionIdx] = useState(0);

  const allOptions = [
    { key: "all", full_name: tr("all（全員）", "all (everyone)"), emoji: "📢", department: "" },
    ...agents,
  ];

  // members=[] means before kickoff: no mention candidates
  // members=["all"]: everyone
  // members=[specific names]: only those members
  const filteredByMember = !channelMembers
    ? allOptions
    : channelMembers.includes("all")
      ? allOptions
      : channelMembers.length === 0
        ? []
        : allOptions.filter(a => a.key === "all" || channelMembers.includes(a.key));

  const mentionOptions = mentionQuery
    ? filteredByMember.filter(a =>
        a.full_name.toLowerCase().includes(mentionQuery.toLowerCase()) ||
        a.key.toLowerCase().includes(mentionQuery.toLowerCase()) ||
        a.key.includes(mentionQuery)
      )
    : filteredByMember;

  /** Open / close the picker from the text before the cursor. */
  function detectMention(val: string, cursor: number) {
    const match = val.slice(0, cursor).match(/@([\w぀-鿿゠-ヿ]*)$/);
    if (match) { setMentionQuery(match[1]); setMentionOpen(true); setMentionIdx(0); }
    else setMentionOpen(false);
  }

  function insertMention(agent: { key: string }) {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const cursor = textarea.selectionStart;
    const before = value.slice(0, cursor).replace(/@[\w぀-鿿゠-ヿ]*$/, `@${agent.key} `);
    const after = value.slice(cursor);
    setValue(before + after);
    setMentionOpen(false);
    setTimeout(() => { textarea.focus(); textarea.selectionStart = textarea.selectionEnd = before.length; }, 0);
  }

  /** Keyboard navigation inside the open picker. Returns true when the key was handled. */
  function handleMentionKey(e: React.KeyboardEvent<HTMLTextAreaElement>): boolean {
    if (!mentionOpen) return false;
    if (e.key === "ArrowDown") { e.preventDefault(); setMentionIdx(i => Math.min(i + 1, mentionOptions.length - 1)); return true; }
    if (e.key === "ArrowUp") { e.preventDefault(); setMentionIdx(i => Math.max(i - 1, 0)); return true; }
    if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); if (mentionOptions[mentionIdx]) insertMention(mentionOptions[mentionIdx]); return true; }
    if (e.key === "Escape") { setMentionOpen(false); return true; }
    return false;
  }

  return { mentionOpen, mentionOptions, mentionIdx, detectMention, insertMention, handleMentionKey };
}
