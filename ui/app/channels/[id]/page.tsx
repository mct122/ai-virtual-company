"use client";
import { useEffect, useRef, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowDown, AtSign, Ellipsis, File, FileImage, FileSpreadsheet, FileText, Folder, Globe, Hash,
  LoaderCircle, Paperclip, Pencil, Pin, PinOff, Search, Settings, Siren, SmilePlus, Star, Trash2, Users, X,
} from "lucide-react";
import { MsgContent } from "@/components/msg-content";
import { Avatar } from "@/components/avatar";
import { useLang } from "@/lib/i18n";
import { apiError } from "@/components/api-error";
import { useEscape } from "@/components/use-escape";

type Attachment = { url: string; name: string; type: string; size: number };
type PendingFile = { id: string; file: File; preview: string | null };
type Reaction = { emoji: string; users: string[] };

type Message = {
  id: string;
  role: "ceo" | "agent";
  author: string;
  emoji: string;
  department?: string;
  content: string;
  content_en?: string;
  mentions: string[];
  attachments?: Attachment[];
  reactions?: Reaction[];
  createdAt: string;
  editedAt?: string;
};

type Channel = {
  id: string; name: string; type: string; description: string; description_en?: string;
  members: string[]; projectMembers?: string[]; lastMessageAt?: string;
};
type Agent = { key: string; full_name: string; emoji: string; department: string };

const POLL_MS = 3_000; // ポーリング間隔（ms）

const JP_RE = /[\w\u3040-\u9FFF\u30A0-\u30FF]/;
const MENTION_RE = /@([\w\u3040-\u9FFF\u30A0-\u30FF]+)/g;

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
  if (type.startsWith("image/")) return <FileImage className={className} aria-hidden="true" />;
  if (type === "application/pdf" || type.startsWith("text/")) return <FileText className={className} aria-hidden="true" />;
  if (type.includes("spreadsheet") || type.includes("excel")) return <FileSpreadsheet className={className} aria-hidden="true" />;
  if (type.includes("word") || type.includes("document")) return <FileText className={className} aria-hidden="true" />;
  return <File className={className} aria-hidden="true" />;
}

const CH_ICON: Record<string, typeof Hash> = { general: Globe, escalation: Siren, project: Folder, custom: Hash };

const REACTION_EMOJIS = [
  "👍", "❤️", "🎉", "😂", "😮", "🙏", "🔥", "✅",
  "👏", "💯", "🚀", "😊", "🤔", "😎", "💪", "⭐",
  "🙌", "😅", "🤝", "👀",
];

function highlightText(text: string, query: string) {
  if (!query) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-neon/25 text-fg rounded-sm px-0.5">{text.slice(idx, idx + query.length)}</mark>
      {text.slice(idx + query.length)}
    </>
  );
}

