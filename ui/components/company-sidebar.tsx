"use client";
import { useEffect, useState, useCallback, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LanguageToggle } from "@/components/language-toggle";
import { Avatar } from "@/components/avatar";
import { useLang } from "@/lib/i18n";
import { apiError } from "@/components/api-error";
import { useEscape } from "@/components/use-escape";
import { StatusDot, StatusLegend } from "@/components/agent-status";
import { statusOf, type AgentStatusMap } from "@/lib/agent-status";

function NotificationBell() {
  const { tr } = useLang();
  const [permission, setPermission] = useState<NotificationPermission>("default");

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setPermission(Notification.permission);
    }
  }, []);

  async function requestPermission() {
    if (!("Notification" in window)) return;
    const p = await Notification.requestPermission();
    setPermission(p);
  }

  if (permission === "granted") return null;

  return (
    <button
      onClick={requestPermission}
      title={permission === "denied" ? tr("通知がブロックされています（ブラウザ設定から変更してください）", "Notifications are blocked (change this in your browser settings)") : tr("通知を有効にする", "Enable notifications")}
      className={`w-7 h-7 flex items-center justify-center rounded-md border transition-colors ${
        permission === "denied"
          ? "text-dim border-line cursor-not-allowed"
          : "text-dim border-line hover:text-neon hover:border-neon"
      }`}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
    </button>
  );
}

type Channel = { id: string; name: string; type: string; description: string; lastMessageAt?: string };
type Agent = { key: string; full_name: string; emoji: string; department: string };
type DmSummary = Record<string, { lastMessageAt: string }>;

const CH_ICON: Record<string, string> = {
  general: "#", escalation: "!", project: "/", custom: "#",
};
const SIDEBAR_POLL_MS = 5_000; // サイドバーのポーリング間隔（ms）

