import { File, FileImage, FileSpreadsheet, FileText } from "lucide-react";
import { formatSize } from "@/lib/chat-format";
import type { Attachment } from "./types";

export function FileIcon({ type, className = "w-4 h-4" }: { type: string; className?: string }) {
  if (type.startsWith("image/")) return <FileImage className={className} aria-hidden="true" />;
  if (type === "application/pdf" || type.startsWith("text/")) return <FileText className={className} aria-hidden="true" />;
  if (type.includes("spreadsheet") || type.includes("excel")) return <FileSpreadsheet className={className} aria-hidden="true" />;
  if (type.includes("word") || type.includes("document")) return <FileText className={className} aria-hidden="true" />;
  return <File className={className} aria-hidden="true" />;
}

export function AttachmentView({ attachments }: { attachments?: Attachment[] }) {
  if (!attachments?.length) return null;
  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {attachments.map((att, i) => {
        if (att.type.startsWith("image/")) return (
          <a key={i} href={att.url} target="_blank" rel="noreferrer">
            <img src={att.url} alt={att.name}
              className="max-w-[280px] max-h-[200px] object-cover rounded-[16px] border border-line hover:border-neon transition-colors cursor-pointer" />
          </a>
        );
        return (
          <a key={i} href={att.url} target="_blank" rel="noreferrer"
            className="flex items-center gap-2.5 bg-panel border border-line rounded-[16px] px-3 py-2 hover:border-neon transition-colors max-w-[240px] group/att">
            <span className="text-dim group-hover/att:text-neon-text transition-colors"><FileIcon type={att.type} className="w-5 h-5" /></span>
            <div className="min-w-0">
              <p className="text-fg text-xs truncate">{att.name}</p>
              <p className="text-dim tabular-nums text-xs">{formatSize(att.size)}</p>
            </div>
          </a>
        );
      })}
    </div>
  );
}
