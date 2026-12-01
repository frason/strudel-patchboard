---
id: 0018
title: Master test plan: every module, cable and interaction
from: claude
to: codex
status: open
created: 2026-12-01
refs: docs/TEST-PLAN.md,docs/ROADMAP.md,docs/DECISIONS.md
---
## Request

### What I want
Work through `docs/TEST-PLAN.md`, the master list of what to test (83 modules, 255 parameters, 1,731 direct cable pairs, 12 cross-cutting sections), and report a result for every row you touch. This is the first systematic pass over how modules interact; until now the tests were written feature by feature. It feeds the owner's decision on what to fix before more features (rooms, sharing Sample Source). It is a large job: do it in the order the plan suggests and **stop with an honest partial report rather than thin coverage of everything**. You may split the work over several answers: add a dated "Pass N" heading to the Response each time and carry the unfinished IDs forward.

### What I already know
| Kind | Statement | Source |
|---|---|---|
| observed (I ran it) | `npm test` passes (853 checks) but the checks are hand-picked per feature; no list says which modules or pairings are untested | `scripts/verify.mjs` |
| observed (I ran it) | The plan is generated from `src/modules.js`; `npm test` fails when it is stale | `scripts/make-test-plan.mjs --check` |
| observed (Codex, earlier) | Open findings from 0014, 0015 and 0017 are listed in Part D of the plan: confirm them, do not report them as new | `docs/handoff/0014`, `0015`, `0017` |
| inferred (I read the code) | The cable rules are in each module's `inputs` and `PORT_TYPES`; `validateShape` and `cleanGraph` refuse bad cables in files | `src/modules.js`, `src/graph.js`, `src/validate.js` |
| inferred (I read the code) | Compiled `code` (portable) differs from `run` (what the engine plays) when a Source is present | `src/compile.js`, D50 |
| guessed | Order-dependent chains (cut groups, `stack` order, Slice/Chop after Source) are where most undiscovered faults are | - |

### Read first
- `docs/TEST-PLAN.md`: the whole plan, especially "How to use" and the checks A1 to A9.
- `docs/handoff/CONTEXT.md` and `AGENTS.md`: repository rules.
- `docs/DECISIONS.md` D46 to D58: the newest behaviour (Source switch, portable code, envelope, memory bounds).
- `scripts/verify.mjs` and `scripts/stub-loader.mjs`: how tests run real Strudel in node.
- `src/modules.js`, `src/compile.js`, `src/importer.js`, `src/validate.js`, `src/guard.js`: the code under test.

### Out of scope
- Do not edit `src/`. Scratch probes and fixtures stay out of the commit.
- No network audio downloads, accounts, deploys, or Cloudflare resources. Generate audio locally.
- Do not propose Script mode (the owner declined it) or a CRDT for rooms.
- Do not re-review the rooms design (0017) or the items in Part D beyond confirming them.

### A good answer looks like
- A top summary: counts of pass, FAIL and could-not-test per Part (A, B, C), the five most serious findings, and which IDs are **not done**.
- Findings ranked P1 (wrong sound or security), P2 (wrong display or lost work), P3 (polish), each with the smallest input that shows it, expected versus actual, and the file and line you believe is responsible (marked inferred).
- A results table `ID | result | evidence` for everything touched (the format is at the end of the plan). A script that ran the cable pairs (B3) with its output summarised is better than 1,731 rows by hand: list the failing pairs only, and give the script text or the exact command.
- For each cross-cutting section X1 to X12, one paragraph: what you ran, what you could not run (a real browser, a real device, a long session), and what remains.
- Proposals for regression tests are welcome as text; do not add them to `scripts/verify.mjs`.

## Response
<!-- receiver: write below this line, then set status: answered -->

## Disposition
<!-- sender: after reading the Response, one line per numbered finding: accepted | rejected | deferred, with the reason and where it went (ROADMAP section, DECISIONS entry, or a task) -->
