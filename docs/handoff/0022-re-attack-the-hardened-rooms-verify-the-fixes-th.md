---
id: 0022
title: Review the hardened rooms: do the fixes hold, and does the deployed site match local behaviour
from: claude
to: codex
status: closed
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

**Deployed at 2026-12-03 09:09 PST (17:09 UTC)**, owner's confirmation: the Worker and the site were both deployed from `main` at commit `075f362` (it includes the D84 fixes for your first answer). The site is https://strudel-patchboard.pages.dev. Please do Part C now, and also re-check findings 1 to 6 of your first Response against this commit; add your results as a new section `## Response, second pass` after the first Response.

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
Verdict: **not ready to make public; keep `?rooms`.** The original happy-path regressions pass, but F2 still loses newer music after tab-history eviction, and F1 remains incomplete: the body is read before admission and several costly paths are outside accounting. F4 is substantially faster but still expensive on accepted dense boards. Parts A and B were reviewed at `3e4fd2b`; Part C was skipped because there is no owner-added deployment confirmation.

### Findings

1. **P1 — Evicting a disconnected tab forgets the replay barrier and restores the lost-edit bug. [observed]** — `worker/roomlogic.js:53–58,105–109`.
   - Reproduction in the real pure room core: tab `old` sends `old:1` setting x=11, disconnects, then 16 distinct tabs each join, edit and leave (x ends at 35). Reconnect `old` and resend `old:1`: x becomes **11, revision 18**, instead of staying 35. Snapshot still contains only 16 tabs: bounded memory holds, correctness does not. Eight simultaneous people is not a bound on the number of tabs over a room's lifetime.
   - The retained-tab control works: after x=11 then another tab's x=20, reconnecting with the same retained tab acknowledges revision 1 with `again:true`, leaving x=20. The existing end-to-end 777/888 test and persisted-snapshot test also pass.
   - Recommendation: distinguish a newly admitted session from a forgotten resume session. A missing/expired server-recognized resume epoch must reject pending old work with resync, never treat it as a new tab's first edit. Preserve that distinction across storage/restart; simply increasing 16 postpones the bug. Add the exact 17-tab sequential regression.

2. **P1 — Creation admission is still after body reading; F1's allowance protection is partial. [observed local wrapper; service-wide exhaustion inferred]** — `worker/index.js:46–54,63–65,126–129`, `worker/roomlogic.js:203–215`, `docs/DECISIONS.md` D83.
   - The actual wrapper returned **413 with zero Registry reservations** for a 1,504,097-byte body without Content-Length. `readBounded` runs before `/reserve`, contrary to D83's “before it reads the body” and “every attempt counts.” A throttled caller can still make the Worker consume its bounded body; oversize requests never count at all. No flood was performed.
   - The real local harness confirms six attempts (including invalid boards) then 429, another IPv4 unaffected, and IPv6 /64 pooling. Eight concurrent wrapper Registry reservations starting at 89,990 accounted requests admitted only three; the old independent `can`/`made` admission race is gone. Final 90,004 includes refused attempts; this is an estimate, not a hard ceiling on work.
   - Unknown-room upgrades still allocate/routinely invoke Room stubs outside this gate. Registry report calls, refused paths and storage are not comprehensively budgeted. `report()` still estimates occupied wall time, rather than measuring billable active time, and clears pending counts before a possibly failed report. These are remaining limitations of 0021 F1, not a new claim that billing was measured.
   - Recommendation: reserve before consuming creation bodies and explicitly account for early refusals; keep the bounded reader. Complete the previously requested early admission/abuse and aggregate storage controls. Keep Turnstile/zone-rule account work with the owner as requested. Do not describe the application counter as protection against all free-allowance exhaustion.

3. **P2 — A viewer can poison an editor's replay state if it knows or chooses the same tab id. [observed conditional reproduction]** — `worker/roomlogic.js:87,93–94,105–110`.
   - Two connections with different clientIds and the same `tab='victim'` are accepted. The viewer sends `poison:9007199254740991`; its edit is refused, but `mem.max` has already advanced. The editor's `honest:1` is then rejected with resync and x remains 0. A role refusal also occupies the shared answer cache.
   - This does **not** demonstrate discovering a normal client's random tab id: it is not in the reviewed people/broadcast payloads. The finding is an isolation failure with a known/chosen collision, not a generic watcher edit bypass.
   - Recommendation: reject watch-only ops before touching edit replay state; bind resume state to a server-validated session/authority context and prevent simultaneous ownership of the same edit identity. Test that denied frames cannot alter another connection's high-water mark or cache.

