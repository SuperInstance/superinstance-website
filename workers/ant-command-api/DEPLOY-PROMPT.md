# Deploy prompt: ant-command-api (for the Thor's Claude Code session)

Casey approved hosting Ant Command's voice on our Cloudflare (thread, 2027-01-02 01:10 UTC:
"host it on cloudflare"). This deploys one new Worker, `ant-command-api`, and touches no
other Worker. Paste everything below the line.

---

Deploy the new `ant-command-api` Worker from `workers/ant-command-api/` in the
superinstance-website repo, check it, and point the game page at it.

1. **Test.** In that folder: `npm test` (Node 20 or newer, no install). All 12 tests must pass.
   Stop on any failure.
2. **Names.** The Worker name `ant-command-api` and the rate-limit namespace ids 7411 and 7412
   must be unused in the account. If either id is taken, change it in `wrangler.toml` to any
   unused number. Don't reuse or change any existing Worker.
3. **Deploy.** `npx wrangler deploy`. Note the URL it prints.
4. **Address.** If the superinstance.dev zone is in this Cloudflare account, add a custom domain
   `ant-api.superinstance.dev` for the Worker (dashboard: Workers > ant-command-api > Settings >
   Domains & Routes, or `[[routes]]` with `custom_domain = true` in `wrangler.toml` and deploy
   again), and use that address below. Otherwise use the workers.dev URL.
5. **Check.**
   - `curl -s <URL>/api/health` returns `"ok":true`.
   - `curl -s -o /dev/null -w '%{http_code}\n' -X OPTIONS -H 'Origin: https://evil.example' <URL>/api/transcribe` prints 403.
   - `curl -s -X POST -H 'Origin: https://superinstance.dev' -H 'Content-Type: application/json' -d '{"text":"send the scouts","options":[{"id":"scouts"},{"id":"hold"}]}' <URL>/api/command` returns `{"id":"scouts"}`.
   - `curl -s -X POST -H 'Origin: https://superinstance.dev' -H 'Content-Type: application/json' -d '{"see":"The colony has settled: every ant walked the same trip, 7% longer than the shortest.","options":[{"label":"Send scouts"},{"label":"Hold steady"}]}' <URL>/api/officer` returns a `text` (or `null` if the model added a number; run it twice).
   - Record a 2-second clip saying "hold steady" (`arecord -d 2 -f cd t.wav` or any recorder) and
     `curl -s -X POST -H 'Origin: https://superinstance.dev' -H 'Content-Type: audio/wav' --data-binary @t.wav <URL>/api/transcribe` returns the words.
   If health or command fails, `npx wrangler delete ant-command-api` and report what you saw.
6. **Point the page at it.** In `ant-command/index.html`, set
   `<meta name="ant-api" content="<URL>">` (no trailing slash), commit on a branch, open a PR,
   and merge it after the site's Check passes. Then open https://superinstance.dev/ant-command/
   and confirm the "Hold to talk" button shows.
7. **Report.** Write `workers/ant-command-api/DEPLOY-REPORT.md`: the Worker version id, the URL
   used, each check's output, and anything changed from these steps and why. Commit it with the
   meta tag change.
