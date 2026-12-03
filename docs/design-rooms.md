# Design: Rooms, co-editing one board (Feature G2)

Status: **phase 3 built 2026-12-02 (D79): the app connects to the real server (`?rooms`). Revision 2, 2026-11-30 (revision 1 plus the identity seam, section 4a, after the owner said accounts will be needed eventually). Nothing is built except the pure graph operations of section 12, phase 0. Not yet reviewed by Codex (section 14).** Everything marked (proposal) is a number or a choice I made without measuring; (to measure) means a test must settle it before it is relied on.

Jam mode (G3, a shared clock) is a separate design. It builds on a room but is not in this document except where a decision here would get in its way (section 13).

## 1. What it is, and what it is not

A **room** is one board that several people edit at the same time. Everyone sees the same modules, cables and settings, sees where the others are working, and hears the board on their own speakers (the audio never travels). It exists on a small server because the people are not in the same place.

Not in this design: voice or text chat, accounts, public or listed rooms, sharing recordings or audio, a shared clock (G3), a shared code panel (each person's typed code text stays theirs; only the board is shared), the AI helper or any key or setting (never leave the browser, rule 2 of the roadmap).

## 2. Decisions already taken (owner, 2026-11-30)

1. **Co-editing comes first** (not jam, not follow-along only). It is built so that a person who has only the watch link is the follow-along case.
2. **Hosting:** a Cloudflare Durable Object per room, reached through the same address as the site; the owner deploys it with wrangler, as the site is deployed today.
3. **Access:** making a room gives **two links**, one to edit and one only to watch and listen. No accounts; each person types a display name. The server enforces the difference.
4. **Life of a room:** it lives until **24 hours after the last person leaves**, then it and its board are deleted. People can leave and come back with the same link.

## 3. The pieces

```
browser A ─┐                                   ┌─ Durable Object "Room" (one per room id)
browser B ─┼─ wss://<site>/api/room/<id> ─────┤    state: graph, rev, token hashes, last-left time
browser C ─┘      (Pages Function forwards)     │    checks every change with the app's own validator
                                               └─ alarm: delete 24 h after the last person left
```

- **The Room** (`worker/`, new folder, a Worker that defines the Durable Object class) keeps the one authoritative copy of the graph and a counter `rev`, and the room's few facts (who made it, when the last person left, the hashes of its link tokens). It uses **SQLite-backed storage** and the **WebSocket hibernation** API so an idle room costs nothing (to confirm against the owner's Cloudflare plan: section 11).
- **The Pages Function** (`functions/api/room/[id].js`, new) forwards the upgrade request to the Room through a binding. The browser talks to its own site, so the Content Security Policy's `connect-src 'self'` should need no new host. (to measure: that `'self'` matches `wss:` on the same origin in Safari and Firefox as well as Chrome; the fallback is one explicit `wss://` host in `public/_headers`, which is a security change the owner must approve.)
- **The client** (`src/room.js`, new, plus small hooks in `src/main.js`) turns every change to the store into a list of **operations**, sends it, and applies what the server sends back. A person not in a room is not touched: the store, undo and autosave work as they do today.
- **Reuse, not rewrite.** The Room imports `src/validate.js`, `src/graph.js` and `src/modules.js` (pure: no DOM, no Strudel), so the server judges a board with exactly the code the browser uses. The compiler and the guard stay in the browser: the server never compiles or evaluates anything, it only stores and relays data that passed `cleanGraph`.

## 4. Links, roles and who can do what

- A room is made by `POST /api/room`. The server makes a 128-bit random **room id** and two 128-bit random **tokens** (edit, watch) and returns them once. It stores only **SHA-256 hashes** of the tokens.
- The links are `https://<site>/#room=<id>.<token>`: **in the URL fragment**, so the token is never in an HTTP request line, a server log or a `Referer` header. The browser sends the token as the first message on the WebSocket.
- The server compares hashes in constant time and gives the connection a role: `edit` or `watch`. A `watch` connection can receive everything and send only presence (its own cursor). The server drops any change message from it.
- The person who made the room can **reset the links** (new tokens, old ones stop working, current connections are closed and must rejoin). There is no "kick one person": with no accounts it would not hold.
- A person who leaks the edit link gives away edit rights; the dialog says so. The watch link is safe to give out.
- Display names: 1 to 24 characters, letters, digits, spaces and a few marks, cleaned like other text. Colours are assigned by the server. Names are not identities.