function AttachmentView({ attachments }: { attachments?: Attachment[] }) {
  if (!attachments?.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {attachments.map((att, i) => {
        if (att.type.startsWith("image/")) return (
          <a key={i} href={att.url} target="_blank" rel="noreferrer">
            <img src={att.url} alt={att.name}
              className="max-w-[280px] max-h-[200px] object-cover rounded-[14px] border border-line hover:border-neon transition-colors cursor-pointer" />
          </a>
        );
        return (
          <a key={i} href={att.url} target="_blank" rel="noreferrer"
            className="flex items-center gap-2.5 bg-panel border border-line rounded-[14px] px-3 py-2 hover:border-neon transition-colors max-w-[240px] group/att">
            <span className="text-dim group-hover/att:text-neon transition-colors"><FileIcon type={att.type} className="w-5 h-5" /></span>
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

function ReactionBar({ reactions, msgId, channelId, onUpdate }: {
  reactions?: Reaction[]; msgId: string; channelId: string; onUpdate: () => void;
}) {
  const { tr } = useLang();
  const [showPicker, setShowPicker] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showPicker) return;
    function handleClickOutside(e: MouseEvent) {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setShowPicker(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [showPicker]);

  async function toggle(emoji: string) {
    await fetch(`/api/channels/${channelId}/react`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ msgId, emoji, user: "ceo" }),
    });
    onUpdate();
    setShowPicker(false);
  }

  return (
    <div className="flex flex-wrap items-center gap-1 mt-1.5 relative">
      {reactions?.map(r => (
        <button key={r.emoji} onClick={() => toggle(r.emoji)}
          className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-xs border transition-colors ${
            r.users.includes("ceo")
              ? "bg-neon/10 border-neon text-neon"
              : "bg-panel border-line text-soft hover:border-neon"
          }`}>
          <span>{r.emoji}</span>
          {r.users.length > 1 && <span className="font-mono text-[11px]">{r.users.length}</span>}
        </button>
      ))}
      <div className="relative" ref={pickerRef}>
        <button onClick={() => setShowPicker(p => !p)} title={tr("リアクションを追加", "Add reaction")} aria-label={tr("リアクションを追加", "Add reaction")}
          className={`w-6 h-6 flex items-center justify-center rounded-full transition-colors ${
            showPicker ? "text-neon bg-neon/10" : "text-dim hover:text-neon hover:bg-raised"
          }`}>
          <SmilePlus className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        {showPicker && (
          <div className="absolute bottom-full mb-1 left-0 bg-panel border border-line rounded-[14px] p-2 shadow-2xl shadow-black/60 z-30 grid grid-cols-5 gap-0.5 w-44">
            {REACTION_EMOJIS.map(e => (
              <button key={e} onClick={() => toggle(e)}
                className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-neon/10 text-base transition-colors">
                {e}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function MessageBubble({ msg, channelId, agents, onReactionUpdate, onEdit, onDelete, onPin, isPinned, isBookmarked, onBookmark, searchQuery }: {
  msg: Message; channelId: string; agents: Agent[]; onReactionUpdate: () => void;
  onEdit: (msg: Message) => void; onDelete: (msgId: string) => void;
  onPin: (msgId: string, pinned: boolean) => void; isPinned: boolean;
  isBookmarked: boolean; onBookmark: (msgId: string) => void;
  searchQuery: string;
}) {
  const { tr, pick, dept, locale } = useLang();
  const isCeo = msg.role === "ceo";
  const [hovered, setHovered] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className={`relative flex gap-3 py-2 pr-12 border-l-2 pl-3 transition-colors hover:bg-hover group ${
      isCeo ? "border-neon" : "border-transparent"
    }`}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => { setHovered(false); setMenuOpen(false); }}>
      <Avatar name={isCeo ? "CEO" : msg.author} highlight={isCeo} className="mt-0.5" />
      <div className="min-w-0 flex-1 flex flex-col gap-0.5">
        <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5">
          <span className="font-sans font-semibold text-fg text-sm">{isCeo ? "CEO" : msg.author}</span>
          {msg.department && <span className="font-mono text-[11px] text-dim uppercase tracking-wide">{dept(msg.department)}</span>}
          <span className="font-mono text-[11px] text-dim">{formatTime(msg.createdAt, locale)}</span>
          {msg.editedAt && <span className="font-mono text-[11px] text-dim italic">{tr("（編集済み）", "(edited)")}</span>}
          {isPinned && <Pin className="w-3 h-3 text-neon self-center" aria-hidden="true" />}
          {isBookmarked && <Star className="w-3 h-3 text-neon fill-neon self-center" aria-hidden="true" />}
        </div>
        {msg.content && (
          <div className="text-sm text-fg/90 leading-relaxed">
            <MsgContent content={pick(msg, "content")} query={searchQuery} agents={agents} />
          </div>
        )}
        <AttachmentView attachments={msg.attachments} />
        <ReactionBar reactions={msg.reactions} msgId={msg.id} channelId={channelId} onUpdate={onReactionUpdate} />
      </div>

      {/* アクションメニュー */}
      {hovered && (
        <div className="absolute top-1.5 right-2">
          <button onClick={() => setMenuOpen(p => !p)} aria-label={tr("メッセージの操作", "Message actions")}
            className={`w-7 h-7 flex items-center justify-center rounded-lg border transition-colors opacity-0 group-hover:opacity-100 focus-visible:opacity-100 ${
              menuOpen ? "bg-neon/10 border-neon text-neon" : "bg-panel border-line text-dim hover:text-neon hover:border-neon"
            }`}>
            <Ellipsis className="w-4 h-4" aria-hidden="true" />
          </button>
          {menuOpen && (
            <div className="absolute top-8 right-0 bg-panel border border-line rounded-[14px] shadow-2xl shadow-black/60 z-40 min-w-[180px] py-1.5">
              <button onClick={() => { onPin(msg.id, isPinned); setMenuOpen(false); }}
                className="w-full text-left px-3 py-1.5 text-sm text-soft hover:bg-neon/10 hover:text-neon transition-colors flex items-center gap-2.5">
                {isPinned ? <PinOff className="w-4 h-4" aria-hidden="true" /> : <Pin className="w-4 h-4" aria-hidden="true" />}
                {isPinned ? tr("ピン解除", "Unpin") : tr("ピン留め", "Pin")}
              </button>
              <button onClick={() => { onBookmark(msg.id); setMenuOpen(false); }}
                className="w-full text-left px-3 py-1.5 text-sm text-soft hover:bg-neon/10 hover:text-neon transition-colors flex items-center gap-2.5">
                <Star className={`w-4 h-4 ${isBookmarked ? "fill-neon text-neon" : ""}`} aria-hidden="true" />
                {isBookmarked ? tr("ブックマーク解除", "Remove bookmark") : tr("ブックマーク", "Bookmark")}
              </button>
              {isCeo && (
                <>
                  <button onClick={() => { onEdit(msg); setMenuOpen(false); }}
                    className="w-full text-left px-3 py-1.5 text-sm text-soft hover:bg-neon/10 hover:text-neon transition-colors flex items-center gap-2.5">
                    <Pencil className="w-4 h-4" aria-hidden="true" /> {tr("編集", "Edit")}
                  </button>
                  <div className="my-1 h-px bg-line" />
                  <button onClick={() => { onDelete(msg.id); setMenuOpen(false); }}
                    className="w-full text-left px-3 py-1.5 text-sm text-red-400 hover:bg-red-500/10 transition-colors flex items-center gap-2.5">
                    <Trash2 className="w-4 h-4" aria-hidden="true" /> {tr("削除", "Delete")}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ChatInput({ agents, onSubmit, disabled, channelMembers }: {
  agents: Agent[];
  onSubmit: (content: string, mentions: string[], attachments: Attachment[]) => Promise<boolean | void>;
  disabled: boolean;
  channelMembers?: string[];
}) {
  const { tr, dept, pick } = useLang();
  const [value, setValue] = useState("");
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const [mentionQuery, setMentionQuery] = useState("");
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionIdx, setMentionIdx] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const allOptions = [
    { key: "all", full_name: tr("all（全員）", "all (everyone)"), emoji: "📢", department: "" },
    ...agents,
  ];

  // members=[] はキックオフ前 → メンション候補なし
  // members=["all"] → 全員
  // members=[具体名] → そのメンバーのみ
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

  function handleChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const val = e.target.value;
    setValue(val);
    const cursor = e.target.selectionStart;
    const match = val.slice(0, cursor).match(/@([\w\u3040-\u9FFF\u30A0-\u30FF]*)$/);
    if (match) { setMentionQuery(match[1]); setMentionOpen(true); setMentionIdx(0); }
    else setMentionOpen(false);
  }

  function insertMention(agent: { key: string }) {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const cursor = textarea.selectionStart;
    const before = value.slice(0, cursor).replace(/@[\w\u3040-\u9FFF\u30A0-\u30FF]*$/, `@${agent.key} `);
    const after = value.slice(cursor);
    setValue(before + after);
    setMentionOpen(false);
    setTimeout(() => { textarea.focus(); textarea.selectionStart = textarea.selectionEnd = before.length; }, 0);
  }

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

  async function handleSubmit() {
    if (disabled || uploading || (!value.trim() && pendingFiles.length === 0)) return;
    setUploading(true);
    setUploadError("");
    const attachments: Attachment[] = [];
    for (const pf of pendingFiles) {
      const fd = new FormData();
      fd.append("file", pf.file);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (data.ok) {
        attachments.push({ url: data.url, name: data.name, type: data.type, size: data.size });
        if (pf.preview) URL.revokeObjectURL(pf.preview);
      } else {
        setUploadError(apiError(data, tr, tr(`${pf.file.name} のアップロードに失敗しました`, `Failed to upload ${pf.file.name}`)));
        setUploading(false);
        return;
      }
    }
    setPendingFiles([]);
    setUploading(false);
    const mentions = [...value.matchAll(MENTION_RE)].map(m => m[1]);
    const accepted = await onSubmit(value.trim(), mentions, attachments);
    // Keep the draft when the server refused the message (e.g. the read-only demo).
    if (accepted === false) return;
    setValue("");
    if (textareaRef.current) { textareaRef.current.style.height = "auto"; }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (mentionOpen) {
      if (e.key === "ArrowDown") { e.preventDefault(); setMentionIdx(i => Math.min(i + 1, mentionOptions.length - 1)); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setMentionIdx(i => Math.max(i - 1, 0)); return; }
      if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); if (mentionOptions[mentionIdx]) insertMention(mentionOptions[mentionIdx]); return; }
      if (e.key === "Escape") { setMentionOpen(false); return; }
    }
    if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); handleSubmit(); }
  }

  const busy = disabled || uploading;

  return (
    <div className="relative">
      {mentionOpen && mentionOptions.length > 0 && (
        <div className="absolute bottom-full mb-2 left-0 bg-panel border border-line rounded-[14px] shadow-2xl shadow-black/60 w-72 overflow-hidden z-20 max-h-56 overflow-y-auto py-1">
          {mentionOptions.map((a, i) => (
            <button key={a.key} onMouseDown={() => insertMention(a)}
              className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-sm transition-colors border-l-2 ${
                i === mentionIdx ? "bg-neon/10 text-neon border-neon" : "text-soft border-transparent hover:bg-hover"
              }`}>
              {a.key === "all"
                ? <span className="w-7 h-7 shrink-0 rounded-full flex items-center justify-center border border-line-strong bg-raised text-neon" aria-hidden="true"><AtSign className="w-3.5 h-3.5" /></span>
                : <Avatar name={a.full_name} size="sm" highlight={i === mentionIdx} />}
              <span className="font-medium truncate">{a.key === "all" ? "@all" : pick(a, "full_name")}</span>
              {a.department && <span className="font-mono text-[11px] uppercase text-dim ml-auto shrink-0">{dept(a.department)}</span>}
            </button>
          ))}
        </div>
      )}

      {pendingFiles.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-2 px-1">
          {pendingFiles.map(pf => (
            <div key={pf.id} className="relative group flex-shrink-0">
              {pf.preview
                ? <img src={pf.preview} alt={pf.file.name} className="w-16 h-16 object-cover rounded-[14px] border border-line" />
                : <div className="flex items-center gap-1.5 bg-panel border border-line rounded-[14px] px-2.5 py-2 max-w-[160px]">
                    <span className="text-dim"><FileIcon type={pf.file.type} /></span>
                    <span className="text-soft text-xs truncate">{pf.file.name}</span>
                  </div>
              }
              <button onClick={() => removeFile(pf.id)}
                className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-raised border border-line-strong hover:bg-red-500 hover:border-red-500 rounded-full text-fg flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-all">
                <X className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-end gap-2 bg-panel border border-line rounded-[14px] px-3 py-2 focus-within:border-neon transition-colors">
        <button onClick={() => fileInputRef.current?.click()} disabled={busy}
          className="flex-shrink-0 w-8 h-8 flex items-center justify-center rounded-lg text-dim hover:text-neon transition-colors disabled:opacity-40" title={tr("ファイルを添付", "Attach files")} aria-label={tr("ファイルを添付", "Attach files")}>
          <Paperclip className="w-4 h-4" aria-hidden="true" />
        </button>
        <textarea
          ref={textareaRef} value={value} onChange={handleChange} onKeyDown={handleKeyDown}
          aria-label={tr("メッセージ", "Message")} data-testid="message-input"
          placeholder={tr("メッセージを入力… (@でメンション、Shift+Enterで送信)", "Type a message… (@ to mention, Shift+Enter to send)")} rows={1} disabled={busy}
          className="flex-1 self-center bg-transparent text-fg text-sm placeholder:text-dim resize-none focus:outline-none leading-6 max-h-40 overflow-auto"
          style={{ minHeight: "24px" }}
          onInput={e => { const el = e.currentTarget; el.style.height = "auto"; el.style.height = Math.min(el.scrollHeight, 160) + "px"; }}
        />
        <button onClick={handleSubmit} disabled={busy || (!value.trim() && pendingFiles.length === 0)} data-testid="send-button"
          className="flex-shrink-0 h-8 min-w-[64px] flex items-center justify-center bg-neon hover:bg-neon-hover disabled:opacity-40 disabled:hover:bg-neon text-ink px-4 rounded-[10px] text-sm transition-colors font-semibold">
          {uploading ? <LoaderCircle className="w-4 h-4 animate-spin" aria-hidden="true" /> : tr("送信", "Send")}
        </button>
      </div>

      <input ref={fileInputRef} type="file" multiple className="hidden"
        accept="image/*,.pdf,.txt,.md,.csv,.json,.xlsx,.docx,.py,.ts,.js,.tsx,.jsx"
        onChange={e => e.target.files && addFiles(e.target.files)} />
      {uploadError && <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-[14px] px-3 py-2 mt-2">{uploadError}</p>}
    </div>
  );
}

// 削除確認モーダル
function ConfirmModal({ message, onConfirm, onCancel }: {
  message: string; onConfirm: () => void; onCancel: () => void;
}) {
  useEscape(onCancel);
  const { tr } = useLang();
  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50" onClick={onCancel} role="dialog" aria-modal="true" aria-label={message}>
      <div className="bg-panel border border-line rounded-[14px] p-5 w-72 shadow-2xl shadow-black/60" onClick={e => e.stopPropagation()}>
        <p className="text-fg text-sm mb-4">{message}</p>
        <div className="flex justify-end gap-2">
          <button onClick={onCancel} className="px-3 py-1.5 text-sm text-soft hover:text-fg transition-colors">{tr("キャンセル", "Cancel")}</button>
          <button onClick={onConfirm} className="px-4 py-1.5 text-sm bg-red-600 hover:bg-red-500 text-fg font-semibold rounded-[10px] transition-colors">{tr("削除", "Delete")}</button>
        </div>
      </div>
    </div>
  );
}

// 編集モーダル
function EditModal({ msg, channelId, onClose, onSaved }: {
  msg: Message; channelId: string; onClose: () => void; onSaved: () => void;
}) {
  useEscape(onClose);
  const { tr } = useLang();
  const [text, setText] = useState(msg.content);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    if (!text.trim()) return;
    setSaving(true);
    const res = await fetch(`/api/channels/${channelId}/messages`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ msgId: msg.id, content: text }),
    });
    const data = await res.json().catch(() => ({ ok: false }));
    setSaving(false);
    if (!data.ok) { setError(apiError(data, tr, tr("保存できませんでした", "Could not save"))); return; }
    onSaved();
    onClose();
  }

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="edit-msg-title">
      <div className="bg-panel border border-line rounded-[14px] p-5 w-[500px] max-w-[90vw] shadow-2xl shadow-black/60" onClick={e => e.stopPropagation()}>
        <h3 id="edit-msg-title" className="text-fg font-semibold mb-3 text-sm">{tr("メッセージを編集", "Edit message")}</h3>
        <textarea value={text} onChange={e => { setText(e.target.value); setError(""); }} rows={4}
          className="w-full bg-ink border border-line rounded-[10px] px-3 py-2 text-sm text-fg placeholder:text-dim resize-none focus:outline-none focus:border-neon"
          onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); save(); } if (e.key === "Escape") onClose(); }}
          autoFocus />
        {error && <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-[10px] px-3 py-2 mt-2">{error}</p>}
        <div className="flex justify-end gap-2 mt-3">
          <button onClick={onClose} className="px-3 py-1.5 text-sm text-soft hover:text-fg transition-colors">{tr("キャンセル", "Cancel")}</button>
          <button onClick={save} disabled={saving || !text.trim()}
            className="px-4 py-1.5 text-sm bg-neon hover:bg-neon-hover disabled:opacity-40 text-ink font-semibold rounded-[10px] transition-colors">
            {saving ? tr("保存中…", "Saving…") : tr("保存", "Save")}
          </button>
        </div>
      </div>
    </div>
  );
}

