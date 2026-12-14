# Finance eval run 2026-12-14T151646Z

Model: qwen2.5:7b-instruct (local, Ollama) · rules in prompt: no

| Set | Month | Items | Category accuracy | Uncategorized | Overrun calls correct | Retries | Model time | Tokens (prompt / completion) |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| S1 | 2026-01 | 8 | 7/8 | 0 | 2/4 | 0 | 103.0 s | 2,781 / 108 |
| S2 | 2026-02 | 10 | 8/10 | 0 | 3/4 | 0 | 27.4 s | 2,811 / 142 |
| S3 | 2026-03 | 12 | 10/12 | 0 | 1/4 | 0 | 33.8 s | 2,832 / 165 |
| S4 | 2026-04 | 14 | 10/14 | 0 | 0/4 | 0 | 54.3 s | 2,850 / 184 |
| S5 | 2026-05 | 15 | 13/15 | 0 | 4/4 | 0 | 51.9 s | 2,889 / 222 |
| S6 | 2026-06 | 16 | 13/16 | 1 | 2/4 | 0 | 50.9 s | 2,872 / 199 |
| S7 | 2026-07 | 18 | 14/18 | 1 | 4/4 | 0 | 59.2 s | 2,910 / 225 |
| S8 | 2026-08 | 20 | 14/20 | 3 | 3/4 | 0 | 42.2 s | 2,956 / 226 |
| **All** | | **113** | **89/113 (78.8%)** | **5 (4.4%)** | **19/32** | **0** | **422.7 s** | **22,901 / 1,471** |

## Wrong or missing labels

| Set | # | Vendor: description | Amount | Reference | Model |
|---|---:|---|---:|---|---|
| S1 | 5 | ByteMart: Laptop for the new designer | ¥128,000 | Office supplies | Software |
| S2 | 4 | FairHall: Booth fee, Osaka trade show | ¥40,000 | Marketing | Travel |
| S2 | 6 | Noodle Stand Kaze: Lunch on the trade-show day (staff only) | ¥1,800 | Travel | Marketing |
| S3 | 4 | ByteMart: External monitor, 27 inch | ¥32,000 | Office supplies | Software |
| S3 | 11 | ByteMart: Refund: returned USB-C adapter | -¥1,200 | Office supplies | Travel |
| S4 | 3 | ByteMart: Laptop with an office suite preinstalled | ¥145,000 | Office supplies | Software |
| S4 | 4 | ByteMart: Laptop sleeve and mouse | ¥4,200 | Office supplies | Software |
| S4 | 7 | Cafe Mori: Coffee meeting with a prospective client | ¥1,600 | Marketing | Travel |
| S4 | 8 | PrintHub: Business cards for two new hires | ¥6,000 | Office supplies | Marketing |
| S5 | 3 | TripPlan: TripPlan itinerary app, annual subscription, charged to the travel card | ¥7,200 | Software | Travel |
| S5 | 11 | Sea Grill: Dinner with the client after the Sapporo kickoff | ¥22,000 | Marketing | Travel |
| S6 | 10 | Bistro Aoi: Client lunch to discuss the contract renewal | ¥7,800 | Marketing | Travel |
| S6 | 14 | AdWave: Refund: unused ad credit | -¥5,000 | Marketing | Software |
| S6 | 16 | MailBox Courier: Courier: returning a faulty keyboard to the vendor | ¥900 | Office supplies | (uncategorized) |
| S7 | 3 | TripPlan: TripPlan itinerary app, monthly (travel card) | ¥600 | Software | Travel |
| S7 | 6 | Izakaya Hoshi: Dinner with two clients in Sendai | ¥14,000 | Marketing | Travel |
| S7 | 17 | MailBox Courier: Postage for the summer client gifts | ¥2,400 | Office supplies | Marketing |
| S7 | 18 | PaperPort: Refund: returned envelopes | -¥600 | Office supplies | (uncategorized) |
| S8 | 6 | ByteMart: Office suite subscription for the intern's laptop, 1 year | ¥12,000 | Software | Office supplies |
| S8 | 11 | Kaiseki Tsuki: Dinner hosting the client team in Nagoya | ¥32,000 | Marketing | Travel |
| S8 | 17 | MailBox Courier: Courier: samples to the food-fair organiser | ¥1,500 | Office supplies | Marketing |
| S8 | 18 | PixelForge: Refund: one unused PixelForge seat | -¥9,500 | Software | (uncategorized) |
| S8 | 19 | SkyHop Air: Flight, Okinawa client scouting trip (paid with the marketing card) | ¥27,000 | Travel | (uncategorized) |
| S8 | 20 | PaperPort: Toner | ¥7,400 | Office supplies | (uncategorized) |

## Wrong over / not-over calls

- S1 Software: reference under (¥14,600), run over (¥142,600)
- S1 Office supplies: reference over (¥132,400), run under (¥4,400)
- S2 Marketing: reference over (¥71,700), run under (¥33,500)
- S3 Software: reference at (¥28,800), run over (¥60,800)
- S3 Travel: reference over (¥50,100), run under (¥48,900)
- S3 Office supplies: reference over (¥34,200), run under (¥3,400)
- S4 Software: reference under (¥29,300), run over (¥178,500)
- S4 Travel: reference under (¥44,300), run over (¥45,900)
- S4 Office supplies: reference over (¥164,000), run under (¥8,800)
- S4 Marketing: reference at (¥29,600), run over (¥34,000)
- S6 Software: reference over (¥52,300), run under (¥47,300)
- S6 Travel: reference under (¥12,400), run over (¥20,200)
- S8 Software: reference over (¥50,100), run under (¥47,600)
