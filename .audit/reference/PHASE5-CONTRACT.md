# Phase 5 contract: /studio/simulator/

Two writers work in parallel, each in its own worktree from main b50f770. A file has exactly one writer.

## Files
SOLVER worker owns:
- assets/js/studio/solver.js        pure ES module, no DOM. Runs in node and in a worker.
- assets/js/studio/sim-worker.js    module worker that wraps solver.js
- assets/js/studio/strain-data.json precomputed sweep for the strain lab
- tests/solver.test.mjs, tests/strain-data.mjs (regenerates the JSON)

PAGE worker owns:
- studio/simulator/index.html, assets/css/simulator.css
- assets/js/studio/simulator.js (page), assets/js/studio/paper-gl.js (renderer)
- tests/simulator.browser.mjs
- links: studio/index.html, studio/builder/index.html, assets/js/studio/builder.js, and small matching css

Nobody edits flatfold.js or builder-model.js. Import from them.

## solver.js
    patterns: { waterbomb, miura, hypar }   // each { name, v:[[x,y]], f:[[a,b,c]], c:{ 'a-b':'M'|'V'|'F' } }, a<b
    fromOps(ops) -> pattern plus { folded: Float64Array(3n) }   // ops as decoded by builder-model.js; throws SimError with a readable message if it can't be simulated
    createSim(pattern) -> sim
    sim.setTarget(p)      // 0 = flat sheet, 1 = fully folded. Eases there; never jumps.
    sim.advance(ms)       // integrates for at most about ms of wall time; returns true while still moving
    sim.positions         // Float32Array(3n), live
    sim.faceStrain()      // Float32Array(faces), engineering strain |dL|/L, worst edge of the face
    sim.stats()           // { target, fold, meanFoldDeg, maxStrain, settled }
A pattern from fromOps starts AT the folded state (target 1). Lowering the target eases it open.
z is up. The sheet is centred on the origin with coordinates roughly in [-1.2, 1.2].

## sim-worker.js (new Worker(url, { type: 'module' }))
    in:  { type:'load', id, pattern:'waterbomb'|'miura'|'hypar' }  or  { type:'load', id, ops:[...] }
         { type:'target', value }   { type:'pause' }   { type:'resume' }
    out: { type:'loaded', id, v, f, c, start }     // start = initial target: 0 for patterns, 1 for ops
         { type:'frame', id, positions, strain, stats }   // about 30 per second while moving, then silent once settled
         { type:'error', id, message }
Every out message echoes the id of the load it belongs to, so the page can drop stale frames.

## strain-data.json
    { waterbomb:{ creases, tris, sweep:[{ fold:0..100, meanFoldDeg, maxStrain }] }, miura:{…}, hypar:{…} }
fold in steps of 5. maxStrain is a fraction (0.0199 = 1.99%).

## URL hash
/studio/simulator/#p=miura   or   /studio/simulator/#s=<same share string the builder writes>