function CreateChannelModal({ agents, onClose, onCreated }: {
  agents: Agent[];
  onClose: () => void;
  onCreated: (ch: Channel) => void;
}) {
  useEscape(onClose);
  const { tr, dept, pick } = useLang();
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [members, setMembers] = useState<string[]>(["all"]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  function toggleMember(key: string) {
    if (key === "all") { setMembers(["all"]); return; }
    setMembers(prev => {
      const next = prev.filter(m => m !== "all");
      return next.includes(key) ? next.filter(m => m !== key) : [...next, key];
    });
  }

  async function create() {
    if (!name.trim()) return;
    if (name.trim().length > 50) { setError(tr("チャンネル名は50文字以内にしてください", "Channel name must be 50 characters or fewer")); return; }
    setError("");
    setLoading(true);
    const res = await fetch("/api/channels", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), description: desc.trim(), members }),
    });
    const data = await res.json().catch(() => ({ ok: false }));
    if (data.ok) onCreated(data.channel);
    else setError(apiError(data, tr, tr("エラーが発生しました", "Something went wrong")));
    setLoading(false);
  }

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="create-channel-title">
      <div className="bg-panel border border-line rounded-[14px] w-96 max-w-[92vw] p-6 shadow-2xl shadow-black" onClick={e => e.stopPropagation()}>
        <h2 id="create-channel-title" className="text-fg font-bold text-lg tracking-tight mb-5">{tr("チャンネルを作成", "Create channel")}</h2>
        <div className="space-y-4">
          <div>
            <label htmlFor="new-channel-name" className="label-mono text-dim text-[10px] mb-1.5 block">{tr("チャンネル名", "Channel name")}</label>
            <input id="new-channel-name" autoFocus value={name} onChange={e => { setName(e.target.value); setError(""); }}
              onKeyDown={e => e.key === "Enter" && create()}
              placeholder={tr("例: marketing-2026", "e.g. marketing-2026")}
              className={`w-full bg-ink border text-fg placeholder:text-dim text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-neon transition-colors ${error ? "border-red-500/70" : "border-line"}`} />
          </div>
          <div>
            <label htmlFor="new-channel-desc" className="label-mono text-dim text-[10px] mb-1.5 block">{tr("説明（任意）", "Description (optional)")}</label>
            <input id="new-channel-desc" value={desc} onChange={e => setDesc(e.target.value)}
              placeholder={tr("このチャンネルの目的", "What is this channel for?")}
              className="w-full bg-ink border border-line text-fg placeholder:text-dim text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-neon transition-colors" />
          </div>
          <div>
            <label className="label-mono text-dim text-[10px] mb-2 block">{tr("メンバー", "Members")}</label>
            <div className="space-y-1 max-h-40 overflow-auto">
              <button onClick={() => toggleMember("all")}
                className={`w-full text-left flex items-center gap-2 px-3 py-1.5 rounded-lg border text-sm transition-colors ${members.includes("all") ? "bg-neon/10 text-neon border-neon" : "border-transparent text-soft hover:bg-hover hover:text-fg"}`}>
                <span className="w-7 text-center font-mono font-bold text-neon">@</span><span>{tr("全員（@all）", "Everyone (@all)")}</span>
              </button>
              {agents.map(a => (
                <button key={a.key} onClick={() => toggleMember(a.key)}
                  className={`w-full text-left flex items-center gap-2 px-3 py-1.5 rounded-lg border text-sm transition-colors ${members.includes(a.key) ? "bg-neon/10 text-neon border-neon" : "border-transparent text-soft hover:bg-hover hover:text-fg"}`}>
                  <Avatar name={pick(a, "full_name")} size="sm" /><span className="truncate">{pick(a, "full_name")}</span>
                  <span className="font-mono text-[10px] text-dim ml-auto shrink-0">{dept(a.department)}</span>
                </button>
              ))}
            </div>
          </div>
          {error && <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{error}</p>}
          <div className="flex gap-2 pt-2">
            <button onClick={create} disabled={loading || !name.trim()}
              className="flex-1 bg-neon hover:bg-neon-hover disabled:opacity-40 text-ink text-sm py-2 rounded-lg transition-colors font-semibold">
              {loading ? tr("作成中...", "Creating...") : tr("作成", "Create")}
            </button>
            <button onClick={onClose} className="px-4 text-dim hover:text-fg text-sm py-2 rounded-lg hover:bg-hover transition-colors">
              {tr("キャンセル", "Cancel")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function CreateProjectModal({ onClose, onCreated }: {
  onClose: () => void;
  onCreated: (ch: Channel) => void;
}) {
  useEscape(onClose);
  const { tr } = useLang();
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function create() {
    if (!name.trim()) return;
    if (name.trim().length > 50) { setError(tr("プロジェクト名は50文字以内にしてください", "Project name must be 50 characters or fewer")); return; }
    setError("");
    setLoading(true);
    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: name.trim(), description: desc.trim() }),
    });
    const data = await res.json().catch(() => ({ ok: false }));
    if (data.ok) onCreated(data.channel);
    else setError(apiError(data, tr, tr("エラーが発生しました", "Something went wrong")));
    setLoading(false);
  }

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="create-project-title">
      <div className="bg-panel border border-line rounded-[14px] w-96 max-w-[92vw] p-6 shadow-2xl shadow-black" onClick={e => e.stopPropagation()}>
        <h2 id="create-project-title" className="text-fg font-bold text-lg tracking-tight mb-1">{tr("新しいプロジェクト", "New project")}</h2>
        <p className="text-dim text-xs mb-5">{tr("プロジェクトを作成すると、AIエージェントが自動でアサインされます。", "AI agents are assigned automatically when you create a project.")}</p>
        <div className="space-y-4">
          <div>
            <label htmlFor="new-project-name" className="label-mono text-dim text-[10px] mb-1.5 block">{tr("プロジェクト名", "Project name")}</label>
            <input id="new-project-name" autoFocus value={name} onChange={e => { setName(e.target.value); setError(""); }}
              onKeyDown={e => e.key === "Enter" && create()}
              placeholder={tr("例: ECサイトリニューアル", "e.g. E-commerce site redesign")}
              className={`w-full bg-ink border text-fg placeholder:text-dim text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-neon transition-colors ${error ? "border-red-500/70" : "border-line"}`} />
          </div>
          <div>
            <label htmlFor="new-project-desc" className="label-mono text-dim text-[10px] mb-1.5 block">{tr("概要（任意）", "Summary (optional)")}</label>
            <textarea id="new-project-desc" value={desc} onChange={e => setDesc(e.target.value)}
              placeholder={tr("プロジェクトの目的・背景を簡単に...", "Briefly describe the goal and background...")}
              rows={3}
              className="w-full bg-ink border border-line text-fg placeholder:text-dim text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-neon transition-colors resize-none" />
          </div>
          {error && <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{error}</p>}
          <div className="flex gap-2 pt-2">
            <button onClick={create} disabled={loading || !name.trim()}
              className="flex-1 bg-neon hover:bg-neon-hover disabled:opacity-40 text-ink text-sm py-2 rounded-lg transition-colors font-semibold">
              {loading ? tr("作成中...", "Creating...") : tr("プロジェクトを作成", "Create project")}
            </button>
            <button onClick={onClose} className="px-4 text-dim hover:text-fg text-sm py-2 rounded-lg hover:bg-hover transition-colors">
              {tr("キャンセル", "Cancel")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

const COLLAPSED_KEY = "vc_collapsed";

function loadCollapsed(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem(COLLAPSED_KEY) || "{}"); } catch { return {}; }
}

