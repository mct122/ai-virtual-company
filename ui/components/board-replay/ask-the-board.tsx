"use client";
import { useLang } from "@/lib/i18n";

export type ScenarioChip = { id: string; label?: string; label_en?: string };

/** The id used for the built-in sample meeting (Maple Bakery package). */
export const DEFAULT_SCENARIO = "";

/**
 * "Ask the board" suggestion chips. The demo has no free-text question box: each chip plays a
 * pre-written, fictional answer through the same replay. Renders nothing without scenarios.
 */
export function AskTheBoard({ scenarios, selected, onPick, disabled = false }: {
  scenarios: ScenarioChip[];
  selected: string;
  onPick: (id: string) => void;
  disabled?: boolean;
}) {
  const { tr, pick } = useLang();
  if (!scenarios.length) return null;
  const chip = (active: boolean) =>
    `rounded-full border px-4 py-2 text-sm font-semibold text-left disabled:opacity-60 disabled:cursor-wait ${
      active ? "bg-neon text-ink border-neon" : "bg-panel text-fg border-line-strong hover:border-neon"}`;
  return (
    <section data-testid="ask-the-board" aria-labelledby="ask-heading"
      className="bg-panel border border-line rounded-[14px] p-5 mb-8">
      <h2 id="ask-heading" className="label-mono text-xs text-neon font-bold mb-3">{tr("取締役会に聞く >", "ASK THE BOARD >")}</h2>
      <div className="flex flex-wrap gap-2" role="group" aria-label={tr("質問の候補", "Suggested questions")}>
        <button type="button" data-testid="scenario-chip" data-scenario="default" aria-pressed={selected === DEFAULT_SCENARIO}
          disabled={disabled} onClick={() => onPick(DEFAULT_SCENARIO)} className={chip(selected === DEFAULT_SCENARIO)}>
          {tr("予約サイトのパッケージ（サンプル）", "Reservation-site package (sample)")}
        </button>
        {scenarios.map(s => (
          <button key={s.id} type="button" data-testid="scenario-chip" data-scenario={s.id} aria-pressed={selected === s.id}
            disabled={disabled} onClick={() => onPick(s.id)} className={chip(selected === s.id)}>
            {pick(s, "label")}
          </button>
        ))}
      </div>
      <p data-testid="ask-hint" className="text-xs text-dim mt-3 leading-relaxed">{tr(
        "デモでは、あらかじめ書いた架空の回答だけを再生します。本番版（APIキーを設定して python main.py）では、どんな質問でも取締役会に聞けます。",
        "The demo only plays these pre-written, fictional answers. In the live version (python main.py with an API key) you can ask the board any question.",
      )}</p>
    </section>
  );
}
