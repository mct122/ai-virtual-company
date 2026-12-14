"use client";
import { useEffect, useRef, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import { MsgContent } from "@/components/msg-content";
import { useLang } from "@/lib/i18n";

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
function fileIcon(type: string) {
  if (type.startsWith("image/")) return "🖼";
  if (type === "application/pdf") return "📄";
  if (type.startsWith("text/")) return "📝";
  if (type.includes("spreadsheet") || type.includes("excel")) return "📊";
  if (type.includes("word") || type.includes("document")) return "📃";
  return "📎";
}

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
      <mark className="bg-yellow-400/30 text-yellow-200 rounded px-0.5">{text.slice(idx, idx + query.length)}</mark>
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
          className={`flex items-center gap-1 px-1.5 py-0.5 rounded-full text-xs border transition-colors ${
            r.users.includes("ceo")
              ? "bg-indigo-600/20 border-indigo-500/50 text-indigo-300"
              : "bg-[#1a1d21] border-[#2d2f33] text-[#9ea3b0] hover:border-indigo-500"
          }`}>
          <span>{r.emoji}</span>
          {r.users.length > 1 && <span>{r.users.length}</span>}
        </button>
      ))}
      <div className="relative" ref={pickerRef}>
        <button onClick={() => setShowPicker(p => !p)} title={tr("リアクションを追加", "Add reaction")} aria-label={tr("リアクションを追加", "Add reaction")}
          className="w-6 h-6 flex items-center justify-center rounded-full text-[#5d6270] hover:text-[#9ea3b0] hover:bg-[#2d2f33] text-xs transition-colors">
          +
        </button>
        {showPicker && (
          <div className="absolute bottom-full mb-1 left-0 bg-[#1a1d21] border border-[#2d2f33] rounded-xl p-2 shadow-2xl z-30 grid grid-cols-5 gap-0.5 w-40">
            {REACTION_EMOJIS.map(e => (
              <button key={e} onClick={() => toggle(e)}
                className="w-7 h-7 flex items-center justify-center rounded-lg hover:bg-[#2d2f33] text-base transition-colors">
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
    <div className={`flex gap-3 ${isCeo ? "flex-row-reverse" : ""} group`}
      onMouseEnter={() => setHovered(true)} onMouseLeave={() => { setHovered(false); setMenuOpen(false); }}>
      <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm flex-shrink-0 mt-0.5 ${
        isCeo ? "bg-indigo-900/60 text-indigo-300 font-bold" : "bg-[#1e2028] text-lg"
      }`}>
        {isCeo ? "C" : msg.emoji}
      </div>
      <div className={`max-w-[70%] flex flex-col gap-0.5 ${isCeo ? "items-end" : "items-start"}`}>
        <div className={`flex items-baseline gap-2 ${isCeo ? "flex-row-reverse" : ""}`}>
          <span className="text-[#9ea3b0] text-xs font-medium">{isCeo ? "CEO" : msg.author}</span>
          {msg.department && <span className="text-[#5d6270] text-xs">{dept(msg.department)}</span>}
          {hovered && <span className="text-[#3d4048] text-xs">{formatTime(msg.createdAt, locale)}</span>}
          {msg.editedAt && <span className="text-[#3d4048] text-xs italic">{tr("（編集済み）", "(edited)")}</span>}
          {isPinned && <span className="text-yellow-500 text-xs">📌</span>}
          {isBookmarked && <span className="text-yellow-400 text-xs">⭐</span>}
        </div>
        {msg.content && (
          <div className={`px-3 py-2 rounded-2xl text-sm ${
            isCeo ? "bg-indigo-600 text-white rounded-tr-sm" : "bg-[#1a1d21] text-[#d4d8e0] rounded-tl-sm"
          }`}>
            <MsgContent content={pick(msg, "content")} query={searchQuery} agents={agents} />
          </div>
        )}
        <AttachmentView attachments={msg.attachments} />
        <ReactionBar reactions={msg.reactions} msgId={msg.id} channelId={channelId} onUpdate={onReactionUpdate} />
      </div>

      {/* アクションメニュー */}
      {hovered && (
        <div className={`flex-shrink-0 self-start mt-1 relative ${isCeo ? "order-first" : ""}`}>
          <button onClick={() => setMenuOpen(p => !p)} aria-label={tr("メッセージの操作", "Message actions")}
            className="w-6 h-6 flex items-center justify-center rounded text-[#5d6270] hover:text-[#9ea3b0] hover:bg-[#2d2f33] text-xs transition-colors opacity-0 group-hover:opacity-100">
            ⋯
          </button>
          {menuOpen && (
            <div className={`absolute top-7 ${isCeo ? "right-0" : "left-0"} bg-[#1a1d21] border border-[#2d2f33] rounded-xl shadow-2xl z-40 min-w-[140px] py-1`}>
              <button onClick={() => { onPin(msg.id, isPinned); setMenuOpen(false); }}
                className="w-full text-left px-3 py-1.5 text-sm text-[#9ea3b0] hover:bg-[#2d2f33] transition-colors flex items-center gap-2">
                <span>📌</span> {isPinned ? tr("ピン解除", "Unpin") : tr("ピン留め", "Pin")}
              </button>
              <button onClick={() => { onBookmark(msg.id); setMenuOpen(false); }}
                className="w-full text-left px-3 py-1.5 text-sm text-[#9ea3b0] hover:bg-[#2d2f33] transition-colors flex items-center gap-2">
                <span>{isBookmarked ? "⭐" : "☆"}</span> {isBookmarked ? tr("ブックマーク解除", "Remove bookmark") : tr("ブックマーク", "Bookmark")}
              </button>
              {isCeo && (
                <>
                  <button onClick={() => { onEdit(msg); setMenuOpen(false); }}
                    className="w-full text-left px-3 py-1.5 text-sm text-[#9ea3b0] hover:bg-[#2d2f33] transition-colors flex items-center gap-2">
                    <span>✏️</span> {tr("編集", "Edit")}
                  </button>
                  <button onClick={() => { onDelete(msg.id); setMenuOpen(false); }}
                    className="w-full text-left px-3 py-1.5 text-sm text-red-400 hover:bg-[#2d2f33] transition-colors flex items-center gap-2">
                    <span>🗑️</span> {tr("削除", "Delete")}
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
  onSubmit: (content: string, mentions: string[], attachments: Attachment[]) => Promise<void>;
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
        setUploadError(data.error || tr(`${pf.file.name} のアップロードに失敗しました`, `Failed to upload ${pf.file.name}`));
        setUploading(false);
        return;
      }
    }
    setPendingFiles([]);
    setUploading(false);
    const mentions = [...value.matchAll(MENTION_RE)].map(m => m[1]);
    await onSubmit(value.trim(), mentions, attachments);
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
        <div className="absolute bottom-full mb-1 left-0 bg-[#1a1d21] border border-[#2d2f33] rounded-xl shadow-2xl w-64 overflow-hidden z-20 max-h-52 overflow-y-auto">
          {mentionOptions.map((a, i) => (
            <button key={a.key} onMouseDown={() => insertMention(a)}
              className={`w-full flex items-center gap-2 px-3 py-2 text-sm transition-colors ${i === mentionIdx ? "bg-indigo-600 text-white" : "text-[#9ea3b0] hover:bg-[#2d2f33]"}`}>
              <span>{a.emoji}</span>
              <span className="font-medium">{a.key === "all" ? "@all" : pick(a, "full_name")}</span>
              {a.department && <span className="text-xs opacity-60 ml-auto">{dept(a.department)}</span>}
            </button>
          ))}
        </div>
      )}

      {pendingFiles.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-2 px-1">
          {pendingFiles.map(pf => (
            <div key={pf.id} className="relative group flex-shrink-0">
              {pf.preview
                ? <img src={pf.preview} alt={pf.file.name} className="w-16 h-16 object-cover rounded-xl border border-[#2d2f33]" />
                : <div className="flex items-center gap-1.5 bg-[#1a1d21] border border-[#2d2f33] rounded-lg px-2.5 py-2 max-w-[140px]">
                    <span className="text-sm">{fileIcon(pf.file.type)}</span>
                    <span className="text-[#9ea3b0] text-xs truncate">{pf.file.name}</span>
                  </div>
              }
              <button onClick={() => removeFile(pf.id)}
                className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-[#3d4048] hover:bg-red-500 rounded-full text-white text-xs flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all">
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-end gap-2 bg-[#1a1d21] border border-[#2d2f33] rounded-xl px-3 py-2 focus-within:border-indigo-500 transition-colors">
        <button onClick={() => fileInputRef.current?.click()} disabled={busy}
          className="flex-shrink-0 text-[#5d6270] hover:text-[#9ea3b0] transition-colors pb-1.5 disabled:opacity-40" title={tr("ファイルを添付", "Attach files")}>
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
          </svg>
        </button>
        <textarea
          ref={textareaRef} value={value} onChange={handleChange} onKeyDown={handleKeyDown}
          placeholder={tr("メッセージを入力… (@でメンション、Shift+Enterで送信)", "Type a message… (@ to mention, Shift+Enter to send)")} rows={1} disabled={busy}
          className="flex-1 bg-transparent text-white text-sm placeholder-[#5d6270] resize-none focus:outline-none leading-6 max-h-40 overflow-auto"
          style={{ minHeight: "24px" }}
          onInput={e => { const el = e.currentTarget; el.style.height = "auto"; el.style.height = Math.min(el.scrollHeight, 160) + "px"; }}
        />
        <button onClick={handleSubmit} disabled={busy || (!value.trim() && pendingFiles.length === 0)}
          className="flex-shrink-0 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-30 text-white px-3 py-1.5 rounded-lg text-sm transition-colors font-medium">
          {uploading ? "⏳" : tr("送信", "Send")}
        </button>
      </div>

      <input ref={fileInputRef} type="file" multiple className="hidden"
        accept="image/*,.pdf,.txt,.md,.csv,.json,.xlsx,.docx,.py,.ts,.js,.tsx,.jsx"
        onChange={e => e.target.files && addFiles(e.target.files)} />
      {uploadError && <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2 mt-2">{uploadError}</p>}
    </div>
  );
}

// 削除確認モーダル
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

// 編集モーダル
function EditModal({ msg, channelId, onClose, onSaved }: {
  msg: Message; channelId: string; onClose: () => void; onSaved: () => void;
}) {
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
    if (!data.ok) { setError(data.error || tr("保存できませんでした", "Could not save")); return; }
    onSaved();
    onClose();
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-[#1a1d21] border border-[#2d2f33] rounded-2xl p-5 w-[500px] max-w-[90vw] shadow-2xl" onClick={e => e.stopPropagation()}>
        <h3 className="text-white font-semibold mb-3 text-sm">{tr("メッセージを編集", "Edit message")}</h3>
        <textarea value={text} onChange={e => { setText(e.target.value); setError(""); }} rows={4}
          className="w-full bg-[#0d1117] border border-[#2d2f33] rounded-xl px-3 py-2 text-sm text-white placeholder-[#5d6270] resize-none focus:outline-none focus:border-indigo-500"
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

// チャンネル設定モーダル
function ChannelSettingsModal({ channel, onClose, onSaved }: {
  channel: Channel; onClose: () => void; onSaved: (updated: Channel) => void;
}) {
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
    else setError(data.error || tr("保存できませんでした", "Could not save"));
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-[#1a1d21] border border-[#2d2f33] rounded-2xl p-5 w-[480px] max-w-[90vw] shadow-2xl" onClick={e => e.stopPropagation()}>
        <h3 className="text-white font-semibold mb-4 text-sm">{tr("チャンネル設定", "Channel settings")}</h3>
        <div className="space-y-3">
          <div>
            <label className="text-[#8b949e] text-xs font-semibold uppercase mb-1 block">{tr("チャンネル名", "Channel name")}</label>
            <input value={name} onChange={e => { setName(e.target.value); setError(""); }}
              className={`w-full bg-[#0d1117] border text-white text-sm rounded-xl px-3 py-2 focus:outline-none focus:border-indigo-500 ${error ? "border-red-500/70" : "border-[#2d2f33]"}`}
              onKeyDown={e => { if (e.key === "Enter") save(); if (e.key === "Escape") onClose(); }}
              autoFocus />
          </div>
          <div>
            <label className="text-[#8b949e] text-xs font-semibold uppercase mb-1 block">{tr("説明", "Description")}</label>
            <textarea value={desc} onChange={e => setDesc(e.target.value)} rows={3}
              className="w-full bg-[#0d1117] border border-[#2d2f33] text-white text-sm rounded-xl px-3 py-2 focus:outline-none focus:border-indigo-500 resize-none"
              onKeyDown={e => { if (e.key === "Escape") onClose(); }} />
          </div>
          {error && <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 mt-4">
          <button onClick={onClose} className="px-3 py-1.5 text-sm text-[#9ea3b0] hover:text-white transition-colors">{tr("キャンセル", "Cancel")}</button>
          <button onClick={save} disabled={saving || !name.trim()}
            className="px-4 py-1.5 text-sm bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white rounded-lg transition-colors">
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
  const { tr, pick, locale } = useLang();
  const pinned = pinnedIds.map(id => messages.find(m => m.id === id)).filter(Boolean) as Message[];
  return (
    <div className="absolute top-0 right-0 h-full w-80 bg-[#0f1117] border-l border-[#1e2028] z-30 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-[#1e2028]">
        <h3 className="text-white font-semibold text-sm">{tr("📌 ピン留めメッセージ", "📌 Pinned messages")}</h3>
        <button onClick={onClose} className="text-[#5d6270] hover:text-white transition-colors text-lg leading-none">×</button>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {pinned.length === 0
          ? <p className="text-[#5d6270] text-sm text-center mt-8">{tr("ピン留めはありません", "No pinned messages")}</p>
          : pinned.map(msg => (
            <div key={msg.id} className="bg-[#1a1d21] border border-[#2d2f33] rounded-xl p-3 group">
              <div className="flex items-center gap-2 mb-1.5">
                <span className="text-base">{msg.role === "ceo" ? "👔" : msg.emoji}</span>
                <span className="text-[#9ea3b0] text-xs font-medium">{msg.role === "ceo" ? "CEO" : msg.author}</span>
                <span className="text-[#3d4048] text-xs ml-auto">{formatTime(msg.createdAt, locale)}</span>
              </div>
              <p className="text-[#d4d8e0] text-xs leading-relaxed whitespace-pre-wrap break-words line-clamp-4">{pick(msg, "content")}</p>
              <button onClick={() => onUnpin(msg.id)}
                className="mt-2 text-xs text-[#5d6270] hover:text-red-400 transition-colors opacity-0 group-hover:opacity-100">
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
  const { tr, dept, pick } = useLang();
  const [members, setMembers] = useState<string[]>(projectMembers);
  const [saving, setSaving] = useState(false);

  async function add(key: string) {
    if (members.includes(key)) return;
    const next = [...members, key];
    setMembers(next);
    await fetch(`/api/projects/${channelId}/members`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key }),
    });
    onUpdate(next);
  }

  async function remove(key: string) {
    const next = members.filter(m => m !== key);
    setMembers(next);
    await fetch(`/api/projects/${channelId}/members`, {
      method: "DELETE", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key }),
    });
    onUpdate(next);
  }

  const available = agents.filter(a => !members.includes(a.key));

  return (
    <div className="absolute top-0 right-0 h-full w-72 bg-[#0f1117] border-l border-[#1e2028] z-30 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-[#1e2028]">
        <h3 className="text-white font-semibold text-sm">{tr("👥 プロジェクトメンバー", "👥 Project members")}</h3>
        <button onClick={onClose} className="text-[#5d6270] hover:text-white text-lg leading-none">×</button>
      </div>
      <div className="flex-1 overflow-y-auto p-4">
        <p className="text-[#5d6270] text-xs mb-3">{tr(`アサイン済み (${members.length}名)`, `Assigned (${members.length})`)}</p>
        <div className="space-y-1.5 mb-5">
          {members.length === 0 && <p className="text-[#3d4048] text-xs">{tr("メンバーなし", "No members")}</p>}
          {members.map(k => {
            const a = agents.find(ag => ag.key === k);
            return a ? (
              <div key={k} className="flex items-center gap-2 bg-[#1a1d21] rounded-xl px-3 py-2 group">
                <span className="text-base">{a.emoji}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-[#d4d8e0] text-xs font-medium truncate">{pick(a, "full_name")}</p>
                  <p className="text-[#5d6270] text-xs">{dept(a.department)}</p>
                </div>
                <button onClick={() => remove(k)}
                  className="opacity-0 group-hover:opacity-100 text-red-400 hover:text-red-300 text-xs transition-all">
                  {tr("外す", "Remove")}
                </button>
              </div>
            ) : null;
          })}
        </div>

        <p className="text-[#5d6270] text-xs mb-3">{tr("追加できるメンバー", "Available members")}</p>
        <div className="space-y-1.5">
          {available.map(a => (
            <button key={a.key} onClick={() => add(a.key)}
              className="w-full flex items-center gap-2 hover:bg-[#1a1d21] rounded-xl px-3 py-2 transition-colors group">
              <span className="text-base">{a.emoji}</span>
              <div className="flex-1 min-w-0 text-left">
                <p className="text-[#9ea3b0] text-xs font-medium">{pick(a, "full_name")}</p>
                <p className="text-[#5d6270] text-xs">{dept(a.department)}</p>
              </div>
              <span className="opacity-0 group-hover:opacity-100 text-indigo-400 text-xs transition-all">{tr("追加", "Add")}</span>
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
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const lastCountRef = useRef(0);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch(`/api/channels/${id}`).then(r => r.json()).then(setChannel);
    fetch("/api/roster").then(r => r.json()).then(setAgents);
    fetch(`/api/channels/${id}/pins`).then(r => r.json()).then(setPinnedIds);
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
    const data: Message[] = await fetch(`/api/channels/${id}/messages`).then(r => r.json());
    setMessages(data);
    setInitialLoading(false);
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
    await fetch(`/api/channels/${id}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content, mentions, attachments }),
    });
    setSending(false);
    loadMessages();
  }

  function handleDelete(msgId: string) {
    setDeleteConfirmId(msgId);
  }

  async function confirmDelete(msgId: string) {
    await fetch(`/api/channels/${id}/messages`, {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ msgId }),
    });
    setDeleteConfirmId(null);
    loadMessages();
    setPinnedIds(prev => prev.filter(p => p !== msgId));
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
    if (isPinned) {
      await fetch(`/api/channels/${id}/pins`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ msgId }),
      });
      setPinnedIds(prev => prev.filter(p => p !== msgId));
    } else {
      await fetch(`/api/channels/${id}/pins`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ msgId }),
      });
      setPinnedIds(prev => [msgId, ...prev.filter(p => p !== msgId)]);
    }
  }

  // 検索フィルター
  const displayMessages = searchQuery
    ? messages.filter(m => m.content.toLowerCase().includes(searchQuery.toLowerCase()) || m.author.toLowerCase().includes(searchQuery.toLowerCase()))
    : messages;

  const CH_ICON: Record<string, string> = { general: "🌐", escalation: "🚨", project: "📁", custom: "#" };
  const icon = channel ? (CH_ICON[channel.type] || "#") : "#";
  const memberCount = channel?.members?.includes("all") ? tr("全員", "Everyone") : tr(`${channel?.members?.length ?? 0}名`, `${channel?.members?.length ?? 0} members`);

  return (
    <div className="flex flex-col h-full relative">
      {/* Header */}
      <div className="flex-shrink-0 px-6 py-3 border-b border-[#1e2028] flex items-center gap-3">
        <span className="text-xl">{icon}</span>
        <div className="min-w-0">
          <h1 className="text-white font-bold text-sm leading-none">{channel?.name ?? id}</h1>
          {channel?.description && <p className="text-[#5d6270] text-xs mt-0.5 truncate max-w-md">{pick(channel, "description")}</p>}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {channel?.projectMembers && (
            <div className="flex -space-x-1">
              {channel.projectMembers.slice(0, 5).map(k => {
                const a = agents.find(ag => ag.key === k);
                return a ? (
                  <div key={k} title={pick(a, "full_name")}
                    className="w-6 h-6 rounded-full bg-[#1e2028] border border-[#0f1117] flex items-center justify-center text-xs">
                    {a.emoji}
                  </div>
                ) : null;
              })}
            </div>
          )}
          <span className="text-[#5d6270] text-xs">{memberCount}</span>

          {/* メンバーボタン（プロジェクトチャンネルのみ） */}
          {channel?.type === "project" && (
            <button onClick={() => { setMembersOpen(p => !p); if (pinsOpen) setPinsOpen(false); }}
              title={tr("メンバー管理", "Manage members")}
              className={`w-7 h-7 flex items-center justify-center rounded-lg transition-colors text-sm relative ${
                membersOpen ? "bg-indigo-600/20 text-indigo-400" : "text-[#5d6270] hover:text-[#9ea3b0] hover:bg-[#2d2f33]"
              }`}>
              👥
              {channel.projectMembers && channel.projectMembers.length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 bg-indigo-500 rounded-full text-[8px] text-white font-bold flex items-center justify-center">
                  {channel.projectMembers.length}
                </span>
              )}
            </button>
          )}

          {/* ピン留めボタン */}
          <button onClick={() => { setPinsOpen(p => !p); if (membersOpen) setMembersOpen(false); }} title={tr("ピン留めメッセージ", "Pinned messages")}
            className={`relative w-7 h-7 flex items-center justify-center rounded-lg transition-colors text-sm ${
              pinsOpen ? "bg-yellow-500/20 text-yellow-400" : "text-[#5d6270] hover:text-[#9ea3b0] hover:bg-[#2d2f33]"
            }`}>
            📌
            {pinnedIds.length > 0 && (
              <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 bg-yellow-500 rounded-full text-[8px] text-black font-bold flex items-center justify-center">
                {pinnedIds.length}
              </span>
            )}
          </button>

          {/* 検索ボタン */}
          <button onClick={() => { setSearchOpen(p => !p); if (searchOpen) setSearchQuery(""); }}
            title={tr("メッセージを検索", "Search messages")}
            className={`w-7 h-7 flex items-center justify-center rounded-lg transition-colors text-sm ${
              searchOpen ? "bg-indigo-600/20 text-indigo-400" : "text-[#5d6270] hover:text-[#9ea3b0] hover:bg-[#2d2f33]"
            }`}>
            🔍
          </button>

          {/* 設定ボタン（escalation以外） */}
          {channel?.type !== "general" && channel?.type !== "escalation" && (
            <button onClick={() => setSettingsOpen(true)} title={tr("チャンネル設定", "Channel settings")}
              className="w-7 h-7 flex items-center justify-center rounded-lg transition-colors text-sm text-[#5d6270] hover:text-[#9ea3b0] hover:bg-[#2d2f33]">
              ⚙️
            </button>
          )}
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
            {searchQuery && (
              <span className="text-[#5d6270] text-xs">{tr(`${displayMessages.length}件`, `${displayMessages.length} results`)}</span>
            )}
            {searchQuery && (
              <button onClick={() => setSearchQuery("")} className="text-[#5d6270] hover:text-white transition-colors text-sm">×</button>
            )}
          </div>
        </div>
      )}

      {/* Messages */}
      <div ref={scrollAreaRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-6 py-4 space-y-1">
        {initialLoading ? (
          <div className="space-y-4 pt-4">
            {[...Array(4)].map((_, i) => (
              <div key={i} className={`flex gap-3 ${i % 3 === 2 ? "flex-row-reverse" : ""}`}>
                <div className="w-8 h-8 rounded-full bg-[#1e2028] flex-shrink-0 animate-pulse" />
                <div className="space-y-1.5 max-w-[60%]">
                  <div className="h-2.5 w-20 bg-[#1e2028] rounded animate-pulse" />
                  <div className={`h-8 bg-[#1e2028] rounded-2xl animate-pulse ${i % 2 === 0 ? "w-48" : "w-72"}`} />
                </div>
              </div>
            ))}
          </div>
        ) : displayMessages.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center text-[#5d6270]">
            {searchQuery
              ? <><div className="text-4xl mb-3">🔍</div><p className="text-[#9ea3b0]">{tr(`「${searchQuery}」に一致するメッセージはありません`, `No messages match "${searchQuery}"`)}</p></>
              : <><div className="text-5xl mb-4">{icon}</div>
                  <p className="font-semibold text-[#9ea3b0] text-lg">{tr(`# ${channel?.name ?? id} へようこそ`, `Welcome to # ${channel?.name ?? id}`)}</p>
                  <p className="text-sm mt-2">{pick(channel, "description") || tr("メッセージを送って会話を始めましょう", "Send a message to start the conversation")}</p></>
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
                    <div className="flex-1 h-px bg-[#1e2028]" />
                    <span className="text-[#5d6270] text-xs px-2">{formatDate(msg.createdAt, locale)}</span>
                    <div className="flex-1 h-px bg-[#1e2028]" />
                  </div>
                )}
                <div className="py-0.5">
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
          className="absolute bottom-28 right-8 w-9 h-9 bg-indigo-600 hover:bg-indigo-500 rounded-full shadow-lg flex items-center justify-center text-white text-sm transition-all z-10">
          ↓
        </button>
      )}

      {/* Input */}
      <div className="flex-shrink-0 px-6 py-4 border-t border-[#1e2028]">
        <ChatInput
          agents={agents}
          onSubmit={send}
          disabled={sending}
          channelMembers={channel?.projectMembers ?? (channel?.members?.includes("all") ? undefined : channel?.members)}
        />
        {sending && <p className="text-[#5d6270] text-xs mt-1.5 text-center">{tr("送信中... エージェントが対応します", "Sending… the agents will respond")}</p>}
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
