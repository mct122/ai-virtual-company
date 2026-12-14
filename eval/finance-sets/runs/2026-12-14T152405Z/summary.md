# Finance eval run 2026-12-14T152405Z

Model: qwen2.5:7b-instruct (local, Ollama) · rules in prompt: yes

| Set | Month | Items | Category accuracy | Uncategorized | Overrun calls correct | Retries | Model time | Tokens (prompt / completion) |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| S1 | 2026-01 | 8 | 8/8 | 0 | 4/4 | 0 | 43.0 s | 3,092 / 104 |
| S2 | 2026-02 | 10 | 9/10 | 0 | 3/4 | 0 | 42.1 s | 3,122 / 133 |
| S3 | 2026-03 | 12 | 11/12 | 0 | 3/4 | 0 | 44.7 s | 3,143 / 159 |
| S4 | 2026-04 | 14 | 14/14 | 0 | 4/4 | 0 | 43.1 s | 3,161 / 201 |
| S5 | 2026-05 | 15 | 15/15 | 0 | 4/4 | 0 | 50.2 s | 3,200 / 195 |
| S6 | 2026-06 | 16 | 14/16 | 1 | 2/4 | 0 | 54.0 s | 3,183 / 199 |
| S7 | 2026-07 | 18 | 16/18 | 1 | 4/4 | 1 | 109.1 s | 6,715 / 442 |
| S8 | 2026-08 | 20 | 16/20 | 3 | 3/4 | 0 | 44.4 s | 3,267 / 225 |
| **All** | | **113** | **103/113 (91.2%)** | **5 (4.4%)** | **27/32** | **1** | **430.6 s** | **28,883 / 1,658** |

## Wrong or missing labels

| Set | # | Vendor: description | Amount | Reference | Model |
|---|---:|---|---:|---|---|
| S2 | 6 | Noodle Stand Kaze: Lunch on the trade-show day (staff only) | ¥1,800 | Travel | Office supplies |
| S3 | 11 | ByteMart: Refund: returned USB-C adapter | -¥1,200 | Office supplies | Travel |
| S6 | 14 | AdWave: Refund: unused ad credit | -¥5,000 | Marketing | Software |
| S6 | 16 | MailBox Courier: Courier: returning a faulty keyboard to the vendor | ¥900 | Office supplies | (uncategorized) |
| S7 | 13 | SkyHop Air: Refund: cancelled Sendai return flight | -¥9,000 | Travel | Software |
| S7 | 18 | PaperPort: Refund: returned envelopes | -¥600 | Office supplies | (uncategorized) |
| S8 | 15 | CityCab: Taxi, client office to the station | ¥2,000 | Travel | Marketing |
| S8 | 17 | MailBox Courier: Courier: samples to the food-fair organiser | ¥1,500 | Office supplies | (uncategorized) |
| S8 | 19 | SkyHop Air: Flight, Okinawa client scouting trip (paid with the marketing card) | ¥27,000 | Travel | (uncategorized) |
| S8 | 20 | PaperPort: Toner | ¥7,400 | Office supplies | (uncategorized) |

## Wrong over / not-over calls

- S2 Travel: reference over (¥41,800), run at (¥40,000)
- S3 Travel: reference over (¥50,100), run under (¥48,900)
- S6 Software: reference over (¥52,300), run under (¥47,300)
- S6 Marketing: reference under (¥46,800), run over (¥51,800)
- S8 Travel: reference over (¥51,800), run under (¥22,800)
