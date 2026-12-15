export function MarkdownPreview({ content }: { content: string }) {
  return (
    <div className="text-sm text-soft leading-relaxed space-y-1 tabular-nums">
      {content.split("\n").map((line, i) => {
        if (/^### /.test(line)) return <p key={i} className="text-neon-text font-bold mt-4">{line.replace(/^### /, "")}</p>;
        if (/^## /.test(line)) return <p key={i} className="text-fg font-bold text-base mt-5">{line.replace(/^## /, "")}</p>;
        if (/^# /.test(line)) return <p key={i} className="text-fg font-bold text-lg mt-4">{line.replace(/^# /, "")}</p>;
        if (/^- \[x\]/.test(line)) return <p key={i} className="text-dim line-through">{line.replace(/^- \[x\] /, "✓ ")}</p>;
        if (/^- \[ \]/.test(line)) return <p key={i} className="text-soft">{line.replace(/^- \[ \] /, "○ ")}</p>;
        if (/^- /.test(line)) return <p key={i} className="text-soft">{line.replace(/^- /, "• ")}</p>;
        if (/^\|/.test(line)) return <p key={i} className="text-dim text-xs">{line}</p>;
        if (line.trim() === "") return <div key={i} className="h-2" />;
        return <p key={i} className="text-soft">{line}</p>;
      })}
    </div>
  );
}
