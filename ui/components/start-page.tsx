"use client";
import Link from "next/link";
import { useLang } from "@/lib/i18n";
import { PROJECT_STATS } from "@/lib/project-stats";

export const BOARD_REPLAY_HREF = "/board-meeting?autoplay=1";

/**
 * "Start here" landing page (/start, the demo's entry point). Counts of agents and departments
 * come from the roster (computed on the server); test numbers from lib/project-stats.ts.
 */
export function StartContent({ agents, departments, demo }: { agents: number; departments: number; demo: boolean }) {
  const { tr } = useLang();

  const tryCards = [
    {
      n: "01", tag: tr("取締役会", "BOARD"), href: BOARD_REPLAY_HREF, testid: "try-board",
      title: tr("役員会議で方針が決まるまで", "Watch the board decide a plan"),
      body: tr(
        "地元のお店向け予約サイトのパッケージ販売プラン。CTO・CMO・CFOが並行して意見を出します。",
        "A booking-site package plan for small local shops. The CTO, CMO and CFO answer in parallel.",
      ),
    },
    {
      n: "02", tag: tr("委任", "DELEGATION"), href: "/channels/maple-bakery", testid: "try-delegation",
      title: tr("1つのタスクを追いかける", "Follow one task through the team"),
      body: tr(
        "PMがMaple Bakeryの仕事を振り分け、インフラがDB設計、QAがテスト仕様を受け持ちます。",
        "The PM routes the Maple Bakery work: infrastructure takes the database design, QA the test spec.",
      ),
    },
    {
      n: "03", tag: tr("エスカレーション", "ESCALATION"), href: "/escalations", testid: "try-escalation",
      title: tr("動く前にCEOに確認するエージェント", "An agent asks before acting"),
      body: tr(
        "受け取り枠を30分にするか1時間にするか。PMはDB設計を進める前にあなたの判断を求めています。",
        "30- or 60-minute pickup slots? The PM needs your call before the database design can go on.",
      ),
    },
  ];

  const steps = [
    { title: tr("CEOが指示を1つ出す", "You give one instruction"), body: tr("CEOとして、やりたいことを一文で伝えます。", "As the CEO, you say what you want in one sentence.") },
    { title: tr("役員会議", "Board meeting"), body: tr("CTO・CMO・CFOが並行して検討し、方針をまとめます。", "The CTO, CMO and CFO debate it in parallel and agree on a plan.") },
    { title: tr("PMが部署に振り分ける", "The PM routes the work"), body: tr("PMがタスクに分けて、開発・インフラ・QAなどの部署に割り当てます。", "A project manager splits it into tasks and assigns them to departments such as development, infrastructure and QA.") },
    { title: tr("必要なときだけ確認が来る", "Agents escalate when they need you"), body: tr("判断が必要なことは、エージェントが動く前にエスカレーションで確認します。", "When a decision is yours to make, an agent raises an escalation before acting.") },
  ];

  const stats = [
    { value: String(agents), label: tr("AIエージェント", "AI agents"), testid: "stat-agents" },
    { value: String(departments), label: tr("部署", "Departments"), testid: "stat-departments" },
    { value: String(PROJECT_STATS.automatedTests), label: tr("自動テスト", "Automated tests"), testid: "stat-tests" },
    { value: `${PROJECT_STATS.backendCoveragePct}%`, label: tr("バックエンドのカバレッジ", "Backend coverage"), testid: "stat-coverage" },
  ];

  return (
    <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden" data-testid="start-page">
      <div className="max-w-5xl mx-auto px-5 md:px-10 py-8 md:py-14">
        {demo && (
          <p data-testid="start-demo-note" className="inline-flex items-start gap-2 bg-panel border border-line rounded-[14px] px-3 py-2 text-soft text-xs mb-8 max-w-full">
            <span className="bg-neon text-ink font-mono font-bold text-[10px] px-1.5 rounded leading-4 shrink-0 mt-px">DEMO</span>
            <span>{tr(
              "架空のデータによる読み取り専用のリプレイです。APIキーは不要で、どこをクリックしても壊れません。",
              "Read-only replay with fictional data. No API key needed — nothing you click can break it.",
            )}</span>
          </p>
        )}

        <p className="label-mono text-neon text-xs mb-4">{tr("// ここから始める", "// START HERE")}</p>
        <h1 className="page-title text-fg text-4xl sm:text-5xl md:text-6xl max-w-4xl break-words">
          {tr(`${agents}人のAIエージェントが動かす会社。あなたがCEOです。`, `A company run by ${agents} AI agents. You are the CEO.`)}
        </h1>
        <p className="text-soft text-base md:text-lg mt-6 max-w-2xl">
          {tr(
            "あなたが指示を1つ出すと、役員が並行して議論し、PMがチームに仕事を振り分けます。",
            "You give one instruction. The executives debate it in parallel, and a PM routes the work to the team.",
          )}
        </p>

        <div className="flex flex-wrap gap-3 mt-8">
          <Link href={BOARD_REPLAY_HREF} data-testid="cta-board"
            className="inline-flex items-center gap-2 bg-neon hover:bg-neon-hover text-ink font-semibold text-sm px-5 py-3 rounded-[14px] transition-colors">
            <span aria-hidden="true">▶</span>
            {tr("役員会議を見る · 60秒", "Watch a board meeting · 60s")}
          </Link>
          <Link href="/roster" data-testid="cta-team"
            className="inline-flex items-center gap-2 border border-line-strong text-fg hover:border-neon hover:text-neon text-sm px-5 py-3 rounded-[14px] transition-colors">
            {tr("チームを見る", "Meet the team")}
          </Link>
          <a href="#how-it-works" data-testid="cta-how"
            className="inline-flex items-center gap-2 border border-line-strong text-fg hover:border-neon hover:text-neon text-sm px-5 py-3 rounded-[14px] transition-colors">
            {tr("仕組み", "How it works")}
          </a>
        </div>

        <section aria-labelledby="try-heading" className="mt-14">
          <h2 id="try-heading" className="label-mono text-dim text-xs mb-4">{tr("まずはこちらから", "Try one of these")}</h2>
          <ul className="grid gap-4 md:grid-cols-3">
            {tryCards.map(c => (
              <li key={c.n} className="min-w-0">
                <Link href={c.href} data-testid={c.testid}
                  className="card-glow group flex flex-col h-full bg-panel border border-line rounded-[14px] p-5 hover:no-underline">
                  <span className="label-mono text-[11px] text-neon">{c.n} · {c.tag}</span>
                  <span className="text-fg font-semibold text-lg leading-snug mt-3">{c.title}</span>
                  <span className="text-dim text-sm mt-2 flex-1">{c.body}</span>
                  <span aria-hidden="true" className="font-mono text-neon text-sm mt-4 group-hover:translate-x-1 transition-transform">→</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="stats-heading" className="mt-14">
          <h2 id="stats-heading" className="sr-only">{tr("数字で見るプロジェクト", "The project in numbers")}</h2>
          <dl className="grid grid-cols-2 md:grid-cols-4 gap-px bg-line border border-line rounded-[14px] overflow-hidden">
            {stats.map(s => (
              <div key={s.testid} data-testid={s.testid} className="bg-panel px-5 py-5 flex flex-col-reverse">
                <dt className="label-mono text-dim text-[11px] mt-1">{s.label}</dt>
                <dd className="text-fg font-bold text-3xl tracking-tight font-mono">{s.value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section id="how-it-works" aria-labelledby="how-heading" tabIndex={-1} className="mt-14 scroll-mt-6 focus:outline-none">
          <h2 id="how-heading" className="text-fg font-bold text-2xl tracking-tight mb-6">{tr("仕組み", "How it works")}</h2>
          <ol className="grid gap-4 md:grid-cols-4">
            {steps.map((s, i) => (
              <li key={i} className="bg-panel border border-line rounded-[14px] p-5 min-w-0">
                <span className="font-mono text-neon text-xs" aria-hidden="true">{String(i + 1).padStart(2, "0")}</span>
                <p className="text-fg font-semibold mt-2">{s.title}</p>
                <p className="text-dim text-sm mt-1.5">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
