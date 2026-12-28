# Rehaul phase 4 (branch rehaul-phase-4, base ee6dd60 = origin/main after #10)

Goal: /studio/builder/ — fold-by-hand builder (Figma M1, M2 fork, M5 mobile) on the ported flatfold engine; test.mjs kept as its check. Share via URL. No 3D shaping (phase 5), no gallery (no backend). Sai: "Work on phase 4." Push/PR not yet approved.

## Throughput checkpoint
- One feature, one writer: claudeAgent/claude-opus-5-5 high (sheet: feature). Shared checkout on rehaul-phase-4.
- Engine prototype: scratchpad/sim/flatfold.mjs + test.mjs ("all checks pass" today).
- Only kite + blintz bases are reachable with straight folds; square/waterbomb need a collapse the engine can't do.
- Reviews: codex gpt (code/engine) + gemini (visual/UX).

## Steps
- [x] Build (claude) 4 commits d1a5900..4f0c588; engine byte-identical to prototype
- [x] My check: unit tests pass (15-step link 198 chars), build clean, tests/ not published, browser script all ok on my build. Server :4100 (python, detached) for reviewers
- [x] Reviews: codex done (2 high: refold keeps U / Maekawa break; top-layer moves wrong flap. med: 200-char link 7s; caption leak. low: decoder flags, dead replay field). Gemini done (3 high: blintz 3D exploded layers, viewBox not refit, nav aria-current; 7 med; 7 low).
- [x] Fixes 8 commits (tip 03e0fee); I reran unit, 71/71 browser, GPT fuzz: clean
- [x] Pushed, PR #11 merged — Sai approved: "push and merge the PR when done"
