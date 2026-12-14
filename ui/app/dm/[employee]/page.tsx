"use client";
import { useEffect, useRef, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import { MsgContent } from "@/components/msg-content";
import { useLang } from "@/lib/i18n";

type Attachment = { url: string; name: string; type: string; size: number };
type PendingFile = { id: string; file: File; preview: string | null };

type DmMessage = {
  id: string;
  role: "ceo" | "agent";
  agent?: string;
  emoji?: string;
  department?: string;
  content: string;
  content_en?: string;
  attachments?: Attachment[];
  createdAt: string;
  editedAt?: string;
};

type Agent = { key: string; full_name: string; emoji: string; department: string };

const POLL_MS = 3_000; // ポーリング間隔（ms）

function formatTime(iso: string, locale: string) {
  return new Date(iso).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
}
function formatDate(iso: string, locale: string) {
  return new Date(iso).toLocaleDateString(locale, { year: "numeric", month: "long", day: "numeric", weekday: "short" });
}
function isSameDay(a: string, b: string) {
  return new Date(a).toDateString() === new Date(b).toDateString();
}
function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}
function fileIcon(type: string) {
  if (type.startsWith("image/")) return "🖼";
  if (type === "application/pdf") return "📄";
  if (type.startsWith("text/")) return "📝";
  if (type.includes("spreadsheet") || type.includes("excel")) return "📊";
  if (type.includes("word") || type.includes("document")) return "📃";
  return "📎";
}

function AttachmentView({ attachments }: { attachments?: Attachment[] }) {
  if (!attachments?.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {attachments.map((att, i) => {
        if (att.type.startsWith("image/")) return (
          <a key={i} href={att.url} target="_blank" rel="noreferrer" className="block">
            <img src={att.url} alt={att.name}
              className="max-w-[280px] max-h-[200px] object-cover rounded-xl border border-[#2d2f33] hover:opacity-90 transition-opacity cursor-pointer" />
          </a>
        );
        return (
          <a key={i} href={att.url} target="_blank" rel="noreferrer"
            className="flex items-center gap-2 bg-[#0d1117] border border-[#2d2f33] rounded-lg px-3 py-2 hover:border-indigo-500 transition-colors max-w-[220px]">
            <span className="text-lg">{fileIcon(att.type)}</span>
            <div className="min-w-0">
              <p className="text-[#d4d8e0] text-xs truncate">{att.name}</p>
              <p className="text-[#5d6270] text-xs">{formatSize(att.size)}</p>
            </div>
          </a>
        );
      })}
    </div>
  );
}