export function CompanySidebar() {
  const { tr, pick } = useLang();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [dmSummary, setDmSummary] = useState<DmSummary>({});
  const [statuses, setStatuses] = useState<AgentStatusMap>({});
  const [showCreate, setShowCreate] = useState(false);
  const [showCreateProject, setShowCreateProject] = useState(false);
  const [lastRead, setLastRead] = useState<Record<string, string>>({});
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  useEscape(() => setDeleteConfirmId(null), deleteConfirmId !== null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  // Mobile (< md): the sidebar is an off-canvas drawer opened from the top bar.
  // Remember the path it was opened on, so navigating closes it without an effect.
  const [navOpenOn, setNavOpenOn] = useState<string | null>(null);
  const navToggleRef = useRef<HTMLButtonElement>(null);
  const navCloseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { setCollapsed(loadCollapsed()); }, []);


  function toggleSection(key: string) {
    setCollapsed(prev => {
      const next = { ...prev, [key]: !prev[key] };
      try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next)); } catch {}
      return next;
    });
  }
  const router = useRouter();
  const pathname = usePathname();
  const navOpen = navOpenOn === pathname;
  const setNavOpen = (open: boolean) => setNavOpenOn(open ? pathname : null);

  useEffect(() => {
    if (!navOpen) return;
    navCloseRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { setNavOpenOn(null); navToggleRef.current?.focus(); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen]);

  const refreshLastRead = useCallback(() => {
    try { setLastRead(JSON.parse(localStorage.getItem("vc_lastRead") || "{}")); } catch {}
  }, []);

  const fetchData = useCallback(async () => {
    const [chs, dmS, st] = await Promise.all([
      fetch("/api/channels").then(r => r.json()).catch(() => []),
      fetch("/api/dm").then(r => r.json()).catch(() => ({})),
      fetch("/api/agent-status").then(r => r.json()).catch(() => ({})),
    ]);
    // APIがエラーオブジェクトや非配列を返した場合の防御（TypeError防止）
    if (Array.isArray(chs)) setChannels(chs);
    if (dmS && typeof dmS === "object" && !Array.isArray(dmS)) setDmSummary(dmS);
    if (st && typeof st === "object" && !Array.isArray(st)) setStatuses(st);
    refreshLastRead();
  }, [refreshLastRead]);

  useEffect(() => {
    fetch("/api/roster").then(r => r.json()).then(a => { if (Array.isArray(a)) setAgents(a); }).catch(() => {});
    fetchData(); // 初回ロード

    let es: EventSource | null = null;
    let fallbackTimer: ReturnType<typeof setInterval> | null = null;
    // 再接続試行のタイムアウトID
    let reconnectTimeout: ReturnType<typeof setTimeout> | null = null;

    function connectSSE() {
      es = new EventSource("/api/sse");

      // ファイル変化通知を受信したらデータを再取得
      es.addEventListener("update", () => {
        fetchData();
      });

      // SSE接続成功 → フォールバックのポーリングタイマーを停止
      es.addEventListener("connected", () => {
        if (fallbackTimer) {
          clearInterval(fallbackTimer);
          fallbackTimer = null;
        }
      });

      // ping は接続維持用なので特に何もしない
      // es.addEventListener("ping", () => {});

      es.onerror = () => {
        // SSE失敗 → ポーリングにフォールバック
        es?.close();
        es = null;
        if (!fallbackTimer) {
          fallbackTimer = setInterval(fetchData, SIDEBAR_POLL_MS);
        }
        // 5秒後に SSE 再接続を試みる
        reconnectTimeout = setTimeout(connectSSE, 5_000);
      };
    }

    if (typeof EventSource !== "undefined") {
      // SSE対応環境
      connectSSE();
    } else {
      // SSE非対応環境（古いブラウザ等）はポーリングにフォールバック
      fallbackTimer = setInterval(fetchData, SIDEBAR_POLL_MS);
    }

    return () => {
      es?.close();
      if (fallbackTimer) clearInterval(fallbackTimer);
      if (reconnectTimeout) clearTimeout(reconnectTimeout);
    };
  }, [fetchData]);

  useEffect(() => { refreshLastRead(); }, [pathname, refreshLastRead]);


  // 現在開いているチャンネル/DMを既読としてlocalStorageに即時反映
  // （チャンネルページの3秒ポーリングを待たず、サイドバーのchannels更新(5秒)に合わせて書き込む）
  useEffect(() => {
    // 日本語チャンネル名/エージェント名がURLエンコードされる場合があるためデコードして使用
    let decoded = pathname;
    try { decoded = decodeURIComponent(pathname); } catch {}

    const chMatch = decoded.match(/^\/channels\/([^/]+)$/);
    if (chMatch) {
      const currentId = chMatch[1];
      const ch = channels.find(c => c.id === currentId);
      if (ch?.lastMessageAt) {
        try {
          const stored: Record<string, string> = JSON.parse(localStorage.getItem("vc_lastRead") || "{}");
          if (!stored[currentId] || new Date(ch.lastMessageAt) > new Date(stored[currentId])) {
            stored[currentId] = ch.lastMessageAt;
            localStorage.setItem("vc_lastRead", JSON.stringify(stored));
            setLastRead(prev => ({ ...prev, [currentId]: ch.lastMessageAt! }));
          }
        } catch {}
      }
      return;
    }
    const dmMatch = decoded.match(/^\/dm\/([^/]+)$/);
    if (dmMatch) {
      const agentKey = dmMatch[1];
      const s = dmSummary[agentKey];
      if (s?.lastMessageAt) {
        try {
          const stored: Record<string, string> = JSON.parse(localStorage.getItem("vc_lastRead") || "{}");
          const key = `dm_${agentKey}`;
          if (!stored[key] || new Date(s.lastMessageAt) > new Date(stored[key])) {
            stored[key] = s.lastMessageAt;
            localStorage.setItem("vc_lastRead", JSON.stringify(stored));
            setLastRead(prev => ({ ...prev, [key]: s.lastMessageAt }));
          }
        } catch {}
      }
    }
  }, [pathname, channels, dmSummary]);

  // localStorage を直接読んで判定（Reactステートのタイムラグを回避）
  function getStoredLastRead(): Record<string, string> {
    try { return JSON.parse(localStorage.getItem("vc_lastRead") || "{}"); }
    catch { return {}; }
  }

  // Next.jsのusePathname()は日本語等をURLエンコードして返す場合があるため安全にデコード
  function decodedPathname(): string {
    try { return decodeURIComponent(pathname); } catch { return pathname; }
  }

  function isChannelUnread(ch: Channel): boolean {
    if (!ch.lastMessageAt) return false;
    if (decodedPathname() === `/channels/${ch.id}`) return false;
    const stored = getStoredLastRead();
    const lr = stored[ch.id];
    if (!lr) return true;
    return new Date(ch.lastMessageAt) > new Date(lr);
  }

  function isDmUnread(agentKey: string): boolean {
    const summary = dmSummary[agentKey];
    if (!summary?.lastMessageAt) return false;
    if (decodedPathname() === `/dm/${agentKey}`) return false;
    const stored = getStoredLastRead();
    const lr = stored[`dm_${agentKey}`];
    if (!lr) return true;
    return new Date(summary.lastMessageAt) > new Date(lr);
  }

  // 最新順ソート（lastMessageAt降順、なければ末尾）
  function sortByLatest<T extends { lastMessageAt?: string }>(items: T[]): T[] {
    return [...items].sort((a, b) => {
      if (!a.lastMessageAt && !b.lastMessageAt) return 0;
      if (!a.lastMessageAt) return 1;
      if (!b.lastMessageAt) return -1;
      return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
    });
  }

  function sortAgentsByLatest(agentList: Agent[]): Agent[] {
    return [...agentList].sort((a, b) => {
      const ta = dmSummary[a.key]?.lastMessageAt;
      const tb = dmSummary[b.key]?.lastMessageAt;
      if (!ta && !tb) return 0;
      if (!ta) return 1;
      if (!tb) return -1;
      return new Date(tb).getTime() - new Date(ta).getTime();
    });
  }

  const systemChannels = channels.filter(c => c.type === "general" || c.type === "escalation");
  const projectChannels = sortByLatest(channels.filter(c => c.type === "project"));
  const customChannels  = sortByLatest(channels.filter(c => c.type === "custom"));
  const sortedAgents    = sortAgentsByLatest(agents);

  function deleteChannel(id: string, e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    setDeleteConfirmId(id);
    setDeleteError("");
  }

  async function confirmDeleteChannel(id: string) {
    const res = await fetch(`/api/channels/${id}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({ ok: false, error: tr("通信エラー", "Network error") }));
    if (data.ok) {
      setDeleteConfirmId(null);
      setChannels(c => c.filter(ch => ch.id !== id));
      let decoded = pathname;
      try { decoded = decodeURIComponent(pathname); } catch {}
      if (decoded === `/channels/${id}`) router.push("/channels/general");
    } else {
      // 失敗時はモーダルを閉じずにエラーをトーストで表示
      setDeleteConfirmId(null);
      setDeleteError(apiError(data, tr, tr("削除できませんでした", "Could not delete")));
    }
  }

  // Plain render helpers, not components declared during render: a component type that changes
  // on every render remounts the links on each poll, which drops keyboard focus.
  function renderNavLink({ href, icon, label, danger, unread, deletable, status }: {
    href: string; icon: React.ReactNode; label: string; danger?: boolean; unread?: boolean; deletable?: string; status?: unknown;
  }) {
    const active = decodedPathname() === href;
    return (
      <div key={href} className="group relative mr-2">
        <Link href={href} aria-current={active ? "page" : undefined}
          className={`flex items-center gap-2 pl-3.5 pr-3 py-1 rounded-r-md border-l-2 text-sm transition-colors ${
          active ? "bg-hover text-neon border-neon"
          : danger ? "border-transparent text-red-400 hover:bg-hover hover:text-red-300"
          : unread ? "border-transparent text-fg font-semibold hover:bg-hover"
          : "border-transparent text-soft hover:bg-hover hover:text-fg"
        }`}>
          <span className={`w-7 flex justify-center font-mono text-xs shrink-0 ${
            active ? "text-neon" : danger ? "text-red-400" : "text-dim"
          }`}>{icon}</span>
          <span className="truncate flex-1">{label}</span>
          {/* Status light on the avatar's corner (after the name in reading order). */}
          {status !== undefined && (
            <StatusDot status={status} className="absolute left-[2.45rem] top-[1.45rem] ring-2 ring-rail" />
          )}
          {unread && (
            <span className="w-1.5 h-1.5 rounded-full bg-neon flex-shrink-0 shadow-[0_0_6px_#c6ff00]" role="img" aria-label={tr("未読", "Unread")} />
          )}
        </Link>
        {deletable && (
          <button
            onClick={(e) => deleteChannel(deletable, e)}
            className="absolute right-1 top-1/2 -translate-y-1/2 hidden group-hover:flex group-focus-within:flex items-center justify-center w-5 h-5 rounded font-mono text-dim hover:text-red-400 hover:bg-red-500/10 text-xs transition-colors"
            title={tr("削除", "Delete")} aria-label={tr("削除", "Delete")}
          >×</button>
        )}
      </div>
    );
  }

  function renderSectionLabel({ label, action, sectionKey }: { label: string; action?: React.ReactNode; sectionKey?: string }) {
    const isCollapsed = sectionKey ? collapsed[sectionKey] : false;
    return (
      <div className="flex items-center justify-between px-4 pt-5 pb-1.5 group/section">
        <button
          onClick={() => sectionKey && toggleSection(sectionKey)}
          aria-expanded={sectionKey ? !isCollapsed : undefined}
          className={`label-mono flex items-center gap-1 text-dim text-[10px] ${sectionKey ? "hover:text-fg transition-colors cursor-pointer" : "cursor-default"}`}
        >
          {sectionKey && (
            <span aria-hidden="true" className="text-[10px] transition-transform duration-150" style={{ display: "inline-block", transform: isCollapsed ? "rotate(-90deg)" : "rotate(0deg)" }}>▾</span>
          )}
          {label}
        </button>
        {action}
      </div>
    );
  }

  return (
    <>
      {/* Mobile top bar (hidden from md up) */}
      <div className="md:hidden flex items-center gap-3 px-3 h-12 border-b border-line bg-rail flex-shrink-0">
        <button ref={navToggleRef} type="button" onClick={() => setNavOpen(true)} data-testid="nav-toggle"
          aria-label={tr("メニューを開く", "Open menu")} aria-expanded={navOpen} aria-controls="app-sidebar"
          className="w-9 h-9 flex items-center justify-center rounded-lg border border-line text-soft hover:text-neon hover:border-neon transition-colors">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        <div className="w-7 h-7 rounded-md bg-neon flex items-center justify-center font-mono text-[10px] font-bold text-ink">VC</div>
        <p className="text-fg font-sans font-bold text-sm tracking-tight">AI Virtual Company</p>
      </div>

      {/* Backdrop for the mobile drawer */}
      {navOpen && (
        <div className="md:hidden fixed inset-0 z-40 bg-black/70 backdrop-blur-sm" aria-hidden="true" onClick={() => setNavOpen(false)} />
      )}

      <aside id="app-sidebar" aria-label={tr("サイドバー", "Sidebar")} data-open={navOpen ? "true" : "false"}
        className={`w-60 bg-rail flex flex-col border-r border-line flex-shrink-0
          max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 max-md:w-72 max-md:max-w-[85vw] max-md:transition-transform max-md:duration-200
          md:min-h-screen ${navOpen ? "max-md:translate-x-0" : "max-md:-translate-x-full max-md:invisible"}`}>
        {/* Header */}
        <div className="px-4 py-4 border-b border-line">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-md bg-neon flex items-center justify-center font-mono text-xs font-bold text-ink shadow-[0_0_16px_rgba(198,255,0,0.35)]">VC</div>
            <div className="min-w-0 flex-1">
              <p className="text-fg font-sans font-bold text-sm leading-none tracking-tight">AI Virtual Company</p>
              <p className="font-mono text-dim text-[10px] mt-1 uppercase tracking-wider">{tr("AIエージェントの会社", "Run by AI agents")}</p>
            </div>
            <button ref={navCloseRef} type="button" onClick={() => { setNavOpen(false); navToggleRef.current?.focus(); }}
              aria-label={tr("メニューを閉じる", "Close menu")} data-testid="nav-close"
              className="md:hidden w-8 h-8 flex items-center justify-center rounded-lg text-dim hover:text-neon hover:bg-hover font-mono text-lg leading-none transition-colors">×</button>
          </div>
          <div className="mt-3">
            <LanguageToggle />
          </div>
        </div>

        {/* Nav */}
        <nav aria-label={tr("チャンネルとダイレクトメッセージ", "Channels and direct messages")} className="flex-1 overflow-auto py-2">
          {/* Entry point for first-time visitors */}
          {renderNavLink({ href: "/start", icon: "▶", label: tr("ここから始める", "Start here") })}
          {/* System channels */}
          {renderSectionLabel({ label: "Channels", sectionKey: "channels", action: (
            <button onClick={() => setShowCreate(true)}
              className="w-5 h-5 flex items-center justify-center rounded font-mono text-dim hover:text-neon hover:bg-hover text-sm leading-none transition-colors" title={tr("チャンネルを作成", "Create channel")} aria-label={tr("チャンネルを作成", "Create channel")}>+</button>
          ) })}
          {!collapsed["channels"] && systemChannels.map(ch => renderNavLink({
            href: `/channels/${ch.id}`, icon: CH_ICON[ch.type], label: ch.name,
            danger: ch.type === "escalation", unread: isChannelUnread(ch),
          }))}
          {!collapsed["channels"] && renderNavLink({ href: "/board-meeting", icon: "◆", label: "board-meeting" })}

          {/* Project channels - 最新順 */}
          {renderSectionLabel({ label: "Projects", sectionKey: "projects", action: (
            <button onClick={() => setShowCreateProject(true)}
              className="w-5 h-5 flex items-center justify-center rounded font-mono text-dim hover:text-neon hover:bg-hover text-sm leading-none transition-colors" title={tr("プロジェクトを作成", "Create project")} aria-label={tr("プロジェクトを作成", "Create project")}>+</button>
          ) })}
          {!collapsed["projects"] && projectChannels.map(ch => renderNavLink({
            href: `/channels/${ch.id}`, icon: CH_ICON.project, label: pick(ch, "name"), unread: isChannelUnread(ch), deletable: ch.id,
          }))}

          {/* Custom channels - 最新順 */}
          {customChannels.length > 0 && (
            <>
              {renderSectionLabel({ label: "Custom", sectionKey: "custom" })}
              {!collapsed["custom"] && customChannels.map(ch => renderNavLink({
                href: `/channels/${ch.id}`, icon: "#", label: ch.name, unread: isChannelUnread(ch), deletable: ch.id,
              }))}
            </>
          )}

          {/* Company pages (otherwise only reachable by typing the URL) */}
          {renderSectionLabel({ label: "Workspace", sectionKey: "workspace" })}
          {!collapsed["workspace"] && [
            { href: "/roster", icon: "@", label: tr("社員名簿", "Roster") },
            { href: "/projects", icon: "/", label: tr("プロジェクト", "Projects") },
            { href: "/escalations", icon: "!", label: tr("エスカレーション", "Escalations") },
            { href: "/inbox", icon: ">", label: tr("受信箱", "Inbox") },
            { href: "/chat", icon: "#", label: tr("チャット", "Chat") },
          ].map(item => renderNavLink(item))}

          {/* Team (DMs) with status lights - 最新順 */}
          {renderSectionLabel({ label: agents.length ? tr(`チーム · ${agents.length}エージェント`, `Team · ${agents.length} agents`) : tr("チーム", "Team"), sectionKey: "dms" })}
          {!collapsed["dms"] && <StatusLegend />}
          {!collapsed["dms"] && sortedAgents.map(a => renderNavLink({
            href: `/dm/${a.key}`, icon: <Avatar name={pick(a, "full_name")} size="sm" />, label: pick(a, "full_name"),
            unread: isDmUnread(a.key), status: statusOf(statuses, a.key),
          }))}
        </nav>

        {/* CEO info */}
        <div className="px-4 py-3 border-t border-line flex items-center gap-2">
          <Avatar name="CEO" size="sm" highlight />
          <div className="flex-1 min-w-0">
            <p className="font-mono text-fg text-xs font-bold leading-tight">CEO</p>
            <p className="label-mono text-dim text-[10px] leading-tight mt-0.5">CEO</p>
          </div>
          <NotificationBell />
        </div>
      </aside>

      {showCreate && (
        <CreateChannelModal
          agents={agents}
          onClose={() => setShowCreate(false)}
          onCreated={ch => { setChannels(c => [...c, ch]); setShowCreate(false); }}
        />
      )}
      {showCreateProject && (
        <CreateProjectModal
          onClose={() => setShowCreateProject(false)}
          onCreated={ch => {
            setChannels(c => [...c, ch]);
            setShowCreateProject(false);
            router.push(`/channels/${ch.id}`);
          }}
        />
      )}

      {/* チャンネル削除確認モーダル */}
      {deleteConfirmId && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50" onClick={() => setDeleteConfirmId(null)} role="dialog" aria-modal="true" aria-label={tr("チャンネルの削除", "Delete channel")}>
          <div className="bg-panel border border-line rounded-[14px] p-5 w-72 shadow-2xl shadow-black" onClick={e => e.stopPropagation()}>
            <p className="text-fg text-sm font-semibold mb-1">{tr(`「${deleteConfirmId}」を削除しますか？`, `Delete "${deleteConfirmId}"?`)}</p>
            <p className="text-dim text-xs mb-4">{tr("この操作は取り消せません。", "This cannot be undone.")}</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setDeleteConfirmId(null)} className="px-3 py-1.5 text-sm text-dim hover:text-fg transition-colors">{tr("キャンセル", "Cancel")}</button>
              <button onClick={() => confirmDeleteChannel(deleteConfirmId)} className="px-4 py-1.5 text-sm font-semibold bg-red-600 hover:bg-red-500 text-white rounded-lg transition-colors">{tr("削除", "Delete")}</button>
            </div>
          </div>
        </div>
      )}

      {/* 削除エラートースト */}
      {deleteError && (
        <div className="fixed bottom-6 left-4 bg-panel border border-red-500/60 text-red-300 text-xs px-4 py-2.5 rounded-[14px] shadow-2xl shadow-black z-50 flex items-center gap-3">
          <span>{deleteError}</span>
          <button onClick={() => setDeleteError("")} className="text-red-400 hover:text-fg transition-colors leading-none" aria-label={tr("閉じる", "Close")}>×</button>
        </div>
      )}
    </>
  );
}
