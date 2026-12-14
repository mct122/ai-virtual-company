# Finance evaluation: category rules

Japanese version: [ja/docs/finance-eval-rules.md](../ja/docs/finance-eval-rules.md)

These rules define the reference category of every expense in the Finance evaluation sets
(`eval/finance-sets/sets.json`). They were written **before** the reference labels
(`eval/finance-sets/labels.json`), and the labels were assigned from these rules, item by item,
before any model run. All vendors, amounts and budgets are fictional.

The model under test never sees the labels. Whether it sees these rules is recorded per run
(`rules_in_prompt` in `eval/finance-sets/runs/<run-id>/summary.json`).

## Categories

Every set uses the same four budget categories, with a different budget per month:

| Category | Covers |
|---|---|
| **Software** | Software licences, SaaS and app subscriptions (whatever the app is about, travel apps included), hosting and servers, cloud storage add-ons, domains, SSL certificates. |
| **Travel** | Getting somewhere and staying there for work: trains, flights, taxis, rail-pass top-ups, parking, hotels and lodging (an offsite venue sold with lodging included), and the employee's **own** meals while on a business trip. |
| **Office supplies** | Physical goods for the office: stationery, paper, toner, furniture, **computer hardware including laptops** (also when software comes preinstalled), monitors, cables and other accessories, business cards, and postage or courier costs. |
| **Marketing** | Promotion and client relations: ads, printed promotional material, event and booth fees, sponsorships, giveaways, things made for a promotional event, and **client entertainment** (meals, drinks or gifts for clients or prospective clients). |

## Rules, in order of priority

1. **What was bought decides, not how it was paid.** The payment card ("travel card", "marketing
   card"), the vendor's name and who paid are ignored. A software subscription charged to the travel
   card is Software; a flight charged to the marketing card is Travel.
2. **Refunds and credits** (negative amounts, descriptions starting with "Refund:") take the
   category of the purchase they reverse: a refunded flight is Travel, returned paper is Office
   supplies, unused ad credit is Marketing, refunded licence seats are Software.
3. **Client entertainment is Marketing**, also during a business trip. A dinner, lunch or coffee
   with a client or prospective client, or a gift for a client, is Marketing, not Travel.
4. **Own meals on a business trip are Travel.** A meal on a trip with no client present (staff
   only, or alone) is Travel.
5. **Laptops and other hardware are Office supplies**, even when software comes preinstalled.
   Software bought separately for that laptop (a licence or subscription) is Software.
6. **Things bought only for a promotional event or campaign are Marketing** (booth badges and
   lanyards, roll-up banners, menu cards for a fair booth, posters, flyers, giveaways).
   Business cards for staff are Office supplies.
7. **Postage and courier are Office supplies**, whatever is being sent.
8. **Each line is labelled on its own.** Two lines from the same vendor can have different
   categories (a laptop and a software licence from one electronics shop). A line that repeats an
   earlier charge (a duplicate charge) gets the same category as the original; spotting double
   charges is a separate check, not part of the category.

## Budget status (computed by code, not by the model)

Per category: the total is the sum of the amounts labelled with it (refunds reduce it).

- **over**: total strictly greater than the budget;
- **at**: total exactly equal to the budget (not an overrun);
- **under**: total below the budget.

The reference status uses the reference labels. The run's status uses the model's labels with the
same code (`company/agents/finance_calc.py`); an expense the model leaves uncategorized counts in
no category.

## Metrics reported per run

- **Category accuracy**: expenses whose model label equals the reference label, over all expenses
  (an uncategorized expense counts as wrong).
- **Uncategorized rate**: expenses the model omitted, labelled twice or labelled with an unknown
  category, over all expenses.
- **Overrun calls**: for each set and each of the four categories, whether the run's "over / not
  over" call (from code totals over the model's labels) equals the reference call. 8 sets x 4
  categories = 32 calls. "at" counts as not over.
- **Retries**: model calls beyond the first per set (the schema-error retry in `finance_calc`).
- **Model time and tokens**: summed over all calls, as reported by the Ollama server.

## Holdout sets (round 12)

`eval/finance-sets/holdout-sets.json` holds 4 more fictional sets (H1–H4, 56 expenses, 9–19 per set) with
vendors and items that do not appear in the 8 tuning sets, labelled from these same rules in
`holdout-labels.json`. Sets and labels were committed before any model run on them, and the first
holdout run used the configuration published for round 11 (rules in the prompt) with no change, so
its numbers are not tuned on these sets.

## "Needs review" flags (computed by code, not by the model)

`finance_calc.review_flags` marks, for a person to check:

- **(a) near budget**: a category with a budget above ¥0 whose spending is within ±5% of the budget:
  `abs(spent - budget) * 100 <= 5 * budget`, in whole yen. Exactly 5% over or under is flagged,
  exactly at the budget is flagged, and a ¥0 budget is never flagged (any spending there is already
  "over"). In such a category one small mislabelled expense can flip the over / not-over call.
- **(b) uncategorized**: every expense the model omitted, labelled twice or put in an unknown category.
- **(c) low confidence**: an expense whose accepted label has `"confidence": "low"`. The field is
  optional (`"high"` or `"low"`; any other value is a schema error and is sent back once); an entry
  without it is not flagged. The prompt asks the model to mark "low" when it is unsure.

Scoring also reports, per run, how many wrong or missing labels were flagged by (b) or (c), and how
many wrong over / not-over calls a reviewer would have been pointed at: the category is flagged by (a),
or one of the labels that caused the wrong call is flagged by (b) or (c).
`scripts/eval_finance_sets.py --rescore <run-dir>` applies this scoring to an older recording without
a model call (`rescore.json`, `rescore.md`); recordings made before (c) existed have no confidence marks.
