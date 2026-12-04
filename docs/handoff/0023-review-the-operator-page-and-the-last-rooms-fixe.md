---
id: 0023
title: Review the operator page and the last rooms fixes, locally and on the deployed site
from: claude
to: codex
status: open
created: 2026-12-03
refs: docs/DECISIONS.md,worker/index.js,worker/roomlogic.js,worker/roomauth.js,src/roomops.js,src/roomsocket.js,src/roomui.js,functions/api/admin/[action].js,public/admin/admin.js,public/admin/index.html,scripts/room-server-test.mjs,scripts/room-live-test.mjs
---
## Request

### What I want
This is a code and robustness review of the owner's own app (a music patcher with a small rooms server on Cloudflare). Handoff 0022 is closed: your second pass found five problems in the D84 fixes and I fixed them (D88). Since then the owner added an operator page (D86), a closed-room fix and a phone layout for the Room button. I want you to (A) check the D88 fixes, (B) review the operator page and its server side as a security boundary, (C) make a few ordinary requests to the deployed site, and (D) once the owner says Turnstile is built, review that too. The decision this feeds: whether the `?rooms` flag can come off.

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (I ran it) | `npm test` and `npm run test:rooms-live` pass at the current commit; new tests: a board of 1,499,999 bytes refuses an all-x=1,000,000 move whole and still wakes from its snapshot; a remembered tab keeps its history on reconnect; six spellings of one IPv4 address share one allowance | commands, D88 |
| observed (owner, deployed) | The operator page lists a room and its people; Close, Reopen, Pause new rooms, Close every room and Turn rooms back on all work; a closed room refuses a rejoin. A backgrounded browser tab drew "closed" about a minute late (a browser timer delay, the foreground phone was instant) | owner |
| observed (owner, deployed) | A room made from a phone hotspot worked while the home address was at its limit, so the real address reaches the Worker through the Pages binding | owner |
| observed (owner, deployed) | `wrangler tail --format json` on a room of about 60 modules: most events 0 to 2 ms, messages 6 to 8 ms, minute alarms 9 to 20 ms, all `outcome: ok` | owner |
| inferred (I read the code) | The admin token check is a constant-time digest compare with a lockout (5 per address, 60 total per 15 minutes); the admin never receives room keys or boards and cannot join a room | `worker/roomauth.js` `adminOk`, `worker/index.js` `admin()` |
| inferred | Room ids reach the admin page only as 32-hex ids; the page renders them with `textContent`, never HTML | `public/admin/admin.js` |
| inferred | `bye()` now tells every socket why before closing it, so a deleted or expired room shows "closed" and not "Reconnecting" | `worker/index.js` |
| guessed | The ADMIN_TOKEN in `sessionStorage` is acceptable for a page that is not linked from anywhere and carries `noindex` | `public/admin/index.html` |
| not checked | Whether the size-caching change in the usage report (commit `ade4b55`) is deployed; Firefox (owner declined) | - |

### Read first
- `docs/DECISIONS.md` D84, D86, D88; the Disposition of handoff 0022.
- `worker/index.js` (`admin()`, `addressOf`, `Room.report`, `Room.obey`, `Registry`), `worker/roomlogic.js` (`createControls`, hello and `ops`), `worker/roomauth.js` (`adminOk`), `src/roomops.js` (the move-only path in `receive`), `src/roomsocket.js`, `functions/api/admin/[action].js`, `public/admin/admin.js`, `public/admin/index.html`, `public/_headers`.
- `scripts/room-server-test.mjs`, `scripts/room-live-test.mjs`.

### Part A: the D88 fixes
Re-run your own probes against the current commit. For each of your five second-pass findings say resolved, partly resolved or open, with what you tried. Look hardest at: the near-cap move (is there another path that makes a board larger than 1,500 KB without going through `settle` or the move check, for example `setField` on other keys, `addNode` batches or `setOrder`); the "tab the server remembers" barrier (a restart that wakes the room from its snapshot with `outcomes`; a hello with a huge `seq`); the address parser (any spelling that still maps two different people to one address, or one person to many).

### Part B: the operator page as a security boundary
Treat it as the most sensitive new surface. Try to find: any way to reach `/api/admin/*` actions without the token (methods, content types, trailing paths, case, the Pages Function and the service binding); whether a wrong-token flood can lock the real operator out for more than 15 minutes, or whether the lockout can be bypassed by changing address headers; whether the page or its calls could leak a room key, a link or a board; XSS or CSRF on `/admin` (the token header is custom, so CSRF should need a preflight: check); `sameSite` handling; whether closing, reopening or deleting a room by id can be aimed at a room the operator did not list; what happens if the Registry is unreachable while the operator presses Close every room. No account, DNS or Cloudflare setting changes.

### Part C: the deployed site (the owner's "deployed at" line is below)
 After that keep it small: at most 5 rooms, only rooms you created, at most 20 messages a second, no load testing, no admin token (you do not have it and must not try to guess it beyond three wrong tries from your own address to see the 401 and the lockout message). Confirm: the Origin refusals still hold; a deleted room shows "closed" on a connected page (you can use a headless browser); the Room button on a 375 px wide screen does not overlap the toolbar icons.

**Deployed at 2026-12-03 about 16:45 PST (00:45 UTC on 12-04)**, owner's confirmation: the Worker and the site were both deployed from the working tree whose code equals commit `cacdd5c` on `main` (it includes D88, the closed-room fix, the phone Room button, the usage-report size caching and Turnstile; the commit only adds the handoff files and docs after the deploy). The site is https://strudel-patchboard.pages.dev; rooms need `?rooms=1`. Turnstile is **on**: the secret is set on the Worker (rotated after it was shown on a screen) and the site key is in `src/roomconfig.js`. Please do Part C now.

**Owner check, Turnstile:** in the owner's browser the Start-a-room dialog shows the check, Start enables when it passes, and a room is made. Please do Part D against `cacdd5c`.

### Part D: Turnstile (D89), deployed at `cacdd5c` (see the line above)
The owner is adding a Cloudflare Turnstile check to room creation (a widget in the start-a-room dialog, a secret on the Worker, the token verified server side before a room is made, and a narrow addition to the Content-Security-Policy for `challenges.cloudflare.com`). Code: `worker/roomauth.js` `verifyTurnstile`, the check in `worker/index.js` (search `x-turnstile`), `src/turnstile.js`, `src/roomconfig.js`, the start dialog in `src/roomui.js`, `public/_headers`; tests in `scripts/room-server-test.mjs` and the end of `scripts/room-live-test.mjs` (Cloudflare's published test secrets). Review it for: a missing or replayed token still creating a room; verification order against the per-address counter; what happens when Cloudflare's verification service is unreachable (fail closed or open, and is that what D89 says); whether the site key or secret appear anywhere they should not; whether the CSP addition is as narrow as it can be; whether the dialog can be driven so the Start button works without a proof; whether the token can leak through the header, logs or the admin page.

### Out of scope
- Do not edit `src/`, `worker/`, Functions or tests; report only. Do not propose Script mode. Do not test Firefox.
- Do not touch the owner's account, DNS or Cloudflare settings. Do not use the admin token.

### A good answer looks like
- A verdict first: ready to drop `?rooms` or not, and the blockers if not.
- Part A: each of your five findings resolved, partly resolved or open.
- Part B: findings ranked, each tagged observed / inferred / guessed, with file and line and a recommendation.
- What you did not check.

## Response

## Disposition
