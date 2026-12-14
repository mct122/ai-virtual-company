"use client";
import { useState } from "react";
import { useLang } from "@/lib/i18n";
import { apiError } from "@/components/api-error";
import { useEscape } from "@/components/use-escape";
import type { Channel, Message } from "./types";

// Delete confirmation modal
export function ConfirmModal({ message, onConfirm, onCancel }: {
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

// Edit modal
export function EditModal({ msg, channelId, onClose, onSaved }: {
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

// Channel settings modal
export function ChannelSettingsModal({ channel, onClose, onSaved }: {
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
