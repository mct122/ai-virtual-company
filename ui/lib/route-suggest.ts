/**
 * Rule-based suggestion: does a CEO instruction need the board meeting, or is one direct answer enough?
 * The same rules as agents/meeting_router.py, from the same file (route-rules.json); both are checked
 * against tests/fixtures/routing_cases.json. Pure, no model call. It only suggests: the user's choice
 * always runs.
 */
import rules from "./route-rules.json";

type Groups = Record<string, { en: string[]; ja: string[] }>;
export type Route = "board" | "single";
/** A reason, with the found names / keywords kept apart so the UI can word it in either language. */
export type RouteReason =
  | { kind: "empty" }
  | { kind: "no-function" }
  | { kind: "functions"; names: string[] }
  | { kind: "signal"; name: string; words: string[] }
  | { kind: "long"; chars: number };
export type RouteSuggestion = { route: Route; reasons: RouteReason[]; functions: string[]; signals: string[] };

const FUNCTIONS = rules.functions as Groups;
const SIGNALS = rules.signals as Groups;
const MONEY_AMOUNT = new RegExp(rules.money_amount);
const escape = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Group name -> keywords found: English as whole words (any case), Japanese as substrings. */
function hits(text: string, groups: Groups): Record<string, string[]> {
  const low = text.toLowerCase();
  const found: Record<string, string[]> = {};
  for (const [name, kw] of Object.entries(groups)) {
    const words = [
      ...kw.en.filter(w => new RegExp(`(?<![a-z0-9])${escape(w)}(?![a-z0-9])`).test(low)),
      ...kw.ja.filter(w => text.includes(w)),
    ];
    if (words.length) found[name] = words;
  }
  return found;
}

/**
 * "board" when 2+ functions are mentioned, or 1+ function and 2+ signals (money, risk, client,
 * launch, a long instruction); otherwise "single". Empty -> single.
 */
export function suggestRoute(instruction: string | null | undefined): RouteSuggestion {
  const text = (instruction ?? "").trim();
  if (!text) return { route: "single", reasons: [{ kind: "empty" }], functions: [], signals: [] };
  const functions = hits(text, FUNCTIONS);
  const signals = hits(text, SIGNALS);
  const amount = text.match(MONEY_AMOUNT);
  if (amount && !signals.money) signals.money = [amount[0]];
  const funcNames = Object.keys(FUNCTIONS).filter(f => f in functions);
  const signalNames = Object.keys(SIGNALS).filter(s => s in signals);
  const chars = [...text].length; // code points, as Python counts them
  if (chars >= rules.long_chars) signalNames.push("long");

  const reasons: RouteReason[] = [funcNames.length ? { kind: "functions", names: funcNames } : { kind: "no-function" }];
  for (const s of signalNames) {
    reasons.push(s === "long" ? { kind: "long", chars } : { kind: "signal", name: s, words: signals[s] });
  }
  const board = funcNames.length >= rules.board_functions
    || (funcNames.length >= 1 && signalNames.length >= rules.board_signals);
  return { route: board ? "board" : "single", reasons, functions: funcNames, signals: signalNames };
}