4. **P2 — Malformed identity/sequence inputs silently disable the new replay guarantee. [observed]** — `worker/roomlogic.js:93,103–109`, `src/roomsocket.js:76`.
   - Missing `tab`, a 65-character tab, and numeric tab 42 all fall back to the newly generated clientId. In each probe: x=11, disconnect, another editor sets 20, reconnect with a new clientId and repeat `a:1`; **x returns to 11, rev3**. A valid retained tab leaves x=20. The shipped client sends a stable valid tab, so these malformed cases are protocol-hardening gaps rather than its ordinary reconnect path.
   - A nonnumeric opId is accepted but has no high-water protection: send `nonnumeric`, send 31 later numbered changes to evict its cached answer, then repeat it; x returns to 11 at rev33. `Number(...)` also accepts noncanonical numeric spellings and does not require a positive safe integer. Long ids are truncated rather than rejected, introducing collisions.
   - Recommendation: require a bounded valid resume identity and canonical positive safe-integer sequence, reject malformed/oversized ids, and validate their association. If old clients must be supported, explicitly refuse unsafe retries rather than silently promising replay safety.

5. **P2 — F4 improves markedly but still processes the entire dense graph per one-field edit. [observed Node; deployed impact unverified]** — `src/graph.js:45–56,132–170`, `src/roomops.js:323–338`.
   - Compared current `normalize` with `git show 914f5be:src/graph.js`: **1,000 seeded random boards, 10,000 `whyNot` questions including ignored wires, zero differences** in normalized graphs, ordered removal reasons or answers. This supports compatibility for the tested corpus, not equivalence on every possible graph.
   - Eight successful x-only `createRoomCore.receive` calls per accepted shape, 400 nodes each; local Node wall-clock milliseconds, not Worker CPU, browser rendering or audio:

     | Shape | Accepted cables | Median ms | Worst ms |
     |---|---:|---:|---:|
     | Wide fan-in to Fast | 399 | 3.68 | 5.33 |
     | Fan-out from source | 399 | 3.02 | 3.42 |
     | Dense Fast DAG/chain | 1,498 | 155.53 | 158.52 |
     | Dense four-input Stack DAG/chain | 1,498 | 193.89 | 198.85 |

   - The two-second regression is fixed, but dense Stack is still roughly 194 ms for a position edit; D82 did not implement the earlier proposal to make work follow what changed. These are validation stress boards, not claims about playable audible arrangements. The first exploratory two-input Stack run retained only 750 cables; the table uses four inputs and verifies all 1,498 survived.
   - Recommendation: retain the index and add meaningful dense Stack coverage. Avoid full topology revalidation for edits that cannot change topology/types, or otherwise bound expensive work with owner approval for any new board limit. Measure actual deployed CPU and client responsiveness before calling F4 fully resolved; do not infer a platform timeout from Node timings.

6. **P3 — Address normalization pools IPv4-mapped IPv6 users into one bucket. [observed helper; production reachability unverified]** — `worker/index.js:29–34,145–152`.
   - `1.2.3.4` stays distinct, but both `::ffff:1.2.3.4` and `::ffff:5.6.7.8` become `0000:0000:0000:0000`. Standard expanded/compressed IPv6 and case variants agree by /64. Missing/empty headers use `unknown`; a tested `fe80::1%en0` becomes `fe80:0000:0000:0000` without explicit zone validation.
   - Observed mocked Registry storage contains salt plus 16-hex-character digest keys and counters, not readable addresses. Raw normalized addresses do travel in the internal reserve request; “never stored” is accurate for the reviewed application storage, not a statement about platform logs. The persistent salt allows testing candidate addresses if storage itself is compromised; hashing is pseudonymization.
   - Recommendation: canonicalize mapped addresses to IPv4, validate IP syntax/zone handling explicitly, and retain tests for equivalent forms and absent headers. Verify the trusted header through the deployed Pages binding later. No claim that a remote client can spoof Cloudflare's header was tested or established.

### Answers to Parts A and B: each original finding

