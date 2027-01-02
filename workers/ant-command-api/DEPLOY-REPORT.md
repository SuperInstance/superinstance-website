# Deploy report: ant-command-api

Live since 2027-01-02 at `https://ant-api.superinstance.dev`, on the account that holds the
superinstance.dev zone. Worker version `b3431ea5-efdf-4590-8d00-e2a8daa8e9fa`. Cloudflare asked for
no paid plan and no new terms. There is no key or secret. No other Worker was touched.

## Checks

| Check | Result |
|---|---|
| `npm test` | 16 of 16 pass |
| `GET /api/health` | `"ok":true` |
| Preflight from another origin | 403 (ours: 204) |
| POST from another origin, or with none | 403 |
| "send the scouts" to `/api/command` | `{"id":"scouts"}` |
| "bring everybody back home", "hold steady", "make it rain" | `recall`, `hold`, `rain` |
| "what is the capital of France" | `{"id":null}` |
| `/api/officer`, 6 report situations, 5 times each | 30 of 30 kept, each naming the recommended order first |
| `/api/thought` | text, no new numbers |
| `/api/transcribe`, wav and webm speech sample | the right words |
| The page in Chromium with a fake microphone | hold, speak, let go: the words come back and are looked up |
| Page at 360, 375, 390, 768, 844 and 1280 px wide | every control can be reached, with the report open too |

Not tested: a real phone or tablet, Safari, or a person's live voice.

## Changed from the plan, and why

- **Text model.** Cloudflare retired `@cf/meta/llama-3.1-8b-instruct` on 2026-05-30, so the three
  text routes returned 502. It is now `@cf/meta/llama-4-scout-17b-16e-instruct`, at about the same
  price. Newer models put the answer in `choices[0].message.content`; the Worker reads both shapes.
- **A POST with no Origin is refused.** Before, any script could call the models without one. A
  script can still fake the header, within the rate limit.
- **The officer's words must match the game's advice.** The model often recommended the last order
  while the page marked the first. The prompt now states the recommendation, and words that name
  another order first are dropped, so the game's own report shows.
- **One address.** The workers.dev and preview addresses are off.
- **The page.** A note beside the talk button says what happens to the recording. On phones the
  evening report used to cover that button; it now sits above it, and the settings fold away.

## Cost

Workers AI gives 10,000 neurons a day free; past that a paid plan is billed and a free plan stops.
There is no overall spending cap. The limits are per address: 20 clips and 40 text calls a minute.
