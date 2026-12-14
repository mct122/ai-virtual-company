// Two-letter initials in a dark circle (replaces emoji avatars in the Neon lime theme).
export function initials(name: string | undefined): string {
  const clean = (name || "?").replace(/[（(].*$/, "").trim();
  const parts = clean.split(/[\s_-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

const SIZES = { sm: "w-7 h-7 text-[10px]", md: "w-9 h-9 text-xs", lg: "w-12 h-12 text-sm" } as const;

export function Avatar({ name, size = "md", highlight = false, className = "" }: {
  name: string | undefined; size?: keyof typeof SIZES; highlight?: boolean; className?: string;
}) {
  return (
    <div aria-hidden="true"
      className={`${SIZES[size]} shrink-0 rounded-full flex items-center justify-center font-mono font-bold border ${
        highlight ? "bg-neon text-ink border-neon" : "bg-raised text-neon border-line-strong"
      } ${className}`}>
      {initials(name)}
    </div>
  );
}