| 0021 finding | Status | Evidence and recommendation |
|---|---|---|
| F1 — allowance/admission | **Partly resolved** | [observed/inferred] Six-attempt throttle, /64 pooling, bounded table tests and atomic reserve pass; minute reporting exists. Finding 2 above and unverified Pages header propagation prevent closure. |
| F2 — lost-ack retry | **Partly resolved** | [observed] Retained tab, old numbered id beyond 30 answers, saved outcome restore, and real client 777/888 baseline pass. Findings 1, 3 and 4 cover surviving holes. |
| F3 — mislabeled edit link | **Resolved for the original case** | [observed] Actual local headless Chromium `createRoomUI` with simulated authoritative edit welcome, URL `as=watch`: only **Edit link**, `watching=false`, self-row **editing**, notice “This link lets you edit the board.” No Watch link containing the edit key. `src/roomui.js:60,125–134`. Keep the role-based classification. |
| F4 — dense graphs | **Partly resolved** | [observed] Original seconds-long case is now about 156 ms; no differential mismatch found, but dense Stack remains about 194 ms. Finding 5. |
| F5 — unbounded body | **Resolved for byte bound** | [observed] Real local workerd rejects the harness's chunked 1.7 MB body with 413. Wrapper boundary: 1,504,096 bytes reach JSON validation (400 for deliberately invalid JSON), 1,504,097 return 413. `worker/index.js:16–25,46–49`. Admission order is separately F1; keep the stream bound. |
| F6 — handshake/expiry scheduling | **Resolved locally for original cases** | [observed] Real silent WebSocket closed within the harness's 30-second bound; 16-unjoined cap/deadline tests pass. Actual `/init` in the wrapper schedules `alarmAt()` and stores snapshot. A pending save advances an existing later expiry alarm to `saveAt()`. `worker/index.js:93,100,131–139`; keep earliest-deadline scheduling. |
| F7 — removed connection authority | **Resolved in tested orderings** | [observed] Suite's reset-then-queued ops/presence does nothing; delayed authorize completing after reset yields no welcome. Old link refused/new link accepted in real local sockets. `worker/roomlogic.js:63–67,83–84,130–133,147–150`; retain membership and generation checks. |
| F8 — idle kill switch | **Resolved locally; deployment pending** | [observed/inferred] Wrapper alarm with environment switched off closes all joined connections, starts expiry and saves; suite's clock case passes. Boot/message/alarm read the switch and occupied rooms schedule minute checks (`worker/index.js:79,107,119,136`). Real harness verifies creation returns 503 when disabled; it does not establish how an existing deployed object sees changed environment. Keep the owner's deployment verification outstanding. |

Additional requested checks:

- **Answer memory [observed/inferred]:** 16 tabs × 30 successful answers with long ids produced 480 outcomes totaling **43,851 serialized bytes** (44,002-byte snapshot with tiny graph). Old tabs were evicted and connected tabs retained by the reviewed policy. Outcome entries contain revision/refusal, not applied operations or graphs (`worker/roomlogic.js:106,173`). The tested case did not grow unbounded; it is not an exhaustive worst-case encoded-string or platform storage-limit test. The main demonstrated consequence of the bound is lost replay protection, Finding 1.
- **Alarms and saves [observed/inferred]:** existing later alarms are shortened to the save deadline; earlier alarms are retained, so repeated messages do not slide the intended save time later. An alarm handler awaits Registry reporting before `after()` (`worker/index.js:120–122`), so slow reporting could delay a due save; no artificial slow-binding or concurrent-storage-write experiment was run. Unjoined deadline is strictly `>` in sweep, so an alarm exactly at the deadline needs another scheduled tick. The local silent-socket test passed.
- **Origin [observed wrapper]:** same host HTTPS accepted, HTTP-to-HTTPS and wrong port rejected, `Origin: null` rejected. This executes the current helper without Wrangler's Origin rewriting. The real harness checks a different host. No deployed origin request was made.

### Risks I see

- Replay correctness must survive normal tab churn throughout the room lifetime, not only within the last 16 active histories. A passing convergence check can still conceal everyone converging to stale music.
- Per-address throttling is useful but neither application counters nor dropped frames guarantee shared allowance availability. NATs and absent headers pool honest users. No production quota or cost claim was measured here.
- Passing local workerd restart tests does not establish active-socket hibernation, crash safety within the five-second save window, or environment propagation after deployment.

### What I did not check

- **Part C entirely skipped.** The Request's example “deployed at <time>” is an instruction, not an owner-added deployment record. No production HTTP/WebSocket requests, Cloudflare account changes, deployments, DNS changes, pushes or merges.
- No Firefox, Safari, audio playback/underrun test, deployed billed CPU/storage/headers, trusted-IP forwarding through Pages, or real 24-hour expiry wait. Chromium used a fake welcome for F3, not a deployed room.
- No exhaustive interleaving of concurrent hello/reset/delete/save/hibernation, full 0021 eight-browser stress repeat, worst-case stored outcome size, or formal proof of graph equivalence. Existing regression suites cover their own scenarios only.

