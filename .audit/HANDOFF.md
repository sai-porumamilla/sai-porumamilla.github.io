# Handoff: Sai's portfolio site

Written 2026-12-22. Start here in a new conversation. State below was checked that day.

## Where things stand

The five-phase "Paper Grooves" rebuild is finished, merged and live at https://sai-porumamilla.github.io. Nothing is in progress. Anything further needs a new request from Sai.

| Phase | What | PR |
|---|---|---|
| 1 | Shell, Home, R&D, About | #7 |
| 2 | Eight case studies | #8 (wrong base by mistake), then #9 into main |
| 3 | Studio fold tree | #10 |
| 4 | Freeform origami builder | #11 |
| 5 | 3D fold simulator | #12 |

- Repo: `/Users/saiporumamilla/Library/Mobile Documents/com~apple~CloudDocs/UC_FALL_2026/UI/sai-porumamilla.github.io`
- The checkout is on `main` at 9dc9512, level with `origin/main`. Branch from there.
- The only uncommitted thing is `.audit/` (this file, phase checklists, reference notes). Never `git add` it.

## Rules from Sai

- Commit, push, open PRs and merge only when Sai asks. Approval for one phase does not carry over.
- No attribution lines in commits or PR descriptions (no Co-Authored-By, no "Generated with").
- Any Opus subagent runs on `claude-opus-5-6`. The model sheet `~/.config/t3-pstack/models.md` already says so.
- Sai asked for poteto-mode and for subagents from several providers (Codex, Antigravity, OpenCode) where they help. Use T3 `delegate_task`. End those replies with a dispatch ledger.
- On phones, the builder's fold buttons stay below the paper.
- `/Users/saiporumamilla/Downloads/randy-the-otter-extension` is read-only.
- Never put Sai's personal details in requests to outside services.
- Keep slow checks short: split independent parts and run them in parallel, without dropping any.

## Facts to keep right in the copy

- GemiStudi won Best Use of Gemini API (RevUC 2025). Randy the Otter won Best Design Hack (SASEhack 2026). Highlight both equally.
- Pass It Back: Sai's teammates were Evan Soreefan and Jonathan Cheruiyot. It was a closed hackathon, so there is no Lions Services feedback and no demo to share.
- TripShot credit follows that repo's commit history.
- Sources for case-study claims: `.audit/reference/SOURCES.md`.

## How the site is built

Plain Jekyll on GitHub Pages: no build step, no dependencies. Merging to `main` deploys it.

- `_config.yml`: site links and the `sections` list behind the header and palette. `tests/` is excluded from the site.
- `_data/projects.yml`, `_data/rnd.yml`: project and experience entries.
- `_layouts/case-study.html`: case studies, one `<slug>/index.md` each, matched by `project:` in front matter.
- `assets/css/style.css`: shared tokens and shell. Each page adds its own file with `css: <page>`.
- `assets/js/site.js`: shared behavior, including `window.site.say` and `window.site.copy`.
- `.audit/reference/SHELL-API.md`: tokens and classes. One stale line: the crease viewer (`cv-*`) was removed in phase 3.

Studio code, all in `assets/js/studio/`:

| Page | Files |
|---|---|
| `/studio/` | `models.js` (7 models), `tree.js` |
| `/studio/builder/` | `flatfold.js` (fold engine), `builder-model.js` (steps, snapping, share links), `builder.js` (page) |
| `/studio/simulator/` | `solver.js` (physics), `sim-worker.js`, `paper-gl.js` (WebGL2), `simulator.js` (page), `strain-data.json` |

- The builder shares models in `#s=`. The simulator takes the same `#s=`, or `#p=waterbomb|miura|hypar`.
- Limits: 100 steps and 256 polygons per model; straight folds only.
- Solver and worker interface: `.audit/reference/PHASE5-CONTRACT.md`.
- The solver holds its fold ramp until the paper catches up. Removing that brings back tangled refolds.
- The hypar settles differently depending on fold direction, so the strain data records only the way up.

## Build and test

The local Jekyll lives in the old session's scratchpad, which a reboot can clear:

    S=/private/tmp/claude-501/-Users-saiporumamilla-Library-Mobile-Documents-com-apple-CloudDocs-UC-FALL-2026-UI-sai-porumamilla-github-io/04780d5d-06af-4b30-9baf-f956d5434d44/scratchpad
    $S/jbuild.sh "$PWD" /tmp/site-out
    python3 -m http.server 4317 -d /tmp/site-out

If it is gone, install Jekyll 4.4.1 into a new `GEM_HOME` with Homebrew Ruby (`/opt/homebrew/opt/ruby/bin`). GitHub Pages runs Jekyll 3.10 in safe mode, so avoid 4.x-only features and check the live site after a merge.

    node tests/flatfold.test.mjs
    node tests/solver.test.mjs                            # about 40 s
    node tests/builder.browser.mjs http://127.0.0.1:4317   # over 90 s
    node tests/simulator.browser.mjs http://127.0.0.1:4317
    node tests/strain-data.mjs                            # rewrites strain-data.json; should leave no diff

The browser tests need Chrome and playwright-core. The default path points into T3's 0.1.17 runtime; set `PLAYWRIGHT_CORE` if T3 has updated.

All of these passed on the phase 5 build. The simulator suite also passed on the live site.

## Known limits

- Not tried on a real phone.
- Paper can pass through itself in the simulator. The page says so.
- Complex builder models are often refused in 3D, with a message: 36 of 40 four-step models worked, 7 of 40 eight-step ones.
- The waterbomb and Miura stop at 99% folded.

## Optional next steps (offered, none requested)

Needs Sai:
- Screenshots for GemiStudi and SnapScheduli, and origami photos for a Studio gallery.
- A portrait: `photo:` in `_config.yml` is empty.
- Whether to keep the lotus. It is in the Studio tree but not in the Figma design; it stays unless Sai objects.

Site work:
- Figure captions; shrink the 300-470 KB images on the Vinyl and Portraits pages.
- TripShot's header buttons wrap at 1024 px.
- `README.md` leaves out Pass It Back, TripShot, the low-vision project and the Studio.
- Builder: save all branches, a printable step diagram, paper colors.

Cleanup:
- Done 2026-12-22: the `rehaul-phase-*` branches (local and remote), the `t3/*` branches and their 12 worktrees are deleted.
- Also deleted at Sai's request: the `claude/*` and `copilot/*` remote branches and two old test builds. The Copilot branch's unmerged work (tip 15d9c8e) is still viewable in closed PR #1.

## Figma

File "Portfolio redesign directions", key `ION68V7Gyb87fvnh7lcXPo`. Pages K (studio), L (simulator lab), M (builder). Claude's Figma connection needs signing in again; Codex had its own working one.
