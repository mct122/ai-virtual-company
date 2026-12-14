# Finance eval run (rescored, no model call) 2026-12-14T161202Z

Model: qwen2.5:7b-instruct (local, Ollama) · rules in prompt: yes · sets: holdout-sets.json

| Set | Month | Items | Category accuracy | Uncategorized | Overrun calls correct | Retries | Model time | Tokens (prompt / completion) |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| H1 | 2026-09 | 9 | 6/9 | 1 | 3/4 | 0 | 192.2 s | 3,116 / 107 |
| H2 | 2026-10 | 12 | 12/12 | 0 | 4/4 | 0 | 51.2 s | 3,169 / 172 |
| H3 | 2026-11 | 16 | 12/16 | 1 | 2/4 | 0 | 60.5 s | 3,225 / 201 |
| H4 | 2026-12 | 19 | 15/19 | 1 | 3/4 | 0 | 72.3 s | 3,264 / 239 |
| **All** | | **56** | **45/56 (80.4%)** | **3 (5.4%)** | **12/16** | **0** | **376.2 s** | **12,774 / 719** |

## Wrong or missing labels

| Set | # | Vendor: description | Amount | Reference | Model | Flagged for review |
|---|---:|---|---:|---|---|---|
| H1 | 6 | TabletHub: Drawing tablet with a sketch app preinstalled | ¥64,000 | Office supplies | Software | no |
| H1 | 8 | TransitMate: TransitMate route-planner app, monthly, charged to the travel card | ¥480 | Software | Travel | no |
| H1 | 9 | Bluewave Ferry: Refund: cancelled return ferry | -¥4,200 | Travel | (uncategorized) | uncategorized |
| H3 | 9 | Harbor View Hotel: Breakfast at the hotel (alone) | ¥1,500 | Travel | Office supplies | no |
| H3 | 10 | GoCar Rentals: Rental car for the Hiroshima site visit | ¥7,800 | Travel | Office supplies | no |
| H3 | 14 | ChairCraft: Refund: chair delivery fee waived | -¥2,000 | Office supplies | Software | no |
| H3 | 16 | Harbor View Hotel: Refund: hotel room rate correction | -¥1,500 | Travel | (uncategorized) | uncategorized |
| H4 | 6 | Bloom & Co.: Year-end gift boxes for five clients | ¥20,000 | Marketing | Office supplies | no |
| H4 | 10 | MeetLoop: MeetLoop webinar add-on, charged to the marketing card | ¥6,000 | Software | Marketing | no |
| H4 | 16 | Courier Hare: Courier: client gift boxes | ¥2,800 | Office supplies | (uncategorized) | uncategorized |
| H4 | 18 | AirGlide: Refund: seat upgrade not provided | -¥3,000 | Travel | Marketing | no |

## Wrong over / not-over calls

- H1 Travel: reference at (¥17,000), run over (¥21,680), budget ¥17,000; caused by #8, #9; flagged for review
- H3 Software: reference over (¥60,800), run under (¥58,800), budget ¥60,000; caused by #14; flagged for review (near budget)
- H3 Travel: reference over (¥45,900), run under (¥38,100), budget ¥44,000; caused by #9, #10, #16; flagged for review
- H4 Office supplies: reference under (¥28,400), run over (¥45,600), budget ¥30,000; caused by #6, #16; flagged for review

## Needs-review flags (computed by code)

- Wrong or missing labels flagged (uncategorized or low confidence): 3/11 (low confidence: 0)
- Low-confidence marks: 0 (0 on labels that were right)
- Categories flagged near budget (±5%): 4 of 16
- Wrong over / not-over calls flagged (near budget, or a cause flagged): 4/4
