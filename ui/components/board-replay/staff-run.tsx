"use client";
import { useEffect, useId, useState } from "react";
import { useLang } from "@/lib/i18n";

/** A staff task recorded from a real local-model run (board/staff-runs.json, built from eval/local-staff/). */
export type StaffRunData = {
  id: string; title?: string; title_en?: string; agent: string; department?: string;
  model: string; provider?: string; date: string; hardware?: string; hardware_en?: string;
  latency_s: number; calls: number; prompt_tokens: number; completion_tokens: number;
  task: string; replies: string[]; report: string;
  categories: { category: string; budget: number; spent: number; status: "over" | "at" | "under"; difference: number }[];
  uncategorized: number; input_total: number; source?: string;
  review?: StaffRunReview;
  /** The fictional expenses the model categorised (amounts in whole yen; refunds negative). */
  expenses?: { id: number; description: string; amount: number }[];
  /** The category per expense id as the code read it from the model's reply; a missing id is uncategorized. */
  assigned?: Record<string, string>;
};

/** "Needs review" flags computed by code (finance_calc.review_flags) from the recorded run. */
export type StaffRunReview = {
  near_budget_pct: number;
  near_budget: { category: string; budget: number; spent: number; difference: number }[];
  uncategorized: { id: number; description: string; amount: number; reason: string }[];
  low_confidence: { id: number; description: string; amount: number; category: string }[];
  /** False when the recording was made before the prompt asked for a confidence mark. */
  confidence_requested: boolean;
};

const REPO = "https://github.com/mct122/ai-virtual-company/blob/main/";

/** Whole yen as shown in the code's report: ¥1,234 or -¥1,234. */
export function yen(n: number): string {
  return n < 0 ? `-¥${(-n).toLocaleString("en-US")}` : `¥${n.toLocaleString("en-US")}`;
}

/**
 * Under the board replay: one routine staff task as it really ran on a free local model. The model
 * only chose a category per expense (its reply is shown verbatim); every figure in the table comes
 * from code. Loads on its own and shows nothing when the recording is missing, so the replay never waits.
 */
