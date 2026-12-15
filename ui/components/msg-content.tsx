import React from "react";

type Agent = { key: string; full_name: string; emoji: string; department: string };

// Parse inline elements (bold / italic / inline-code / @mention)
function renderInline(text: string, query: string, agentKeys: Set<string>, baseKey: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const re = /(\*\*(.+?)\*\*|\*(.+?)\*|`([^`]+)`|@([\w\u3040-\u9FFF\u30A0-\u30FF]+))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;

  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      parts.push(highlight(text.slice(last, m.index), query, `${baseKey}-p${i++}`));
    }
    if (m[2] !== undefined) {
      parts.push(<strong key={`${baseKey}-b${i++}`}>{m[2]}</strong>);
    } else if (m[3] !== undefined) {
      parts.push(<em key={`${baseKey}-i${i++}`}>{m[3]}</em>);
    } else if (m[4] !== undefined) {
      parts.push(
        <code key={`${baseKey}-c${i++}`}
          className="bg-raised text-neon-text px-1.5 py-0.5 rounded-[6px] text-[0.85em] font-mono border border-line">
          {m[4]}
        </code>
      );
    } else if (m[5] !== undefined) {
      const name = m[5];
      const known = agentKeys.has(name) || name === "all" || name === "CEO";
      parts.push(
        <span key={`${baseKey}-m${i++}`}
          className={known
            ? "inline-flex items-center gap-0.5 bg-neon/10 text-neon-text text-xs font-semibold rounded-full px-1.5 py-0.5 mx-0.5 border border-neon/40"
            : "text-neon-text font-medium"
          }>
          @{name}
        </span>
      );
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) {
    parts.push(highlight(text.slice(last), query, `${baseKey}-p${i++}`));
  }
  return parts;
}

function highlight(text: string, query: string, key: string): React.ReactNode {
  if (!query || !text) return text;
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return text;
  return (
    <span key={key}>
      {text.slice(0, idx)}
      <mark className="bg-neon text-ink rounded-full px-0.5">
        {text.slice(idx, idx + query.length)}
      </mark>
      {text.slice(idx + query.length)}
    </span>
  );
}

export function MsgContent({
  content, query = "", agents = [],
}: {
  content: string;
  query?: string;
  agents?: Agent[];
}) {
  const agentKeys = new Set(agents.map(a => a.key));
  const nodes: React.ReactNode[] = [];

  // Split out code blocks first
  const segments: { type: "text" | "code"; lang?: string; content: string }[] = [];
  const codeRe = /```(\w*)\n?([\s\S]*?)```/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = codeRe.exec(content)) !== null) {
    if (m.index > last) segments.push({ type: "text", content: content.slice(last, m.index) });
    segments.push({ type: "code", lang: m[1], content: m[2].trimEnd() });
    last = m.index + m[0].length;
  }
  if (last < content.length) segments.push({ type: "text", content: content.slice(last) });

  segments.forEach((seg, si) => {
    if (seg.type === "code") {
      nodes.push(
        <pre key={`seg-${si}`}
          className="bg-ink border border-line border-l-2 border-l-neon rounded-[14px] px-4 py-3 text-xs text-fg/90 font-mono overflow-x-auto my-2 whitespace-pre">
          {seg.content}
        </pre>
      );
      return;
    }

    const lines = seg.content.split("\n");
    let bulletBuffer: { content: string; li: number }[] = [];

    const flushBullets = (bsi: number) => {
      if (!bulletBuffer.length) return;
      nodes.push(
        <ul key={`ul-${bsi}`} className="my-1 space-y-0.5 pl-1">
          {bulletBuffer.map(({ content: bc, li }) => (
            <li key={`li-${bsi}-${li}`} className="flex gap-2 items-start">
              <span className="text-dim mt-0.5 flex-shrink-0">•</span>
              <span>{renderInline(bc, query, agentKeys, `ul-${bsi}-${li}`)}</span>
            </li>
          ))}
        </ul>
      );
      bulletBuffer = [];
    };

    lines.forEach((line, li) => {
      const isLast = si === segments.length - 1 && li === lines.length - 1;

      // Headings
      const hm = line.match(/^(#{1,3})\s+(.+)/);
      if (hm) {
        flushBullets(si * 1000 + li);
        const level = hm[1].length;
        const cls = level === 1
          ? "text-base font-bold text-fg mt-2 mb-1"
          : level === 2
          ? "text-sm font-bold text-fg mt-1.5 mb-0.5"
          : "text-sm font-semibold text-soft mt-1";
        nodes.push(
          <div key={`h-${si}-${li}`} className={cls}>
            {renderInline(hm[2], query, agentKeys, `h-${si}-${li}`)}
          </div>
        );
        return;
      }

      // Bullet lists (buffered and rendered in one go)
      const bm = line.match(/^[-*]\s+(.+)/);
      if (bm) {
        bulletBuffer.push({ content: bm[1], li });
        return;
      }

      flushBullets(si * 1000 + li);

      // Blank line
      if (!line.trim()) {
        nodes.push(<br key={`br-${si}-${li}`} />);
        return;
      }

      // Normal line
      nodes.push(
        <span key={`ln-${si}-${li}`}>
          {renderInline(line, query, agentKeys, `ln-${si}-${li}`)}
          {!isLast && "\n"}
        </span>
      );
    });

    flushBullets(si * 1000 + 9999);
  });

  return (
    <span className="whitespace-pre-wrap break-words leading-relaxed">
      {nodes}
    </span>
  );
}