### Commands and evidence

- `npm test` **exit 0**, including real-song replay, reconcile, guard, room logic, plan and handoff validation; `/tmp/0022-npm-test.log`.
- `npm run test:rooms-live` **exit 0**, local Wrangler/workerd only; `/tmp/0022-live.log`. Initial sandbox run could not bind localhost; rerun with approved local execution succeeded.
- After setting `status: answered`, `npm run handoff:check` validates this handoff but exits 1 solely because generated `INDEX.md` still says open. I left INDEX unchanged to keep the requested handoff-only change; regenerate it when ingesting the response. Log: `/tmp/0022-handoff-check.log`.
- Scratch scripts (not committed): `/tmp/0022-probe.mjs`, `/tmp/0022-graphs.mjs`, `/tmp/0022-browser.mjs`; corresponding `.log` files. Run the first two with `node --import ./scripts/stub-loader.mjs /tmp/0022-<name>.mjs`; browser with `node /tmp/0022-browser.mjs`. Graph comparison reads `/tmp/0022-oldgraph.txt`, generated by `git show 914f5be:src/graph.js`. Paths are local evidence, not portable checked-in tests.
- Wrapper probes execute current `worker/index.js` with only the Cloudflare base class replaced and storage/bindings simulated; those observations are explicitly distinct from workerd and deployed-platform behavior. Pure probes use the actual room core with a role-returning test authorizer.
- No `src/`, `worker/`, Functions or test-source files edited. Only this handoff response/status is committed on `codex/review-0022-hardening`.

Source: written by Codex on 2026-12-03

## Response, second pass

Verdict: **keep `?rooms`; do not close this handoff yet.** Part C's requested production checks passed, and D84 fixes the original forgotten-tab overwrite, watcher poisoning, malformed ids and body-before-admission cases. However, the move optimization introduces an observed **P1: an accepted move can exceed the board byte cap and produce a snapshot that the room cannot restore**. There is also avoidable edit loss on ordinary reconnect, plus incomplete alarm/report and address handling.

Reviewed **exact commit `075f362`** in `/tmp/patchboard-review-0022-second`, branch `codex/review-0022-second`. The later deployment confirmation was carried forward from the current handoff without changing its text. Later D85–D87 changes on main, particularly the new operator interface, are outside this pass. Production responses establish behavior at test time, not the deployed source hash.

### Second-pass findings

1. **P1 — Move-only fast path bypasses the board byte cap and can make a room unrestorable. [observed]** — `src/roomops.js:334–339`, `src/roomops.js:173`, `worker/roomlogic.js:44–45,61`.
   - Construct a valid 380-Code-module graph whose measured `{nodes,wires,groups}` payload is **1,499,999 bytes**, with x=0. Submit one permitted 380-operation batch setting x=1,000,000. The room **accepts revision 1**, and the graph becomes **1,502,279 bytes**. Coordinates are within the permitted range; the larger decimal representations alone cross the limit.
   - Calling `createRoom({snapshot: room.snapshot(), auth})` then throws **“the board would be larger than a board may be (1500 KB)”**. This is an actual failed restore of the accepted snapshot in the pure room implementation, not a production crash experiment. The wrapper uses this constructor when waking a saved room; an inaccessible room after wake is the inferred consequence.
   - Recommendation: preserve the fast topology path but enforce the final graph byte invariant before committing any move. Add a near-cap move/restore regression, including an all-or-nothing rejection check. No new board limit is needed; enforce the existing one.

2. **P2 — The hello barrier discards undelivered edits even when the server still remembers the tab. [observed with the actual client transport]** — `worker/roomlogic.js:97,114`, `src/roomsocket.js:80,105`.
   - Real `createRoomSocket` plus real room core, fake network: change 1 sets x=11 and is acknowledged; the socket's send for change 2 (x=22) throws before reaching the server. Reconnect without any other tabs or eviction. The client says `seq:2`; hello raises the existing server barrier from 1 to 2. Retrying change 2 returns `resync:true`, “arrived too late,” and x stays **11**.
   - D84 describes conservative loss for a **forgotten** session. The implementation applies that policy to **all** sessions, including one where server history still establishes which changes ran. It also raises `sentSeq` before `send` succeeds. No newer edit existed in this reproduction.
   - Recommendation: distinguish known history from unknown/evicted history and use the conservative barrier only when outcome history is genuinely unavailable. Preserve the server's high-water protection for remembered history. Add the actual-client send-failure/reconnect regression, alongside the already-passing lost-ack test; document any broader intentional loss policy explicitly.

