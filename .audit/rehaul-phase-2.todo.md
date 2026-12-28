# Rehaul phase 2 (branch rehaul-phase-2, base e574c3e = rehaul-phase-1 tip, PR #7 open)

Goal: a case-study page for all 8 projects in one gatefold layout; home cards link to them.
Contract: scratchpad/design/PHASE2-CONTRACT.md (one writer per file; pages set `project:`, no body h1).

## Throughput checkpoint
- Blocking first steps: none — contract fixed up front, so layout and pages run in parallel.
- Independent workstreams: layout+data (codex gpt, has Figma) · Randy+TripShot (claude) · GemiStudi+SnapScheduli (agy) · Pass It Back+Low-Vision (opencode). Each in its own worktree.
- Shared mutable state: projects.yml/palette only by layout worker; page folders disjoint.
- Smallest safe decomposition: 4 workers; merge layout first, then pages.

## Steps
- [x] 4 workers done, all merged (layout 888d586 last); home links all 8 case studies
- [x] Build clean, internal links OK, Randy page at 1440 looks right. Suspect: cover panel shows "Paper Grooves / A3" (internal name) — sent to reviewers
- [x] Reviews done: codex 5 (2 med), agy 7 (3 high: baked dog-ear in gatefold covers, tall vinyl images, Randy not pixelated)
- [ ] Fixes (claude opus, shared checkout) — 11 items running; then my browser re-check, push, PR base rehaul-phase-1
- [ ] Reviews (2 providers), fixes, verify
- [ ] Push + open PR (base rehaul-phase-1, stacked on #7) — Sai approved: "push it and open the PR when done"
