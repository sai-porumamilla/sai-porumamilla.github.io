---
layout: case-study
title: Fold Simulator
description: Fold a square of paper by hand in the browser, then open it in 3D and see where the paper strains.
project: simulator
glance:
  - { k: Context, v: "Part of this site's origami Studio · December 2026" }
  - { k: Built with, v: "JavaScript, a web worker and WebGL2, with no libraries. Made with Claude Code and Codex." }
---

A crease pattern shows every fold in a model on one flat sheet. It doesn't show how the paper moves between flat and folded, or where it has to bend to get there.

## What you can do with it

- **Fold your own model.** In the [builder]({{ '/studio/builder/' | relative_url }}), drag a corner to where you want it and the paper folds. You can undo a step, edit it or branch from it, and the crease pattern draws itself.
- **Open it in 3D.** "Shape in 3D" sends the model to the [simulator]({{ '/studio/simulator/' | relative_url }}). A slider opens and closes the paper, and you can grab any point and pull. The sheet bends and shows where it strains.
- **Compare three known patterns.** The Waterbomb base, Miura-ori and Hypar come with charts of fold angle and strain.
- **Take it with you.** Copy a link that holds every step, or download a `.fold` file.

![The builder with a finished paper cup. The flat model is in the center, a 3D preview and the crease pattern are on the right, and thumbnails of all six steps run along the bottom above the Copy link, Download .fold and Shape in 3D buttons.](images/builder-cup.jpg){: width="1600" height="1450"}

## How the solver works

The sheet is split into triangles. Every edge is a stiff spring that tries to keep its length. Every edge shared by two triangles is also a hinge. Hinges on creases turn toward the fold angle you ask for, and hinges inside a panel try to stay flat. This is called a bar-and-hinge model. It follows work by Liu and Paulino, with Amanda Ghassaei's [Origami Simulator](https://origamisimulator.org/) as the reference.

The solver adds up the forces, moves each corner a little and repeats. Taking the Miura-ori from flat to 90% takes 24,192 of these steps. They run in a web worker, away from the page's own code, so the controls stay responsive. The worker sends about 60 frames a second and stops when the paper settles.

![The simulator with a Miura-ori at 50% fold. A zigzag sheet of orange parallelograms floats over a dark stage, next to its crease pattern and readouts of 89.0° average fold angle, 0.20% worst strain, 49 creases and 60 triangles.](images/miura-half-folded.jpg){: width="1600" height="1002"}

Strain is how much an edge has stretched or shrunk compared with its flat length. The Miura-ori peaks at about 0.2% when it settles at each point along the fold. The Hypar can't close without bending its panels, so it stalls at an average of 62.6° with 2.10% strain.

![The Hypar at 100% fold in Strain view. The saddle's panels run from pale green to orange, with the most strained panels in orange, above a scale from 0% to 2.5%.](images/hypar-strain.jpg){: width="1216" height="1122"}

## Two problems in the solver

### The next fold started too early

A builder model folds one step at a time. Its creases are soft springs, so they trail the angle they're aiming for. When an opened model folded back up, the solver started a step before the one under it had landed. The new step folded layers that weren't stacked yet, and the paper went the wrong way round.

A review found this with a six-step model. With the fix and its safety checks switched off, that model still reaches 1,974% strain and settles at an average of 395°. A crease is folded flat at 180°.

The solver now waits whenever a crease is more than 0.5 radians, about 29°, behind its step. The same model now peaks at 0.52% strain and closes at 178°. If a model still tangles or jams, the simulator stops and tells you.

### The Hypar couldn't pick a side

A folded Hypar is a saddle: two corners rise and two drop. The flat pattern is symmetric, so nothing in it says which two. The solver could balance between both answers. Without the fix, the Hypar at 50% settles with all four corners at the same height and 1.85% strain.

The fix gives each panel hinge a resting angle up to 0.001 radians away from flat. The offsets come from a fixed seed, so the result repeats. At 50%, two corners now rise, two drop and the strain falls to 1.38%.

## How it's tested

Three Node test files cover the code that doesn't need a browser. All pass as of December 2026.

- **Folding:** random folds are checked against Maekawa's and Kawasaki's theorems, two rules every flat-folded corner has to obey. Each sequence also has to replay exactly from its share link.
- **Solver:** the three patterns have to match angles and strains recorded from an earlier prototype. Builder models are opened, closed, opened and closed again, then shaken. In the last run, all 68 models that the solver accepted came back to the right shape.
- **Fold tree:** the four bases have to fold from flat without any edge changing length.

Separate browser scripts check the controls, rendering, charts and layout. They pass too. One of them caught a crease showing through the layer above it, which came from rounding in the 3D drawing and is now fixed.

## What the model leaves out

- The numbers come from a simplified simulation. They haven't been checked against real paper.
- There are no collision checks, so the paper can pass through itself.
- The builder makes one straight fold at a time. It can't do squash, petal or reverse folds.
- Many complicated models are refused in 3D, with a reason. In a test of 100 random models of each size, the solver accepted 81 with four folds and 3 with eight.

## How I used AI

AI coding agents wrote this code. Claude Code built the builder and the solver. Codex built the simulator page, including its 3D drawing and charts. They wrote the tests too. Codex and Gemini reviewed the work, and Codex found the refolding problem above. I gave the go-ahead for each part and made calls along the way, such as keeping the fold buttons below the paper on phones.
