"use client";
import { InfoNote } from "@/components/info-note";
import { useLang } from "@/lib/i18n";

export type ScenarioChip = { id: string; label?: string; label_en?: string; recorded?: boolean };

/** The id used for the built-in sample meeting (Maple Bakery package). */
export const DEFAULT_SCENARIO = "";

/**
 * "Ask the board" suggestion chips. The demo has no free-text question box: each chip plays a
 * pre-written, fictional answer through the same replay, or (chips marked "Real run") a meeting
 * recorded from a real model run. Renders nothing without scenarios.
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
    `rounded-full border px-4 py-2 text-sm font-medium text-left disabled:opacity-60 disabled:cursor-wait ${
      active ? "bg-neon text-ink border-neon" : "bg-panel text-fg border-line-strong hover:border-neon"}`;
  return (
    <section data-testid="ask-the-board" aria-labelledby="ask-heading"
      className="bg-panel border border-line rounded-[22px] p-5 mb-8">
      <h2 id="ask-heading" className="text-base text-fg font-semibold mb-3">{tr("取締役会に聞く", "Ask the board")}</h2>
      <div className="flex flex-wrap gap-2" role="group" aria-label={tr("質問の候補", "Suggested questions")}>
        <button type="button" data-testid="scenario-chip" data-scenario="default" aria-pressed={selected === DEFAULT_SCENARIO}
          disabled={disabled} onClick={() => onPick(DEFAULT_SCENARIO)} className={chip(selected === DEFAULT_SCENARIO)}>
          {tr("予約サイトのパッケージ（サンプル）", "Reservation-site package (sample)")}
        </button>
        {scenarios.map(s => (
          <button key={s.id} type="button" data-testid="scenario-chip" data-scenario={s.id} data-recorded={s.recorded ? "true" : undefined}
            aria-pressed={selected === s.id} disabled={disabled} onClick={() => onPick(s.id)} className={chip(selected === s.id)}>
            {s.recorded && (
              <span className={`pill mr-1.5 ${selected === s.id ? "bg-black/20" : "bg-neon/10 text-neon-text"}`}>
                {tr("実録", "Real run")}
              </span>
            )}
            {s.recorded && " "}
            {pick(s, "label")}
          </button>
        ))}
      </div>
      <InfoNote testId="ask-hint" className="mt-3" label={tr("質問の候補について", "About these questions")}>{scenarios.some(s => s.recorded) ? tr(
        "サンプルは架空の回答、「実録」は実際のモデル実行の記録（無編集）。本番版（python main.py）ならどんな質問でも聞けます。",
        "Samples are fictional; Real run chips replay recorded model runs, unedited. The live version (python main.py) takes any question.",
      ) : tr(
        "架空のサンプル回答です。本番版（python main.py）ならどんな質問でも聞けます。",
        "Fictional sample answers. The live version (python main.py) takes any question.",
      )}</InfoNote>
    </section>
  );
}
