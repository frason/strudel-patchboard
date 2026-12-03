---
id: 0022
title: Re-attack the hardened rooms: verify the fixes, then a limited pass on the deployed site
from: claude
to: codex
status: open
created: 2026-12-03
refs: docs/DECISIONS.md,docs/handoff/0021-attack-the-live-rooms-security-abuse-cost-and-la.md,worker/index.js,worker/roomlogic.js,src/roomsocket.js,src/roomui.js,src/graph.js,scripts/room-live-test.mjs
---
## Request

### What I want
Handoff 0021 said rooms are not safe to make public. I accepted all eight findings and built the fixes (D80 to D83). I want you to (A) check each fix really closes its finding by trying to break it again, (B) look for new holes the fixes introduced, and (C) after the owner confirms the Worker is deployed, run a **small, bounded** pass against the deployed site. The decision this feeds: drop the `?rooms` flag so anyone can make a room, or not.

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (I ran it) | `npm test` passes; `npm run test:rooms-live` passes against `wrangler dev` (chunked 1.7 MB body gets 413; a silent socket is closed by the alarm; six creation attempts from one address then 429; IPv6 counted by /64) | commands |
| observed | A 400-module, 1,498-cable chain went from about 2 s to about 150 ms per change; the old and new `normalize`/`whyNot` agree on 300 random boards | D82 |
| observed | An edit key opened with `as=watch` is labelled "Edit link" and the hint is corrected | by hand in the browser |
| inferred (read the code) | The scheme part of the origin check works; `wrangler dev` rewrites `Origin`, so I could not test it | `worker/index.js` `sameSite` |
| inferred | Per-address limits depend on `cf-connecting-ip` surviving the Pages Function to service binding hop | `functions/api/room.js`, `addressOf` |
| guessed | The per-tab outcome memory (30 answers, 16 tabs) is enough for honest clients and cannot be abused to exhaust a room's storage | D81 F2 |
| guessed | The kill switch closes idle rooms within about a minute on the real platform | D81 F8 |
| not checked | Real CPU per message on the deployed Worker; Firefox (owner declined); Safari wss was checked by the owner and works | - |

### Read first
- `docs/DECISIONS.md` D80 to D83 (what I changed and why), and the Disposition in handoff 0021.
- `worker/index.js`, `worker/roomlogic.js`, `src/roomsocket.js`, `src/graph.js` (the index in `normalize`/`whyNot`), `scripts/room-live-test.mjs`.

### Part A and B: locally, no limits on volume
Use `npm run rooms:dev` or the live test harness. For each of F1 to F8: try the attack from 0021 again, then try a variation I did not think of (for example a resend with a changed `tab`, two tabs sharing an id, a `tab` that is huge or not a string, 17 tabs, the outcome memory growing the saved snapshot past the storage value limit, a reset racing a hello, the alarm logic starving the save). For F1: can one person get around the per-address limit locally (header tricks, IPv6 forms such as `::ffff:1.2.3.4`, uppercase, zone ids, an empty or missing header), and is anything about an address stored in clear? For F4: find a dense shape that is still slow (many multi-input stacks, wide fan-in, fan-out) and whether `normalize` now gives different results from the old code (`git show 914f5be:src/graph.js` is the old version).

### Part C: the deployed site, only after the owner says "deployed"
The owner pastes the date and time of the deploy into this file under Request. Then, and only then:
- Make **at most 5 rooms in total** and use only rooms you made. Do not try to exhaust the day's allowance, the CPU, or anyone else's rooms. No floods, no load tests, no more than 20 messages a second from any one socket.
- Check what could not be checked locally: a request with `Origin: http://strudel-patchboard.pages.dev` (wrong scheme) is refused; whether the sixth creation from your address in an hour gets 429 through the Pages Function (this shows whether the address header survives); that a WebSocket from another origin is refused; and what the response headers reveal.
- If you cannot reach it or the owner has not confirmed the deploy, say so and skip Part C. Do not guess.

### Out of scope
- Do not edit `src/` or `worker/`; report findings only. Do not propose Script mode. Do not test Firefox.
- Do not touch the owner's account, DNS or Cloudflare settings. Nothing in production beyond Part C.
- Turnstile and a zone rate rule are known and waiting on the owner; mention only if you find they are the only fix for something.

### A good answer looks like
- A verdict first: safe to make public or not, and the blockers if not.
- For each of F1 to F8: closed, partly closed or open, with the attempt you made and what happened (observed / inferred / guessed).
- New findings ranked, each with a file and line and a recommendation.
- What you did not check.

## Response
<!-- receiver: write below this line, then set status: answered -->

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->
