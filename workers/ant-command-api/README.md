# ant-command-api

The Cloudflare Worker behind [Ant Command](../../ant-command/): push-to-talk and the field
officer's words. The game runs without it (taps and typed orders, written reports); with it,
the commander can hold a button and speak, the officer's report reads and sounds like a person,
and ants can think aloud.

| Route | In | Out | Model |
|---|---|---|---|
| `GET /api/health` | | `{ ok, service, stt, text }` | |
| `POST /api/transcribe` | audio (webm, ogg, mp4, mpeg, wav), at most 1 MB | `{ text }` | `@cf/openai/whisper-large-v3-turbo` |
| `POST /api/command` | `{ text, options: [{ id }] }` | `{ id }`, one of the nine order ids, or `null` | `TEXT_MODEL` |
| `POST /api/officer` | `{ see, options: [{ label }] }` | `{ text }` or `{ text: null }` | `TEXT_MODEL` |
| `POST /api/thought` | `{ line, scout }` | `{ text }` or `{ text: null }` | `TEXT_MODEL` |

## What keeps it safe to leave open

The page is public and needs no account, so there is no key to hide in it. Instead:

- CORS answers only the origins in `ALLOWED_ORIGINS` (superinstance.dev, with and without
  www). A POST from any other origin, or with no Origin header, gets 403 before a model runs.
- Every route is rate limited per client address: 20 clips and 40 text calls a minute, through
  the Workers Rate Limiting binding (an in-memory limiter stands in when the binding is missing).
- Bodies are capped (audio 1 MB, JSON 4 KB) while streaming; text fields are cut short.
- A model's words are returned only if every number in them was in what the game sent, and an
  order only if it is one of the nine. The officer's words must also name the recommended order
  first. The game checks again and falls back to its own words.
- Nothing is stored or logged except error messages without the input.

A script that fakes the Origin header can still send requests within the rate limit. For a hard ceiling on
spend, put the AI binding behind AI Gateway with a spending limit (not done here).

`TEXT_MODEL` is set in `wrangler.toml` (now `@cf/meta/llama-4-scout-17b-16e-instruct`). Cloudflare
retires models: if the text routes start returning 502, run `wrangler ai models` and pick a listed one.

## Test

```sh
npm test    # node --test, 16 tests, no install: the AI binding and limiter are faked
```

## Deploy

See `DEPLOY-PROMPT.md`. After it is live, put its URL in the `ant-api` meta tag of
`ant-command/index.html`; the talk button and the AI options appear only when that tag is set.