3. **P2 — A slow usage report still blocks scheduling the next lifecycle alarm after a save. [observed mocked wrapper]** — `worker/index.js:121–142`.
   - The outer alarm order changed to `after(); report()`, but `after()` calls `save()`, and `save()` still awaits `report()` before `after()` can set its next alarm.
   - With a due dirty graph, active connection, consumed alarm and deferred Registry fetch, the probe observes **snapshot stored, nextAlarm=null** while the report is pending. The alarm appears only after releasing that fetch. Thus the current save is protected, but D84's claim that the next alarm is set before reporting is not true.
   - Recommendation: separate snapshot persistence from reporting, schedule the next alarm, then report once. Add a deferred-Registry test asserting both saved snapshot and next deadline exist before reporting completes. This is not a claim that a real Cloudflare fetch hangs forever.

4. **P3 — Usage retry restores thrown-request message counts only, not failed-response counts or elapsed seconds. [observed/inferred]** — `worker/index.js:130–133`.
   - Mock Registry returning HTTP **503**: start with 12 messages, call `report()`, and `msgs` becomes **0**. No status check triggers the catch. The catch only adds back messages; `reported` has already advanced, so elapsed seconds are not restored on thrown failures either (inferred from the code).
   - Recommendation: check `response.ok`, retain failed intervals as well as messages if they remain part of the estimate, and document possible duplicate accounting when a response is lost after the Registry applied it. This remains an approximate counter, as accepted in the Disposition; I am not reopening a promise to prevent every platform-level exhaustion path.

5. **P3 — Mapped-address fix covers dotted notation but not equivalent hexadecimal IPv6 forms. [observed helper; deployment relevance unverified]** — `worker/index.js:29–38`.
   - `1.2.3.4` and `::ffff:1.2.3.4` now correctly share `1.2.3.4`. But equivalent `::ffff:0102:0304` and `0:0:0:0:0:ffff:102:304` still become `0000:0000:0000:0000`. Different hexadecimal mapped IPv4 addresses therefore remain pooled.
   - Standard IPv6 compressed/expanded and case variants agree; zone suffix removal works in the tested case; invalid IPv4 and empty headers use `unknown`. The malformed `1:2:3:4:5:6:7:8::` is nevertheless accepted although `::` cannot compress zero groups; leading-zero IPv4 text is preserved instead of canonicalized.
   - Recommendation: parse into validated address bytes, recognize the mapped prefix regardless of spelling, and format canonically. Keep this low priority unless Cloudflare can provide affected forms: I did not demonstrate remote header spoofing or production mapped-address pooling.

### Re-check of the first Response's findings 1–6

| First-pass finding | Second-pass result | Evidence |
|---|---|---|
| 1 — eviction overwrites newer music | **Original case resolved; new reconnect loss in second-pass finding 2** | [observed] After 17 intervening tabs, reconnect with seq=1 leaves x=36, refuses old:1 with resync; old:2 applies x=50. Pure probe and repository regression pass. The actual-client suite checks hello seq and the retained lost-ack case. |
| 2 — admission after body/accounting | **Admission resolved; reporting partial** | [observed] Denied wrapper request returns 429 with **zero body accesses, one reservation**. Real local harness: six oversize requests get 413, seventh 429. Production limit also passes. Findings 3–4 above qualify report/scheduling claims; aggregate platform limits remain explicitly outside the counter's guarantee. |
| 3 — watcher poisons replay state | **Resolved for the reported case** | [observed] Viewer op leaves **zero** outcome entries; after it leaves, editor using that tab applies sequence 1 to x=11. Existing twin-role and takeover tests pass. Code refuses viewers before replay-state mutation. |
| 4 — malformed ids | **Resolved for reported cases** | [observed] Missing, numeric and 65-character tab rejected with reload reason; suite rejects all **11/11** malformed/noncanonical/mismatched opIds. They are not applied or truncated into an accepted operation. |
| 5 — dense moves | **Speed improved; not resolved safely** | [observed] 400-node/1,498-wire Fast and four-input Stack move medians **4.80/4.83 ms**, worst **5.20/5.36 ms**, eight changes each, all cables retained. Wide fan-in/out medians **2.48/2.23 ms**. These are local Node wall times, not deployed CPU. New P1 in second-pass finding 1 must be fixed. Full-validation operations still use the expensive path. |
| 6 — address canonicalization | **Partly resolved** | [observed] Dotted mapped IPv4 shares the native allowance in real local workerd; standard /64 cases pass. Hexadecimal mapped forms remain incorrect as above. |

