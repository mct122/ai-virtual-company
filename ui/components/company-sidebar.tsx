"use client";
import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LanguageToggle } from "@/components/language-toggle";
import { useLang } from "@/lib/i18n";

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
      className={`w-6 h-6 flex items-center justify-center rounded transition-colors text-sm ${
        permission === "denied"
          ? "text-[#3d4048] cursor-not-allowed"
          : "text-[#5d6270] hover:text-yellow-400 hover:bg-[#2d2f33]"
      }`}
    >
      🔔
    </button>
  );
}

type Channel = { id: string; name: string; type: string; description: string; lastMessageAt?: string };
type Agent = { key: string; full_name: string; emoji: string; department: string };
type DmSummary = Record<string, { lastMessageAt: string }>;

const CH_ICON: Record<string, string> = {
  general: "🌐", escalation: "🚨", project: "📁", custom: "#",
};
const SIDEBAR_POLL_MS = 5_000; // サイドバーのポーリング間隔（ms）

function CreateChannelModal({ agents, onClose, onCreated }: {
  agents: Agent[];
  onClose: () => void;
  onCreated: (ch: Channel) => void;
}) {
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
    const data = await res.json();
    if (data.ok) onCreated(data.channel);
    else setError(data.error || tr("エラーが発生しました", "Something went wrong"));
    setLoading(false);
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-[#1a1d21] border border-[#2d2f33] rounded-2xl w-96 p-6 shadow-2xl" onClick={e => e.stopPropagation()}>
        <h2 className="text-white font-bold text-lg mb-5">{tr("チャンネルを作成", "Create channel")}</h2>
        <div className="space-y-4">
          <div>
            <label className="text-[#8b949e] text-xs font-semibold uppercase mb-1 block">{tr("チャンネル名", "Channel name")}</label>
            <input value={name} onChange={e => { setName(e.target.value); setError(""); }}
              onKeyDown={e => e.key === "Enter" && create()}
              placeholder={tr("例: marketing-2026", "e.g. marketing-2026")}
              className={`w-full bg-[#0d1117] border text-white text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-indigo-500 ${error ? "border-red-500/70" : "border-[#2d2f33]"}`} />
          </div>
          <div>
            <label className="text-[#8b949e] text-xs font-semibold uppercase mb-1 block">{tr("説明（任意）", "Description (optional)")}</label>
            <input value={desc} onChange={e => setDesc(e.target.value)}
              placeholder={tr("このチャンネルの目的", "What is this channel for?")}
              className="w-full bg-[#0d1117] border border-[#2d2f33] text-white text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-indigo-500" />
          </div>
          <div>
            <label className="text-[#8b949e] text-xs font-semibold uppercase mb-2 block">{tr("メンバー", "Members")}</label>
            <div className="space-y-1 max-h-40 overflow-auto">
              <button onClick={() => toggleMember("all")}
                className={`w-full text-left flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm transition-colors ${members.includes("all") ? "bg-indigo-600 text-white" : "text-[#8b949e] hover:bg-[#2d2f33]"}`}>
                <span>📢</span><span>{tr("全員（@all）", "Everyone (@all)")}</span>
              </button>
              {agents.map(a => (
                <button key={a.key} onClick={() => toggleMember(a.key)}
                  className={`w-full text-left flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm transition-colors ${members.includes(a.key) ? "bg-indigo-600 text-white" : "text-[#8b949e] hover:bg-[#2d2f33]"}`}>
                  <span>{a.emoji}</span><span>{pick(a, "full_name")}</span>
                  <span className="text-xs opacity-60 ml-auto">{dept(a.department)}</span>
                </button>
              ))}
            </div>
          </div>
          {error && <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{error}</p>}
          <div className="flex gap-2 pt-2">
            <button onClick={create} disabled={loading || !name.trim()}
              className="flex-1 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-sm py-2 rounded-lg transition-colors font-medium">
              {loading ? tr("作成中...", "Creating...") : tr("作成", "Create")}
            </button>
            <button onClick={onClose} className="px-4 text-[#8b949e] hover:text-white text-sm py-2 rounded-lg hover:bg-[#2d2f33] transition-colors">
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
    const data = await res.json();
    if (data.ok) onCreated(data.channel);
    else setError(data.error || tr("エラーが発生しました", "Something went wrong"));
    setLoading(false);
  }

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={onClose}>
      <div className="bg-[#1a1d21] border border-[#2d2f33] rounded-2xl w-96 p-6 shadow-2xl" onClick={e => e.stopPropagation()}>
        <h2 className="text-white font-bold text-lg mb-1">{tr("新しいプロジェクト", "New project")}</h2>
        <p className="text-[#5d6270] text-xs mb-5">{tr("プロジェクトを作成すると、AIエージェントが自動でアサインされます。", "AI agents are assigned automatically when you create a project.")}</p>
        <div className="space-y-4">
          <div>
            <label className="text-[#8b949e] text-xs font-semibold uppercase mb-1 block">{tr("プロジェクト名", "Project name")}</label>
            <input value={name} onChange={e => { setName(e.target.value); setError(""); }}
              onKeyDown={e => e.key === "Enter" && create()}
              placeholder={tr("例: ECサイトリニューアル", "e.g. E-commerce site redesign")}
              className={`w-full bg-[#0d1117] border text-white text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-indigo-500 ${error ? "border-red-500/70" : "border-[#2d2f33]"}`} />
          </div>
          <div>
            <label className="text-[#8b949e] text-xs font-semibold uppercase mb-1 block">{tr("概要（任意）", "Summary (optional)")}</label>
            <textarea value={desc} onChange={e => setDesc(e.target.value)}
              placeholder={tr("プロジェクトの目的・背景を簡単に...", "Briefly describe the goal and background...")}
              rows={3}
              className="w-full bg-[#0d1117] border border-[#2d2f33] text-white text-sm rounded-lg px-3 py-2 focus:outline-none focus:border-indigo-500 resize-none" />
          </div>
          {error && <p className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{error}</p>}
          <div className="flex gap-2 pt-2">
            <button onClick={create} disabled={loading || !name.trim()}
              className="flex-1 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-sm py-2 rounded-lg transition-colors font-medium">
              {loading ? tr("作成中...", "Creating...") : tr("プロジェクトを作成", "Create project")}
            </button>
            <button onClick={onClose} className="px-4 text-[#8b949e] hover:text-white text-sm py-2 rounded-lg hover:bg-[#2d2f33] transition-colors">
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
  const [showCreate, setShowCreate] = useState(false);
  const [showCreateProject, setShowCreateProject] = useState(false);
  const [lastRead, setLastRead] = useState<Record<string, string>>({});
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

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

  const refreshLastRead = useCallback(() => {
    try { setLastRead(JSON.parse(localStorage.getItem("vc_lastRead") || "{}")); } catch {}
  }, []);

  const fetchData = useCallback(async () => {
    const [chs, dmS] = await Promise.all([
      fetch("/api/channels").then(r => r.json()).catch(() => []),
      fetch("/api/dm").then(r => r.json()).catch(() => ({})),
    ]);
    // APIがエラーオブジェクトや非配列を返した場合の防御（TypeError防止）
    if (Array.isArray(chs)) setChannels(chs);
    if (dmS && typeof dmS === "object" && !Array.isArray(dmS)) setDmSummary(dmS);
    refreshLastRead();
  }, [refreshLastRead]);

  useEffect(() => {
    fetch("/api/roster").then(r => r.json()).then(setAgents);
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
      setDeleteError(data.error || tr("削除できませんでした", "Could not delete"));
    }
  }

  function NavLink({ href, icon, label, danger, unread, deletable }: {
    href: string; icon: string; label: string; danger?: boolean; unread?: boolean; deletable?: string;
  }) {
    const active = decodedPathname() === href;
    return (
      <div className="group relative mx-1">
        <Link href={href} className={`flex items-center gap-2 px-3 py-1 rounded-md text-sm transition-colors ${
          active ? "bg-indigo-600 text-white"
          : danger ? "text-red-400/80 hover:bg-[#2d2f33] hover:text-red-300"
          : unread ? "text-white font-semibold hover:bg-[#2d2f33]"
          : "text-[#9ea3b0] hover:bg-[#2d2f33] hover:text-white"
        }`}>
          <span className="w-4 text-center text-xs">{icon}</span>
          <span className="truncate flex-1">{label}</span>
          {unread && (
            <span className="w-2 h-2 rounded-full bg-indigo-400 flex-shrink-0 animate-pulse" />
          )}
        </Link>
        {deletable && (
          <button
            onClick={(e) => deleteChannel(deletable, e)}
            className="absolute right-1 top-1/2 -translate-y-1/2 hidden group-hover:flex items-center justify-center w-5 h-5 rounded text-[#5d6270] hover:text-red-400 hover:bg-[#3d1f1f] text-xs transition-colors"
            title={tr("削除", "Delete")}
          >🗑</button>
        )}
      </div>
    );
  }

  function SectionLabel({ label, action, sectionKey }: { label: string; action?: React.ReactNode; sectionKey?: string }) {
    const isCollapsed = sectionKey ? collapsed[sectionKey] : false;
    return (
      <div className="flex items-center justify-between px-3 pt-4 pb-1 group/section">
        <button
          onClick={() => sectionKey && toggleSection(sectionKey)}
          className={`flex items-center gap-1 text-[#5d6270] text-xs font-semibold uppercase tracking-wider ${sectionKey ? "hover:text-[#9ea3b0] transition-colors cursor-pointer" : "cursor-default"}`}
        >
          {sectionKey && (
            <span className="text-[10px] transition-transform duration-150" style={{ display: "inline-block", transform: isCollapsed ? "rotate(-90deg)" : "rotate(0deg)" }}>▾</span>
          )}
          {label}
        </button>
        {action}
      </div>
    );
  }

  return (
    <>
      <aside className="w-60 min-h-screen bg-[#0f1117] flex flex-col border-r border-[#1e2028] flex-shrink-0">
        {/* Header */}
        <div className="px-4 py-4 border-b border-[#1e2028]">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-indigo-600 flex items-center justify-center text-sm font-bold text-white">C</div>
            <div>
              <h1 className="text-white font-bold text-sm leading-none">Company Chat</h1>
              <p className="text-[#5d6270] text-xs mt-0.5">AI Virtual Company</p>
            </div>
          </div>
          <div className="mt-3">
            <LanguageToggle />
          </div>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-auto py-2">
          {/* System channels */}
          <SectionLabel label="Channels" sectionKey="channels" action={
            <button onClick={() => setShowCreate(true)}
              className="text-[#5d6270] hover:text-white text-base leading-none transition-colors" title={tr("チャンネルを作成", "Create channel")}>{"＋" /* i18n-ignore: icon */}</button>
          } />
          {!collapsed["channels"] && systemChannels.map(ch => (
            <NavLink key={ch.id} href={`/channels/${ch.id}`}
              icon={CH_ICON[ch.type]} label={ch.name}
              danger={ch.type === "escalation"}
              unread={isChannelUnread(ch)} />
          ))}
          {!collapsed["channels"] && (
            <NavLink href="/board-meeting" icon="🏛️" label="board-meeting" />
          )}

          {/* Project channels - 最新順 */}
          <SectionLabel label="Projects" sectionKey="projects" action={
            <button onClick={() => setShowCreateProject(true)}
              className="text-[#5d6270] hover:text-white text-base leading-none transition-colors" title={tr("プロジェクトを作成", "Create project")}>{"＋" /* i18n-ignore: icon */}</button>
          } />
          {!collapsed["projects"] && projectChannels.map(ch => (
            <NavLink key={ch.id} href={`/channels/${ch.id}`}
              icon="📁" label={pick(ch, "name")} unread={isChannelUnread(ch)} deletable={ch.id} />
          ))}

          {/* Custom channels - 最新順 */}
          {customChannels.length > 0 && (
            <>
              <SectionLabel label="Custom" sectionKey="custom" />
              {!collapsed["custom"] && customChannels.map(ch => (
                <NavLink key={ch.id} href={`/channels/${ch.id}`}
                  icon="#" label={ch.name} unread={isChannelUnread(ch)} deletable={ch.id} />
              ))}
            </>
          )}

          {/* DMs - 最新順 */}
          <SectionLabel label="Direct Messages" sectionKey="dms" />
          {!collapsed["dms"] && sortedAgents.map(a => (
            <NavLink key={a.key} href={`/dm/${a.key}`}
              icon={a.emoji} label={pick(a, "full_name")}
              unread={isDmUnread(a.key)} />
          ))}
        </nav>

        {/* CEO info */}
        <div className="px-4 py-3 border-t border-[#1e2028] flex items-center gap-2">
          <div className="w-7 h-7 rounded-full bg-indigo-900/60 flex items-center justify-center text-xs text-indigo-300 font-bold">C</div>
          <div className="flex-1 min-w-0">
            <p className="text-[#9ea3b0] text-xs font-medium">CEO</p>
            <p className="text-[#5d6270] text-xs">CEO</p>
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
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50" onClick={() => setDeleteConfirmId(null)}>
          <div className="bg-[#1a1d21] border border-[#2d2f33] rounded-2xl p-5 w-72 shadow-2xl" onClick={e => e.stopPropagation()}>
            <p className="text-white text-sm mb-1">{tr(`「${deleteConfirmId}」を削除しますか？`, `Delete "${deleteConfirmId}"?`)}</p>
            <p className="text-[#5d6270] text-xs mb-4">{tr("この操作は取り消せません。", "This cannot be undone.")}</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setDeleteConfirmId(null)} className="px-3 py-1.5 text-sm text-[#9ea3b0] hover:text-white transition-colors">{tr("キャンセル", "Cancel")}</button>
              <button onClick={() => confirmDeleteChannel(deleteConfirmId)} className="px-4 py-1.5 text-sm bg-red-600 hover:bg-red-500 text-white rounded-lg transition-colors">{tr("削除", "Delete")}</button>
            </div>
          </div>
        </div>
      )}

      {/* 削除エラートースト */}
      {deleteError && (
        <div className="fixed bottom-6 left-4 bg-red-900/90 border border-red-700 text-red-200 text-xs px-4 py-2.5 rounded-xl shadow-2xl z-50 flex items-center gap-3">
          <span>{deleteError}</span>
          <button onClick={() => setDeleteError("")} className="text-red-400 hover:text-white transition-colors leading-none">×</button>
        </div>
      )}
    </>
  );
}
