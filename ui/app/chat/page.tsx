"use client";
import { useEffect, useState, useRef, useCallback } from "react";
import { AtSign, MessageSquare, Search } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { useLang } from "@/lib/i18n";

type Agent = { key: string; full_name: string; department: string; emoji: string };
type DmMessage = {
  id: string;
  role: "ceo" | "agent";
  agent?: string;
  department?: string;
  content: string;
  content_en?: string;
  createdAt: string;
};

// ─── Mention autocomplete input ────────────────────────────────────────────
function MentionInput({
  value, onChange, onSubmit, agents, placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  agents: Agent[];
  placeholder: string;
}) {
  const [suggestions, setSuggestions] = useState<(Agent | { key: "all"; full_name: "@all"; emoji: "📢"; department: "" })[]>([]);
  const [sugIdx, setSugIdx] = useState(0);
  const { tr, dept, pick } = useLang();
  const ref = useRef<HTMLTextAreaElement>(null);

  function handleChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const v = e.target.value;
    onChange(v);
    // Search the text after the @
    const before = v.slice(0, e.target.selectionStart ?? v.length);
    const m = before.match(/@(\S*)$/);
    if (m) {
      const q = m[1].toLowerCase();
      const allOption = { key: "all" as const, full_name: "@all" as const, emoji: "📢" as const, department: "" as const };
      const filtered = [
        ...("all".includes(q) || q === "" ? [allOption] : []),
        ...agents.filter(a =>
          a.key.toLowerCase().includes(q) || a.full_name.toLowerCase().includes(q)
        ),
      ];
      setSuggestions(filtered);
      setSugIdx(0);
    } else {
      setSuggestions([]);
    }
  }

  function insertMention(agent: Agent | { key: string; full_name: string; emoji: string; department: string }) {
    const ta = ref.current;
    if (!ta) return;
    const pos = ta.selectionStart ?? value.length;
    const before = value.slice(0, pos);
    const after = value.slice(pos);
    const atPos = before.lastIndexOf("@");
    const newVal = before.slice(0, atPos) + `@${agent.key} ` + after;
    onChange(newVal);
    setSuggestions([]);
    setTimeout(() => {
      ta.focus();
      const newPos = atPos + agent.key.length + 2;
      ta.setSelectionRange(newPos, newPos);
    }, 0);
  }

  function handleKey(e: React.KeyboardEvent) {
    if (suggestions.length > 0) {
      if (e.key === "ArrowDown") { e.preventDefault(); setSugIdx(i => Math.min(i + 1, suggestions.length - 1)); return; }
      if (e.key === "ArrowUp")   { e.preventDefault(); setSugIdx(i => Math.max(i - 1, 0)); return; }
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); insertMention(suggestions[sugIdx]); return; }
      if (e.key === "Escape") { setSuggestions([]); return; }
    }
    if (e.key === "Enter" && !e.shiftKey && suggestions.length === 0) {
      e.preventDefault();
      onSubmit();
    }
  }

  return (
    <div className="relative flex-1">
      {suggestions.length > 0 && (
        <div className="absolute bottom-full left-0 mb-2 w-64 max-h-72 overflow-auto bg-raised border border-line rounded-[14px] shadow-2xl p-1 z-10">
          {suggestions.map((s, i) => (
            <button
              key={s.key}
              onMouseDown={e => { e.preventDefault(); insertMention(s); }}
              className={`w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-[10px] text-sm transition-colors ${
                i === sugIdx ? "bg-neon text-ink" : "text-soft hover:bg-hover hover:text-fg"
              }`}
            >
              {s.key === "all" ? (
                <span aria-hidden="true" className="w-7 h-7 shrink-0 rounded-full flex items-center justify-center border border-line-strong bg-raised text-neon">
                  <AtSign className="w-3.5 h-3.5" />
                </span>
              ) : (
                <Avatar name={s.full_name} size="sm" />
              )}
              <span className="font-semibold truncate">{s.key === "all" ? tr("all（全員）", "all (everyone)") : pick(s, "full_name")}</span>
              {s.department && (
                <span className={`font-mono text-[10px] uppercase tracking-[0.08em] ml-auto shrink-0 ${i === sugIdx ? "text-ink/70" : "text-dim"}`}>{dept(s.department)}</span>
              )}
            </button>
          ))}
        </div>
      )}
      <textarea
        ref={ref}
        value={value}
        onChange={handleChange}
        onKeyDown={handleKey}
        placeholder={placeholder}
        aria-label={placeholder}
        data-testid="message-input"
        rows={2}
        className="block w-full bg-panel border border-line text-fg text-sm leading-relaxed rounded-[14px] px-4 py-2.5 placeholder:text-dim focus:outline-none focus:border-neon transition-colors resize-none"
      />
    </div>
  );
}