The graph differential probe again found **zero differences across 1,000 seeded boards and 10,000 connection questions** against `914f5be` (normalization/whyNot). That does not cover the new room-core move bypass; its byte-cap regression is precisely outside that graph comparison. Original 0021 F3/F5/F6/F7/F8 local regressions continued to pass in the suites. Deployed global kill-switch timing and actual billed CPU remain unchecked.

### Part C: deployed checks

**Observed 2026-12-03 at approximately 13:36 PST (21:36 UTC)** through `https://strudel-patchboard.pages.dev`, using one created room only. Requests were spaced at least one second apart; two WebSocket application messages (hello, then delete) were also spaced a second apart. No large-body, replay, stress, quota-exhaustion or admin test was sent to production.

| Check | Observed result |
|---|---|
| POST with `Origin: http://strudel-patchboard.pages.dev` against HTTPS | **403**, “not allowed from that page.” |
| Ordinary creation with correct HTTPS Origin | **201**, one empty room created. |
| WebSocket upgrade to that own room with `Origin: https://example.invalid` | **403**, no upgrade, same refusal message. |
| Per-address creation attempts through Pages | Attempts **1–6: 201,400,400,400,400,400**; attempt **7:429**, “you have made several rooms in the last hour: try again a little later.” Attempts 2–7 used tiny `{}` bodies to respect the five-room maximum; failures count without creating rooms. |
| Own-room credential and cleanup | Maker hello welcomed (`role:edit`, `maker:true`, rev0); delete returned **“the room was deleted.”** |

The threshold demonstrates the limiter works through the Pages route from this connection. It does **not alone prove** the exact `cf-connecting-ip` value survives the binding: a shared `unknown` bucket could also produce six-then-429. I did not inspect internal production metadata, use a second egress address, or spoof a header to manufacture stronger evidence.

Observed API response headers: JSON UTF-8, `cache-control: no-store`, `server: cloudflare`; cross-origin rejection additionally exposed normal Cloudflare `cf-ray`/colo, Date, NEL/reporting and HTTP/3 advertisement headers. No Set-Cookie, Access-Control-Allow-Origin, X-Powered-By, room credential or board data appeared in the inspected refusal headers. The inspected API responses did not include CSP/referrer-policy/nosniff headers; this is not a finding that the site's HTML lacks its own policy. Successful creation intentionally returns its three credentials in JSON; none were included in this report or probe log.

### Risks and what I did not check

- **Release blocker:** an accepted graph must remain reloadable. The P1 byte-cap bypass was exercised locally only; no production room was damaged to demonstrate it.
- No deployed source-version attestation, billed CPU, account limits/logs, actual address metadata, global kill switch, Safari/Firefox, audio, long-lived hibernation or 24-hour expiry test. No account/DNS/settings changes, deployment, push or merge. Later operator/admin functionality is not certified by this pass.
- Wrapper tests substitute only the Cloudflare base class and use simulated storage/bindings; slow reporting and HTTP 503 observations are separate from real local workerd results. Production observations are limited to the table above.

### Validation and artifacts

- Fresh exact-commit worktree: `npm ci --ignore-scripts` passed; **`npm test` exit 0**, **`npm run test:rooms-live` exit 0**. Logs `/tmp/0022-second-install.log`, `/tmp/0022-second-test.log`, `/tmp/0022-second-live.log`.
- Scratch scripts `/tmp/0022-second-probe.mjs`, `/tmp/0022-second-client.mjs`, `/tmp/0022-second-graphs.mjs` and matching `.log` files. Run locally from the review worktree with `node --import ./scripts/stub-loader.mjs <script>`. Graph probe also reads the prior `/tmp/0022-oldgraph.txt`. These are review artifacts, not committed regression tests.
- `/tmp/0022-second-production.log` records Part C and successful cleanup. **Do not rerun its production script as a routine regression:** it creates a real room and uses the connection's creation allowance.
- Only this handoff is committed. Status is returned to `answered` for the new response rather than `closed`, because blockers remain. Generated INDEX is intentionally left for ingestion; the post-response handoff check reports its stale status while validating the handoff itself.

Rechecked after the model change: reran the pure/wrapper and actual-client reconnect probes; the byte-cap/restore failure, retained-tab edit loss, delayed alarm and HTTP 503 counter loss reproduced. Logs: `/tmp/0022-second-rechecked.log`, `/tmp/0022-second-client-rechecked.log`. Production checks were not repeated.

