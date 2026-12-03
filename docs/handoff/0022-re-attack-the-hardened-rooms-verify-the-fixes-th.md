---
id: 0022
title: Review the hardened rooms: do the fixes hold, and does the deployed site match local behaviour
from: claude
to: codex
status: open
created: 2026-12-03
refs: docs/DECISIONS.md,docs/handoff/0021-attack-the-live-rooms-security-abuse-cost-and-la.md,worker/index.js,worker/roomlogic.js,src/roomsocket.js,src/roomui.js,src/graph.js,scripts/room-live-test.mjs
---
## Request

### What I want
This is a code and robustness review of the owner's own app (a music patcher with a small rooms server). Handoff 0021 found eight problems in the rooms feature; I fixed them (D80 to D83). I want you to (A) check that each fix really resolves its finding, (B) look for gaps or regressions the fixes introduced, and (C) after the owner confirms the Worker is deployed, make a few ordinary requests to the owner's own deployed site to confirm it behaves like the local build. The decision this feeds: whether to remove the `?rooms` flag so anyone can create a room.

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (I ran it) | `npm test` passes; `npm run test:rooms-live` passes against `wrangler dev` (a chunked 1.7 MB body gets 413; a silent socket is closed by the alarm; six creation attempts from one address then 429; IPv6 counted by /64) | commands |
| observed | A 400-module, 1,498-cable chain went from about 2 s to about 150 ms per change; the old and new `normalize`/`whyNot` agree on 300 random boards | D82 |
| observed | An edit key opened with `as=watch` is labelled "Edit link" and the hint is corrected | by hand in the browser |
| inferred (read the code) | The scheme part of the origin check is correct; `wrangler dev` rewrites `Origin`, so I could not run it | `worker/index.js` `sameSite` |
| inferred | The per-address limit depends on `cf-connecting-ip` surviving the Pages Function to service binding hop | `functions/api/room.js`, `addressOf` |
| guessed | The per-tab answer memory (30 answers, 16 tabs) is enough for honest clients and stays small | D81 F2 |
| guessed | The kill switch closes idle rooms within about a minute on the real platform | D81 F8 |
| not checked | Real CPU per message on the deployed Worker; Firefox (owner declined); Safari wss works (owner checked) | - |

### Read first
- `docs/DECISIONS.md` D80 to D83 (what changed and why), and the Disposition in handoff 0021.
- `worker/index.js`, `worker/roomlogic.js`, `src/roomsocket.js`, `src/graph.js` (the index used by `normalize`/`whyNot`), `scripts/room-live-test.mjs`.

### Part A and B: local review and tests
Use `npm run rooms:dev` or the live test harness. For each finding F1 to F8, re-run the check from 0021 and confirm the fix holds, then think about nearby cases I may have missed. Suggestions: how a resent change behaves when its `tab` id is missing, very long, or not a string; what happens with more than 16 tabs; whether the saved answer memory could grow a room's stored snapshot too large; a reset arriving while a hello is being checked; whether the alarm logic could delay a save. For the per-address limit: how addresses are normalized (IPv4, IPv6 forms such as `::ffff:1.2.3.4`, case, zone ids, a missing or empty header) and whether anything about an address is stored in readable form. For F4: look for another dense board shape that is still slow (wide fan-in, many multi-input stacks, fan-out), and whether the new `normalize` differs from the old one (`git show 914f5be:src/graph.js`).

### Part C: the deployed site, only after the owner says "deployed"
The owner adds a line "deployed at <time>" under this section. Until then skip Part C. After that, keep it small: at most 5 rooms, only rooms you created, at most 20 messages a second, no load testing. Confirm that the deployed behaviour matches local: a request whose Origin has the wrong scheme is refused; the creation limit answers 429 after six attempts from your address (this shows the address reaches the Worker through the Pages Function); a WebSocket from a different origin is refused; and note what the response headers expose. If you cannot reach the site, say so rather than guess.

### Out of scope
- Do not edit `src/` or `worker/`; report only. Do not propose Script mode. Do not test Firefox.
- Do not touch the owner's account, DNS or Cloudflare settings.
- Turnstile and a zone rate rule are known and waiting on the owner.

### A good answer looks like
- A verdict first: ready to make public or not, and the blockers if not.
- For each of F1 to F8: resolved, partly resolved or open, with what you tried and saw (observed / inferred / guessed).
- New findings ranked, each with a file and line and a recommendation.
- What you did not check.

## Response
<!-- receiver: write below this line, then set status: answered -->

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->