// ─── DM chat panel ────────────────────────────────────────────
function DmPanel({ agent, allAgents, onBack }: { agent: Agent; allAgents: Agent[]; onBack: () => void }) {
  const [messages, setMessages] = useState<DmMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const { tr, pick, dept, locale } = useLang();
  const bottomRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    fetch(`/api/dm/${encodeURIComponent(agent.key)}`)
      .then(r => r.json()).then(m => { if (Array.isArray(m)) setMessages(m); }).catch(() => { /* keep showing what we have; next poll retries */ });
  }, [agent.key]);

  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  async function send() {
    if (!input.trim() || sending) return;
    setSending(true);
    const res = await fetch(`/api/dm/${encodeURIComponent(agent.key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: input.trim() }),
    }).catch(() => null);
    // Keep the draft when the message was not accepted (e.g. the read-only demo).
    if (res?.ok) setInput("");
    setSending(false);
    load();
  }

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 md:px-6 py-4 md:py-5 border-b border-line flex items-center gap-3 md:gap-4 flex-shrink-0">
        <button type="button" onClick={onBack} aria-label={tr("社員一覧に戻る", "Back to employees")} data-testid="mobile-back"
          className="md:hidden w-8 h-8 -ml-1 flex items-center justify-center rounded-lg text-soft hover:text-neon transition-colors">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <Avatar name={agent.full_name} size="lg" />
        <div className="min-w-0">
          <p className="text-fg font-bold text-2xl tracking-tight leading-none truncate">{pick(agent, "full_name")}</p>
          <p className="label-mono text-[11px] text-dim mt-2">{dept(agent.department)}</p>
        </div>
      </div>

      <div className="flex-1 overflow-auto px-3 md:px-6 py-4 space-y-0.5">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <Avatar name={agent.full_name} size="lg" className="mb-4" />
            <p className="text-fg font-semibold text-sm">{tr(`${pick(agent, "full_name")} への直接メッセージ`, `Direct message with ${pick(agent, "full_name")}`)}</p>
            <p className="text-dim text-xs mt-1">{tr("送信すると inbox に届き、社員が対応して返信します", "Messages go to their inbox; the employee will handle it and reply")}</p>
          </div>
        ) : (
          messages.map(msg => {
            const isCeo = msg.role === "ceo";
            const name = isCeo ? "CEO" : (msg.agent || pick(agent, "full_name"));
            const msgDept = isCeo ? "" : (msg.department || agent.department);
            return (
              <div key={msg.id} className={`flex gap-3 py-2 pl-3 pr-3 rounded-[10px] border-l-2 transition-colors hover:bg-hover ${
                isCeo ? "border-neon" : "border-transparent"
              }`}>
                <Avatar name={isCeo ? "CEO" : (msg.agent || agent.full_name)} highlight={isCeo} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-sm font-semibold text-fg">{name}</span>
                    {msgDept && <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-dim">{dept(msgDept)}</span>}
                    <span className="font-mono text-[11px] text-dim">
                      {new Date(msg.createdAt).toLocaleString(locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                    </span>
                  </div>
                  <p className="mt-0.5 text-sm text-fg/90 leading-relaxed whitespace-pre-wrap break-words">{pick(msg, "content")}</p>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <div className="border-t border-line px-3 md:px-6 py-3 md:py-4">
        <div className="flex gap-2 items-end">
          <MentionInput
            value={input}
            onChange={setInput}
            onSubmit={send}
            agents={allAgents}
            placeholder={tr(`${pick(agent, "full_name")} へメッセージ... (@でメンション / Enter送信)`, `Message ${pick(agent, "full_name")}... (@ to mention / Enter to send)`)}
          />
          <button
            onClick={send}
            disabled={sending || !input.trim()}
            className="bg-neon hover:bg-neon-hover disabled:opacity-40 text-ink px-5 py-2.5 rounded-[14px] text-sm font-semibold transition-colors flex-shrink-0"
          >
            {sending ? "…" : tr("送信", "Send")}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Main page ─────────────────────────────────────────────────
export default function ChatPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [selected, setSelected] = useState<Agent | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const { tr, dept, pick } = useLang();

  useEffect(() => {
    fetch("/api/roster").then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then(a => setAgents(Array.isArray(a) ? a : []))
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, []);

  const filtered = agents.filter(a =>
    a.full_name.includes(search) || a.key.includes(search) || a.department.includes(search) || dept(a.department).toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="flex flex-1 min-h-0 overflow-hidden">
      {/* Employee list (on mobile it gives way to the conversation once someone is picked) */}
      <div className={`w-full md:w-72 flex-shrink-0 md:border-r border-line flex flex-col min-h-0 ${selected ? "max-md:hidden" : ""}`}>
        <div className="px-5 pt-6 pb-4 border-b border-line">
          <h1 className="page-title text-[40px] font-bold tracking-tight text-fg mb-5">{tr("チャット", "Chat")}</h1>
          <div className="flex items-center gap-2 bg-panel border border-line rounded-[14px] px-3 py-2 focus-within:border-neon transition-colors">
            <Search className="w-4 h-4 text-dim shrink-0" aria-hidden="true" />
            <input
              type="search"
              aria-label={tr("社員を検索", "Search employees")}
              placeholder={tr("社員を検索...", "Search employees...")}
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full bg-transparent text-fg text-sm placeholder:text-dim focus:outline-none"
            />
          </div>
        </div>
        <div className="flex-1 overflow-auto p-3 space-y-2">
          {loading && <p role="status" className="label-mono text-[11px] text-dim p-2">{tr("読み込み中...", "Loading...")}</p>}
          {failed && <p role="alert" className="text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">{tr("社員一覧を読み込めませんでした。", "Couldn't load employees.")}</p>}
          {!loading && !failed && filtered.length === 0 && (
            <p className="text-dim text-sm p-2">{tr(`「${search}」に一致する社員はいません`, `No employees match "${search}"`)}</p>
          )}
          {filtered.map(agent => (
            <button
              key={agent.key}
              onClick={() => setSelected(agent)}
              data-active={selected?.key === agent.key ? "true" : undefined}
              className="w-full text-left px-3 py-2.5 bg-panel border border-line rounded-[14px] card-glow flex items-center gap-3"
            >
              <Avatar name={agent.full_name} highlight={selected?.key === agent.key} />
              <div className="min-w-0">
                <p className="text-fg text-sm font-semibold truncate">{pick(agent, "full_name")}</p>
                <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-dim truncate">{dept(agent.department)}</p>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Chat area */}
      <div className={`flex-1 min-w-0 overflow-hidden ${selected ? "" : "max-md:hidden"}`}>
        {selected ? (
          <DmPanel agent={selected} allAgents={agents} onBack={() => setSelected(null)} />
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-center px-6">
            <MessageSquare className="w-12 h-12 text-neon mb-4" aria-hidden="true" />
            <p className="text-soft">{tr("社員を選んでメッセージを送ってください", "Pick an employee to send a message")}</p>
            <p className="text-dim text-sm mt-2">{tr("@メンションで複数人に通知、@all で全員に", "@mention to notify several people, @all for everyone")}</p>
          </div>
        )}
      </div>
    </div>
  );
}
