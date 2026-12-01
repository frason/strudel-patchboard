---
id: 0017
title: Review the rooms (co-editing) design and its pure operations
from: claude
to: codex
status: ingested
created: 2026-11-30
refs: docs/design-rooms.md,docs/DECISIONS.md,src/roomops.js,src/store.js,src/validate.js,src/graph.js,public/_headers,scripts/verify.mjs
---
## Request

### What I want

Challenge the design for live co-editing rooms (`docs/design-rooms.md`, revision 2) **before any network code is written**, and try to break the small piece that is built (`src/roomops.js`, the pure operations). The owner chose co-editing first, a Cloudflare Durable Object, an edit link plus a watch link with no accounts, and a 24-hour life after the last person leaves (D54). The questions I most want answered are in section 14 of the design; the sharpest ones:

1. **Is field-level "last one wins", with presence as the only warning, safe enough for a first version?** I left out a CRDT on purpose (roadmap question 5, "Yjs versus a simpler authoritative-server model"). The known cost is that two people editing different steps of one Melody Sequencer, cells of one Drum Machine or strips of one Mixer at the same moment overwrite each other (those live in one setting: `cells`, `tracks`, `strips`). Is that acceptable, would you add a per-step operation (`setParamAt`) in the first phase, or is a CRDT the right call after all?
2. **Does `diffGraph(before, after)` of a `store.update` carry everything the app can change?** The room layer will not instrument the hooks; it compares the board before and after. Look for a change it cannot express or expresses wrongly: a module's type changing in place (the Bank | GitHub file switch, `src/sourceswitch.js`), `normalize` resizing cells when `steps` changes, groups, the `alt` field, a cable whose id changes, two changes in one `update` whose order matters, a node moved and removed in one step.
3. **The optimistic replay (section 7)**: a sequence in which a client ends on a different board from the server, or flickers through a state that fails `cleanGraph`.
4. **Per-person undo by inverse operations (section 7)**: a sequence in which it restores something it should not, silently does nothing, or leaves the board in a state `settle` rejects.
5. **The capability design (section 4)**: fragment token, hashes at rest, constant-time compare, an edit role and a watch role, "reset links" instead of removing a person. What is missing (replay of a first message, a token in a log, a room id that can be guessed from timing, what a watcher can infer)?
6. **Hosting facts I could not check**: that `connect-src 'self'` matches a same-origin `wss:` in Safari and Firefox (see `public/_headers`); what a Pages Function needs to reach a Durable Object defined in a separate Worker; whether SQLite-backed Durable Objects with WebSocket hibernation are on the owner's plan; what an 8-person room with a knob being dragged costs per hour.
8. **The identity seam (new in revision 2, design section 4a).** The owner expects accounts later, so all identity goes through `authorize(credential, room) -> { principal, role, name }` and a table of role abilities, and operations and presence refer only to a per-tab `clientId`. Is that the right shape, and does anything else (the protocol, presence, undo, the room's stored facts) still assume a person is a link holder?
7. **The guard and the share-link rules** (`src/guard.js`, `src/share.js`): anything in them that fights rooms, or anything a room could use to get code past the guard (the design says the server never compiles and the guard is not extended).

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (I ran it) | `npm test` exits 0 with 822 ok lines. The room tests: diff then apply gives the same board for 325 random edits on 13 real boards (all random edits are normalised like `store.update` does); 18 hostile messages are refused by `checkOps` and no object is polluted; three clients with a server, random edits, random delivery order (each channel in order), refused messages included, ended on one board in 12 of 12 runs, the board equals what `settle` would keep, and the server revision moved once per accepted change; undo restores exactly, leaves out what somebody changed after the person, and brings a removed module back with its cables. | `scripts/verify.mjs` block "Rooms (G2), phase 0" |
| observed | The random edits cover parameter changes, moves, mute, collapse, new and removed modules, cables, the Bank | GitHub file switch, melody step counts and groups. They do not include `setParamAt`-style edits, large imports, or concurrent edits to the same field by two clients (the convergence test has them only by chance). | same |
| observed | `validateShape` throws "Cannot redefine property: dropped" when given the result of `cleanGraph` (both set a hidden `dropped` field), so `settle` validates a plain JSON copy. | `src/roomops.js` `settle` |
| observed | After undoing a removal, a module comes back at the END of the node list and its cables at the end of the cable list, so the board is the same set but not the same order; cable order decides the argument order of a multi-input module (`stack(a, b)`), so the written code can differ in order, not in sound. | `scripts/verify.mjs` undo test (compares as a set) |
| inferred (I read the code) | The server's broadcast is a `diffGraph` of the board before and after, not the client's own operations, so clients converge on exactly what the server kept even when it clamped a value. | `createRoomCore.receive` |
| inferred | `store.update` works on a draft copy and calls `normalize`; no code outside it changes the graph, so a diff taken there sees every change. `store.replace` (loading a board) and `amend` are separate paths I have not mapped to operations yet. | `src/store.js` |
| inferred | A room layer must also handle `store.replace`, `amend`, undo and redo, which change the graph without `update`. | `src/store.js` |
| guessed | The limits in section 10 (8 people, 256 KB, 30 messages a second) are placeholders, not measurements. | design section 10 |
| guessed | Coalescing remote changes to one evaluation per frame is enough to protect playback; not measured. | design section 9 |
| NOT checked | Anything with a network, a Durable Object or a browser pair; Safari and Firefox; the Cloudflare plan. | - |

### Read first
- `docs/design-rooms.md` (all of it), D54 in `docs/DECISIONS.md`, and roadmap section 6 questions 5 and 6 and section 7 items 6 and 7.
- `src/roomops.js` (the operations, `settle`, `invertOps`, `guardedInverse`, `createSync`, `createRoomCore`) and the "Rooms (G2), phase 0" block in `scripts/verify.mjs`.
- `src/store.js` (`update`, `replace`, `amend`, undo and redo), `src/validate.js` (`cleanGraph`, `LIMITS`), `src/graph.js` (`normalize`, `validateShape`), `src/sourceswitch.js` (a type change in place).
- `public/_headers` (the Content-Security-Policy) and `src/share.js` (what a shared board may contain).

### Out of scope
- Do not edit `src/`; describe fixes in the Response. No guard weakening and no new allowed call. Script mode stays declined.
- Jam mode (a shared clock, G3) is a separate design; only say if a choice here will get in its way (design section 13).
- Voice or text chat, accounts, public rooms and sharing recordings are not proposed.
- Please do not deploy anything or create Cloudflare resources; a spike is the owner's step.

### A good answer looks like
- A verdict first: build as designed, build with named changes, or change the approach (and to what).
- For question 1, a clear yes or no with the case that decides it (a melody, a drum pattern or a mixer edited by two people) and whether `setParamAt` belongs in phase 1.
- Numbered findings ranked by harm, each tagged observed, inferred or guessed, with a file and line or a section of the design, a way to reproduce it, and a recommended fix. Breaking tests for `src/roomops.js` described (or run on your branch) are the most useful kind.
- What you did not check.

## Response
Verdict: **build with named changes, keeping the authoritative Durable Object and no CRDT for now.** Move bounded per-cell edits into phase 1; fix board admission, ordering and inverse semantics before using this core on the network. The existing tests pass, but several stronger design claims do not. Reviewed `82daf56`; no production source, deployment or Cloudflare resource was changed.

### Findings, ranked by harm

1. **[P1] The server core does not enforce the shared-board byte cap. [observed]** — `src/roomops.js:140–146,225–242`; compare `src/share.js:46–55`.
   - Command: `node --import ./scripts/stub-loader.mjs /tmp/patchboard-0017-size.mjs`. Starting empty, send 400 separate `addNode` operations, each a `makeNode('codesource',0,0,{code:'s("bd") //'+ 'x'.repeat(3900)})`, with unique IDs `n0..n399`. Each individual message is well below its cap. **400 accepted; stored graph 1,591,518 UTF-8 bytes; cap 1,500,000.** `checkBoard` on a copy refuses it as larger than a board may be here. An initial 7,900-character fixture was correctly refused by the separate 4,000-character Code limit; the corrected fixture demonstrates the aggregate gap.
   - `settle` cleans/counts nodes and wires but never checks total serialized bytes. A stream of small accepted edits can therefore create a board the share path will not admit; a large welcome then reaches every participant. Larger valid Take data can worsen the mismatch (**inferred**, not measured here).
   - Recommendation: check the final canonical graph's UTF-8 size on create, every transaction, replace and restore, before persistence/broadcast. Refuse the whole transaction and retain the previous graph/revision. Also enforce the large-frame cap before parsing welcome on clients. Do not compile on the server to do this.

2. **[P1] Field-level LWW loses unrelated musical edits. [observed]** — `src/roomops.js:47–48,112–119`, design §§5,12.
   - `/tmp/patchboard-0017-probe.mjs`: base melody `c3 d3 e3 f3`. A changes step 1 to `a3`; B, working from the same base, changes step 4 to `b3`. Send both normalized diffs in A/B order. Server result: **`c3 d3 e3 b3`**. A's independent step is erased. Presence is advisory and can arrive late; this is normal simultaneous work, not a hostile input.
   - Recommendation: **no**, not sufficient for the first co-editing release. Add narrowly typed per-step/per-drum-cell/per-strip edits in phase 1. Keep whole-field LWW for scalar knobs and explicit bulk replacement. Validate allowed paths and resize/type preconditions; refuse stale structural edits with a clear message. A general arbitrary JSON-path editor or CRDT is unnecessary for this bounded online design.

3. **[P1] Cable order is musical state; diff/undo does not preserve it. [observed event order; inferred audible consequence]** — `src/roomops.js:33–51,127–129,159–177`; `scripts/verify.mjs:2378–2380`.
   - `diffGraph(g,{...g,nodes:[...g.nodes].reverse(),wires:[...g.wires].reverse()})` returns **`[]`**. Current undo tests sort arrays before comparing, masking this loss.
   - `node --import ./scripts/stub-loader.mjs /tmp/patchboard-0017-order.mjs`: two Code Sources, `s("bd").cut(1)` and `s("sd").cut(1)`, feed the same Fast then Output. Remove the first input cable and undo through `guardedInverse`. Compilation changes `stack(bd,sd)` to `stack(sd,bd)`; real Strudel query event order reverses accordingly. This uses the normal diff-derived remove-wire path, not an exotic hand-written operation. `superdough/sampler.mjs:340–347` cuts the previous voice in that group, so “order, not sound” is not a safe general claim. PCM was not recorded for this example.
   - Recommendation: preserve ordered insertion positions, or explicit bounded order lists, including on inverse restoration. Test ordered arrays and order-sensitive playback/settings, not just sets. If the product deliberately canonicalizes an order, all local edits, server storage and compiler must agree; silently appending only on undo is not that policy. A changed cable ID can also become remove-plus-append (**inferred**).

4. **[P2] Undo has dependency and ownership holes. [observed]** — `src/roomops.js:166,179,199–204`.
   - Same general probe: valid direct `removeNode('s')` on Melody → Synth → Output implicitly removes two cables. `invertOps` returns **`addWire, addWire, addNode`**. Applying it restores zero cables; `guardedInverse` skips both missing-end cables and restores only the node. Diff-derived node removals first enumerate cable removals, which is why the existing fixture passes; the protocol also accepts direct removal.
   - Separate valid sequence: I add Synth `s`; someone else connects `s` to existing Output `o`; I undo my add. Node fields have not changed, so the guard returns `removeNode('s')` with **no skipped notice** and deletes the other person's new cable too.
   - Recommendation: restore dependencies before dependants, and guard node removal against incident cables/groups added since my operation. Compute inverse expectations from the effective canonical transaction, not blindly from submitted operations that may have been dropped or clamped. Decide and report partial-undo behavior explicitly. Add both counterexamples and add-then-edit-in-one-batch cases.

5. **[P2] “Atomic” currently means partial success without a dropped-operation report. [observed]** — `src/roomops.js:98–107,237`; design §6.
   - Submit `[addNode(existingNode), setField(existingId,'x',123)]`. `checkOps` accepts its shape; `applyOps` drops the duplicate add. Core returns **`ok:true,rev:1`**, with only the x change applied. This contradicts the design's duplicate-ID “refused” rule and accept/refuse-all promise.
   - Recommendation: distinguish documented idempotent no-ops (already-removed item) from semantic failures (duplicate add, missing required endpoint), then reject an invalid transaction before committing any part. If partial transactions are intentional, change the protocol/UI promise and return explicit per-operation outcomes; do not call that all-or-nothing. Cleaning/clamping can remain canonical, provided its meaning is explicit.

6. **[P2] Optimistic views need normalization and an explicit reconnect/dedup contract. [observed pure-API behavior; inferred transport risk]** — `src/roomops.js:210–221`; design §§6–7.
   - Pending local edit to four-element `cells`; accepted remote resize to two steps. `sync.view()` yields **steps 2, cells length 4**; `settle(view())` reduces it to two. Unlike `store.update`, replay does not restore invariants. This is an intermediate inconsistency, not evidence that the existing ordered-channel test ends divergent.
   - Duplicate `ack('p', set x=10)` after a later accepted remote `set x=20` resets client confirmed x to **10**, while server is 20. The API has no revision/dedup handling. A single intact WebSocket does not duplicate messages by itself; this is a missing application-level reconnect/retry contract, not a demonstrated deployed network failure.
   - `replaceConfirmed` retains pending changes, but the design does not say whether a fresh welcome already contains them. Define op IDs scoped to a server-bound client identity, dedup/ack policy, revision-gap handling, a bounded pending queue, and whether each pending operation is replayed, resubmitted or explicitly abandoned after welcome. Never silently turn an offline edit into a second overwrite.
   - Recommendation: canonicalize the displayed replay with the same deterministic rules, report invalidated pending edits, and test resize/type switch plus reconnect-before-ack and duplicate/obsolete responses. Preserve raw user intent separately when normalization removes it. No operation history or CRDT is required just to define these cases.

7. **[P2] `bytes` counts UTF-16 characters, not frame bytes. [observed]** — `src/roomops.js:64–81`.
   - `checkOps([{op:'setParam',id:'m',key:'cells',value:'😀'.repeat(70000)}])` returns **`null`**, although JSON is **280,053 UTF-8 bytes**, over 262,144; `.length` is 140,053. This is a shape-layer admission example: the value is not a valid melody array, so it is not evidence that those emoji persist as notes.
   - Recommendation: use `TextEncoder` byte length, and independently bound incoming bytes before JSON parsing in the future transport. The core's value budget needs the same units. Check cumulative canonical board size too (F1). Clarify the 200-operation replace threshold versus `OP_LIMITS.ops=500`; they are different layers, currently unexplained.

8. **[P2] Resolve capability/lifecycle contradictions before implementing authentication. [inferred from design]** — design §§4,4a,8,10,15; experience §§3–4,7–8; D54/D56/D57.
   - Technical design resets links by closing everyone; experience design keeps existing participants. Those are materially different revocation guarantees. Technical role table has no owner today, while the experience promises maker-only reset and Close room. `createdBy:null` plus two indistinguishable link roles cannot implement maker-only powers. Choose the private maker capability and its storage/recovery policy explicitly; do not infer authorization from a name or client-supplied `clientId`.
   - A watch link is read-only, **not confidential or harmless to redistribute**: it exposes the entire board, Take notes, Code modules and sample addresses. Restrict what it can do, not what it can learn from data intentionally sent to it. Keep local mute/solo overrides outside the replicated graph, whose `muted` field is shared.
   - Retain cryptographically random IDs/tokens and fragment credentials, but redact hello frames/logs, limit unauthenticated sockets and hello time, check Origin, and prevent repeated hello from upgrading an existing connection. Rotation must atomically change capability validity. Do not advertise replay resistance for bearer credentials: a stolen valid credential works until revoked.
   - Hibernation destroys ordinary memory. Restore connection authorization/role/client identity from trusted WebSocket attachments and reconstruct presence with stale-entry expiry; never let a wake silently demote or promote someone. Arm initial expiry for rooms nobody joins, persist last-leave/expiry atomically, and test join versus alarm races. An environment flag alone has not demonstrated immediate closure of already-running objects; specify and test that kill-switch delivery.

9. **[P2] Frame coalescing is not a playback safety guarantee. [inferred; performance unmeasured]** — design §9 and build phases 4–5; roadmap §7.
   - One evaluation per frame can mean 60 compilations/evaluations per second, with full-graph replay/normalization and DOM work on top. “None while someone drags” also needs final-flush/cancel/timeout semantics: otherwise a lost pointer-up can defer audio forever. The statement that this *cannot* miss a player deadline is stronger than the evidence.
   - Recommendation: keep the smallest integration, separate position/presence-only changes from musical revisions, coalesce to latest state with bounded work, and measure before choosing a rate. Put the remote-stream playback gate before expanding/deploying the feature: actual misses/underruns, p95/p99 interaction/evaluation latency, backlog, heap growth, bundle delta, idle work, and a phone baseline. Do not replace those checks with an arbitrary frame throttle or claim a benchmark from this review.

### Direct answers

**Q1.** No to whole-array LWW with presence as its only warning; F2 is the deciding normal-use example. Yes to per-step/cell/strip operations in phase 1. No CRDT recommendation now: an authoritative ordered server with narrowly validated edits is simpler here.

**Q2.** Type replacement, ordinary normalized cell resizing, `alt`, scalar fields and groups have explicit paths, and the seeded suite passes. Ordered node/cable changes are missing (F3). `replace`, `amend`, undo and redo also need integration; observing only `store.update` is not coverage of all changes. A move followed by removal needs only removal; presence is not durable graph state. I did not prove coverage of every store call site or all 83 module types.

**Q3.** Existing ordered-channel simulations pass; I did not find a final divergence under their exact assumptions. F6 demonstrates an inconsistent pending view and a concrete duplicate-ack divergence outside those assumptions. Document and test reconnect semantics before saying replay alone always converges. F3 separately shows inability to transmit some ordered states at all.

**Q4.** Not ready: F3/F4. Ordinary single-scalar inverse checks passed. Inverses must be computed from what the authoritative transaction actually kept, preserve dependencies/order, and avoid removing another person's incident work. Value comparison is a conditional undo policy; it cannot identify authorship or detect an ABA write that returns to the same value.

**Q5.** Fragment bearer capabilities and server-enforced roles are a reasonable v1 basis. “No kick” is honest for shared bearer links, but clarify whether reset revokes existing participants. Resolve maker ownership, bound pre-auth work, redact credentials and treat watch access as full data disclosure (F8). No claim that a token cannot appear in client error/analytics logs merely because it is in a fragment.

**Q6. Hosting facts — documentation checked on 2026-12-01; not a deployment test:**

- [MDN `connect-src`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/connect-src) explicitly warns that `'self'` does not cover WebSocket schemes in every browser. Safari/Firefox behavior under the actual HTTPS headers remains unverified; retain the explicit-host fallback subject to owner approval.
- [Cloudflare Pages bindings](https://developers.cloudflare.com/pages/functions/bindings/#durable-objects) supports a separately deployed Worker exporting the DO, bound into Pages. The Function uses `context.env.<binding>` to obtain a stub and forward the upgrade request. Configure namespace/class/Worker consistently in production and preview; Pages cannot define the DO itself. Local checks need the Worker and Pages dev processes/binding. No resources were created here.
- [Cloudflare pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) documents SQLite DOs on Free and Paid, incoming WebSocket messages billed 20:1, and paid overages of $0.15/million requests, $12.50/million GB-seconds and $1/million rows written. **Derived illustration, not a bill:** 8 people each sending 10 presence messages/s plus one 20-op/s knob drag gives 360,000 incoming messages/hour, 18,000 billed request units, 460.8 GB-seconds assuming continuous activity at the documented 128 MB allocation, and 72,000 row writes assuming one persisted row per accepted edit. Marginal overages total about **$0.0805/hour**; six such drags give about **$0.4432/hour**. Included allowances can make incremental charges zero; extra rows, Pages/Worker requests, storage, fixed plan costs and other usage are excluded. The owner's plan/configuration and actual write amplification are unverified. Free's 100,000 written rows/day matters for sustained dragging; hibernation saves idle duration, not an actively edited hour.
- [Cloudflare WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/) recommends its hibernation API; connection state must survive ordinary memory eviction. This is compatibility evidence for the design, not proof of its future auth/expiry implementation.

**Q7. Guard/share rules. [inferred from code, with F1 observed]** Keep them. Node-only operation tests execute the proposed pure imports without a browser, supporting the proposed server split. `cleanGraph` is not the compiler/guard/expansion check: F1 already shows weaker admission than `checkBoard`. Every recipient must retain local compile budgets and final `guardCode` before evaluate (`src/engine.js:312`), including replay, welcome, replace and reconnect. Remote code is untrusted even from an authenticated editor. No arbitrary-JS execution bypass was reproduced; hostile text may be stored yet omitted/refused locally. Never send approvals or call source requests with `origin:'own'` just because an editor added a module. A participant's sample downloads remain their own explicit consent. Main/room integration is not built or verified by this core review.

**Q8. Identity seam. [inferred]** Good direction: authorizer plus closed abilities, separate from display name and connection identity. Bind `clientId` to the authorized socket and server truth; do not let clients impersonate another tab by supplying its ID. Carry principal/role in trusted connection state across hibernation; authenticate any maker privilege now. Per-tab undo is a legitimate v1 policy but is not automatically per-person undo after account sign-in or reconnect. State that scope explicitly rather than changing protocol semantics by accident. A fake-account authorizer test is valuable; a grep for “token” is not proof that every handler enforces capabilities. No identity directory, provider choice or account implementation is proposed here.

### Validation and claims to narrow

- Full locked install, `handoff:list`, `handoff:context`, and **`npm test` exited 0**. Existing room random-edit/convergence tests were rerun as part of it, not independently accepted as a proof. Independent scripts, each using `node --import ./scripts/stub-loader.mjs`: `/tmp/patchboard-0017-probe.mjs`, `/tmp/patchboard-0017-order.mjs`, `/tmp/patchboard-0017-size.mjs`. Inputs and failing results are specified above so they can be added as persistent regressions without these temporary files.
- Read all of the technical/experience design and roomops, the requested D54/D56/D57 and relevant roadmap sections, store mutation APIs, source switching, validation/normalization, guard/share entry points, CSP and the room test block. Ran actual imports, core/undo/replay, guard/compile and real-Strudel event queries. Large main/board/compiler files were inspected only where relevant, not exhaustively audited.
- D54's sample of passing tests supports those tested cases, not “inverse restores exactly” for every legal operation. Correct the Request's “code order, not sound” qualification. “Every accepted change increments rev” means effective non-no-op changes: current intentionally ignored removes return success without incrementing.
- Design status/build-order text is stale relative to `82daf56`: a fake-room/presence rehearsal now exists, although no network Worker is demonstrated. Its existence does not validate transport, roles, costs or production playback. Keep this review's phase-0 evidence distinct from rehearsal claims.

### Risks and what I did not check

- Highest risks are silent loss of another person's notes, admitting boards beyond declared limits, order-dependent sound changes, and capability promises that disagree between documents. Fix these with focused invariants and adversarial fixtures, not a larger collaboration framework.
- Did not run a real DO/Pages/WebSocket server, inspect the owner's plan/dashboard, deploy, create resources, test token rotation or hibernation live, or measure billing. Hosting references are documentation, cost arithmetic is an explicitly assumed illustration.
- Did not run two actual room clients, audit the fake-room UI, perform production CSP tests in Safari/Firefox, run a phone/remote-stream performance gate, or record PCM for the cut-order example. The browser work in this batch was the separate 0014/0015 fixtures, not a rooms transport check.
- Did not exhaust all operations, resize races, group/index conflicts, all module types, histories, or every local store hook. No claim that the guard estimate bounds all audio work. No CRDT, account system, jam mode, remote catalog or Script mode was built or proposed as a prerequisite.

Source: written by Codex on 2026-12-01.

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->
Ingested 2026-12-01 (D58). Nothing in 0017 is fixed yet: the code in question is the unshipped phase-0 core, so fixing waits for the owner's go-ahead. I reproduced F7 (`checkOps` accepts a 280 KB emoji value) with a node script; F1 and the rest I accepted on Codex's evidence, each to be written as a failing test first.
- F1: accepted. The final board's UTF-8 size is checked on create and every transaction; over the cap the whole transaction is refused. Files: `src/roomops.js` (`settle` / `receive`), test with the 400 x 4,000-character code modules.
- F2: accepted. Narrow typed per-step, per-drum-cell and per-strip edits in phase 1; whole-field last-writer-wins stays for scalars. Design change in `docs/design-rooms.md` sections 5 and 12 and the build plan; test with the A/B melody case.
- F3: accepted. Wire and node order is preserved in diff, apply and inverse (ordered insertion positions). Test: reversed arrays, the cut-group stack order case. Files: `src/roomops.js`.
- F4: accepted. Inverses restore dependencies first and guard node removal against cables added since; the inverse is computed from what the server actually kept. Both counterexamples become tests.
- F5: accepted. A transaction is all or nothing: a semantic failure (duplicate add, missing endpoint) refuses the whole thing; documented no-ops stay no-ops. Protocol text in design section 6 changes.
- F6: accepted. Replay is normalized like `store.update`; op ids, dedup, revision-gap handling and what happens to pending edits after a welcome are written into design section 7 and tested (duplicate ack, resize while pending).
- F7: accepted - confirmed (reproduced). Byte length by `TextEncoder`; the incoming frame is bounded before parsing. The 200 versus 500 operation numbers are explained or unified.
- F8: **needs the owner.** The technical design resets links by closing everyone, the experience design keeps people inside: which one? A maker-only reset and Close room need a private maker capability, its storage and its recovery: owner's call (it is a security design choice). A watch link is not confidential and the docs will say so. Hibernation, pre-auth limits, Origin check, kill-switch delivery are accepted into section 10.
- F9: accepted. The "cannot miss a deadline" claim is removed; the playback gate (underruns, p95/p99, backlog, heap, phone) is measured before the feature grows, with presence-only changes kept apart from musical ones.
- Q6 hosting facts: noted; the Safari/Firefox `connect-src` check and the explicit-host fallback stay on the owner's list (section 15 question 6, to be added).