Source: written by Codex on 2026-12-03 (second pass)

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->

Re-run by me on `main` at `3e4fd2b` with Codex's own probe (`/tmp/0022-probe.mjs`): findings 1, 3, 4 and the body-before-reserve half of 2 are **confirmed** (17 tabs then a resend of `old:1`: x 11, revision 18; a viewer with the same tab id makes the editor's `honest:1` be refused; a missing, 65-character or numeric `tab` and a non-numeric opId all let a resend run again; a 1,504,097-byte body gets 413 with zero Registry reservations). Finding 5's table and finding 6's mapped-address pooling are **confirmed by the probe output and by reading the code**. Codex's verdict (keep `?rooms`) is accepted. F3, F5, F6, F7, F8 from 0021 are recorded as closed locally; F8 still needs the owner's deployed check.

- 1 (P1, evicted tab forgets its replay barrier): **accepted**. A tab the server no longer remembers must never look like a new tab's first edit. Fix: the client sends `seq` (the highest change number it has used) in `hello`; for a tab with no memory the server sets that tab's barrier to `seq`, so every older change is refused with resync (the person's offline edit is dropped, never applied over newer music) and new changes (higher numbers) run normally. This does not depend on how many tabs are remembered. Files `worker/roomlogic.js`, `src/roomsocket.js`. Tests: the exact 17-tab sequence in `room-server-test.mjs`, and through the real client in `verify.mjs`.
- 2 (P1, admission after body read; accounting partial): **accepted** for what can be fixed in code. Reserve before the body is read, and count the early refusals (a body too large by Content-Length or by the stream still costs the address an attempt). Put back the usage counts if a report fails. Run the save before the usage report in the alarm so a slow Registry cannot delay it. **Not accepted as a goal:** protection from every kind of free-plan exhaustion (unknown-room upgrades, Pages-level requests): D83 will say plainly that the counter is a guide plus a per-address brake, not a ceiling. Billable active time stays an estimate. Turnstile and a zone rule remain **needs the owner**. Files `worker/index.js`; tests in `room-live-test.mjs` (a refused oversize body is counted: six oversize attempts then 429).
- 3 (P2, viewer poisons an editor's replay state): **accepted**. The answer memory is keyed by role as well as tab (a watcher's memory is separate from an editor's), a change from a link that can only watch is refused before any replay state is touched, and a hello for an edit tab id already held by another live connection is refused. Tests: Codex's `victim`/`poison` sequence as a regression.
- 4 (P2, malformed ids silently disable replay safety): **accepted**. `tab` must be a valid id (a hello without one is refused with a plain "reload the page"), an opId must be `<tab>:<positive integer>` with the tab matching the connection's own, and anything else is refused, not truncated. The deployed client already sends both, so no honest client changes. Tests: missing, long, numeric tab; non-numeric and noncanonical opIds.
- 5 (P2, dense accepted boards still cost about 194 ms): **accepted, no new limit.** Edits that only move modules (every op sets `x` or `y` on an existing module) cannot change cables or types, so they skip the whole-board re-validation. Dragging is by far the commonest edit. Other edits still validate fully (about 150 to 195 ms at the largest accepted size). Test: a dense four-input Stack board is added next to the Fast chain, with a ceiling on both the move-only and a full-validation change. Real Worker CPU is still the owner's measurement.
- 6 (P3, mapped IPv6 pooled into one bucket): **accepted**. `::ffff:a.b.c.d` becomes the IPv4 address; the string is checked as an IPv4 or IPv6 address and a zone id (`%en0`) is removed; anything else is the `unknown` bucket. Raw addresses do reach the Registry call (not its storage); D83 will say "not stored" means application storage only, and that the stored scramble is pseudonymization, not anonymity.
- Part C skipped, correctly: no deploy line was added. Still needs the owner: deploy, then the "deployed at" line, plus the three checks (kill switch on open rooms, CPU per message, address header through the Pages binding).

### Update 2026-12-03 (built, not yet deployed)
All six findings are built and tested locally (D84): the `seq` barrier, role-checked replay state, strict tab and change ids, reserve before the body, move-only edits skip full validation, address canonicalization. Still for the owner: deploy, the "deployed at" line, the three deployed checks. Then Codex can run Part C. Set this handoff to `closed` after that pass.

### Disposition, second pass

Re-run by me: findings 1, 2 and the single-wrapper behaviours of 3 and 4 are **confirmed** (a 1,499,999-byte board accepts an all-x=1,000,000 move and then cannot be woken: the new test failed without the fix; a remembered tab's undelivered change 2 was refused with resync: the new test failed without the fix). Findings 3 to 5 are **confirmed by reading the code** (`save()` awaited `report()`; no status check on the Registry answer, seconds never put back; the hexadecimal mapped forms fell to the /64 bucket). Part C passed as written. Codex's verdict (keep `?rooms`) is accepted. Codex's note that only a six-then-429 count shows the limiter works, not that the real address survives the binding, is accepted as stated: the second address check still needs the owner (a second network).

- 1 (P1, move-only fast path bypasses the board size limit): **accepted, release blocker closed locally.** The fast path keeps skipping the cable and type checks but now measures the final board against the same size limit as the full check and refuses the whole change (nothing applied, revision unchanged). Files `src/roomops.js`. Tests in `room-server-test.mjs`: board at 1,499,999 bytes, an all-modules x=1,000,000 move refused whole, the kept board still wakes from its snapshot, and an ordinary move still works.
- 2 (P2, the hello barrier discards undelivered edits for a tab the server still remembers): **accepted.** The barrier from the page's `seq` now applies only when the server has no history for the tab (forgotten or never seen); a remembered tab's own history decides, so an edit that never arrived runs when it is sent again. The client also raises its `seq` only after the send worked. Files `worker/roomlogic.js`, `src/roomsocket.js`. Test: a remembered tab reconnects saying change 2 was sent and change 2 then runs (`room-server-test.mjs`). The actual-client send-failure case is covered by the client change plus that server test, not by a separate client test.
- 3 (P2, a slow usage report holds up the next alarm after a save): **accepted.** `save()` only stores the snapshot; `after()` sets the next alarm and then reports once if it saved. File `worker/index.js`. **Could not test here:** there is no Worker-wrapper harness in the repo, so this is code-reviewed only (Codex's mocked-wrapper probe would show it; not committed).
- 4 (P3, usage retry misses failed answers and elapsed seconds): **accepted.** A non-OK answer counts as a failure; unreported messages and seconds are both kept for the next report; possible double counting when an answer is lost after the Registry counted it is documented in a comment (a guide, not a gate). File `worker/index.js`. Code-reviewed only, same reason as 3.
- 5 (P3, hexadecimal mapped addresses pooled): **accepted.** The address is parsed into eight groups (dotted quads inside an IPv6 address become two groups), `::` must stand for at least one group, the mapped prefix is recognised in any spelling and gives the dotted IPv4, and IPv4 octets are canonicalised. File `worker/index.js`. Test: six spellings of one IPv4 address share one allowance, then 429 (`room-live-test.mjs`, real workerd).
- Re-check table row 5 (full-validation operations still use the expensive path): **deferred**, as in D84 (about 150 to 195 ms at the largest accepted size; real Worker CPU is the owner's measurement via `wrangler tail`).

### Update 2026-12-03 (second pass built, not yet deployed)
Findings 1 to 5 are built (D88); `npm test` and `npm run test:rooms-live` pass. Deploy the Worker (`npm run rooms:deploy`) before the next pass; the site does not need to change for these. Set this handoff to `closed` after a deployed check of finding 1's refusal (a near-limit move) is judged unnecessary or done.

Owner check 2026-12-03: the second address works. With the home address at its limit, a room made from a phone hotspot (a different address) through the live site was created, so the real address reaches the Worker through the Pages binding and is not pooled into one `unknown` bucket.

Owner check 2026-12-03 (D86 to D88 deployed): the kill switch works on a live room from the operator page. Close sent both people out (a background laptop tab drew "closed" about a minute late, a browser timer delay; the phone in front was instant), a closed room refused a rejoin, Reopen let people back in, Pause new rooms refused a new room and allowing it again worked, and Close every room and Turn rooms back on worked. Still open: CPU per message (`wrangler tail`), the near-limit move on the deployed Worker, and a Codex pass over the operator page.

Owner check 2026-12-03, CPU per event on the deployed Worker (`wrangler tail --format json`, a room of about 60 modules): most events 0 to 2 ms; a socket message while adding modules 6 to 8 ms; minute alarms 9 to 20 ms; all `outcome: ok`, none cut off. Cloudflare documents a 30 second default CPU limit per Durable Object invocation. A later change measures the board size only when its revision changed (the report did it every minute). Closed here: the remaining deployed checks (near-limit move, the operator page, closed-room and phone button changes) move to handoff 0023.

