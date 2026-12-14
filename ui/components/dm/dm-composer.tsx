"use client";
import { useRef, useState } from "react";
import { Loader2, Paperclip, X } from "lucide-react";
import { useLang } from "@/lib/i18n";
import { apiError } from "@/components/api-error";
import { FileIcon } from "./message-bubble";
import type { Attachment, PendingFile } from "./types";

/** Message box of a DM: attachments, upload, send. Calls `onSent` once the message was accepted. */
export function DmComposer({ employee, displayName, onSent }: {
  employee: string; displayName: string; onSent: () => void;
}) {
  const { tr } = useLang();
  const [input, setInput] = useState("");
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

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
    onSent();
  }

  const busy = sending || uploading;

  return (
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
          placeholder={tr(`${displayName} にメッセージ… (Shift+Enterで送信)`, `Message ${displayName}… (Shift+Enter to send)`)}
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
  );
}