export function StaffRun({ id = "finance-expense-check" }: { id?: string }) {
  const { tr, pick } = useLang();
  const [run, setRun] = useState<StaffRunData | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/board-meeting?staff=${encodeURIComponent(id)}`)
      .then(r => (r.ok ? r.json() : Promise.reject()))
      .then((d: StaffRunData) => { if (alive && Array.isArray(d?.replies)) setRun(d); })
      .catch(() => { /* no recording: show nothing */ });
    return () => { alive = false; };
  }, [id]);

  if (!run) return null;
  const tokens = (run.prompt_tokens + run.completion_tokens).toLocaleString("en-US");
  const hw = pick(run, "hardware");
  const on = hw ? tr(` ${hw} で`, ` on ${hw}`) : "";
  const status = (s: string) => s === "over" ? tr("予算超過", "Over budget") : s === "at" ? tr("予算ちょうど", "exactly at budget") : tr("予算内", "within budget");
  return (
    <section data-testid="staff-run" aria-labelledby="staff-run-title" className="mt-10 bg-panel border border-line rounded-[22px] p-5 min-w-0">
      <p className="flex flex-wrap items-center gap-2 mb-2">
        <span className="pill bg-neon/10 text-neon-text">{tr("実録", "Real run")}</span>{" "}
        <span className="text-xs text-dim">{tr("スタッフの作業 · 経費チェック", "Staff task · finance expense check")}</span>
      </p>
      <h2 id="staff-run-title" className="text-xl font-semibold text-fg">{pick(run, "title")}</h2>
      <p data-testid="staff-run-model" className="text-sm text-soft mt-2 leading-relaxed">{tr(
        `${run.model}（${run.provider ?? "Ollama"}、ローカル、Claude ではありません）· 担当 ${run.agent}（経理）`,
        `${run.model} (${run.provider ?? "Ollama"}, local, not Claude) · ${run.agent}, Finance`,
      )}</p>
      <p data-testid="staff-run-timing" className="text-sm text-soft mt-1.5 leading-relaxed">{tr(
        `${run.date} に${on}実行: モデル呼び出し ${run.calls} 回、モデルの時間 ${run.latency_s} 秒、${tokens} トークン。記録のまま表示。`,
        `Run on ${run.date}${on}: ${run.calls} model call${run.calls === 1 ? "" : "s"}, ${run.latency_s} s of model time, ${tokens} tokens. Shown as recorded.`,
      )}</p>
      <p className="text-sm text-soft mt-1.5 leading-relaxed">{tr(
        "モデルは経費ごとのカテゴリを選んだだけ。下の数字はすべてコード（finance_calc.py）が計算しました。",
        "The model only picked a category per expense; code (finance_calc.py) computed every figure below.",
      )}</p>

      {run.expenses && run.assigned && <ExpenseTable run={run} />}

      <Disclosure testId="staff-run-reply-toggle" label={tr("モデルの返答（JSON、原文のまま）", "Model reply (verbatim JSON)")}>
        {run.replies.map((r, i) => (
          <div key={i} className="mb-2">
            {run.replies.length > 1 && <p className="text-xs text-dim mb-1">{tr(`${i + 1} 回目`, `Attempt ${i + 1}`)}</p>}
            <pre data-testid="staff-run-reply" className="text-xs text-soft bg-panel border border-line rounded-[14px] p-3 whitespace-pre-wrap break-all font-mono">{r}</pre>
          </div>
        ))}
      </Disclosure>

      <h3 className="text-sm text-fg font-semibold mt-5 mb-2">{tr("コードが計算した報告", "Report computed by code")}</h3>
      <table data-testid="staff-run-table" className="w-full text-xs md:text-sm text-soft border-collapse break-words">
        <caption className="sr-only">{tr("カテゴリごとの予算と支出（コードが計算）", "Budget and spending per category (computed by code)")}</caption>
          <thead>
            <tr className="text-left text-dim text-xs font-medium">
              <th scope="col" className="py-1.5 pr-3">{tr("カテゴリ", "Category")}</th>
              <th scope="col" className="py-1.5 pr-3 text-right">{tr("予算", "Budget")}</th>
              <th scope="col" className="py-1.5 pr-3 text-right">{tr("支出", "Spent")}</th>
              <th scope="col" className="py-1.5 pr-3">{tr("判定", "Status")}</th>
              <th scope="col" className="py-1.5 text-right">{tr("予算との差", "Over (+) / under (-)")}</th>
            </tr>
          </thead>
          <tbody>
            {run.categories.map(c => (
              <tr key={c.category} className="border-t border-line">
                <th scope="row" className="py-1.5 pr-3 text-left font-normal text-fg">{c.category}</th>
                <td className="py-1.5 pr-3 text-right tabular-nums">{yen(c.budget)}</td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{yen(c.spent)}</td>
                <td className={`py-1.5 pr-3 ${c.status === "over" ? "text-neon-text font-semibold" : ""}`}>{status(c.status)}</td>
                <td className="py-1.5 text-right tabular-nums">{yen(c.difference)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      <p data-testid="staff-run-check" className="text-sm text-soft mt-2">{tr(
        `未分類 ${run.uncategorized} 件。入力の合計 ${yen(run.input_total)}（コードで照合）。`,
        `Uncategorized: ${run.uncategorized}. Input total ${yen(run.input_total)} (reconciled by code).`,
      )}</p>

      {run.review && <ReviewFlags review={run.review} />}

      <details className="mt-4 border border-line rounded-[14px]">
        <summary className="cursor-pointer select-none px-3 py-2 text-sm text-fg">{tr("報告の原文（Markdown、コードが生成）", "Report text as produced (Markdown, by code)")}</summary>
        <pre className="text-xs text-soft px-3 pb-3 whitespace-pre-wrap break-words font-mono">{run.report}</pre>
      </details>
      <details className="mt-2 border border-line rounded-[14px]">
        <summary className="cursor-pointer select-none px-3 py-2 text-sm text-fg">{tr("モデルに送ったプロンプト", "Prompt sent to the model")}</summary>
        <pre className="text-xs text-soft px-3 pb-3 whitespace-pre-wrap break-all font-mono">{run.task}</pre>
      </details>
      {run.source && (
        <p className="mt-3 text-sm">
          <a href={REPO + run.source} target="_blank" rel="noopener noreferrer" className="text-neon-text underline underline-offset-2 hover:text-neon-hover">
            {tr("生の記録（JSON、GitHub）", "Raw recording (JSON, GitHub)")}
          </a>
        </p>
      )}
    </section>
  );
}

/**
 * A button that shows or hides a region (aria-expanded / aria-controls), collapsed at first. The content
 * stays in the DOM with the hidden attribute, so it is out of the accessibility tree until opened.
 */
function Disclosure({ label, testId, children }: { label: string; testId: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="mt-4 border border-line rounded-[14px]">
      <button type="button" data-testid={testId} aria-expanded={open} aria-controls={id} onClick={() => setOpen(o => !o)}
        className="w-full flex items-center gap-2 px-3 py-2 text-left text-sm text-fg rounded-[14px] hover:bg-hover transition-colors">
        <span aria-hidden="true" className={`inline-block text-xs text-dim transition-transform duration-150 motion-reduce:transition-none ${open ? "rotate-90" : ""}`}>▶</span>
        {label}
      </button>
      <div id={id} hidden={!open} className="px-3 pb-1">{children}</div>
    </div>
  );
}

/**
 * One row per expense: what it was, its amount, the category the model picked, that category's budget
 * verdict (computed by code) and whether code flagged the item for review. Only recorded fields are used.
 * Scrolls sideways inside its own box on a narrow screen.
 */
function ExpenseTable({ run }: { run: StaffRunData }) {
  const { tr } = useLang();
  const verdict = (s: string) => s === "over" ? tr("予算超過", "Over budget") : s === "at" ? tr("予算ちょうど", "At budget") : tr("予算内", "Within budget");
  const byCat = new Map(run.categories.map(c => [c.category, c]));
  const review = run.review;
  const flagged = (id: number, cat: string | undefined): string | null => {
    if (!review) return null;
    if (review.uncategorized.some(u => u.id === id)) return tr("要確認（未分類）", "Yes (uncategorized)");
    if (review.low_confidence.some(l => l.id === id)) return tr("要確認（自信なし）", "Yes (low confidence)");
    if (cat && review.near_budget.some(n => n.category === cat)) return tr(`要確認（予算の ±${review.near_budget_pct}%）`, `Yes (±${review.near_budget_pct}% of budget)`);
    return tr("なし", "No");
  };
  const captionId = useId();
  return (
    <>
      <h3 id={captionId} className="text-sm text-fg font-semibold mt-5 mb-2">{tr("経費とモデルの分類", "Expenses and the model's categories")}</h3>
      <div role="region" aria-labelledby={captionId} tabIndex={0} data-testid="staff-run-expenses-scroll"
        className="overflow-x-auto rounded-[14px] border border-line focus-visible:outline-2 focus-visible:outline-neon">
        <table data-testid="staff-run-expenses" className="w-full min-w-[34rem] text-xs md:text-sm text-soft border-collapse">
          <caption className="sr-only">{tr(
            "経費ごとの金額、モデルが選んだ区分、その区分の予算判定（コードが計算）、要確認の印",
            "Each expense: amount, the category the model picked, that category's budget verdict (computed by code) and the review flag",
          )}</caption>
          <thead>
            <tr className="text-left text-dim text-xs font-medium whitespace-nowrap">
              <th scope="col" className="py-1.5 pl-3 pr-2 text-right">#</th>
              <th scope="col" className="py-1.5 pr-3">{tr("項目", "Item")}</th>
              <th scope="col" className="py-1.5 pr-3 text-right">{tr("金額", "Amount")}</th>
              <th scope="col" className="py-1.5 pr-3">{tr("モデルの分類", "Model's category")}</th>
              <th scope="col" className="py-1.5 pr-3">{tr("区分の予算判定", "Category vs budget")}</th>
              {review && <th scope="col" className="py-1.5 pr-3">{tr("要確認", "Needs review")}</th>}
            </tr>
          </thead>
          <tbody>
            {run.expenses!.map(e => {
              const cat = run.assigned![String(e.id)];
              const line = cat ? byCat.get(cat) : undefined;
              return (
                <tr key={e.id} className="border-t border-line">
                  <td className="py-1.5 pl-3 pr-2 text-right tabular-nums text-dim">{e.id}</td>
                  <th scope="row" className="py-1.5 pr-3 text-left font-normal text-fg">{e.description}</th>
                  <td className="py-1.5 pr-3 text-right tabular-nums whitespace-nowrap">{yen(e.amount)}</td>
                  <td className="py-1.5 pr-3 whitespace-nowrap">{cat ?? tr("未分類", "Uncategorized")}</td>
                  <td className={`py-1.5 pr-3 whitespace-nowrap ${line?.status === "over" ? "text-neon-text font-semibold" : ""}`}>
                    {line ? verdict(line.status) : tr("区分なし", "No category")}
                  </td>
                  {review && <td className="py-1.5 pr-3 whitespace-nowrap">{flagged(e.id, cat)}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** The code's "needs review" list: categories near their budget, uncategorized items, items the model marked low confidence. */
export function ReviewFlags({ review }: { review: StaffRunReview }) {
  const { tr } = useLang();
  const pct = review.near_budget_pct;
  const items = [
    ...review.near_budget.map(c => tr(
      `${c.category}: 支出 ${yen(c.spent)} が予算 ${yen(c.budget)} の ±${pct}% 以内（差 ${yen(c.difference)}）`,
      `${c.category}: spent ${yen(c.spent)} is within ±${pct}% of the ${yen(c.budget)} budget (${yen(c.difference)})`)),
    ...review.uncategorized.map(u => tr(
      `#${u.id} ${u.description}（${yen(u.amount)}）: 未分類`,
      `#${u.id} ${u.description} (${yen(u.amount)}): uncategorized`)),
    ...review.low_confidence.map(l => tr(
      `#${l.id} ${l.description}（${yen(l.amount)}）: モデルが「自信なし」と付けた分類（${l.category}）`,
      `#${l.id} ${l.description} (${yen(l.amount)}): the model marked its label (${l.category}) low confidence`)),
  ];
  return (
    <div data-testid="staff-run-review" className="mt-4 border border-line rounded-[14px] p-3">
      <h3 className="text-sm text-fg font-semibold mb-1">{tr("要確認（コードが判定）", "Needs review (flagged by code)")}</h3>
      <p className="text-xs text-dim leading-relaxed mb-2">{tr(
        `予算の ±${pct}% 以内（¥0 予算は除く）、未分類、モデルが「自信なし」とした経費に印を付けます。`,
        `Flags spending within ±${pct}% of budget (not ¥0 budgets), uncategorized items and "low" confidence labels.`,
      )}</p>
      {items.length > 0 ? (
        <ul data-testid="staff-run-review-list" className="list-disc pl-5 text-sm text-soft space-y-0.5">
          {items.map((t, i) => <li key={i}>{t}</li>)}
        </ul>
      ) : (
        <p data-testid="staff-run-review-none" className="text-sm text-soft">{tr("印の付いたものはありません。", "Nothing flagged.")}</p>
      )}
      {!review.confidence_requested && (
        <p data-testid="staff-run-review-noconf" className="text-xs text-dim mt-2 leading-relaxed">{tr(
          "確信度を尋ねる前の記録のため、「自信なし」の印は付きません。",
          "Recorded before the prompt asked for a confidence mark, so nothing is flagged as low confidence.",
        )}</p>
      )}
    </div>
  );
}
