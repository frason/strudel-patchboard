---
id: 0021
title: Attack the live rooms: security, abuse, cost and large boards, before they go public
from: claude
to: codex
status: open
created: 2026-12-02
refs: docs/design-rooms.md,docs/DECISIONS.md,worker/index.js,worker/roomlogic.js,worker/roomauth.js,src/roomops.js,src/roomsocket.js,src/roomsync.js,src/roomui.js,functions/api/room.js,public/_headers,scripts/room-server-test.mjs,scripts/room-live-test.mjs
---
## Request

### What I want
Attack the live rooms feature as a hostile stranger would, because the owner intends to **make rooms public** (anyone on the internet can open the site and start or join a room) on the Cloudflare **free plan** with a **$0 cost cap**. Commit `8b60ae9` on `main`: the Worker (`worker/`), the Pages Function forwarding (`functions/api/`), and the client (`src/roomsocket.js`, `src/roomsync.js`, `src/roomui.js`), all behind `?rooms` today. The decision this feeds: **is it safe to remove the `?rooms` flag and tell people about it**, and if not, the ordered list of what must change first. Think like an attacker, a griefer, a curious user with devtools, and an unlucky user on a bad network. A finding that needs only a browser console and the public site is more serious than one that needs the owner's keys.

Cover at least these, and add anything I did not think of:
1. **Who can do what.** Can a watcher, a stranger, a person with an old (reset) link, or a person from another site change a board, read one, reset or delete a room, or learn a link? Link guessing, timing differences in `authorize`, role confusion (`owner` / `editor` / `viewer`, `watch` / `edit` mapping in `roomlogic.js`), `Origin` handling (`sameSite` in `worker/index.js`; a missing `Origin`), the Pages Function path versus the Worker path, cross-site WebSocket hijacking, what a room id alone reveals.
2. **Hostile input everywhere.** Names (control characters, bidi, very long, duplicates, HTML), ids, `opId`, `clientId`, presence fields (`sel`, `editing`, coordinates), `ops` (every operation kind, huge values, prototype keys, deep nesting, numbers as strings), frames just over and under 256 KB, many small frames, binary frames, frames before `hello`, a second `hello`. Stored-XSS and injection paths into other people's screens: names and `editing` in `src/roomui.js` and `src/cursors.js`, module text and labels arriving as applied ops, anything that reaches `innerHTML`, a URL, `eval`, or the Strudel code compiler/guard (`src/guard.js` is a security boundary: can a room change reach code that the guard would refuse locally?).
3. **Cost and availability on the free plan.** How one person can burn the daily allowance (100,000 requests/day; incoming WebSocket messages count 20:1; about 13,000 GB-seconds/day; SQLite writes) or fill storage: making rooms in a loop (there is no per-address limit, only the 90% budget in `createBudget`), many rooms with one socket each, sockets that never say hello, keeping rooms alive, big boards at the 1.5 MB cap saved every 5 s, presence flooding, reconnect storms from the client's own backoff (`src/roomsocket.js`). What happens to *honest* users when the allowance is hit. Is the budget accounting in `Registry` correct, race-free, and is "refuse at 90%" actually reachable? Is the kill switch (`ROOMS_ENABLED=0`) reliable, and what does it do to open rooms?
4. **Correctness under stress (the multi-module test).** Large boards: build boards of roughly 100, 380, 800 and the largest the cap allows (modules, cables, long Melody/Slice/Mixer settings), start a room from each, and measure per change on the **server** (CPU time per `ops` message through `core.receive`, `cleanGraph`, validation, serialization, the `welcome` size and the save) and on the **client** (`diffGraph` after each `store.update`, `applyOps`, `settle`, redraw). Free Workers have a small CPU limit per request/message (about 10 ms from my memory; please verify from Cloudflare's documentation and say what you could not verify). Then several people at once on a big board: six editors plus two watchers all dragging modules, adding and deleting modules and cables, undoing, with messages in flight and a client reconnecting mid-burst; every board must end identical to the server's. Include a board near the byte cap and one that grows past it through accepted changes (is the cap enforced on the result, not only on the room's first board?).
5. **Reconnect and lifecycle.** The line drops after the server applied a change but before the ack (my known gap, D79: the same `opId` is sent again on a new connection, and the server only remembers answers per connection). Can that produce a duplicate module or cable, a lost change, or a divergence? Sleep and wake, two tabs of one person, the same tab joining twice, `clientId` reuse, hibernation and wake (`serializeAttachment`), the alarm and the 24-hour delete, a reset while someone is mid-edit, the maker closing the room while others have pending changes, a full room (8) and a full editor set (6) with people leaving and joining at the edges.
6. **Privacy and leakage.** What the server stores and logs; whether a link or key can end up in a URL the server or a third party sees (the client puts the key in the `#` fragment, clears it after the choice, and keeps the maker's links in `localStorage` key `pb.room.mine`); referrers; the CSP in `public/_headers` (`connect-src 'self'`, is that enough for `wss:` in Safari and Firefox?); what a room id and a name reveal to other people; what another person's board can do to my browser when I join (my board is saved first, then replaced by theirs).
7. **The client's honesty.** Places where the screen says something untrue: "N here", "Watching", "Reconnecting/Offline", a refused change that is not rolled back, a change that looks accepted but was dropped, undo across someone else's edits, the toast texts, the Join dialog's promises (`as=` in the link is only a hint; what if it lies?).

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (I ran it) | `npm test` passes, including `npm run test:rooms` (server logic with simulated sockets, hostile frames, limits, reset, delete, kill switch, expiry, a grep test that `roomlogic.js` never mentions a token or hash) and nine "Live room" checks in `scripts/verify.mjs` that run the real client against the real `createRoom` over fake sockets. | `npm test` |
| observed (I ran it) | `npm run test:rooms-live` starts `wrangler dev` and runs 17 real-WebSocket checks (create, three people, change, watcher refused, wrong link closed, cursors, restart survival, reset, delete, kill switch). | `scripts/room-live-test.mjs` |
| observed (I ran it) | Deployed to production: a room can be created through the site (201), an unknown id is 404, a real id without a WebSocket is 426, and a browser on the live site started a room and a second tab joined it ("2 here"). | curl and the in-app browser |
| observed (I ran it) | One change on a 380-module board took a median 4.2 ms and about 7 ms worst in **Node**, not on Cloudflare. The per-message CPU limit on the free plan is unverified. | `scripts/room-server-test.mjs` (CPU timing check) |
| inferred (I read the code) | The server stores only SHA-256 hashes of the three links; `roomauth.js` is the only file that reads them; `authorize` compares all three hashes with no early exit. | `worker/roomauth.js` |
| inferred (I read the code) | Roles: maker key = owner (can reset and delete), edit link = editor, watch link = viewer. The maker key is also the credential the maker's browser reconnects with. | `worker/roomlogic.js`, `worker/roomauth.js` |
| inferred (I read the code) | Limits: 8 people, 6 editors; 30 changes a second with a burst of 60 per person; presence 10 a second; frame at most 256 KB checked before parsing; a board over `LIMITS.bytes` is refused with 413 before it is read; saves batched every 5 s; a connection with no hello is closed after 10 s (`sweep`). | `worker/roomlogic.js`, `worker/index.js` |
| inferred (I read the code) | The Worker refuses a request whose `Origin` host differs from the request host; a request with no `Origin` is allowed (scripts). The Pages Function forwards to the Worker through a service binding named `ROOMS`. | `worker/index.js`, `functions/api/room.js` |
| inferred (I read the code) | There is no per-address limit on making rooms; the only brake is `createBudget` refusing new rooms at 90% of the free allowance (counters in the `Registry` object). | `worker/roomlogic.js`, `worker/index.js` |
| inferred (I read the code) | A resent change after reconnect uses the same `opId` on a new connection; the server remembers answers per connection only. | `src/roomsocket.js`, `worker/roomlogic.js` (`answers`) |
| guessed | The `connect-src 'self'` policy allows same-host `wss:` in Safari and Firefox (it worked in a Chromium browser). | `public/_headers` |
| guessed | Hibernation, the alarm and the batched save behave in production as `wrangler dev` suggests (locally the object stays in memory). | `worker/index.js` |
| guessed | Whether the free plan's real request/CPU/storage limits match my notes in `docs/design-rooms.md` section 10 and 11. | - |

### Read first
- `docs/design-rooms.md` (sections 4, 4a, 6, 7, 10, 11, 16), `docs/DECISIONS.md` D54 to D66 and D74 to D79.
- `worker/index.js`, `worker/roomlogic.js`, `worker/roomauth.js`, `src/roomops.js` (`createRoomCore`, `checkOps`, `settle`, `createSync`, `guardedInverse`), `functions/api/room.js`, `functions/api/room/[id].js`.
- `src/roomsocket.js`, `src/roomsync.js`, `src/roomui.js`, `src/cursors.js`, `src/presence.js`, `src/validate.js` (`LIMITS`, `cleanGraph`), `src/guard.js`.
- The tests: `scripts/room-server-test.mjs`, `scripts/room-live-test.mjs`, and the "Live room" and "Room sync" blocks in `scripts/verify.mjs`.
- `public/_headers`.

### Out of scope
- **Do not run load, flood or abuse tests against the deployed site** (`strudel-patchboard.pages.dev` or the `workers.dev` Worker): they would spend the owner's free daily allowance and could lock real rooms out for the day. Everything hostile runs locally (`npm run rooms:dev`, or `npm run test:rooms-live`'s `wrangler dev`, or plain Node against `createRoom`). If you think one production check is essential (for example a single request to confirm the `Origin` rule), write it in the Response as a command for the owner to approve, and do not run it.
- Do not edit `src/` or `worker/` (a failing test or a small prototype stays on your branch and is described in the Response; new test files under `scripts/` are welcome). Do not deploy, create Cloudflare resources, or change the account.
- Do not re-open the product decisions: two links plus a maker key (D56, D64), reset closes everyone (D62), 8 people / 6 editors, 24 hours after the last person leaves, no accounts yet, Script mode declined. Do say if one of them makes a vulnerability unavoidable.
- Do not propose a CRDT or a different hosting vendor.

### A good answer looks like
- A verdict first: **safe to make public as it is / safe after the P1s are fixed / not safe**, in one or two sentences.
- Findings ranked **P1** (a stranger or watcher can change or read a board they should not, run code, take the site's allowance down for everyone, or cause lost or diverging music) to **P3**, each tagged observed / inferred / guessed, each with a file and line, the smallest message sequence or input that shows it, expected versus actual, and the smallest fix. Prefer a failing test (in a new file under `scripts/`) over a description.
- A scenarios table `scenario | result | evidence` for everything you tried, including the ones that held. At least: each role against each message type; a reset link used again; a cross-origin socket; an oversize and a just-under-size frame; a name and a module label with markup; hostile ops of each kind; the dropped-ack resend; two tabs of one person; a full room; the budget at 90% and at 100%; the kill switch on open rooms.
- **The large-board results as a table**: modules, cables, bytes, server ms per change (median, worst), welcome size, client ms per change, and any board that diverged. State plainly which numbers are from Node and which could only come from Cloudflare, and what the owner should measure on the deployed Worker (for example with `wrangler tail`) to settle the CPU limit.
- A **cost estimate** for the public case: how many room-hours and messages per day the free plan really covers under honest use, the cheapest abuse that exhausts it, and a recommended mitigation order (for example: Turnstile on room creation, a custom domain with a rate-limiting rule, lowering limits, a per-address counter in the `Registry`). Say which mitigations need money or a custom domain.
- A direct answer to: **"is a per-address rate limit on making rooms required before going public, and what is the cheapest one that works on the free plan?"**
- A list of what you did **not** check.

## Response
<!-- receiver: write below this line, then set status: answered -->

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->
