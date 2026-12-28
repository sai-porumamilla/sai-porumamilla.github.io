// Checks the fold tree's paper: node tests/tree.test.mjs
import assert from 'node:assert/strict';
import { stages, fold, lineage, locate } from '../assets/js/studio/tree-fold.js';

const steps = Array.from({ length: 101 }, (_, i) => i / 100);
const distance = (a, b) => Math.hypot(...a.map((n, i) => n - b[i]));
// The largest change in any facet's edge, as a share of its length on the sheet.
function stretch(name, t) {
  const { sheet, edges } = stages[name], points = fold(name, t);
  return Math.max(...edges.map(({ ends: [a, b] }) => Math.abs(distance(points[a], points[b]) / distance(sheet[a], sheet[b]) - 1)));
}

// The four bases are rigid folds: every facet keeps its three side lengths, so its angles too, all the way.
for (const name of ['square', 'waterbomb', 'kite', 'blintz']) {
  const worst = Math.max(...steps.map(t => stretch(name, t)));
  assert.ok(worst < 1e-9, `${name} stretches by ${worst}`);
  // It starts as the whole flat square and really folds.
  assert.ok(fold(name, 0).every(p => Math.abs(p[1]) < 1e-9), `${name} does not start flat`);
  assert.ok(Math.max(...fold(name, 1).map(p => p[1])) > 40, `${name} does not fold`);
  console.log(`${name}: worst edge change ${worst.toExponential(1)} over ${steps.length} steps`);
}
// The bird base is posed, but still close to real paper, between its poses too.
const bird = Math.max(...steps.map(t => stretch('bird', t)));
assert.ok(bird < 0.05, `the bird base stretches by ${bird}`);
console.log(`bird: worst edge change ${(bird * 100).toFixed(1)}%`);

const covered = ({ sheet, faces }) => faces.reduce((sum, face) => {
  const [a, b, c] = face.map(i => sheet[i]);
  return a ? sum + Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2 : sum;
}, 0);
for (const [name, stage] of Object.entries(stages)) {
  assert.ok(Math.abs(covered(stage) - 160000) < 100, `${name} covers ${covered(stage)} of the sheet`);
  let before;
  for (const t of steps) {
    const points = fold(name, t);
    assert.ok(points.flat().every(Number.isFinite), `${name} breaks at ${t}`);
    assert.ok(Math.abs(Math.min(...points.map(p => p[1]))) < 1e-9, `${name} leaves the floor at ${t}`);
    // No popping: a hundredth of a fold never moves a point far.
    if (before) assert.ok(Math.max(...points.map((p, i) => distance(p, before[i]))) < 20, `${name} jumps at ${t}`);
    before = points;
  }
  // Each shape starts exactly where its parent stopped.
  if (!stage.parent) continue;
  const parent = stages[stage.parent], end = fold(stage.parent, 1), start = fold(name, 0);
  stage.sheet.forEach((point, i) => {
    if (!point) return;
    const { face, mix } = locate(point, parent);
    const there = [0, 1, 2].map(k => face.reduce((sum, v, j) => sum + mix[j] * end[v][k], 0));
    assert.ok(distance(start[i], there) < 0.5, `${name} does not start as the ${stage.parent}`);
  });
}
assert.deepEqual(lineage('crane'), ['square', 'bird', 'crane']);
assert.deepEqual(lineage('kite'), ['kite']);
console.log('Fold tree geometry passes');
