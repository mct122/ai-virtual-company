"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const nav = [
  { href: "/", label: "Dashboard", icon: "~" },
  { href: "/inbox", label: "Inbox", icon: ">" },
  { href: "/projects", label: "Projects", icon: "/" },
  { href: "/chat", label: "Chat", icon: "#" },
  { href: "/roster", label: "Roster", icon: "@" },
  { href: "/escalations", label: "Escalations", icon: "!" },
];

export function Sidebar() {
  const pathname = usePathname();
  return (
    <aside className="w-56 min-h-screen bg-rail border-r border-line flex flex-col">
      <div className="px-6 py-5 border-b border-line">
        <p className="text-xs text-dim">AI Virtual Company</p>
        <h1 className="text-fg font-bold text-lg tracking-tight mt-0.5">Company HQ</h1>
      </div>
      <nav className="flex-1 pr-3 py-4 space-y-1">
        {nav.map(({ href, label, icon }) => {
          const active = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-3 pl-5 pr-3 py-2.5 rounded-r-lg border-l-2 text-sm font-medium transition-colors ${
                active
                  ? "bg-hover text-neon-text border-neon"
                  : "border-transparent text-soft hover:bg-hover hover:text-fg"
              }`}
            >
              <span className={`w-4 text-center tabular-nums text-xs ${active ? "text-neon-text" : "text-dim"}`}>{icon}</span>
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="px-6 py-4 border-t border-line">
        <p className="tabular-nums text-xs text-dim">CEO: CEO</p>
      </div>
    </aside>
  );
}
