"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const nav = [
  { href: "/", label: "Dashboard", icon: "📋" },
  { href: "/inbox", label: "Inbox", icon: "📥" },
  { href: "/projects", label: "Projects", icon: "📁" },
  { href: "/chat", label: "Chat", icon: "💬" },
  { href: "/roster", label: "Roster", icon: "👥" },
  { href: "/escalations", label: "Escalations", icon: "🚨" },
];

export function Sidebar() {
  const pathname = usePathname();
  return (
    <aside className="w-56 min-h-screen bg-neutral-900 border-r border-neutral-800 flex flex-col">
      <div className="px-6 py-5 border-b border-neutral-800">
        <p className="text-xs text-neutral-500 font-medium tracking-widest uppercase">AI Virtual Company</p>
        <h1 className="text-white font-bold text-lg mt-0.5">Company HQ</h1>
      </div>
      <nav className="flex-1 px-3 py-4 space-y-1">
        {nav.map(({ href, label, icon }) => {
          const active = pathname === href;
          return (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                active
                  ? "bg-neon text-ink"
                  : "text-neutral-400 hover:bg-neutral-800 hover:text-white"
              }`}
            >
              <span className="text-base">{icon}</span>
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="px-6 py-4 border-t border-neutral-800">
        <p className="text-xs text-neutral-600">CEO: CEO</p>
      </div>
    </aside>
  );
}