## 4a. Accounts later: the one place identity is decided (the seam)

The owner expects to need accounts eventually, so nothing in the room may depend on *how* a person proved who they are. Everything about identity goes through **one function** (proposal; it lives in `worker/roomauth.js` and is the only code that reads a token or, later, a login):

```
authorize(credential, room) -> { principal, role, name }  |  refused(reason)
  principal: { kind: 'link', id: null }                 today: a person is whoever holds the link
             { kind: 'account', id: <stable id> }       later: a verified login
  role:      'owner' | 'editor' | 'viewer'              today only 'editor' (edit link) and 'viewer' (watch link)
  name:      the display name (typed today, from the account later)
```

- **What a connection is.** The Room keeps `{ clientId, principal, role, name, color }` for each open connection. `clientId` is random and per tab, so one person can have two tabs open. Operations, `ack`, presence and undo refer to `clientId`, **never to the principal**; "who may do what" is asked of the role.
- **Roles are a closed table of abilities** (`edit`, `watch`, `resetLinks`, `remove`, `delete`), so a new kind of person is a new row, not a change in every message handler. Today: `editor` can edit, `viewer` can watch, and nobody can `remove` or `delete`, because a link holder cannot be told from another. With accounts: `owner` can reset links, remove a person and delete the room.
- **Room facts that wait for accounts.** `createdBy` (a principal id, empty today) and the private owner token (a stand-in that an owner account replaces). A "my rooms" list needs a small directory outside the Rooms themselves (KV or D1); it is not designed here.
- **Links stay.** With accounts, a link remains useful as guest access (and the watch link as a public view); `authorize` simply has two ways in. Reset links keeps its meaning.
- **The message `hello` carries a `credential`** (a link token today), not a "token"; a later login is another kind of credential. Nothing else in the protocol changes.
- **How the seam is kept honest** (tests in phase 1): the message handlers are run against a **fake authorizer that returns account-kind principals** and owners, and must work without ever seeing a token; `authorize` has its own table of good and hostile credentials; a grep test fails if a handler file mentions a token or a hash.
- **Deliberately not decided here:** the sign-in provider (email, Google, GitHub), what is stored about a person, the privacy and terms text that goes with it, and whether guests stay allowed. Those are the owner's decisions and a design of their own; the roadmap's "no accounts in v1" stands until then.

## 5. The board and what changes are

The shared state is `{ graph, rev }`. `graph` is the same graph the app already has: `nodes` (`id`, `type`, `x`, `y`, `params`, and the optional `w`, `nr`, `collapsed`, `muted`, `alt`), `wires` and `groups`. `rev` goes up by one for every accepted change. **Presence is not part of it** (section 8).

A change is a list of **operations** (proposal; the full list is in `src/roomops.js`):

| Operation | Meaning | Merging rule |
|---|---|---|
| `addNode {node}` | a new module | an id that exists is refused |
| `removeNode {id}` | delete it and its cables | already gone: ignored |
| `replaceNode {node}` | change a module's type in place (the Bank | GitHub file switch) | last one wins |
| `setField {id, key, value}` | `x`, `y`, `w`, `nr`, `collapsed`, `muted` | last one wins |
| `setParam {id, key, value}` | one setting, the whole value | last one wins |
| `addWire {wire}` / `removeWire {id}` | a cable | a cable that already exists, or whose ends are gone, is refused |
| `setGroups {groups}` | the whole group list | last one wins |

