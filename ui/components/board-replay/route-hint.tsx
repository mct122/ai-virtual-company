"use client";
import { useLang } from "@/lib/i18n";
import { suggestRoute, type RouteReason } from "@/lib/route-suggest";

type Tr = (ja: string, en: string) => string;

// Display names for the rule groups in ui/lib/route-rules.json.
const functionLabels = (tr: Tr): Record<string, string> => ({
  engineering: tr("開発", "engineering"), marketing: tr("マーケ・営業", "marketing / sales"), finance: tr("経理・予算", "finance"),
  legal: tr("法務", "legal"), hr: tr("採用・人事", "hiring / HR"), research: tr("リサーチ", "research"),
});
const signalLabels = (tr: Tr): Record<string, string> => ({
  money: tr("お金", "money"), risk: tr("リスク", "risk"), client: tr("顧客", "client"), launch: tr("ローンチ", "launch"),
});

/** "a, b and c" / "a、b、c". */
function list(names: string[], ja: boolean): string {
  if (ja) return names.join("、");
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * The rule-based route suggestion for the instruction on screen (agents/meeting_router.py rules, in
 * ui/lib/route-suggest.ts): "board meeting" or "single answer", with the reasons. A hint only: it
 * never stops the chosen meeting from playing.
 */
export function RouteHint({ instruction }: { instruction: string }) {
  const { tr, lang } = useLang();
  const ja = lang === "ja";
  const s = suggestRoute(instruction);
  const fn = functionLabels(tr), sig = signalLabels(tr);
  const reason = (r: RouteReason) => {
    switch (r.kind) {
      case "empty": return tr("指示が空です", "empty instruction");
      case "no-function": return tr("部門の名前がありません", "no department named");
      case "functions": {
        const names = list(r.names.map(n => fn[n] ?? n), ja);
        return tr(`関わる部門: ${names}`, `mentions ${names}`);
      }
      case "signal": return tr(`${sig[r.name] ?? r.name}（${r.words.join("、")}）`, `${sig[r.name] ?? r.name} (${r.words.join(", ")})`);
      case "long": return tr(`長い指示（${r.chars} 文字）`, `long instruction (${r.chars} characters)`);
    }
  };
  return (
    <aside data-testid="route-hint" data-route={s.route} aria-label={tr("進め方の提案", "Suggested route")}
      className="border border-line-strong rounded-[14px] p-4 mb-5 text-sm text-soft leading-relaxed">
      <p className="label-mono text-[11px] text-neon font-bold mb-1.5">{tr("進め方の提案 · ルールベース", "SUGGESTED ROUTE · RULE-BASED")}</p>
      <p data-testid="route-hint-text">
        <span className="font-semibold text-fg">{s.route === "board" ? tr("おすすめ: 取締役会議", "Suggested: board meeting") : tr("おすすめ: 1 回の回答", "Suggested: single answer")}</span>
        {" — "}{s.reasons.map(reason).join(tr("。", "; "))}{tr("。", ".")}
      </p>
      <p className="mt-1.5 text-xs text-dim">{tr(
        "指示の中の言葉（部門・お金・リスク・顧客・ローンチ）と長さから決める提案です。AI は使わず、選んだ会議はそのまま再生されます。",
        "A suggestion from the words in the instruction (departments, money, risk, clients, launch) and its length. No AI call, and the meeting you picked plays either way.",
      )}</p>
    </aside>
  );
}
