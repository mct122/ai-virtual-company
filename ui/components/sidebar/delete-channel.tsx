"use client";
import { useLang } from "@/lib/i18n";
import { useEscape } from "@/components/use-escape";

// Channel delete confirmation modal
export function DeleteChannelDialog({ channelId, onCancel, onConfirm }: {
  channelId: string; onCancel: () => void; onConfirm: () => void;
}) {
  useEscape(onCancel);
  const { tr } = useLang();
  return (
    <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50" onClick={onCancel} role="dialog" aria-modal="true" aria-label={tr("チャンネルの削除", "Delete channel")}>
      <div className="bg-panel border border-line rounded-[22px] p-5 w-72 shadow-2xl shadow-black" onClick={e => e.stopPropagation()}>
        <p className="text-fg text-sm font-semibold mb-1">{tr(`「${channelId}」を削除しますか？`, `Delete "${channelId}"?`)}</p>
        <p className="text-dim text-xs mb-4">{tr("この操作は取り消せません。", "This cannot be undone.")}</p>
        <div className="flex justify-end gap-2">
          <button onClick={onCancel} className="px-3 py-1.5 text-sm text-dim hover:text-fg transition-colors">{tr("キャンセル", "Cancel")}</button>
          <button onClick={onConfirm} className="px-4 py-1.5 text-sm font-semibold bg-red-600 hover:bg-red-500 text-white rounded-full transition-colors">{tr("削除", "Delete")}</button>
        </div>
      </div>
    </div>
  );
}

// Delete error toast
export function DeleteErrorToast({ message, onClose }: { message: string; onClose: () => void }) {
  const { tr } = useLang();
  return (
    <div className="fixed bottom-6 left-4 bg-panel border border-red-500/60 text-red-600 text-xs px-4 py-2.5 rounded-[16px] shadow-2xl shadow-black z-50 flex items-center gap-3">
      <span>{message}</span>
      <button onClick={onClose} className="text-red-700 hover:text-fg transition-colors leading-none" aria-label={tr("閉じる", "Close")}>×</button>
    </div>
  );
}
