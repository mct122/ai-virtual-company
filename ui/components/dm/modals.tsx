"use client";
import { useState } from "react";
import { useLang } from "@/lib/i18n";
import { apiError } from "@/components/api-error";
import { useEscape } from "@/components/use-escape";
import type { DmMessage } from "./types";

export function DmConfirmModal({ message, onConfirm, onCancel }: {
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

export function DmEditModal({ msg, employee, onClose, onSaved }: {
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
