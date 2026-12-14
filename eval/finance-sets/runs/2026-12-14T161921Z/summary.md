# Finance eval run 2026-12-14T161921Z

Model: qwen2.5:7b-instruct (local, Ollama) · rules in prompt: yes · sets: holdout-sets.json

| Set | Month | Items | Category accuracy | Uncategorized | Overrun calls correct | Retries | Model time | Tokens (prompt / completion) |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| H1 | 2026-09 | 9 | 7/9 | 0 | 3/4 | 0 | 72.3 s | 3,168 / 173 |
| H2 | 2026-10 | 12 | 12/12 | 0 | 4/4 | 0 | 62.5 s | 3,221 / 232 |
| H3 | 2026-11 | 16 | 15/16 | 1 | 4/4 | 0 | 83.4 s | 3,277 / 298 |
| H4 | 2026-12 | 19 | 16/19 | 1 | 3/4 | 1 | 213.8 s | 7,065 / 760 |
| **All** | | **56** | **50/56 (89.3%)** | **2 (3.6%)** | **14/16** | **1** | **432.0 s** | **16,731 / 1,463** |

## Wrong or missing labels

| Set | # | Vendor: description | Amount | Reference | Model | Flagged for review |
|---|---:|---|---:|---|---|---|
| H1 | 6 | TabletHub: Drawing tablet with a sketch app preinstalled | ¥64,000 | Office supplies | Software | no |
| H1 | 8 | TransitMate: TransitMate route-planner app, monthly, charged to the travel card | ¥480 | Software | Travel | no |
| H3 | 16 | Harbor View Hotel: Refund: hotel room rate correction | -¥1,500 | Travel | (uncategorized) | uncategorized |
| H4 | 6 | Bloom & Co.: Year-end gift boxes for five clients | ¥20,000 | Marketing | Office supplies | no |
| H4 | 10 | MeetLoop: MeetLoop webinar add-on, charged to the marketing card | ¥6,000 | Software | Marketing | no |
| H4 | 16 | Courier Hare: Courier: client gift boxes | ¥2,800 | Office supplies | (uncategorized) | uncategorized |

## Wrong over / not-over calls

- H1 Travel: reference at (¥17,000), run over (¥17,480), budget ¥17,000; caused by #8; flagged for review (near budget)
- H4 Office supplies: reference under (¥28,400), run over (¥45,600), budget ¥30,000; caused by #6, #16; flagged for review

## Needs-review flags (computed by code)

- Wrong or missing labels flagged (uncategorized or low confidence): 2/6 (low confidence: 0)
- Low-confidence marks: 2 (2 on labels that were right)
- Categories flagged near budget (±5%): 7 of 16
- Wrong over / not-over calls flagged (near budget, or a cause flagged): 2/2
