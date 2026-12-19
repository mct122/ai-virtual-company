"use client";
import Link from "next/link";
import { ArrowRight, Play } from "lucide-react";
import { useLang } from "@/lib/i18n";
import { PROJECT_STATS } from "@/lib/project-stats";
import type { BoardPreview } from "@/lib/board-data";
import { StartBoardPreview } from "@/components/start-board-preview";

export const BOARD_REPLAY_HREF = "/board-meeting?autoplay=1";

/**
 * "Start here" landing page (/start, the demo's entry point). Counts of agents and departments
 * come from the roster (computed on the server); test numbers from lib/project-stats.ts. Next to the
 * headline, a board-meeting preview built from the sample transcript (when it is there).
 */
export function StartContent({ agents, departments, demo, preview = null }: {
  agents: number; departments: number; demo: boolean; preview?: BoardPreview | null;
}) {
  const { tr } = useLang();

  const tryCards = [
    {
      n: "01", tag: tr("取締役会", "Board"), href: BOARD_REPLAY_HREF, testid: "try-board",
      title: tr("役員会議で方針が決まるまで", "Watch the board decide a plan"),
      body: tr("CTO・CMO・CFOが並行して意見を出します。", "The CTO, CMO and CFO answer in parallel."),
    },
    {
      n: "02", tag: tr("委任", "Delegation"), href: "/channels/maple-bakery", testid: "try-delegation",
      title: tr("1つのタスクを追いかける", "Follow one task through the team"),
      body: tr("PMがMaple Bakeryの仕事を部署に振り分けます。", "The PM routes Maple Bakery's work to the team."),
    },
    {
      n: "03", tag: tr("エスカレーション", "Escalation"), href: "/escalations", testid: "try-escalation",
      title: tr("動く前にCEOに確認するエージェント", "An agent asks before acting"),
      body: tr("受け取り枠は30分？1時間？PMがあなたの判断を待っています。", "30- or 60-minute pickup slots? The PM needs your call."),
    },
  ];

  const steps = [
    { title: tr("CEOが指示を1つ出す", "You give one instruction"), body: tr("やりたいことを一文で。", "One sentence is enough.") },
    { title: tr("役員会議", "Board meeting"), body: tr("CTO・CMO・CFOが並行して検討。", "The CTO, CMO and CFO weigh in at once.") },
    { title: tr("PMが部署に振り分ける", "The PM routes the work"), body: tr("タスクに分けて各部署へ。", "Tasks go to dev, infra, QA and more.") },
    { title: tr("必要なときだけ確認が来る", "Agents escalate when they need you"), body: tr("動く前にあなたに確認。", "They ask before acting.") },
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
        <div data-testid="start-hero" className={preview ? "grid gap-8 lg:grid-cols-[1.05fr_0.95fr] lg:items-center" : ""}>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2 mb-5">
              <span className="pill bg-neon/10 text-neon-text">{tr("ここから始める", "Start here")}</span>{" "}
              {demo && (
                <span data-testid="start-demo-note" className="pill border border-line text-soft font-normal">
                  {tr("架空のデータ・読み取り専用・APIキー不要", "Fictional data · read-only · no API key needed")}
                </span>
              )}
            </p>
            <h1 className={`page-title text-fg text-4xl sm:text-5xl ${preview ? "md:text-[56px] lg:text-[44px] xl:text-5xl" : "md:text-[56px]"} max-w-4xl break-words`}>
              {tr(`${agents}人のAIエージェントが動かす会社。あなたがCEOです。`, `A company run by ${agents} AI agents. You are the CEO.`)}
            </h1>
            <p className="text-soft text-base md:text-lg mt-5 max-w-2xl">
              {tr(
                "指示を1つ出すと、役員が並行して議論し、PMがチームに仕事を振り分けます。",
                "Give one instruction. The executives debate it, and a PM routes the work to the team.",
              )}
            </p>

            <div className="flex flex-wrap gap-3 mt-8">
              <Link href={BOARD_REPLAY_HREF} data-testid="cta-board"
                className="inline-flex items-center gap-2 bg-neon hover:bg-neon-hover text-ink font-semibold text-sm px-5 py-3 rounded-full transition-colors">
                <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                {tr("役員会議を見る · 60秒", "Watch a board meeting · 60s")}
              </Link>
              <Link href="/roster" data-testid="cta-team"
                className="inline-flex items-center gap-2 border border-line-strong text-fg hover:border-neon hover:text-neon-text text-sm px-5 py-3 rounded-full transition-colors">
                {tr("チームを見る", "Meet the team")}
              </Link>
              <a href="#how-it-works" data-testid="cta-how"
                className="inline-flex items-center gap-2 border border-line-strong text-fg hover:border-neon hover:text-neon-text text-sm px-5 py-3 rounded-full transition-colors">
                {tr("仕組み", "How it works")}
              </a>
            </div>
          </div>
          {preview && <StartBoardPreview preview={preview} href={BOARD_REPLAY_HREF} />}
        </div>

        <section aria-labelledby="try-heading" className="mt-12">
          <h2 id="try-heading" className="text-fg font-semibold text-xl mb-4">{tr("まずはこちらから", "Try one of these")}</h2>
          <ul className="grid gap-4 md:grid-cols-3">
            {tryCards.map(c => (
              <li key={c.n} className="min-w-0">
                <Link href={c.href} data-testid={c.testid}
                  className="card-glow group flex flex-col h-full bg-panel border border-line rounded-[22px] p-5 hover:no-underline">
                  <span className="pill self-start bg-neon/10 text-neon-text">{c.tag}</span>
                  <span className="text-fg font-semibold text-lg leading-snug mt-3">{c.title}</span>
                  <span className="text-dim text-sm mt-1.5 flex-1">{c.body}</span>
                  <ArrowRight aria-hidden="true" className="w-4 h-4 text-neon-text mt-4 group-hover:translate-x-1 motion-reduce:group-hover:translate-x-0 transition-transform" />
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="stats-heading" className="mt-14">
          <h2 id="stats-heading" className="sr-only">{tr("数字で見るプロジェクト", "The project in numbers")}</h2>
          <dl className="grid grid-cols-2 md:grid-cols-4 gap-px bg-line border border-line rounded-[22px] overflow-hidden">
            {stats.map(s => (
              <div key={s.testid} data-testid={s.testid} className="bg-panel px-5 py-5 flex flex-col-reverse">
                <dt className="text-dim text-xs mt-1">{s.label}</dt>
                <dd className="text-fg font-semibold text-3xl tracking-tight tabular-nums">{s.value}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section id="how-it-works" aria-labelledby="how-heading" tabIndex={-1} className="mt-14 scroll-mt-6 focus:outline-none">
          <h2 id="how-heading" className="text-fg font-semibold text-xl mb-4">{tr("仕組み", "How it works")}</h2>
          <ol className="grid gap-4 md:grid-cols-4">
            {steps.map((s, i) => (
              <li key={i} className="bg-panel border border-line rounded-[22px] p-5 min-w-0">
                <span className="w-7 h-7 rounded-full bg-neon/10 text-neon-text text-sm font-semibold tabular-nums flex items-center justify-center" aria-hidden="true">{i + 1}</span>
                <p className="text-fg font-semibold mt-3">{s.title}</p>
                <p className="text-dim text-sm mt-1">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