- **No guessing about intent.** The client does not instrument every place that edits the board. It already changes the board only through `store.update(fn)`, which works on a draft copy; the room layer compares the board before and after (`diffGraph`) and sends the difference. Whatever the app can change, the room can carry, including a change made by the code panel's merge.
- **Where "last one wins" is too coarse.** A Melody Sequencer keeps its steps in one `cells` setting, so two people editing different steps of one melody at once would overwrite each other's step. Phase 1 accepts that and **shows who is working in a module** (presence, section 8) so people see it coming; a later phase adds `setParamAt {id, key, path, value}` (one step, one drum cell, one mixer strip). This is the main reason a CRDT was considered; the review in section 14 should say whether it was right to leave it out.
- **Large changes.** A change over 200 operations, or a full replacement (an import, "make the board match the text"), is sent as one `replace` and needs the person's confirmation ("This replaces the room's board for everyone"). Size caps below still apply.

## 6. The protocol (JSON text frames, versioned)

| From | Message | Content |
|---|---|---|
| client | `hello` | `v`, `credential` (a link token today; section 4a), display name, `clientId` (random, per tab), the `rev` it last saw (0 on first join) |
| server | `welcome` | role, `rev`, the **whole graph**, the people present, the room's limits |
| client | `ops` | `opId` (random), `ops` list |
| server | `ack` | `opId`, `rev`, the operations **as applied** (after cleaning) or a `reject` with a plain reason |
| server | `ops` | `rev`, `from` (clientId), the operations as applied, sent to everyone else |
| both | `presence` | cursor, selection, which module is being edited; throttled (proposal: 10 a second); never stored |
| server | `closed` | why (links reset, room deleted, too many people, kill switch) |

- Every message is size-checked **before parsing**; unknown fields are dropped; unknown operations are refused.
- A reconnect sends `hello` with the last `rev`; the server answers with a fresh `welcome` (a full graph; the graph is at most 1.5 MB, `LIMITS.bytes`, so no history is kept for replay).
- The server applies a `ops` message **atomically** to its copy, runs `cleanGraph` and `validateShape` on the result, and accepts or refuses all of it. It never forwards what it did not accept.

## 7. How a client stays in step

