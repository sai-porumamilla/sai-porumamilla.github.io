# Rehaul phase 3 (branch rehaul-phase-3, base cf918f3 = origin/main)

Goal: /studio/ becomes the K1 fold tree hub (bases -> bird base -> models, path lights up, viewport with model + crease pattern), from precomputed data. No engine in the browser. Sai: "go ahead with phase 3, PR when done."

## Throughput checkpoint
- One page, one writer: codex/gpt-6.3-astra (has Figma access to read K1; my Figma MCP needs re-auth). Deviation from sheet's claude for feature, reason: Figma access.
- Reviews: claude opus (code/a11y) + gemini (visual), both other families than the builder.

## Steps
- [x] Build (codex) merged ff to 2021b11; 12 nodes, lotus added under Blintz (Figma had 6 models)
- [x] Merge, build clean, 1 h1, screenshots 1440/390 look right. Server :4100 (bg be6dou4kg) up for reviewers
- [x] Reviews: gemini 18 (5 high: waterbomb mesh, swan, 1024 squeeze, 360 overlap, simulator copy); claude 0 blockers, 5 low-med + 4 nits (aria-expanded, aria-current, hash reset, two-sided faces, mountain 2.89:1). Lineage + Maekawa confirmed.
- [x] Fixes 4 commits (1c605da tip); I reviewed contact sheet + 1024/390 shots, reran behave: 18 ok, 0 errors
- [x] Pushed, PR #10 into main
