"use client";
import { useLang } from "@/lib/i18n";

/** Facts about a meeting recorded from a real model run (board/recorded.json, from eval/local/). */
export type Recorded = {
  model: string; provider?: string; date: string; hardware?: string; hardware_en?: string;
  latency_s: number; calls: number; prompt_tokens: number; completion_tokens: number; max_tokens?: number;
  /** What the token cap did to this recording, e.g. "First run, 700-token cap — some answers cut off." */
  cap_note?: string; cap_note_en?: string; source?: string;
};

const REPO = "https://github.com/mct122/ai-virtual-company/blob/main/";

/** Wall-clock time of the real run, e.g. 1037.88 s -> [17, 18] (minutes, seconds). */
export function minSec(seconds: number): [number, number] {
  const s = Math.round(seconds);
  return [Math.floor(s / 60), s % 60];
}

/**
 * Shown above the replay for a recorded meeting: that it is a real, unedited run, how long it really
 * took (the replay is sped up), and why its text looks the way it does.
 */
export function RecordedNote({ recorded }: { recorded: Recorded }) {
  const { tr, pick } = useLang();
  const [m, s] = minSec(recorded.latency_s);
  const tokens = (recorded.prompt_tokens + recorded.completion_tokens).toLocaleString("en-US");
  const hw = pick(recorded, "hardware");
  const capNote = pick(recorded, "cap_note");
  const on = hw ? tr(` ${hw} で`, ` on ${hw}`) : "";
  return (
    <aside data-testid="recorded-note" aria-label={tr("実際の実行の記録", "Recorded from a real run")}
      className="border border-neon rounded-[14px] p-4 mb-5 text-sm text-soft leading-relaxed">
      <p className="label-mono text-[11px] text-neon font-bold mb-1.5">{tr("実録 · 無編集", "REAL RUN · UNEDITED")}</p>
      <p data-testid="recorded-timing">{tr(
        `この会議は${on} ${m} 分 ${s} 秒かかりました。モデル呼び出し ${recorded.calls} 回、${tokens} トークン。リプレイは 1 分に早送りしています。`,
        `The meeting took ${m} min ${s} s${on}: ${recorded.calls} model calls, ${tokens} tokens. The replay is sped up to 1 minute.`,
      )}</p>
      <p className="mt-1.5">{tr(
        "発言はモデルが書いたまま、英語の原文で表示します（Markdown の記号もそのまま）。",
        "Answers are shown exactly as the model wrote them, in English, Markdown marks included.",
      )}{capNote ? ` ${capNote}` : recorded.max_tokens ? tr(
        ` この実行では各回答が ${recorded.max_tokens} トークンで打ち切られる設定だったため、文の途中で終わるものがあります。`,
        ` Each answer was capped at ${recorded.max_tokens} tokens in this run, so some stop mid-sentence.`,
      ) : ""}{tr(" PM の WBS（作業分解）は下の「会議の全文」にあります。", " The PM's work breakdown (WBS) is in the full transcript below.")}</p>
      {recorded.source && (
        <p className="mt-1.5">
          <a href={REPO + recorded.source} target="_blank" rel="noopener noreferrer" className="text-neon underline underline-offset-2 hover:text-neon-hover">
            {tr("生の出力（JSON、GitHub）", "Raw output (JSON, GitHub)")}
          </a>
        </p>
      )}
    </aside>
  );
}
