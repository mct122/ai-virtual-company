"use client";
import { useEffect, useState } from "react";
import { useLang } from "@/lib/i18n";

/** A staff task recorded from a real local-model run (board/staff-runs.json, built from eval/local-staff/). */
export type StaffRunData = {
  id: string; title?: string; title_en?: string; agent: string; department?: string;
  model: string; provider?: string; date: string; hardware?: string; hardware_en?: string;
  latency_s: number; calls: number; prompt_tokens: number; completion_tokens: number;
  task: string; replies: string[]; report: string;
  categories: { category: string; budget: number; spent: number; status: "over" | "at" | "under"; difference: number }[];
  uncategorized: number; input_total: number; source?: string;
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
  const status = (s: string) => s === "over" ? tr("予算超過", "OVER budget") : s === "at" ? tr("予算ちょうど", "exactly at budget") : tr("予算内", "within budget");
  return (
    <section data-testid="staff-run" aria-labelledby="staff-run-title" className="mt-10 border border-neon rounded-[14px] p-5 min-w-0">
      <p className="label-mono text-[11px] text-neon font-bold mb-1.5">{tr("スタッフの作業 · 経費チェック · 実録", "STAFF TASK · FINANCE EXPENSE CHECK · REAL RUN")}</p>
      <h2 id="staff-run-title" className="text-xl font-semibold text-fg">{pick(run, "title")}</h2>
      <p data-testid="staff-run-model" className="text-sm text-soft mt-2 leading-relaxed">{tr(
        `モデル: ${run.model}（${run.provider ?? "Ollama"}、ローカル）。Claude ではありません。担当: ${run.agent}（経理）。`,
        `Model: ${run.model} (${run.provider ?? "Ollama"}, local) — not Claude. Staff member: ${run.agent} (Finance).`,
      )}</p>
      <p data-testid="staff-run-timing" className="text-sm text-soft mt-1.5 leading-relaxed">{tr(
        `${run.date} に${on}実行: モデル呼び出し ${run.calls} 回、モデルの時間 ${run.latency_s} 秒、${tokens} トークン。早送りや再生ではなく、記録をそのまま表示しています。`,
        `Run on ${run.date}${on}: ${run.calls} model call${run.calls === 1 ? "" : "s"}, ${run.latency_s} s of model time, ${tokens} tokens. Shown as recorded, not replayed.`,
      )}</p>
      <p className="text-sm text-soft mt-1.5 leading-relaxed">{tr(
        "モデルに渡したのは経費の説明とカテゴリ名だけです。モデルは経費ごとのカテゴリを JSON で返し、合計・予算との比較・報告はコード（finance_calc.py）が計算しました。下の表の数字はモデルが書いたものではありません。",
        "The model got only the expense descriptions and the category names. It answered with a category per expense, as JSON; code (finance_calc.py) added up the amounts, compared them with the budgets and wrote the report. No figure in the table below comes from the model.",
      )}</p>

      <h3 className="label-mono text-xs text-fg font-bold mt-5 mb-2">{tr("モデルの返答（原文のまま）", "Model reply (verbatim)")}</h3>
      {run.replies.map((r, i) => (
        <div key={i} className="mb-2">
          {run.replies.length > 1 && <p className="label-mono text-[11px] text-dim mb-1">{tr(`${i + 1} 回目`, `Attempt ${i + 1}`)}</p>}
          <pre data-testid="staff-run-reply" className="text-xs text-soft bg-panel border border-line rounded-[10px] p-3 whitespace-pre-wrap break-all font-mono">{r}</pre>
        </div>
      ))}

      <h3 className="label-mono text-xs text-fg font-bold mt-5 mb-2">{tr("コードが計算した報告", "Report computed by code")}</h3>
      <table data-testid="staff-run-table" className="w-full text-xs md:text-sm text-soft border-collapse break-words">
        <caption className="sr-only">{tr("カテゴリごとの予算と支出（コードが計算）", "Budget and spending per category (computed by code)")}</caption>
          <thead>
            <tr className="text-left text-dim label-mono text-[11px]">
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
                <td className="py-1.5 pr-3 text-right font-mono">{yen(c.budget)}</td>
                <td className="py-1.5 pr-3 text-right font-mono">{yen(c.spent)}</td>
                <td className={`py-1.5 pr-3 ${c.status === "over" ? "text-neon font-semibold" : ""}`}>{status(c.status)}</td>
                <td className="py-1.5 text-right font-mono">{yen(c.difference)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      <p data-testid="staff-run-check" className="text-sm text-soft mt-2">{tr(
        `未分類 ${run.uncategorized} 件。入力の合計 ${yen(run.input_total)}（コードで照合）。`,
        `Uncategorized: ${run.uncategorized}. Input total ${yen(run.input_total)} (reconciled by code).`,
      )}</p>

      <details className="mt-4 border border-line rounded-[10px]">
        <summary className="cursor-pointer select-none px-3 py-2 label-mono text-[11px] text-fg">{tr("報告の原文（Markdown、コードが生成）", "Report text as produced (Markdown, by code)")}</summary>
        <pre className="text-xs text-soft px-3 pb-3 whitespace-pre-wrap break-words font-mono">{run.report}</pre>
      </details>
      <details className="mt-2 border border-line rounded-[10px]">
        <summary className="cursor-pointer select-none px-3 py-2 label-mono text-[11px] text-fg">{tr("モデルに送ったプロンプト", "Prompt sent to the model")}</summary>
        <pre className="text-xs text-soft px-3 pb-3 whitespace-pre-wrap break-all font-mono">{run.task}</pre>
      </details>
      {run.source && (
        <p className="mt-3 text-sm">
          <a href={REPO + run.source} target="_blank" rel="noopener noreferrer" className="text-neon underline underline-offset-2 hover:text-neon-hover">
            {tr("生の記録（JSON、GitHub）", "Raw recording (JSON, GitHub)")}
          </a>
        </p>
      )}
    </section>
  );
}
