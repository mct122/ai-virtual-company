"use client";
import { useRef, useState } from "react";
import { AtSign, LoaderCircle, Paperclip, X } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { useLang } from "@/lib/i18n";
import { apiError } from "@/components/api-error";
import { FileIcon } from "./attachment-view";
import { MENTION_RE, useMentions } from "./use-mentions";
import type { Agent, Attachment, PendingFile } from "./types";

export function ChatInput({ agents, onSubmit, disabled, channelMembers }: {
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
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { mentionOpen, mentionOptions, mentionIdx, detectMention, insertMention, handleMentionKey } =
    useMentions({ agents, channelMembers, value, setValue, textareaRef });

  function handleChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const val = e.target.value;
    setValue(val);
    detectMention(val, e.target.selectionStart);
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
    if (handleMentionKey(e)) return;
    if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); handleSubmit(); }
  }

  const busy = disabled || uploading;

  return (
    <div className="relative">
      {mentionOpen && mentionOptions.length > 0 && (
        <div className="absolute bottom-full mb-2 left-0 bg-panel border border-line rounded-[16px] shadow-2xl shadow-black/15 w-72 overflow-hidden z-20 max-h-56 overflow-y-auto py-1">
          {mentionOptions.map((a, i) => (
            <button key={a.key} onMouseDown={() => insertMention(a)}
              className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-sm transition-colors border-l-2 ${
                i === mentionIdx ? "bg-neon/10 text-neon-text border-neon" : "text-soft border-transparent hover:bg-hover"
              }`}>
              {a.key === "all"
                ? <span className="w-7 h-7 shrink-0 rounded-full flex items-center justify-center border border-line-strong bg-raised text-neon-text" aria-hidden="true"><AtSign className="w-3.5 h-3.5" /></span>
                : <Avatar name={a.full_name} size="sm" highlight={i === mentionIdx} />}
              <span className="font-medium truncate">{a.key === "all" ? "@all" : pick(a, "full_name")}</span>
              {a.department && <span className="tabular-nums text-xs text-dim ml-auto shrink-0">{dept(a.department)}</span>}
            </button>
          ))}
        </div>
      )}

      {pendingFiles.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-2 px-1">
          {pendingFiles.map(pf => (
            <div key={pf.id} className="relative group flex-shrink-0">
              {pf.preview
                ? <img src={pf.preview} alt={pf.file.name} className="w-16 h-16 object-cover rounded-[16px] border border-line" />
                : <div className="flex items-center gap-1.5 bg-panel border border-line rounded-[16px] px-2.5 py-2 max-w-[160px]">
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
          className="flex-shrink-0 w-8 h-8 flex items-center justify-center rounded-full text-dim hover:text-neon-text transition-colors disabled:opacity-40" title={tr("ファイルを添付", "Attach files")} aria-label={tr("ファイルを添付", "Attach files")}>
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
          className="flex-shrink-0 h-8 min-w-[64px] flex items-center justify-center bg-neon hover:bg-neon-hover disabled:opacity-40 disabled:hover:bg-neon text-ink px-4 rounded-full text-sm transition-colors font-semibold">
          {uploading ? <LoaderCircle className="w-4 h-4 animate-spin" aria-hidden="true" /> : tr("送信", "Send")}
        </button>
      </div>

      <input ref={fileInputRef} type="file" multiple className="hidden"
        accept="image/*,.pdf,.txt,.md,.csv,.json,.xlsx,.docx,.py,.ts,.js,.tsx,.jsx"
        onChange={e => e.target.files && addFiles(e.target.files)} />
      {uploadError && <p className="text-red-700 text-xs bg-red-500/10 border border-red-500/20 rounded-[16px] px-3 py-2 mt-2">{uploadError}</p>}
    </div>
  );
}
