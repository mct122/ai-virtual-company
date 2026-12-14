"use client";
import { useEffect, useRef, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  File as FileGeneric, FileImage, FileSpreadsheet, FileText, Loader2, MoreHorizontal, Paperclip, Pencil, Search, Trash2, X,
} from "lucide-react";
import { MsgContent } from "@/components/msg-content";
import { Avatar } from "@/components/avatar";
import { useLang } from "@/lib/i18n";
import { apiError } from "@/components/api-error";
import { useEscape } from "@/components/use-escape";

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
function FileIcon({ type, className = "w-4 h-4" }: { type: string; className?: string }) {
  const cls = `${className} shrink-0 text-neon`;
  if (type.startsWith("image/")) return <FileImage className={cls} aria-hidden="true" />;
  if (type === "application/pdf" || type.startsWith("text/")) return <FileText className={cls} aria-hidden="true" />;
  if (type.includes("spreadsheet") || type.includes("excel")) return <FileSpreadsheet className={cls} aria-hidden="true" />;
  if (type.includes("word") || type.includes("document")) return <FileText className={cls} aria-hidden="true" />;
  return <FileGeneric className={cls} aria-hidden="true" />;
}

function AttachmentView({ attachments }: { attachments?: Attachment[] }) {
  if (!attachments?.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {attachments.map((att, i) => {
        if (att.type.startsWith("image/")) return (
          <a key={i} href={att.url} target="_blank" rel="noreferrer" className="block">
            <img src={att.url} alt={att.name}
              className="max-w-[280px] max-h-[200px] object-cover rounded-[14px] border border-line hover:border-neon transition-colors cursor-pointer" />
          </a>
        );
        return (
          <a key={i} href={att.url} target="_blank" rel="noreferrer"
            className="flex items-center gap-2.5 bg-panel border border-line rounded-[14px] px-3 py-2 card-glow max-w-[240px]">
            <FileIcon type={att.type} className="w-5 h-5" />
            <div className="min-w-0">
              <p className="text-fg text-xs truncate">{att.name}</p>
              <p className="text-dim font-mono text-[11px]">{formatSize(att.size)}</p>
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
  const name = isCeo ? "CEO" : (msg.agent || pick(agentInfo, "full_name") || tr("エージェント", "Agent"));
  const dept = msg.department || agentInfo?.department;
  const [menuOpen, setMenuOpen] = useState(false);
  const [hovered, setHovered] = useState(false);

  return (
    <div className={`relative flex gap-3 pr-10 py-2 rounded-[10px] border-l-2 pl-3 transition-colors hover:bg-hover ${
      isCeo ? "border-neon" : "border-transparent"
    }`}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => { setHovered(false); setMenuOpen(false); }}>
      <Avatar name={name} highlight={isCeo} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="text-sm font-semibold text-fg">{name}</span>
          {dept && <span className="font-mono text-[11px] uppercase tracking-[0.08em] text-dim">{deptLabel(dept)}</span>}
          <span className="font-mono text-[11px] text-dim">{formatTime(msg.createdAt, locale)}</span>
          {msg.editedAt && <span className="font-mono text-[11px] text-dim italic">{tr("（編集済み）", "(edited)")}</span>}
        </div>
        {msg.content && (
          <div className="mt-0.5 text-sm text-fg/90 leading-relaxed break-words">
            <MsgContent content={pick(msg, "content")} query={searchQuery} agents={agents} />
          </div>
        )}
        <AttachmentView attachments={msg.attachments} />
      </div>

      {hovered && isCeo && (
        <div className="absolute top-2 right-2">
          <button onClick={() => setMenuOpen(p => !p)}
            aria-label={tr("その他の操作", "More actions")} aria-haspopup="menu" aria-expanded={menuOpen}
            className="w-7 h-7 flex items-center justify-center rounded-[8px] text-dim hover:text-neon hover:bg-raised transition-colors">
            <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
          </button>
          {menuOpen && (
            <div className="absolute top-8 right-0 bg-raised border border-line rounded-[14px] shadow-2xl z-40 min-w-[140px] py-1">
              <button onClick={() => { onEdit(msg); setMenuOpen(false); }}
                className="w-full text-left px-3 py-1.5 text-sm text-soft hover:text-fg hover:bg-hover transition-colors flex items-center gap-2">
                <Pencil className="w-3.5 h-3.5 text-dim" aria-hidden="true" /> {tr("編集", "Edit")}
              </button>
              <button onClick={() => { onDelete(msg.id); setMenuOpen(false); }}
                className="w-full text-left px-3 py-1.5 text-sm text-red-400 hover:bg-hover transition-colors flex items-center gap-2">
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" /> {tr("削除", "Delete")}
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
  useEscape(onCancel);
  const { tr } = useLang();
  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onCancel} role="dialog" aria-modal="true" aria-label={message}>
      <div className="bg-panel border border-line rounded-[14px] p-5 w-72 shadow-2xl" onClick={e => e.stopPropagation()}>
        <p className="text-fg text-sm mb-4">{message}</p>
        <div className="flex justify-end gap-2">
          <button onClick={onCancel} className="px-3 py-1.5 text-sm text-dim hover:text-fg hover:bg-hover rounded-[10px] transition-colors">{tr("キャンセル", "Cancel")}</button>
          <button onClick={onConfirm} className="px-4 py-1.5 text-sm font-semibold bg-red-600 hover:bg-red-500 text-white rounded-[10px] transition-colors">{tr("削除", "Delete")}</button>
        </div>
      </div>
    </div>
  );
}

function EditModal({ msg, employee, onClose, onSaved }: {
  msg: DmMessage; employee: string; onClose: () => void; onSaved: () => void;
}) {
  useEscape(onClose);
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
    if (!data.ok) { setError(apiError(data, tr, tr("保存できませんでした", "Couldn't save"))); return; }
    onSaved();
    onClose();
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose} role="dialog" aria-modal="true" aria-label={tr("メッセージを編集", "Edit message")}>
      <div className="bg-panel border border-line rounded-[14px] p-5 w-[500px] max-w-[90vw] shadow-2xl" onClick={e => e.stopPropagation()}>
        <h3 className="label-mono text-[11px] text-neon mb-3">{tr("メッセージを編集", "Edit message")}</h3>
        <textarea value={text} onChange={e => { setText(e.target.value); setError(""); }} rows={4}
          className="w-full bg-ink border border-line rounded-[14px] px-3 py-2 text-sm text-fg leading-relaxed resize-none focus:outline-none focus:border-neon"
          onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(); } if (e.key === "Escape") onClose(); }}
          autoFocus />
        {error && <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-[10px] px-3 py-2 mt-2">{error}</p>}
        <div className="flex justify-end gap-2 mt-3">
          <button onClick={onClose} className="px-3 py-1.5 text-sm text-dim hover:text-fg hover:bg-hover rounded-[10px] transition-colors">{tr("キャンセル", "Cancel")}</button>
          <button onClick={save} disabled={saving || !text.trim()}
            className="px-4 py-1.5 text-sm font-semibold bg-neon hover:bg-neon-hover disabled:opacity-40 text-ink rounded-[10px] transition-colors">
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
  const [missingKey, setMissingKey] = useState<string | null>(null);
  const agentMissing = missingKey === employee;
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const lastCountRef = useRef(0);

  useEffect(() => {
    fetch("/api/roster").then(r => r.json()).then((allAgents: Agent[]) => {
      if (!Array.isArray(allAgents)) return;
      setAgents(allAgents);
      const found = allAgents.find(a => a.key === employee) ?? null;
      setAgentInfo(found);
      setMissingKey(found === null ? employee : null);
    }).catch(() => { /* keep the page usable; the header falls back to the URL name */ });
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
          setUploadError(apiError(data, tr, tr(`${pf.file.name} のアップロードに失敗しました`, `Failed to upload ${pf.file.name}`)));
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
        setUploadError(apiError(data, tr, tr("メッセージの送信に失敗しました", "Failed to send message")));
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

  if (agentMissing) {
    return (
      <div className="h-full overflow-auto" data-testid="dm-not-found">
        <div className="max-w-3xl mx-auto px-5 md:px-10 py-16">
          <p className="label-mono text-xs text-neon mb-3">{tr("// 404 · ダイレクトメッセージ", "// 404 · DIRECT MESSAGE")}</p>
          <h1 className="page-title text-[36px] md:text-[52px] text-fg break-words">{tr("社員が見つかりません", "Employee not found")}</h1>
          <p className="text-soft mt-5">{tr(`「${employee}」という社員はいません。`, `There is no employee called "${employee}".`)}</p>
          <Link href="/roster" className="inline-block mt-8 bg-neon hover:bg-neon-hover text-ink font-semibold text-sm px-4 py-2 rounded-lg transition-colors">
            {tr("社員名簿を見る", "View the roster")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex-shrink-0 px-4 md:px-6 py-4 md:py-5 border-b border-line flex items-center gap-3 md:gap-4">
        <Avatar name={pick(agentInfo, "full_name") || employee} size="lg" />
        <div className="min-w-0">
          <h1 className="text-fg font-bold text-[28px] md:text-[32px] tracking-tight leading-none truncate">{pick(agentInfo, "full_name") || employee}</h1>
          {agentInfo?.department && <p className="label-mono text-[11px] text-dim mt-2">{dept(agentInfo.department)}</p>}
        </div>
        <div className="ml-auto flex items-center gap-3">
          <span className="hidden sm:flex items-center gap-1.5 label-mono text-[11px] text-neon">
            <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-neon animate-pulse" />
            {tr("オンライン", "Online")}
          </span>
          <button onClick={() => { setSearchOpen(p => !p); if (searchOpen) setSearchQuery(""); }}
            className={`w-8 h-8 flex items-center justify-center rounded-[10px] border transition-colors ${
              searchOpen ? "border-neon text-neon bg-hover" : "border-transparent text-dim hover:text-neon hover:bg-hover"
            }`}
            title={tr("メッセージを検索", "Search messages")} aria-label={tr("メッセージを検索", "Search messages")} aria-expanded={searchOpen}>
            <Search className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* 検索バー */}
      {searchOpen && (
        <div className="flex-shrink-0 px-6 py-3 border-b border-line">
          <div className="flex items-center gap-2 bg-panel border border-neon rounded-[14px] px-3 py-2">
            <Search className="w-4 h-4 text-dim" aria-hidden="true" />
            <input ref={searchInputRef} type="search" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
              aria-label={tr("メッセージを検索", "Search messages")}
              placeholder={tr("メッセージを検索…", "Search messages…")}
              className="flex-1 bg-transparent text-sm text-fg placeholder:text-dim focus:outline-none"
              onKeyDown={e => { if (e.key === "Escape") { setSearchOpen(false); setSearchQuery(""); } }}
            />
            {searchQuery && <span className="bg-neon text-ink font-mono text-[11px] font-bold px-2 py-0.5 rounded-full">{tr(`${displayMessages.length}件`, `${displayMessages.length} results`)}</span>}
            {searchQuery && (
              <button onClick={() => setSearchQuery("")} className="text-dim hover:text-neon transition-colors" aria-label={tr("閉じる", "Close")}>
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-3 md:px-6 py-4 space-y-0.5">
        {initialLoading ? (
          <div className="space-y-5 pt-4">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="flex gap-3 pl-3">
                <div className="w-9 h-9 rounded-full bg-raised flex-shrink-0 animate-pulse" />
                <div className="space-y-2 flex-1 max-w-[60%]">
                  <div className="h-2.5 w-28 bg-raised rounded animate-pulse" />
                  <div className={`h-3 bg-raised rounded animate-pulse ${i % 2 === 0 ? "w-56" : "w-80"}`} />
                </div>
              </div>
            ))}
          </div>
        ) : displayMessages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center text-dim">
            {searchQuery
              ? <><Search className="w-10 h-10 text-neon mb-4" aria-hidden="true" /><p className="text-soft">{tr(`「${searchQuery}」に一致するメッセージはありません`, `No messages match "${searchQuery}"`)}</p></>
              : <><Avatar name={pick(agentInfo, "full_name") || employee} size="lg" className="mb-4" />
                  <p className="font-semibold text-fg">{tr(`${pick(agentInfo, "full_name") || employee} へのDM`, `DM with ${pick(agentInfo, "full_name") || employee}`)}</p>
                  <p className="text-sm mt-1 text-dim">{tr("メッセージを送って直接やり取りしましょう", "Send a message to start a direct conversation")}</p></>
            }
          </div>
        ) : (
          displayMessages.map((msg, i) => {
            const prev = displayMessages[i - 1];
            const showDate = !prev || !isSameDay(prev.createdAt, msg.createdAt);
            return (
              <div key={msg.id}>
                {showDate && (
                  <div className="flex items-center gap-3 my-5">
                    <div className="flex-1 h-px bg-line" />
                    <span className="label-mono text-[11px] text-dim">{formatDate(msg.createdAt, locale)}</span>
                    <div className="flex-1 h-px bg-line" />
                  </div>
                )}
                <MessageBubble
                  msg={msg} agentInfo={agentInfo} agents={agents} employee={employee}
                  onEdit={setEditMsg} onDelete={handleDelete}
                  searchQuery={searchQuery}
                />
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div className="flex-shrink-0 px-3 md:px-6 py-3 md:py-4 border-t border-line">
        {pendingFiles.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-2 px-1">
            {pendingFiles.map(pf => (
              <div key={pf.id} className="relative group flex-shrink-0">
                {pf.preview ? (
                  <img src={pf.preview} alt={pf.file.name} className="w-16 h-16 object-cover rounded-[10px] border border-line" />
                ) : (
                  <div className="flex items-center gap-1.5 bg-panel border border-line rounded-[10px] px-2.5 py-2 max-w-[160px]">
                    <FileIcon type={pf.file.type} className="w-3.5 h-3.5" />
                    <span className="text-soft text-xs truncate">{pf.file.name}</span>
                  </div>
                )}
                <button onClick={() => removeFile(pf.id)} aria-label={tr("削除", "Delete")}
                  className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-line-strong hover:bg-neon text-fg hover:text-ink rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all">
                  <X className="w-3 h-3" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-end gap-2 bg-panel border border-line rounded-[14px] px-3 py-2 focus-within:border-neon transition-colors">
          <button onClick={() => fileInputRef.current?.click()} disabled={busy}
            className="flex-shrink-0 text-dim hover:text-neon transition-colors pb-1.5 disabled:opacity-40"
            title={tr("ファイルを添付", "Attach file")} aria-label={tr("ファイルを添付", "Attach file")}>
            <Paperclip className="w-4 h-4" aria-hidden="true" />
          </button>
          <textarea
            value={input} onChange={e => setInput(e.target.value)}
            aria-label={tr("メッセージ", "Message")} data-testid="message-input"
            onKeyDown={e => { if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); if (!busy) send(); } }}
            placeholder={tr(`${pick(agentInfo, "full_name") || employee} にメッセージ… (Shift+Enterで送信)`, `Message ${pick(agentInfo, "full_name") || employee}… (Shift+Enter to send)`)}
            rows={1} disabled={busy}
            className="flex-1 bg-transparent text-fg text-sm placeholder:text-dim resize-none focus:outline-none leading-6 max-h-40 overflow-auto"
            style={{ minHeight: "24px" }}
            onInput={e => { const el = e.currentTarget; el.style.height = "auto"; el.style.height = Math.min(el.scrollHeight, 160) + "px"; }}
          />
          <button onClick={send} disabled={busy || (!input.trim() && pendingFiles.length === 0)} data-testid="send-button"
            className="flex-shrink-0 bg-neon hover:bg-neon-hover disabled:opacity-30 text-ink px-4 py-1.5 rounded-[10px] text-sm font-semibold transition-colors">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : tr("送信", "Send")}
          </button>
        </div>

        <input ref={fileInputRef} type="file" multiple className="hidden"
          accept="image/*,.pdf,.txt,.md,.csv,.json,.xlsx,.docx,.py,.ts,.tsx,.js,.jsx"
          onChange={e => e.target.files && addFiles(e.target.files)} />

        {uploadError && <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-[10px] px-3 py-2 mt-2">{uploadError}</p>}
        {sending && <p className="label-mono text-[11px] text-dim mt-1.5 text-center">{tr("送信中...", "Sending...")}</p>}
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
