"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { MessageSquare, Send } from "lucide-react";
import { useLang } from "@/lib/i18n";
import { Avatar } from "@/components/avatar";
import { MentionInput } from "./mention-input";
import { POLL_MS, type AgentItem, type ChatMessage } from "./types";

export function ChatPanel({ projectName }: { projectName: string }) {
  const { tr, pick, dept, locale } = useLang();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [agents, setAgents] = useState<AgentItem[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    fetch(`/api/projects/${encodeURIComponent(projectName)}/chat`).then(r => r.json()).then(m => { if (Array.isArray(m)) setMessages(m); }).catch(() => { /* next poll retries */ });
  }, [projectName]);

  useEffect(() => { load(); const t = setInterval(load, POLL_MS); return () => clearInterval(t); }, [load]);
  useEffect(() => { fetch("/api/roster").then(r => r.json()).then(a => { if (Array.isArray(a)) setAgents(a); }).catch(() => {}); }, []);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  async function send(mentions: string[]) {
    if (!input.trim() || sending) return;
    setSending(true);
    const res = await fetch(`/api/projects/${encodeURIComponent(projectName)}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: input.trim(), mentions }),
    }).catch(() => null);
    // Keep the draft when the message was not accepted (e.g. the read-only demo).
    if (res?.ok) setInput("");
    setSending(false); load();
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-auto px-3 md:px-6 py-4 space-y-1">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <MessageSquare size={32} className="text-dim mb-3" aria-hidden="true" />
            <p className="text-soft text-sm">{tr("プロジェクトへの指示を入力してください", "Enter instructions for the project")}</p>
            <p className="text-dim text-xs mt-1">{tr("@名前 でメンション、@all で全員に通知 / 社員が返信します", "@name to mention, @all to notify everyone / employees will reply")}</p>
          </div>
        ) : messages.map(msg => (
          <div key={msg.id} className={`flex items-start gap-3 py-3 pr-2 border-l-2 pl-4 ${
            msg.role === "ceo" ? "border-neon" : "border-transparent"
          }`}>
            <Avatar name={msg.role === "ceo" ? "CEO" : msg.agent} highlight={msg.role === "ceo"} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="font-sans font-semibold text-sm text-fg">{msg.role === "ceo" ? "CEO" : msg.agent}</span>
                {msg.role === "agent" && (
                  <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-dim">
                    {tr("（", " (")}{dept(msg.department)}{tr("）", ")")}
                  </span>
                )}
                <span className="font-mono text-[11px] text-dim ml-auto">
                  {new Date(msg.createdAt).toLocaleString(locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                </span>
              </div>
              {msg.mentions && msg.mentions.length > 0 && (
                <p className="font-mono text-xs text-neon mt-0.5">
                  {msg.mentions.map(m => `@${m}`).join(" ")}
                </p>
              )}
              <p className="text-sm text-soft leading-relaxed whitespace-pre-wrap mt-0.5">{pick(msg, "content")}</p>
            </div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <div className="border-t border-line px-3 md:px-6 py-3 md:py-4">
        <div className="flex gap-2 items-end">
          <MentionInput value={input} onChange={setInput} onSubmit={send} agents={agents}
            placeholder={tr("@名前 でメンション、@all で全員 / Enter で送信", "@name to mention, @all for everyone / Enter to send")} />
          <button onClick={() => send([...[...input.matchAll(/@(\S+)/g)].map(m => m[1])])}
            disabled={sending || !input.trim()}
            className="bg-neon hover:bg-neon-hover disabled:opacity-40 text-ink px-4 py-2.5 rounded-[14px] text-sm font-semibold transition-colors flex-shrink-0 flex items-center gap-1.5">
            <Send size={14} aria-hidden="true" />
            {sending ? "…" : tr("送信", "Send")}
          </button>
        </div>
      </div>
    </div>
  );
}
