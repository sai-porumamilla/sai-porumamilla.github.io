# Rehaul phase 1 (branch rehaul-phase-1, base 8e74e8f)

Goal: Paper Grooves shell + Home + Experience (R&D) + About; interim Studio page (fold tree comes in phase 3).

## Throughput checkpoint
- Blocking first steps: shell (layout, nav, tokens, style.css, page-css hook, stubs) → claudeAgent/claude-opus-5-5 high, worktree. Art export → codex/gpt-6.3-astra low, writes assets/img/home/ only.
- Independent workstreams (after shell merges + assets committed): Home (claude opus) · Experience /rnd/ (antigravity gemini-helium) · About + interim Studio (opencode muse-ember). Each in its own worktree.
- Shared mutable state: split by file. Each page owns assets/css/<page>.css; only the shell writes style.css. Home owns _data/*.yml; others read only.
- Smallest safe decomposition: 1 shell, then 3 page workers. Review: codex + one other family.

## Steps
- [x] Jekyll harness (scratchpad/jbuild.sh)
- [x] Case-study drafts (codex) → scratchpad/drafts (phase 2 input)
- [x] Drafts: Pass It Back role (Sai's commits) and Low-Vision TODOs resolved (closed hackathon, no feedback, no demo)
- [ ] TripShot Redesign draft + entry + cover (codex) — running. Home: TripShot is a 2nd featured wide card (mirrored), so the grid stays 2 featured + 6 sleeves
- [x] Shell (claude) merged 33c8037; Colorizing front-matter 404 fixed e8f76c0
- [ ] Home (claude, worktree) · Experience (agy gemini-helium, worktree; owns rnd.yml season/short/line) · About+Studio (opencode muse-ember, worktree) — running from e8f76c0
- [x] TripShot credit from commit history (Sai: all 39 commits; team of 3; no research/Figma split claimed)
- [x] About+Studio (opencode) merged 7e0a9bb · valley teal 8b507cb · Experience (agy) merged 2899440
- [x] Home (claude) merged; full build clean, 0 broken internal refs; home at 1440 checked in preview (matches design)
- [ ] Reviews running: codex gpt-6.3-astra (code/Pages compat/content) + agy gemini-helium (visual/responsive/a11y). Server on :4100 (bg bdekldksl) must stay up for them.
- [x] Reviews done: GPT 7 findings (4 reproduced), Gemini 5 (2 high: studio 360 overflow, home 1024 hero/feature crop)
- [x] Fixes (claude opus) 11 commits; re-verified: home 1024 one-line h1 + uncropped covers, About in nav, studio 360 card fits, H1>H2>H2
- [x] 320px footer overflow fixed e574c3e; all 6 pages scrollWidth==320
- [ ] Phase 1 done on rehaul-phase-1 (28 commits, not pushed). Waiting on Sai: push/PR. Next: phase 2 (case studies from drafts). Push/PR only when Sai asks.
- [x] Art export (codex) → committed 4b210a0
- [ ] Merge shell (assets already on branch)
- [ ] Home / Experience / About+Studio in parallel
- [ ] Merge, build, screenshot 1440 + 390
- [ ] Independent review (codex + gemini/opencode)
- [ ] Fix, final verify, report