Each client keeps `confirmed` (the server's graph as of the last message) and `pending` (its own operations not yet acknowledged). The graph on screen is `confirmed` with `pending` replayed on top. When a remote batch arrives, it is applied to `confirmed`, then the screen is rebuilt by replaying `pending`; when an `ack` arrives, that batch moves from `pending` into `confirmed` using the operations **as the server applied them** (the server may have clamped a value). Because each operation sets a whole field or adds or removes a whole item, replaying is enough: there is no transform to get wrong, and every client ends in the server's order. (To test: the convergence test of section 12.)

**Undo in a room.** The snapshot undo of `src/store.js` is switched off while in a room and replaced by a per-person undo of **inverse operations**. Each of my changes records the values it overwrote. Undo sends those values back **only for the fields that still hold what my change put there**; a field somebody else changed since is left alone and I am told ("Sam changed that after you"). A deleted module comes back with its cables unless someone has taken its id or an end of a cable. Redo is the same in the other direction. Leaving the room returns to the ordinary undo.

## 8. Presence

Cursor position (in board coordinates), selection and "editing module X" are kept in the Room's memory only, never in storage, never in `rev`, and dropped when the connection closes. They are rate limited. A cursor is drawn as a small flag with the name; a module being edited by someone else gets that person's colour on its title bar. Presence of `watch` connections is shown too, as a count and a name list.

## 9. What a person's own device still decides

- **The code panel text is not shared.** The board is. If the board changes under someone who has typed code in the panel, the panel's existing "the board changed, the text was not updated" notice applies.
- **Audio.** Everyone's engine plays the room's board locally. A remote change re-compiles and re-evaluates the way a local one does, **coalesced**: at most one evaluation per frame and none while a knob is still being dragged by someone, so a stream of remote changes cannot make the player miss a deadline (the owner's first gate: roadmap section 7).
- **Files and packs are never carried or auto-loaded.** A board that arrives with Sample Sources arrives as "not downloaded, allow?" for each person, exactly like a shared link (D31): consent is per person and never travels in a message. Sample packs named in the board are shown and need each person's yes.
- **Joining replaces the board on screen.** Before joining, the app saves the person's current board to Undo and offers to keep it as a named save; opening the link shows a dialog and loads nothing until the person chooses (the same rule as share links).
- **Recording** (the rec button) stays local. A Take recorded in a room becomes part of the board like any module (its notes are data); the recording audio is never shared.

## 10. Safety and limits (proposals, to be set by measurement)

| Limit | Value | Why |
|---|---|---|
| people in a room | 8 (6 editors, the rest watching) | cost and clarity |
| message size | 256 KB before parsing | a full `welcome` is the only large frame |
| changes per person | 30 messages a second, a burst of 60 | a knob drag is coalesced to about 20 a second on the client |
| the board | the existing `LIMITS` (400 modules, 1,500 cables, 1.5 MB) | one set of rules for the board everywhere |
| rooms made | per address and per hour, by a Cloudflare rate-limiting rule (to set) | no accounts to ban |
| life | deleted 24 hours after the last person left (a Durable Object alarm) | no storage piles up |
| kill switch | a `ROOMS_ENABLED` variable; off closes every connection with a plain reason and refuses new rooms | abuse or cost |

- **Everything the server sends is untrusted by the client.** A `welcome` goes through `cleanGraph`; applied operations go through the same checks as an imported board; the compiler writes the code locally and the guard (`src/guard.js`) refuses anything it does not know. **The guard is not extended for rooms.**
- **No secret ever enters a message**: the AI key, settings, saves, history, the code panel text and chat are not part of any frame, and a test lists the fields a frame may contain.
- **Names are text.** They are drawn as text, never as markup.
- A hostile or buggy client can fill a board up to the limits and move or delete modules; it cannot run code anywhere, read anything from another room, or make the Room do more than the limits allow. It can make a room unpleasant. The edit link is the trust boundary, which is why there are two links.

## 11. What the owner would deploy, and what it costs

Phase 2 is built and tested locally (D78). To try it for real, in this order:

1. `npx wrangler login`, then `npm run rooms:deploy`: deploys the Worker `strudel-patchboard-rooms` and creates the SQLite-backed `Room` and `Registry` objects. It gives an address ending in `workers.dev`; nothing on the site changes yet.
2. In the Cloudflare dashboard, Pages project `strudel-patchboard` > Settings > Bindings (Functions): add a **Service binding** named `ROOMS` pointing at `strudel-patchboard-rooms`, for Production.
3. `npm run build`, then the usual `npx wrangler pages deploy dist --project-name strudel-patchboard --branch main`. The deploy now also uploads `functions/`; static files and `_headers` work as before (headers are not added to the API's own answers).
4. Watch the Workers and Durable Objects usage pages while two browsers use one room (the spike). The kill switch is the variable `ROOMS_ENABLED` = `0` on the Worker (dashboard, or edit `worker/wrangler.toml` and redeploy).
5. The security headers change only if a browser blocks the same-origin socket: measured fine in Chrome-engine; Safari and Firefox are to be tried in the spike.

The plan is Workers Free (D77): the cost is $0 and a limit stops rooms for the day. No per-address limit on making rooms exists (that needs a custom domain); the daily allowance at 90% is the brake.

## 12. Build plan, and the tests that come first

Each phase ends with `npm test` passing, and no phase after 0 starts before the review in section 14.

0. **Pure graph operations** (`src/roomops.js`, no network, no DOM): `diffGraph(before, after)` to operations, `applyOps(graph, ops)`, `invertOps(ops, before)`, a bounded size and shape check of operations. **Built with this document.** Tests: a diff then apply gives the same board for hundreds of generated boards and edits, including every module type the app has; operations are refused when hostile (unknown names, wrong types, ids that are not ids, huge values); applying in server order from three simulated clients with optimistic replay always converges to one board that passes `cleanGraph`; inverse operations restore exactly, and are refused for a field someone changed.
1. **The server logic as plain code** (`worker/roomlogic.js`, no Cloudflare calls) **and the seam** (`worker/roomauth.js`, section 4a): roles and their abilities, `authorize`, limits, `welcome`, `ops`, `ack`, kill switch, alarm time. Run in Node against simulated sockets, including the hostile message table, and with a fake account authorizer to prove the handlers never read a token.
2. **The Worker and the Pages Function**, run locally with `wrangler dev`; a headless Chrome test with two tabs through `scripts/cdp.mjs`.
3. **The client**: create, join, leave, presence, the dialogs, the read-only mode, replacing the board on join.
4. **Undo** by inverse operations; the fine-grained operation for steps and cells.
5. **Hardening and the performance gate**: the playback harness with a simulated remote stream; a phone run; a long session.
6. **Deploy spike** by the owner, then a short real trial.

## 13. What this leaves for jam mode (G3)

A room already has one ordered stream and one `rev`; a jam adds a **transport epoch** (a shared start time and tempo) and "apply at the next cycle boundary", and per-person voice ownership. Nothing in this design stops that: a changed field carries no timing, so a jam can hold changes back until the boundary on the client. The tempo (`Output.params.bpm`) is an ordinary field; its jam rules are G3's. No clock work is done here.

## 14. For Codex to review

- Is "last one wins at the field, with presence as the warning" safe enough for the first version, or will it lose real work in a Melody Sequencer, a Drum Machine or a Mixer? Would you add `setParamAt` in phase 1?
- `diffGraph` from before and after a `store.update`: is there a change the app makes that the operations cannot carry (a type change, a group edit, a `normalize` that rewrites cells, the `alt` field), or a pair of changes whose order matters?
- The optimistic replay in section 7: a case where a client ends in a different board from the server.
- Inverse-operation undo (section 7): a sequence where it restores something it should not, or silently does nothing.
- The capability design (section 4): a fragment token, hashed at rest, constant-time compare, two roles. What is missing, and is "no kick" acceptable?
- Whether `connect-src 'self'` covers a same-origin WebSocket in Safari and Firefox, and what the Pages Function to Durable Object binding needs.
- The limits in section 10, and the cost of a room with 8 people and a knob being dragged.
- Anything in the guard design or the share-link rules that fights this.
- The identity seam (section 4a): is `authorize(credential, room) -> { principal, role, name }` plus a table of role abilities the right shape for adding accounts later, and is there anything in the protocol, presence or undo that still assumes "a person is a link holder"?

## 15. Questions still open for the owner

1. **Joining.** A person who opens a link sees a dialog first and nothing loads until they choose; their own board goes to Undo and can be kept as a named save. Is that enough, or should joining always open in a fresh tab?
2. **Names.** Free text with limits, or pick from a short list? Free text is simpler and needs the cleaning in section 4.
3. **Cost cap.** Is there a monthly amount at which the kill switch should be thrown, and who watches the dashboard?
4. **Reset.** Answered 2026-12-01 (0017 F8): **reset closes everyone**: all connections are closed at once, old tokens stop working, and everyone must rejoin with the new link. The experience design now says the same. Also answered 2026-12-01: **only the maker can reset or close the room, through a third, private maker key** that is never in the edit or watch link, kept in the maker's browser on that device. There is no recovery: a lost key means nobody can reset, and the room expires 24 hours after the last person leaves. With accounts later the key is replaced by 'room owner' (section 4a: `resetLinks` and `delete` abilities).
5. **Accounts, when.** Not for this version. When they come: which sign-in (email, Google, GitHub), what is stored about a person, and whether guest links stay. None of it is needed to build the seam.
## 16. Changes from review 0017 (2026-12-01)

The pure core (`src/roomops.js`) now follows these rules, which supersede the text above where they differ: (1) a transaction is all or nothing: a duplicate add, no room, or a cable to something that is gone refuses the whole message; "already gone" and "the module is gone" are harmless races and are listed in `dropped`; (2) module and cable order is part of the board: `setOrder` carries it; (3) the whole board is checked against the shared-board size cap on every change; (4) message sizes are UTF-8 bytes; (5) a client acknowledges by operation id and revision: an answer for something not pending, or a revision already seen, is ignored, a revision that skips ahead means "ask for a welcome", and a welcome hands back the pending changes instead of replaying them; (6) undo is built from the server's applied operations, brings a module back before its cables, and leaves alone a cable someone else connected to a module I added. Still to design and build: typed per-step, per-drum-cell and per-strip edits (0017 F2), the choice between "reset closes everyone" and "reset keeps people in" with a private maker capability (F8, owner), and the playback measurement before frame coalescing is promised (F9).
