# Rehaul phase 5 (branch rehaul-phase-5, base b50f770 = main after #11)

Goal: /studio/simulator/ — workbench (L1) + strain lab (L4) on the bar-and-hinge solver, and "Shape in 3D" from the builder.
Sai approved: "go ahead with phase 5, push and merge when done".

## Throughput checkpoint
- Blocking first step: the API contract (scratchpad/design/PHASE5-CONTRACT.md), written.
- Parallel: SOLVER (claude opus high) and PAGE (codex astra high, has Figma). Own worktrees, disjoint files.
- three.js dropped: ~100 triangles need only a depth buffer, so plain WebGL2. No download, no dependency.
- Not in scope: L2 crease editor, L3 embeds, GPU solver, collisions.

## Steps
- [x] PAGE (codex) and SOLVER (claude) merged
- [x] Integrated (98e87df): builder models held steady + white side up; 13/13 sim, builder, solver suites pass. Server :4100 up for reviewers
- [x] Reviews done: codex 3 (high: 6-step model tangles on refold), gemini 11 (2 high: hidden layers show through; strain view blank on low-strain patterns)
- [x] Fixers running: SOLVER (claude, worktree, solver files) + PAGE done (ac6e73e, 12 items). Then merge solver, run all suites, look, codex/gemini recheck of the two highs
- [x] Push, PR into main, merge, check live
- Note: codex wrote the page, so codex reviews only the solver; gemini covers the page.
- Sai: keep builder fold buttons below the paper on phones.
- Done: PR #12 merged 663e545
