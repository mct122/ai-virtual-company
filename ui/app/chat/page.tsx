"use client";
import { useEffect, useState, useRef, useCallback } from "react";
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

const DEPT_COLORS: Record<string, string> = {
  秘書: "text-neon", PM: "text-neon", 開発: "text-cyan-400",
  インフラ: "text-orange-400", リサーチ: "text-green-400", マーケ: "text-pink-400",
  データ分析: "text-yellow-400", 経理: "text-emerald-400", 法務: "text-red-400",
  個人サポート: "text-teal-400", QA: "text-neon",
};

// ─── メンション補完入力 ────────────────────────────────────────────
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
    // @ の後のテキストを検索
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
    <div className="relative">
      {suggestions.length > 0 && (
        <div className="absolute bottom-full left-0 mb-2 w-56 bg-neutral-800 border border-neutral-700 rounded-xl shadow-xl overflow-hidden z-10">
          {suggestions.map((s, i) => (
            <button
              key={s.key}
              onMouseDown={e => { e.preventDefault(); insertMention(s); }}
              className={`w-full text-left flex items-center gap-2 px-3 py-2 text-sm transition-colors ${
                i === sugIdx ? "bg-neon text-ink" : "text-neutral-200 hover:bg-neutral-700"
              }`}
            >
              <span>{s.emoji}</span>
              <span className="font-medium">{s.key === "all" ? tr("all（全員）", "all (everyone)") : pick(s, "full_name")}</span>
              {s.department && <span className="text-xs opacity-60 ml-auto">{dept(s.department)}</span>}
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
        rows={2}
        className="w-full bg-neutral-800 border border-neutral-700 text-white text-sm rounded-xl px-4 py-2.5 placeholder-neutral-600 focus:outline-none focus:border-neon resize-none"
      />
    </div>
  );
}

// ─── DM チャットパネル ────────────────────────────────────────────
function DmPanel({ agent, allAgents }: { agent: Agent; allAgents: Agent[] }) {
  const [messages, setMessages] = useState<DmMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const { tr, pick, dept, locale } = useLang();
  const bottomRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    fetch(`/api/dm/${encodeURIComponent(agent.key)}`)
      .then(r => r.json()).then(setMessages);
  }, [agent.key]);

  useEffect(() => { load(); const t = setInterval(load, 5000); return () => clearInterval(t); }, [load]);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  async function send() {
    if (!input.trim() || sending) return;
    setSending(true);
    await fetch(`/api/dm/${encodeURIComponent(agent.key)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: input.trim() }),
    });
    setInput("");
    setSending(false);
    load();
  }

  return (
    <div className="flex flex-col h-full">
      <div className="px-5 py-4 border-b border-neutral-800 flex items-center gap-3 flex-shrink-0">
        <div className="w-9 h-9 rounded-full bg-neutral-800 flex items-center justify-center text-xl">{agent.emoji}</div>
        <div>
          <p className="text-white font-semibold text-sm">{pick(agent, "full_name")}</p>
          <p className={`text-xs ${DEPT_COLORS[agent.department] || "text-neutral-500"}`}>{dept(agent.department)}</p>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-4 space-y-4">
        {messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <p className="text-3xl mb-3">{agent.emoji}</p>
            <p className="text-neutral-500 text-sm">{tr(`${pick(agent, "full_name")} への直接メッセージ`, `Direct message with ${pick(agent, "full_name")}`)}</p>
            <p className="text-neutral-700 text-xs mt-1">{tr("送信すると inbox に届き、社員が対応して返信します", "Messages go to their inbox; the employee will handle it and reply")}</p>
          </div>
        ) : (
          messages.map(msg => (
            <div key={msg.id} className={`flex flex-col gap-1 ${msg.role === "ceo" ? "items-end" : "items-start"}`}>
              {msg.role === "agent" && (
                <div className="flex items-center gap-1.5 ml-1">
                  <span className="text-sm">{agent.emoji}</span>
                  <p className={`text-xs font-medium ${DEPT_COLORS[msg.department || ""] || "text-neutral-400"}`}>{msg.agent}</p>
                </div>
              )}
              <div className={`max-w-[80%] rounded-2xl px-4 py-2.5 ${
                msg.role === "ceo"
                  ? "bg-neon text-ink rounded-tr-sm"
                  : "bg-neutral-800 text-neutral-200 rounded-tl-sm"
              }`}>
                <p className="text-sm leading-relaxed whitespace-pre-wrap">{pick(msg, "content")}</p>
              </div>
              <p className="text-neutral-700 text-xs px-1">
                {new Date(msg.createdAt).toLocaleString(locale, { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
              </p>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      <div className="border-t border-neutral-800 p-4">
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
            className="bg-neon hover:bg-neon-hover disabled:opacity-40 text-ink px-4 py-2.5 rounded-xl text-sm font-medium transition-colors flex-shrink-0"
          >
            {sending ? "…" : tr("送信", "Send")}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── メインページ ─────────────────────────────────────────────────
export default function ChatPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [selected, setSelected] = useState<Agent | null>(null);
  const [search, setSearch] = useState("");
  const { tr, dept, pick } = useLang();

  useEffect(() => {
    fetch("/api/roster").then(r => r.json()).then(setAgents);
  }, []);

  const filtered = agents.filter(a =>
    a.full_name.includes(search) || a.key.includes(search) || a.department.includes(search) || dept(a.department).toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Employee list */}
      <div className="w-64 flex-shrink-0 border-r border-neutral-800 flex flex-col">
        <div className="p-4 border-b border-neutral-800">
          <h2 className="text-lg font-bold text-white mb-3">{tr("チャット", "Chat")}</h2>
          <input
            type="text"
            placeholder={tr("社員を検索...", "Search employees...")}
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full bg-neutral-800 border border-neutral-700 text-white text-sm rounded-lg px-3 py-2 placeholder-neutral-600 focus:outline-none focus:border-neon"
          />
        </div>
        <div className="flex-1 overflow-auto">
          {filtered.map(agent => (
            <button
              key={agent.key}
              onClick={() => setSelected(agent)}
              className={`w-full text-left px-4 py-3 border-b border-neutral-800/50 hover:bg-neutral-800/40 transition-colors flex items-center gap-3 ${
                selected?.key === agent.key ? "bg-neutral-800/60" : ""
              }`}
            >
              <div className="w-9 h-9 rounded-full bg-neutral-800 flex items-center justify-center text-lg flex-shrink-0">
                {agent.emoji}
              </div>
              <div className="min-w-0">
                <p className="text-white text-sm font-medium truncate">{pick(agent, "full_name")}</p>
                <p className={`text-xs ${DEPT_COLORS[agent.department] || "text-neutral-500"}`}>{dept(agent.department)}</p>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Chat area */}
      <div className="flex-1 overflow-hidden">
        {selected ? (
          <DmPanel agent={selected} allAgents={agents} />
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-center">
            <p className="text-5xl mb-4">💬</p>
            <p className="text-neutral-500">{tr("社員を選んでメッセージを送ってください", "Pick an employee to send a message")}</p>
            <p className="text-neutral-700 text-sm mt-2">{tr("@メンションで複数人に通知、@all で全員に", "@mention to notify several people, @all for everyone")}</p>
          </div>
        )}
      </div>
    </div>
  );
}