// チャンネル設定モーダル
function ChannelSettingsModal({ channel, onClose, onSaved }: {
  channel: Channel; onClose: () => void; onSaved: (updated: Channel) => void;
}) {
  useEscape(onClose);
  const { tr } = useLang();
  const [name, setName] = useState(channel.name);
  const [desc, setDesc] = useState(channel.description);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    if (!name.trim()) return;
    if (name.trim().length > 50) { setError(tr("チャンネル名は50文字以内にしてください", "Channel name must be 50 characters or fewer")); return; }
    setError("");
    setSaving(true);
    const res = await fetch(`/api/channels/${channel.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), description: desc.trim() }),
    });
    const data = await res.json().catch(() => ({ ok: false }));
    setSaving(false);
    if (data.ok) { onSaved(data.channel); onClose(); }
    else setError(apiError(data, tr, tr("保存できませんでした", "Could not save")));
  }

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="ch-settings-title">
      <div className="bg-panel border border-line rounded-[14px] p-5 w-[480px] max-w-[90vw] shadow-2xl shadow-black/60" onClick={e => e.stopPropagation()}>
        <h3 id="ch-settings-title" className="text-fg font-semibold mb-4 text-sm">{tr("チャンネル設定", "Channel settings")}</h3>
        <div className="space-y-3">
          <div>
            <label className="label-mono text-dim text-[11px] mb-1.5 block">{tr("チャンネル名", "Channel name")}</label>
            <input value={name} onChange={e => { setName(e.target.value); setError(""); }}
              className={`w-full bg-ink border text-fg text-sm rounded-[10px] px-3 py-2 focus:outline-none focus:border-neon ${error ? "border-red-500/70" : "border-line"}`}
              onKeyDown={e => { if (e.key === "Enter") save(); if (e.key === "Escape") onClose(); }}
              autoFocus />
          </div>
          <div>
            <label className="label-mono text-dim text-[11px] mb-1.5 block">{tr("説明", "Description")}</label>
            <textarea value={desc} onChange={e => setDesc(e.target.value)} rows={3}
              className="w-full bg-ink border border-line text-fg text-sm rounded-[10px] px-3 py-2 focus:outline-none focus:border-neon resize-none"
              onKeyDown={e => { if (e.key === "Escape") onClose(); }} />
          </div>
          {error && <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-[10px] px-3 py-2">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={onClose} className="px-3 py-1.5 text-sm text-soft hover:text-fg transition-colors">{tr("キャンセル", "Cancel")}</button>
          <button onClick={save} disabled={saving || !name.trim()}
            className="px-4 py-1.5 text-sm bg-neon hover:bg-neon-hover disabled:opacity-40 text-ink font-semibold rounded-[10px] transition-colors">
            {saving ? tr("保存中…", "Saving…") : tr("保存", "Save")}
          </button>
        </div>
      </div>
    </div>
  );
}

// ピン留めパネル
function PinsPanel({ pinnedIds, messages, onClose, onUnpin }: {
  pinnedIds: string[]; messages: Message[]; onClose: () => void; onUnpin: (id: string) => void;
}) {
  useEscape(onClose);
  const { tr, pick, locale } = useLang();
  const pinned = pinnedIds.map(id => messages.find(m => m.id === id)).filter(Boolean) as Message[];
  return (
    <div role="complementary" aria-label={tr("ピン留めメッセージ", "Pinned messages")} className="absolute top-16 bottom-0 right-0 w-80 max-sm:w-full bg-panel border-l border-line shadow-2xl shadow-black/60 z-30 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-line">
        <h3 className="text-fg font-semibold text-sm tracking-tight">{tr("📌 ピン留めメッセージ", "📌 Pinned messages")}</h3>
        <button onClick={onClose} aria-label={tr("閉じる", "Close")} className="w-7 h-7 flex items-center justify-center rounded-lg text-dim hover:text-neon transition-colors">
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {pinned.length === 0
          ? <p className="label-mono text-dim text-[11px] text-center mt-8">{tr("ピン留めはありません", "No pinned messages")}</p>
          : pinned.map(msg => (
            <div key={msg.id} className="bg-raised border border-line rounded-[14px] p-3 group hover:border-line-strong transition-colors">
              <div className="flex items-center gap-2 mb-1.5">
                <Avatar name={msg.role === "ceo" ? "CEO" : msg.author} size="sm" highlight={msg.role === "ceo"} />
                <span className="font-sans font-semibold text-fg text-xs truncate">{msg.role === "ceo" ? "CEO" : msg.author}</span>
                <span className="font-mono text-[11px] text-dim ml-auto shrink-0">{formatTime(msg.createdAt, locale)}</span>
              </div>
              <p className="text-fg/90 text-xs leading-relaxed whitespace-pre-wrap break-words line-clamp-4">{pick(msg, "content")}</p>
              <button onClick={() => onUnpin(msg.id)}
                className="mt-2 text-xs text-dim hover:text-red-400 transition-colors opacity-0 group-hover:opacity-100 focus-visible:opacity-100">
                {tr("📌 解除", "📌 Unpin")}
              </button>
            </div>
          ))
        }
      </div>
    </div>
  );
}

// メンバーパネル
function MembersPanel({ channelId, agents, projectMembers, onClose, onUpdate }: {
  channelId: string; agents: Agent[]; projectMembers: string[];
  onClose: () => void; onUpdate: (m: string[]) => void;
}) {
  useEscape(onClose);
  const { tr, dept, pick } = useLang();
  const [members, setMembers] = useState<string[]>(projectMembers);
  const [saving, setSaving] = useState(false);

  async function add(key: string) {
    if (members.includes(key)) return;
    const prev = members;
    const next = [...members, key];
    setMembers(next);
    const res = await fetch(`/api/projects/${channelId}/members`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key }),
    }).catch(() => null);
    // Roll back the optimistic update when the server refused it (e.g. the read-only demo).
    if (!res?.ok) { setMembers(prev); return; }
    onUpdate(next);
  }

  async function remove(key: string) {
    const prev = members;
    const next = members.filter(m => m !== key);
    setMembers(next);
    const res = await fetch(`/api/projects/${channelId}/members`, {
      method: "DELETE", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key }),
    }).catch(() => null);
    if (!res?.ok) { setMembers(prev); return; }
    onUpdate(next);
  }

  const available = agents.filter(a => !members.includes(a.key));

  return (
    <div role="complementary" aria-label={tr("プロジェクトメンバー", "Project members")} className="absolute top-16 bottom-0 right-0 w-72 max-sm:w-full bg-panel border-l border-line shadow-2xl shadow-black/60 z-30 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-line">
        <h3 className="text-fg font-semibold text-sm tracking-tight">{tr("👥 プロジェクトメンバー", "👥 Project members")}</h3>
        <button onClick={onClose} aria-label={tr("閉じる", "Close")} className="w-7 h-7 flex items-center justify-center rounded-lg text-dim hover:text-neon transition-colors">
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        <p className="label-mono text-dim text-[11px] mb-3">{tr(`アサイン済み (${members.length}名)`, `Assigned (${members.length})`)}</p>
        <div className="space-y-1.5 mb-6">
          {members.length === 0 && <p className="text-dim text-xs">{tr("メンバーなし", "No members")}</p>}
          {members.map(k => {
            const a = agents.find(ag => ag.key === k);
            return a ? (
              <div key={k} className="flex items-center gap-2.5 bg-raised border border-line rounded-[14px] px-3 py-2 group">
                <Avatar name={a.full_name} size="sm" />
                <div className="flex-1 min-w-0">
                  <p className="text-fg text-xs font-semibold truncate">{pick(a, "full_name")}</p>
                  <p className="font-mono text-[11px] text-dim uppercase">{dept(a.department)}</p>
                </div>
                <button onClick={() => remove(k)}
                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-red-400 hover:text-red-300 text-xs transition-all">
                  {tr("外す", "Remove")}
                </button>
              </div>
            ) : null;
          })}
        </div>

        <p className="label-mono text-dim text-[11px] mb-3">{tr("追加できるメンバー", "Available members")}</p>
        <div className="space-y-1">
          {available.map(a => (
            <button key={a.key} onClick={() => add(a.key)}
              className="w-full flex items-center gap-2.5 border border-transparent hover:border-line hover:bg-hover rounded-[14px] px-3 py-2 transition-colors group">
              <Avatar name={a.full_name} size="sm" />
              <div className="flex-1 min-w-0 text-left">
                <p className="text-soft text-xs font-medium truncate">{pick(a, "full_name")}</p>
                <p className="font-mono text-[11px] text-dim uppercase">{dept(a.department)}</p>
              </div>
              <span className="opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 text-neon text-xs font-semibold transition-all">{tr("追加", "Add")}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function ChannelPage() {
  const { id } = useParams<{ id: string }>();
  const { tr, pick, locale } = useLang();
  const [messages, setMessages] = useState<Message[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [channel, setChannel] = useState<Channel | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [sending, setSending] = useState(false);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [pinsOpen, setPinsOpen] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const [editMsg, setEditMsg] = useState<Message | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [bookmarkedIds, setBookmarkedIds] = useState<string[]>([]);
  const [missingId, setMissingId] = useState<string | null>(null);
  const channelMissing = missingId === id;
  const [loadFailed, setLoadFailed] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const lastCountRef = useRef(0);
  const searchInputRef = useRef<HTMLInputElement>(null);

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
    try {
      const stored = JSON.parse(localStorage.getItem("vc_lastRead") || "{}");
      stored[id] = new Date().toISOString();
      localStorage.setItem("vc_lastRead", JSON.stringify(stored));
    } catch {}
    // ブックマーク読み込み
    try {
      const bm = JSON.parse(localStorage.getItem("vc_bookmarks") || "{}");
      setBookmarkedIds(bm[id] || []);
    } catch {}
  }, [id]);

  const loadMessages = useCallback(async () => {
    const data: Message[] | null = await fetch(`/api/channels/${id}/messages`)
      .then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then(d => (Array.isArray(d) ? d : null))
      .catch(() => null);
    setInitialLoading(false);
    // Keep what we already show; surface the failure instead of a blank / misleading empty state.
    setLoadFailed(data === null);
    if (data === null) return;
    setMessages(data);
    const countChanged = data.length !== lastCountRef.current;
    lastCountRef.current = data.length;
    // ページを開いている間は常に既読更新（ポーリングのたびに更新することで未読バッジを正確に消す）
    try {
      const lr = data.length > 0 ? data[data.length - 1].createdAt : new Date().toISOString();
      const stored = JSON.parse(localStorage.getItem("vc_lastRead") || "{}");
      stored[id] = lr;
      localStorage.setItem("vc_lastRead", JSON.stringify(stored));
    } catch {}
    if (countChanged) {
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    }
  }, [id]);

  useEffect(() => {
    lastCountRef.current = 0;
    setInitialLoading(true);
    loadMessages();
    const timer = setInterval(loadMessages, POLL_MS);
    return () => clearInterval(timer);
  }, [loadMessages]);

  // 検索トグル
  useEffect(() => {
    if (searchOpen) setTimeout(() => searchInputRef.current?.focus(), 50);
  }, [searchOpen]);

  function handleScroll() {
    const el = scrollAreaRef.current;
    if (!el) return;
    setShowScrollBtn(el.scrollHeight - el.scrollTop - el.clientHeight > 200);
  }

  async function send(content: string, mentions: string[], attachments: Attachment[]) {
    setSending(true);
    const res = await fetch(`/api/channels/${id}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content, mentions, attachments }),
    }).catch(() => null);
    setSending(false);
    loadMessages();
    return !!res?.ok;
  }

  function handleDelete(msgId: string) {
    setDeleteConfirmId(msgId);
  }

  async function confirmDelete(msgId: string) {
    const res = await fetch(`/api/channels/${id}/messages`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ msgId }),
    }).catch(() => null);
    setDeleteConfirmId(null);
    loadMessages();
    if (res?.ok) setPinnedIds(prev => prev.filter(p => p !== msgId));
  }

  function handleBookmark(msgId: string) {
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

  async function handlePin(msgId: string, isPinned: boolean) {
    // Only reflect the change once the server accepted it (the read-only demo refuses).
    if (isPinned) {
      const res = await fetch(`/api/channels/${id}/pins`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ msgId }),
      }).catch(() => null);
      if (res?.ok) setPinnedIds(prev => prev.filter(p => p !== msgId));
    } else {
      const res = await fetch(`/api/channels/${id}/pins`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ msgId }),
      }).catch(() => null);
      if (res?.ok) setPinnedIds(prev => [msgId, ...prev.filter(p => p !== msgId)]);
    }
  }

  // 検索フィルター
  const displayMessages = searchQuery
    ? messages.filter(m => m.content.toLowerCase().includes(searchQuery.toLowerCase()) || m.author.toLowerCase().includes(searchQuery.toLowerCase()))
    : messages;

  const ChannelIcon = channel ? (CH_ICON[channel.type] || Hash) : Hash;
  const memberCount = channel?.members?.includes("all") ? tr("全員", "Everyone") : tr(`${channel?.members?.length ?? 0}名`, `${channel?.members?.length ?? 0} members`);
  const iconBtn = (active: boolean) =>
    `relative w-8 h-8 flex items-center justify-center rounded-lg border transition-colors ${
      active ? "bg-neon/10 text-neon border-neon" : "text-dim border-transparent hover:text-neon hover:bg-raised"
    }`;

  if (channelMissing) {
    return (
      <div className="h-full overflow-auto" data-testid="channel-not-found">
        <div className="max-w-3xl mx-auto px-5 md:px-10 py-16">
          <p className="label-mono text-xs text-neon mb-3">{tr("// 404 · チャンネル", "// 404 · CHANNEL")}</p>
          <h1 className="page-title text-[36px] md:text-[52px] text-fg break-words">{tr("チャンネルが見つかりません", "Channel not found")}</h1>
          <p className="text-soft mt-5">{tr(`「#${id}」というチャンネルはありません。`, `There is no channel called "#${id}".`)}</p>
          <Link href="/channels/general" className="inline-block mt-8 bg-neon hover:bg-neon-hover text-ink font-semibold text-sm px-4 py-2 rounded-lg transition-colors">
            {tr("#general に戻る", "Back to #general")}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full relative">
      {/* Header */}
      <div className="flex-shrink-0 h-16 px-4 md:px-6 border-b border-line flex items-center gap-3">
        <span className="w-9 h-9 shrink-0 rounded-[10px] border border-line bg-panel flex items-center justify-center text-neon">
          <ChannelIcon className="w-4 h-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h1 className="font-sans font-bold tracking-tight text-fg text-xl leading-none truncate">{channel?.name ?? id}</h1>
          {channel?.description && <p className="text-dim text-xs mt-1 truncate max-w-md">{pick(channel, "description")}</p>}
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          {channel?.projectMembers && (
            <div className="hidden sm:flex -space-x-1 mr-1">
              {channel.projectMembers.slice(0, 5).map(k => {
                const a = agents.find(ag => ag.key === k);
                return a ? (
                  <div key={k} title={pick(a, "full_name")} className="rounded-full ring-2 ring-ink">
                    <Avatar name={a.full_name} size="sm" />
                  </div>
                ) : null;
              })}
            </div>
          )}
          <span className="hidden sm:inline font-mono text-[11px] uppercase tracking-wide text-dim mr-2">{memberCount}</span>

          {/* メンバーボタン（プロジェクトチャンネルのみ） */}
          {channel?.type === "project" && (
            <button onClick={() => { setMembersOpen(p => !p); if (pinsOpen) setPinsOpen(false); }}
              title={tr("メンバー管理", "Manage members")}
              aria-label={channel.projectMembers?.length ? tr(`メンバー管理 ${channel.projectMembers.length}`, `Manage members ${channel.projectMembers.length}`) : tr("メンバー管理", "Manage members")}
              aria-expanded={membersOpen}
              className={iconBtn(membersOpen)}>
              <Users className="w-4 h-4" aria-hidden="true" />
              {channel.projectMembers && channel.projectMembers.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 bg-neon rounded-full font-mono text-[9px] text-ink font-bold flex items-center justify-center">
                  {channel.projectMembers.length}
                </span>
              )}
            </button>
          )}

          {/* ピン留めボタン */}
          <button onClick={() => { setPinsOpen(p => !p); if (membersOpen) setMembersOpen(false); }}
            title={tr("ピン留めメッセージ", "Pinned messages")}
            aria-label={pinnedIds.length ? tr(`ピン留めメッセージ ${pinnedIds.length}`, `Pinned messages ${pinnedIds.length}`) : tr("ピン留めメッセージ", "Pinned messages")}
            aria-expanded={pinsOpen}
            className={iconBtn(pinsOpen)}>
            <Pin className="w-4 h-4" aria-hidden="true" />
            {pinnedIds.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 bg-neon rounded-full font-mono text-[9px] text-ink font-bold flex items-center justify-center">
                {pinnedIds.length}
              </span>
            )}
          </button>

          {/* 検索ボタン */}
          <button onClick={() => { setSearchOpen(p => !p); if (searchOpen) setSearchQuery(""); }}
            title={tr("メッセージを検索", "Search messages")} aria-label={tr("メッセージを検索", "Search messages")}
            aria-expanded={searchOpen}
            className={iconBtn(searchOpen)}>
            <Search className="w-4 h-4" aria-hidden="true" />
          </button>

          {/* 設定ボタン（escalation以外） */}
          {channel?.type !== "general" && channel?.type !== "escalation" && (
            <button onClick={() => setSettingsOpen(true)}
              title={tr("チャンネル設定", "Channel settings")} aria-label={tr("チャンネル設定", "Channel settings")}
              className={iconBtn(false)}>
              <Settings className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* 検索バー */}
      {searchOpen && (
        <div className="flex-shrink-0 px-6 py-2.5 border-b border-line">
          <div className="flex items-center gap-2 bg-panel border border-neon rounded-[14px] px-3 py-1.5">
            <Search className="w-4 h-4 text-dim shrink-0" aria-hidden="true" />
            <input ref={searchInputRef} type="search" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
              aria-label={tr("メッセージを検索", "Search messages")}
              placeholder={tr("メッセージを検索…", "Search messages…")}
              className="flex-1 bg-transparent text-sm text-fg placeholder:text-dim focus:outline-none"
              onKeyDown={e => { if (e.key === "Escape") { setSearchOpen(false); setSearchQuery(""); } }}
            />
            {searchQuery && (
              <span className="font-mono text-[11px] text-neon">{tr(`${displayMessages.length}件`, `${displayMessages.length} results`)}</span>
            )}
            {searchQuery && (
              <button onClick={() => setSearchQuery("")} aria-label={tr("検索をクリア", "Clear search")}
                className="w-6 h-6 flex items-center justify-center rounded-md text-dim hover:text-neon transition-colors">
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {loadFailed && (
        <p role="alert" data-testid="load-error" className="flex-shrink-0 mx-4 mt-3 text-xs text-red-300 bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2">
          {tr("メッセージを読み込めませんでした。自動で再試行します…", "Couldn't load messages. Retrying automatically…")}
        </p>
      )}

      {/* Messages */}
      <div ref={scrollAreaRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-4 py-4">
        {initialLoading ? (
          <div className="space-y-5 pt-4 px-3">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="flex gap-3">
                <div className="w-9 h-9 rounded-full bg-raised border border-line flex-shrink-0 animate-pulse" />
                <div className="flex-1 space-y-2 pt-1">
                  <div className="h-2.5 w-28 bg-raised rounded-sm animate-pulse" />
                  <div className={`h-3 bg-raised rounded-sm animate-pulse ${i % 2 === 0 ? "w-2/3" : "w-1/2"}`} />
                  <div className={`h-3 bg-raised rounded-sm animate-pulse ${i % 2 === 0 ? "w-1/3" : "w-2/5"}`} />
                </div>
              </div>
            ))}
          </div>
        ) : displayMessages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center text-dim">
            {searchQuery
              ? <><Search className="w-10 h-10 mb-4 text-dim" aria-hidden="true" /><p className="text-soft">{tr(`「${searchQuery}」に一致するメッセージはありません`, `No messages match "${searchQuery}"`)}</p></>
              : <><span className="w-16 h-16 mb-5 rounded-[14px] border border-line bg-panel flex items-center justify-center text-neon shadow-[0_0_32px_rgba(198,255,0,0.15)]">
                    <ChannelIcon className="w-7 h-7" aria-hidden="true" />
                  </span>
                  <p className="font-sans font-bold tracking-tight text-fg text-2xl">{tr(`# ${channel?.name ?? id} へようこそ`, `Welcome to # ${channel?.name ?? id}`)}</p>
                  <p className="text-sm mt-2 text-dim">{pick(channel, "description") || tr("メッセージを送って会話を始めましょう", "Send a message to start the conversation")}</p></>
            }
          </div>
        ) : (
          displayMessages.map((msg, i) => {
            const prev = displayMessages[i - 1];
            const showDate = !prev || !isSameDay(prev.createdAt, msg.createdAt);
            return (
              <div key={msg.id}>
                {showDate && (
                  <div className="flex items-center gap-3 my-5 px-3">
                    <div className="flex-1 h-px bg-line" />
                    <span className="label-mono text-dim text-[11px] px-2">{formatDate(msg.createdAt, locale)}</span>
                    <div className="flex-1 h-px bg-line" />
                  </div>
                )}
                <div>
                  <MessageBubble
                    msg={msg} channelId={id} agents={agents}
                    onReactionUpdate={loadMessages}
                    onEdit={setEditMsg}
                    onDelete={handleDelete}
                    onPin={handlePin}
                    isPinned={pinnedIds.includes(msg.id)}
                    isBookmarked={bookmarkedIds.includes(msg.id)}
                    onBookmark={handleBookmark}
                    searchQuery={searchQuery}
                  />
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Jump to bottom */}
      {showScrollBtn && !pinsOpen && (
        <button onClick={() => bottomRef.current?.scrollIntoView({ behavior: "smooth" })} aria-label={tr("最新メッセージへ移動", "Jump to latest")}
          className="absolute bottom-28 right-8 w-10 h-10 bg-neon hover:bg-neon-hover rounded-full shadow-[0_0_24px_rgba(198,255,0,0.35)] flex items-center justify-center text-ink transition-all z-10">
          <ArrowDown className="w-4 h-4" strokeWidth={2.5} aria-hidden="true" />
        </button>
      )}

      {/* Input */}
      <div className="flex-shrink-0 px-3 md:px-6 py-3 md:py-4 border-t border-line">
        <ChatInput
          agents={agents}
          onSubmit={send}
          disabled={sending}
          channelMembers={channel?.projectMembers ?? (channel?.members?.includes("all") ? undefined : channel?.members)}
        />
        {sending && <p className="label-mono text-dim text-[11px] mt-2 text-center">{tr("送信中... エージェントが対応します", "Sending… the agents will respond")}</p>}
      </div>

      {/* メンバーパネル */}
      {membersOpen && channel?.type === "project" && (
        <MembersPanel
          channelId={id}
          agents={agents}
          projectMembers={channel.projectMembers ?? []}
          onClose={() => setMembersOpen(false)}
          onUpdate={newMembers => setChannel(prev => prev ? { ...prev, projectMembers: newMembers } : prev)}
        />
      )}

      {/* ピン留めパネル */}
      {pinsOpen && (
        <PinsPanel
          pinnedIds={pinnedIds}
          messages={messages}
          onClose={() => setPinsOpen(false)}
          onUnpin={id_ => handlePin(id_, true)}
        />
      )}

      {/* 編集モーダル */}
      {editMsg && (
        <EditModal
          msg={editMsg}
          channelId={id}
          onClose={() => setEditMsg(null)}
          onSaved={loadMessages}
        />
      )}

      {/* チャンネル設定モーダル */}
      {settingsOpen && channel && (
        <ChannelSettingsModal
          channel={channel}
          onClose={() => setSettingsOpen(false)}
          onSaved={updated => setChannel(updated)}
        />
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