function MessageBubble({ msg, agentInfo, agents, employee, onEdit, onDelete, searchQuery }: {
  msg: DmMessage; agentInfo: Agent | null; agents: Agent[]; employee: string;
  onEdit: (msg: DmMessage) => void; onDelete: (id: string) => void;
  searchQuery: string;
}) {
  const { tr, pick, dept: deptLabel, locale } = useLang();
  const isCeo = msg.role === "ceo";
  const emoji = msg.emoji || agentInfo?.emoji || "🤖";
  const name = isCeo ? "CEO" : (msg.agent || pick(agentInfo, "full_name") || tr("エージェント", "Agent"));
  const dept = msg.department || agentInfo?.department;
  const [menuOpen, setMenuOpen] = useState(false);
  const [hovered, setHovered] = useState(false);

  return (
    <div className={`flex gap-3 group ${isCeo ? "flex-row-reverse" : ""}`}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => { setHovered(false); setMenuOpen(false); }}>
      <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm flex-shrink-0 ${
        isCeo ? "bg-indigo-900/60 text-indigo-300 font-bold" : "bg-[#1e2028] text-lg"
      }`}>
        {isCeo ? "C" : emoji}
      </div>
      <div className={`max-w-[70%] flex flex-col gap-0.5 ${isCeo ? "items-end" : "items-start"}`}>
        <div className={`flex items-baseline gap-2 ${isCeo ? "flex-row-reverse" : ""}`}>
          <span className="text-[#9ea3b0] text-xs font-medium">{name}</span>
          {dept && <span className="text-[#5d6270] text-xs">{deptLabel(dept)}</span>}
          {hovered && <span className="text-[#3d4048] text-xs">{formatTime(msg.createdAt, locale)}</span>}
          {msg.editedAt && <span className="text-[#3d4048] text-xs italic">{tr("（編集済み）", "(edited)")}</span>}
        </div>
        {msg.content && (
          <div className={`px-3 py-2 rounded-2xl text-sm ${
            isCeo ? "bg-indigo-600 text-white rounded-tr-sm" : "bg-[#1a1d21] text-[#d4d8e0] rounded-tl-sm"
          }`}>
            <MsgContent content={pick(msg, "content")} query={searchQuery} agents={agents} />
          </div>
        )}
        <AttachmentView attachments={msg.attachments} />
      </div>

      {hovered && isCeo && (
        <div className={`flex-shrink-0 self-start mt-1 relative ${isCeo ? "order-first" : ""}`}>
          <button onClick={() => setMenuOpen(p => !p)}
            className="w-6 h-6 flex items-center justify-center rounded text-[#5d6270] hover:text-[#9ea3b0] hover:bg-[#2d2f33] text-xs transition-colors">
            ⋯
          </button>
          {menuOpen && (
            <div className="absolute top-7 right-0 bg-[#1a1d21] border border-[#2d2f33] rounded-xl shadow-2xl z-40 min-w-[130px] py-1">
              <button onClick={() => { onEdit(msg); setMenuOpen(false); }}
                className="w-full text-left px-3 py-1.5 text-sm text-[#9ea3b0] hover:bg-[#2d2f33] transition-colors flex items-center gap-2">
                <span>✏️</span> {tr("編集", "Edit")}
              </button>
              <button onClick={() => { onDelete(msg.id); setMenuOpen(false); }}
                className="w-full text-left px-3 py-1.5 text-sm text-red-400 hover:bg-[#2d2f33] transition-colors flex items-center gap-2">
                <span>🗑️</span> {tr("削除", "Delete")}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ConfirmModal({ message, onConfirm, onCancel }: {
  message: string; onConfirm: () => void; onCancel: () => void;
}) {
  const { tr } = useLang();
  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onCancel}>
      <div className="bg-[#1a1d21] border border-[#2d2f33] rounded-2xl p-5 w-72 shadow-2xl" onClick={e => e.stopPropagation()}>
        <p className="text-white text-sm mb-4">{message}</p>
        <div className="flex justify-end gap-2">
          <button onClick={onCancel} className="px-3 py-1.5 text-sm text-[#9ea3b0] hover:text-white transition-colors">{tr("キャンセル", "Cancel")}</button>
          <button onClick={onConfirm} className="px-4 py-1.5 text-sm bg-red-600 hover:bg-red-500 text-white rounded-lg transition-colors">{tr("削除", "Delete")}</button>
        </div>
      </div>
    </div>
  );
}

function EditModal({ msg, employee, onClose, onSaved }: {
  msg: DmMessage; employee: string; onClose: () => void; onSaved: () => void;
}) {
  const { tr } = useLang();
  const [text, setText] = useState(msg.content);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    if (!text.trim()) return;
    setSaving(true);
    const res = await fetch(`/api/dm/${employee}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ msgId: msg.id, content: text }),
    });
    const data = await res.json().catch(() => ({ ok: false }));
    setSaving(false);
    if (!data.ok) { setError(data.error || tr("保存できませんでした", "Couldn't save")); return; }
    onSaved();
    onClose();
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-[#1a1d21] border border-[#2d2f33] rounded-2xl p-5 w-[500px] max-w-[90vw] shadow-2xl" onClick={e => e.stopPropagation()}>
        <h3 className="text-white font-semibold mb-3 text-sm">{tr("メッセージを編集", "Edit message")}</h3>
        <textarea value={text} onChange={e => { setText(e.target.value); setError(""); }} rows={4}
          className="w-full bg-[#0d1117] border border-[#2d2f33] rounded-xl px-3 py-2 text-sm text-white resize-none focus:outline-none focus:border-indigo-500"
          onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(); } if (e.key === "Escape") onClose(); }}
          autoFocus />
        {error && <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2 mt-2">{error}</p>}
        <div className="flex justify-end gap-2 mt-3">
          <button onClick={onClose} className="px-3 py-1.5 text-sm text-[#9ea3b0] hover:text-white transition-colors">{tr("キャンセル", "Cancel")}</button>
          <button onClick={save} disabled={saving || !text.trim()}
            className="px-4 py-1.5 text-sm bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white rounded-lg transition-colors">
            {saving ? tr("保存中…", "Saving…") : tr("保存", "Save")}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function DmPage() {
  const { employee: _rawEmployee } = useParams<{ employee: string }>();
  const employee = decodeURIComponent(_rawEmployee);
  const { tr, pick, dept, locale } = useLang();
  const [messages, setMessages] = useState<DmMessage[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [agentInfo, setAgentInfo] = useState<Agent | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [input, setInput] = useState("");
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [editMsg, setEditMsg] = useState<DmMessage | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastCountRef = useRef(0);

  useEffect(() => {
    fetch("/api/roster").then(r => r.json()).then((allAgents: Agent[]) => {
      setAgents(allAgents);
      setAgentInfo(allAgents.find(a => a.key === employee) ?? null);
    });
    // このDMを既読にする
    try {
      const stored = JSON.parse(localStorage.getItem("vc_lastRead") || "{}");
      stored[`dm_${employee}`] = new Date().toISOString();
      localStorage.setItem("vc_lastRead", JSON.stringify(stored));
    } catch {}
  }, [employee]);

  const loadMessages = useCallback(async () => {
    const data: DmMessage[] = await fetch(`/api/dm/${employee}`)
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .catch(() => null);
    if (data === null) {
      setInitialLoading(false); // エラー時も初期ローディングは解除（無限ローディング防止）
      return;
    }
    setMessages(data);
    setInitialLoading(false);
    const countChanged = data.length !== lastCountRef.current;
    lastCountRef.current = data.length;
    // ページを開いている間は常に既読更新
    try {
      const lr = data.length > 0 ? data[data.length - 1].createdAt : new Date().toISOString();
      const stored = JSON.parse(localStorage.getItem("vc_lastRead") || "{}");
      stored[`dm_${employee}`] = lr;
      localStorage.setItem("vc_lastRead", JSON.stringify(stored));
    } catch {}
    if (countChanged) {
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    }
  }, [employee]);

  useEffect(() => {
    lastCountRef.current = 0;
    setInitialLoading(true);
    loadMessages();
    const timer = setInterval(loadMessages, POLL_MS);
    return () => clearInterval(timer);
  }, [loadMessages]);

  useEffect(() => {
    if (searchOpen) setTimeout(() => searchInputRef.current?.focus(), 50);
  }, [searchOpen]);

  function addFiles(files: FileList) {
    const newFiles: PendingFile[] = Array.from(files).map(f => ({
      id: `${Date.now()}-${Math.random()}`,
      file: f,
      preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : null,
    }));
    setPendingFiles(prev => [...prev, ...newFiles]);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  function removeFile(id: string) {
    setPendingFiles(prev => {
      const f = prev.find(p => p.id === id);
      if (f?.preview) URL.revokeObjectURL(f.preview);
      return prev.filter(p => p.id !== id);
    });
  }

  async function send() {
    if (sending || uploading || (!input.trim() && pendingFiles.length === 0)) return;
    setUploading(true);
    setUploadError("");
    const attachments: Attachment[] = [];
    try {
      for (const pf of pendingFiles) {
        const fd = new FormData();
        fd.append("file", pf.file);
        const res = await fetch("/api/upload", { method: "POST", body: fd });
        const data = await res.json().catch(() => ({ ok: false }));
        if (data.ok) {
          attachments.push({ url: data.url, name: data.name, type: data.type, size: data.size });
          if (pf.preview) URL.revokeObjectURL(pf.preview);
        } else {
          setUploadError(data.error || tr(`${pf.file.name} のアップロードに失敗しました`, `Failed to upload ${pf.file.name}`));
          setUploading(false);
          return;
        }
      }
    } catch {
      setUploadError(tr("ファイルのアップロードに失敗しました", "File upload failed"));
      setUploading(false);
      return;
    }
    setPendingFiles([]);
    setUploading(false);
    setSending(true);
    try {
      const res = await fetch(`/api/dm/${employee}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: input.trim(), attachments }),
      });
      const data = await res.json().catch(() => ({ ok: false }));
      if (!data.ok && !res.ok) {
        setUploadError(data.error || tr("メッセージの送信に失敗しました", "Failed to send message"));
        setSending(false);
        return;
      }
    } catch {
      setUploadError(tr("メッセージの送信に失敗しました", "Failed to send message"));
      setSending(false);
      return;
    }
    setInput("");
    setSending(false);
    loadMessages();
  }

  function handleDelete(msgId: string) {
    setDeleteConfirmId(msgId);
  }

  async function confirmDelete(msgId: string) {
    try {
      await fetch(`/api/dm/${employee}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ msgId }),
      });
    } catch {
      // 削除失敗はサイレントに扱う（モーダルを閉じてリロードで最新状態を表示）
    }
    setDeleteConfirmId(null);
    loadMessages();
  }

  const displayMessages = searchQuery
    ? messages.filter(m => {
        const q = searchQuery.toLowerCase();
        return m.content.toLowerCase().includes(q) || pick(m, "content").toLowerCase().includes(q);
      })
    : messages;

  const busy = sending || uploading;

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex-shrink-0 px-6 py-3 border-b border-[#1e2028] flex items-center gap-3">
        <div className="w-8 h-8 rounded-full bg-[#1e2028] flex items-center justify-center text-lg flex-shrink-0">
          {agentInfo?.emoji ?? "🤖"}
        </div>
        <div>
          <h1 className="text-white font-bold text-sm leading-none">{pick(agentInfo, "full_name") || employee}</h1>
          {agentInfo?.department && <p className="text-[#5d6270] text-xs mt-0.5">{dept(agentInfo.department)}</p>}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span className="flex items-center gap-1.5 text-xs text-green-400">
            <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
            {tr("オンライン", "Online")}
          </span>
          <button onClick={() => { setSearchOpen(p => !p); if (searchOpen) setSearchQuery(""); }}
            className={`w-7 h-7 flex items-center justify-center rounded-lg transition-colors text-sm ${
              searchOpen ? "bg-indigo-600/20 text-indigo-400" : "text-[#5d6270] hover:text-[#9ea3b0] hover:bg-[#2d2f33]"
            }`}
            title={tr("メッセージを検索", "Search messages")} aria-label={tr("メッセージを検索", "Search messages")}>
            🔍
          </button>
        </div>
      </div>

      {/* 検索バー */}
      {searchOpen && (
        <div className="flex-shrink-0 px-6 py-2 border-b border-[#1e2028] bg-[#0d1117]">
          <div className="flex items-center gap-2 bg-[#1a1d21] border border-indigo-500/50 rounded-xl px-3 py-1.5">
            <span className="text-[#5d6270] text-sm">🔍</span>
            <input ref={searchInputRef} type="text" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
              placeholder={tr("メッセージを検索…", "Search messages…")}
              className="flex-1 bg-transparent text-sm text-white placeholder-[#5d6270] focus:outline-none"
              onKeyDown={e => { if (e.key === "Escape") { setSearchOpen(false); setSearchQuery(""); } }}
            />
            {searchQuery && <span className="text-[#5d6270] text-xs">{tr(`${displayMessages.length}件`, `${displayMessages.length} results`)}</span>}
            {searchQuery && <button onClick={() => setSearchQuery("")} className="text-[#5d6270] hover:text-white text-sm">×</button>}
          </div>
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-1">
        {initialLoading ? (
          <div className="space-y-4 pt-4">
            {[...Array(4)].map((_, i) => (
              <div key={i} className={`flex gap-3 ${i % 3 === 2 ? "flex-row-reverse" : ""}`}>
                <div className="w-8 h-8 rounded-full bg-[#1e2028] flex-shrink-0 animate-pulse" />
                <div className="space-y-1.5 max-w-[60%]">
                  <div className="h-2.5 w-20 bg-[#1e2028] rounded animate-pulse" />
                  <div className={`h-8 bg-[#1e2028] rounded-2xl animate-pulse ${i % 2 === 0 ? "w-48" : "w-64"}`} />
                </div>
              </div>
            ))}
          </div>
        ) : displayMessages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center text-[#5d6270]">
            {searchQuery
              ? <><div className="text-4xl mb-3">🔍</div><p className="text-[#9ea3b0]">{tr(`「${searchQuery}」に一致するメッセージはありません`, `No messages match "${searchQuery}"`)}</p></>
              : <><div className="text-4xl mb-3">{agentInfo?.emoji ?? "🤖"}</div>
                  <p className="font-semibold text-[#9ea3b0]">{tr(`${pick(agentInfo, "full_name") || employee} へのDM`, `DM with ${pick(agentInfo, "full_name") || employee}`)}</p>
                  <p className="text-sm mt-1">{tr("メッセージを送って直接やり取りしましょう", "Send a message to start a direct conversation")}</p></>
            }
          </div>
        ) : (
          displayMessages.map((msg, i) => {
            const prev = displayMessages[i - 1];
            const showDate = !prev || !isSameDay(prev.createdAt, msg.createdAt);
            return (
              <div key={msg.id}>
                {showDate && (
                  <div className="flex items-center gap-3 my-4">
                    <div className="flex-1 h-px bg-[#1e2028]" />
                    <span className="text-[#5d6270] text-xs">{formatDate(msg.createdAt, locale)}</span>
                    <div className="flex-1 h-px bg-[#1e2028]" />
                  </div>
                )}
                <div className="py-0.5">
                  <MessageBubble
                    msg={msg} agentInfo={agentInfo} agents={agents} employee={employee}
                    onEdit={setEditMsg} onDelete={handleDelete}
                    searchQuery={searchQuery}
                  />
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="flex-shrink-0 px-6 py-4 border-t border-[#1e2028]">
        {pendingFiles.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-2 px-1">
            {pendingFiles.map(pf => (
              <div key={pf.id} className="relative group flex-shrink-0">
                {pf.preview ? (
                  <img src={pf.preview} alt={pf.file.name} className="w-16 h-16 object-cover rounded-xl border border-[#2d2f33]" />
                ) : (
                  <div className="flex items-center gap-1.5 bg-[#1a1d21] border border-[#2d2f33] rounded-lg px-2.5 py-2 max-w-[140px]">
                    <span className="text-sm">{fileIcon(pf.file.type)}</span>
                    <span className="text-[#9ea3b0] text-xs truncate">{pf.file.name}</span>
                  </div>
                )}
                <button onClick={() => removeFile(pf.id)}
                  className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-[#3d4048] hover:bg-red-500 rounded-full text-white text-xs flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all leading-none">
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-end gap-2 bg-[#1a1d21] border border-[#2d2f33] rounded-xl px-3 py-2 focus-within:border-indigo-500 transition-colors">
          <button onClick={() => fileInputRef.current?.click()} disabled={busy}
            className="flex-shrink-0 text-[#5d6270] hover:text-[#9ea3b0] transition-colors pb-1.5 disabled:opacity-40"
            title={tr("ファイルを添付", "Attach file")} aria-label={tr("ファイルを添付", "Attach file")}>
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
            </svg>
          </button>
          <textarea
            value={input} onChange={e => setInput(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); if (!busy) send(); } }}
            placeholder={tr(`${pick(agentInfo, "full_name") || employee} にメッセージ… (Shift+Enterで送信)`, `Message ${pick(agentInfo, "full_name") || employee}… (Shift+Enter to send)`)}
            rows={1} disabled={busy}
            className="flex-1 bg-transparent text-white text-sm placeholder-[#5d6270] resize-none focus:outline-none leading-6 max-h-40 overflow-auto"
            style={{ minHeight: "24px" }}
            onInput={e => { const el = e.currentTarget; el.style.height = "auto"; el.style.height = Math.min(el.scrollHeight, 160) + "px"; }}
          />
          <button onClick={send} disabled={busy || (!input.trim() && pendingFiles.length === 0)}
            className="flex-shrink-0 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-30 text-white px-3 py-1.5 rounded-lg text-sm transition-colors font-medium">
            {busy ? "⏳" : tr("送信", "Send")}
          </button>
        </div>

        <input ref={fileInputRef} type="file" multiple className="hidden"
          accept="image/*,.pdf,.txt,.md,.csv,.json,.xlsx,.docx,.py,.ts,.tsx,.js,.jsx"
          onChange={e => e.target.files && addFiles(e.target.files)} />

        {uploadError && <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2 mt-2">{uploadError}</p>}
        {sending && <p className="text-[#5d6270] text-xs mt-1.5 text-center">{tr("送信中...", "Sending...")}</p>}
      </div>

      {/* 編集モーダル */}
      {editMsg && (
        <EditModal msg={editMsg} employee={employee} onClose={() => setEditMsg(null)} onSaved={loadMessages} />
      )}

      {/* 削除確認モーダル */}
      {deleteConfirmId && (
        <ConfirmModal
          message={tr("このメッセージを削除しますか？", "Delete this message?")}
          onConfirm={() => confirmDelete(deleteConfirmId)}
          onCancel={() => setDeleteConfirmId(null)}
        />
      )}
    </div>
  );
}
