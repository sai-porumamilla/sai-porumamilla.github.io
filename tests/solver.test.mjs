// Checks for the origami solver. Run: node tests/solver.test.mjs
// The random builder models run in worker threads, beside the rest.
import assert from 'node:assert/strict';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { createSim, fromOps, patterns, hingeAngle, SimError } from '../assets/js/studio/solver.js';
import { starts, build, landmarks, snapFold, normalize, tryFold, decode } from '../assets/js/studio/builder-model.js';
import { creasePattern, FoldError } from '../assets/js/studio/flatfold.js';

const finite = a => a.every(Number.isFinite);
const CYCLE_SEED = 4242, CYCLE_COUNT = 84, CYCLE_STEPS = 5;
// Seeded random step lists, drawn the way tests/flatfold.test.mjs draws its fuzz.
function randomModels(seed, count, steps) {
  const rand = () => (seed = 48271 * seed % 2147483647) / 2147483647, pick = a => a[Math.floor(rand() * a.length)];
  return Array.from({ length: count }, () => {
    let s = build([]); const list = [];
    for (let j = 0; j < steps; j++) {
      const marks = landmarks(s), snap = snapFold(s, pick(marks), pick(marks), 0.05);
      if (!snap) continue;
      const op = normalize({ ...snap.op, kind: pick(['M', 'V']), layers: pick(['all', 'top']) });
      try { s = tryFold(s, op); } catch (e) { if (!(e instanceof FoldError)) throw e; continue; }
      list.push(op);
    }
    return list;
  });
}
// Ease to each target in turn, sampling every frame: the worst strain seen, and the state it settles in.
function ease(sim, targets) {
  let worst = 0, frames = 0;
  const ends = targets.map(t => {
    sim.setTarget(t);
    while (sim.advance(20)) {
      const s = sim.stats();
      assert.ok(finite(sim.positions) && Number.isFinite(s.maxStrain), `NaN easing to ${t}`);
      worst = Math.max(worst, s.maxStrain);
      assert.ok(++frames < 20000, `never settles easing to ${t}`);
    }
    return sim.stats();
  });
  return { worst, ends };
}

// Every triangle's normal against the first: 0 when the sheet lies flat.
const normals = (p, x) => p.f.map(([a, b, c]) => {
  const u = [0, 1, 2].map(d => x[3 * b + d] - x[3 * a + d]), w = [0, 1, 2].map(d => x[3 * c + d] - x[3 * a + d]);
  const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], L = Math.hypot(...n);
  return n.map(d => d / L);
});
const flat = (p, x) => { const ns = normals(p, x); return Math.max(...ns.map(n => 1 - Math.abs(n[0] * ns[0][0] + n[1] * ns[0][1] + n[2] * ns[0][2]))); };

// A builder model opened, closed, opened and closed, then jerked back and forth and let
// go. Every time it settles it must be flat at 0 and in the engine's folded state at 1,
// with no tangle on the way; or the solver must stop it with a SimError.
function cycle(ops) {
  let p;
  try { p = fromOps(ops); } catch (e) { if (e instanceof SimError) return { refused: e.message }; throw e; }
  const sim = createSim(p), wrong = [];
  const tris = new Map(); p.f.forEach(t => t.forEach((a, e) => tris.set(`${a}>${t[(e + 1) % 3]}`, t[(e + 2) % 3])));
  const creases = Object.keys(p.c).filter(e => p.c[e] !== 'F').map(e => { const [a, b] = e.split('-').map(Number); return [tris.get(`${b}>${a}`), a, b, tris.get(`${a}>${b}`)]; });
  const angles = x => creases.map(([i, j, k, l]) => hingeAngle(x, i, j, k, l));
  const folded = angles(p.folded), foldedDeg = folded.reduce((s, a) => s + Math.abs(a), 0) / folded.length * 180 / Math.PI;
  let worst = 0, frames = 0;
  const frame = () => { const more = sim.advance(33); worst = Math.max(worst, sim.stats().maxStrain); return more; };
  const settle = t => {
    sim.setTarget(t);
    while (frame()) if (++frames > 20000) { wrong.push(`never settles at ${t}`); return; }
    const s = sim.stats(), off = Math.max(...angles(sim.positions).map((a, i) => { const d = a - t * folded[i]; return Math.abs(d - 2 * Math.PI * Math.round(d / (2 * Math.PI))); }));
    const right = off < 0.09 && (t ? Math.abs(s.meanFoldDeg - foldedDeg) < 2 : flat(p, sim.positions) < 1e-3 && s.meanFoldDeg < 0.5);
    if (!right || s.maxStrain > 5e-3) wrong.push(`at ${t}: ${s.meanFoldDeg.toFixed(1)}° (want ${t ? foldedDeg.toFixed(1) : 0}°), strain ${s.maxStrain.toFixed(4)}`);
  };
  try {
    for (const t of [0, 1, 0, 1]) settle(t);
    for (const t of [0.5, 0.2, 0.8, 0.1, 0.9, 0.4]) { sim.setTarget(t); for (let i = 0; i < 8; i++) frame(); }
    settle(0);
  } catch (e) { if (e instanceof SimError) return { guarded: e.message }; throw e; }
  return { wrong, worst };
}

// Five models that used to tangle on the way back up, the reviewer’s first, then
// seeded random ones. Workers a core take them one at a time.
const tangled = [
  'FgQ_1qCeZn87zgAAAAA_gAAAHgQ8kAAAAAAAAD8gAAA-wAAAAkAEzzPexengP9HV-nPjuV0MP_UjrHgf_98_uTHCwFMJOD4YAAA-GAAADD_4gHjU7lL9P9aTEZ1qatu-htRrPpc00wI_5NPwrNPwcz_P5CEcSIFM',
  'Hgg8gaYmMxRcBz8AAAA_AAAAGgQ_1qCeZn87zRoMP8agnmZ_O8wIP_-cayOMZDQ_6K-EGJ6-FA4_1zPsvpngeD_M8JXIZfLMv0AAAL6AAAA',
  'AD_Ul4-jJp7iv8Q9E2JISQ4KQAFd5Mp2PCK_ssPPO9yQ-Ag_3748ohgYsL_uaE3jput0Cj_7nVEY8yERv4Auvbo5tFAAP_2IUetcJJE_1k0dlOvxhAI_0pj-JGtBI7_cgjssyf5o',
  'FAQ_1qCeZn87zL-AAAAAAAAADD__9XKt7QvoP5_HsmnUIQA_IAAAPsAAAAo_5sNxtYXtAD_Rl2n2luItAEAI4iFVYpLCv9x_BmPRQuo',
  'Hgw8kAAAAAAAAAAAAAA_gAAACD_Ul4-jJp7gv8Q9E2JISQ4GP__My1Gk5Vg_snftDE_c3b8QAAA9gAAACD_zr5YL0GN5v6Yq4fE2AAYGQAZLn5uHn7G_zh6knq1zSr4Q8PE-EPDx',
].map(decode);
const cycled = [...tangled, ...randomModels(CYCLE_SEED, CYCLE_COUNT, CYCLE_STEPS)];

// 9. A hand on the paper, each check in its own worker.
const at = (sim, tri, w) => [0, 1, 2].map(k => tri.reduce((sum, j, q) => sum + w[q] * sim.positions[3 * j + k], 0));
const middle = sim => [0, 1, 2].map(k => sim.positions.reduce((sum, v, i) => (i % 3 === k ? sum + v : sum), 0) / (sim.positions.length / 3));
const rested = (p, t) => { const sim = createSim(p); sim.setTarget(t); sim.advance(Infinity); return sim; };
const pulled = (sim, face, w, to) => { let worst = 0; sim.grab(face, w, to); for (let i = 0; i < 125; i++) { sim.advance(16); worst = Math.max(worst, sim.stats().maxStrain); } return worst; };
const pulls = {
  // The held point follows as far as the paper gives, the sheet stays where it is, and once let
  // go it finds the shape it had.
  back() {
    for (const [name, p, t] of [['waterbomb', patterns.waterbomb, 0.6], ['miura', patterns.miura, 0.6], ['cup', fromOps(starts.cup.ops), 1]]) {
      const sim = rested(p, t), rest = sim.stats(), shape = sim.positions.slice(), home = middle(sim), tip = p.v.reduce((b, q, j) => (q[0] + q[1] > p.v[b][0] + p.v[b][1] ? j : b), 0);
      const face = p.f.findIndex(f => f.includes(tip)), w = p.f[face].map(j => (j === tip ? 0.8 : 0.1)), from = at(sim, p.f[face], w); // near a corner, not on it
      const to = [from[0], from[1], from[2] + 0.8], worst = pulled(sim, face, w, to), here = at(sim, p.f[face], w);
      assert.ok(here[2] - from[2] > 0.1, `${name}: the held point rises ${here[2] - from[2]}`);
      assert.ok(sim.stats().held && Math.abs(sim.stats().meanFoldDeg - rest.meanFoldDeg) > 1 && worst > 2 * rest.maxStrain && worst < 0.04, `${name} bends under a pull, strain ${worst}`);
      assert.ok(Math.hypot(...middle(sim).map((v, k) => v - home[k])) < 1e-4, `${name} stays where it is`);
      sim.drop(); sim.advance(Infinity);
      const off = Math.max(...p.f.flatMap(f => f.map((a, i) => Math.abs(
        Math.hypot(...[0, 1, 2].map(k => sim.positions[3 * a + k] - sim.positions[3 * f[(i + 1) % 3] + k])) - Math.hypot(...[0, 1, 2].map(k => shape[3 * a + k] - shape[3 * f[(i + 1) % 3] + k]))))));
      assert.ok(sim.stats().settled && !sim.stats().held && off < 1e-3 && Math.abs(sim.stats().meanFoldDeg - rest.meanFoldDeg) < 0.1, `${name} comes back: ${sim.stats().meanFoldDeg}°, was ${rest.meanFoldDeg}°`);
    }
  },
  // The folded hypar is bistable: a low corner pulled up pops it into its mirror shape, which
  // stays. A corner that is already up just comes back.
  pop() {
    const p = patterns.hypar, corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([x, y]) => p.v.findIndex(q => q[0] === x && q[1] === y));
    for (const t of [0.5, 0.7, 1]) for (const [which, pops] of [[Math.min, true], [Math.max, false]]) {
      const sim = rested(p, t), zs = () => corners.map(j => sim.positions[3 * j + 2]), was = zs(), rest = sim.stats();
      const c = corners[was.indexOf(which(...was))], face = p.f.findIndex(f => f.includes(c)), w = p.f[face].map(j => (j === c ? 1 : 0)), from = at(sim, p.f[face], w);
      pulled(sim, face, w, [from[0], from[1], from[2] + 1.2]); sim.drop(); sim.advance(Infinity);
      assert.ok(zs().every((z, i) => (Math.sign(z) !== Math.sign(was[i])) === pops), `hypar at ${t}: corners ${was} then ${zs()}`);
      assert.ok(Math.abs(sim.stats().meanFoldDeg - rest.meanFoldDeg) < 0.2, `hypar at ${t}: same fold either way`);
    }
  },
  // Violent random pulls, with the fold changing under them: the capped force never tangles it.
  wild(p, folds) {
    let seed = 11; const r = () => (seed = 48271 * seed % 2147483647) / 2147483647, far = () => [r() * 6 - 3, r() * 6 - 3, r() * 6 - 3];
    for (const t of folds) {
      const sim = rested(p, t); let worst = 0;
      for (let g = 0; g < 4; g++) {
        const a = r(), b = r() * (1 - a); sim.grab(Math.floor(r() * p.f.length), [a, b, 1 - a - b], far());
        for (let i = 0; i < 30; i++) { if (i % 3 === 0) sim.move(far()); if (i === 15) sim.setTarget(r()); sim.advance(16); worst = Math.max(worst, sim.stats().maxStrain); }
        if (g % 2) sim.drop();
      }
      sim.setTarget(0); while (sim.advance(1e9));
      assert.ok(worst < 0.05 && finite(sim.positions), `${p.name} at ${t}: strain reached ${worst}`);
      assert.ok(sim.stats().settled && flat(p, sim.positions) < 1e-3, `${p.name} opens flat after wild pulls`);
    }
  },
  // A model that tangles in the hand (this one does on its own, see 8) slips out of it, back as it was.
  slip() {
    const p = { ...fromOps(tangled[0]), stage: {} }, sim = createSim(p), was = sim.stats().meanFoldDeg;
    sim.grab(0, [1, 0, 0], at(sim, p.f[0], [1, 0, 0])); sim.setTarget(0);
    for (let i = 0; i < 2000 && sim.stats().held; i++) sim.advance(16);
    assert.ok(!sim.stats().held && Math.abs(sim.stats().meanFoldDeg - was) < 0.1 && sim.stats().maxStrain < 0.01, `slips free: ${sim.stats().meanFoldDeg}°, strain ${sim.stats().maxStrain}`);
  },
};
const pullJobs = [['back'], ['pop'], ['slip'], ...Object.values(patterns).map(p => ['wild', p, [0, 0.5, 1]]), ['wild', fromOps(starts.cup.ops), [0.5, 1]], ['wild', fromOps(tangled[3]), [1]]];

if (workerData?.pull || workerData?.cycle) {
  let clock = 0; globalThis.performance = { now: () => clock++ / 1e6 }; // never out of time: the same steps on any machine
}
if (!isMainThread && workerData.pull) {
  const [check, ...args] = workerData.pull;
  pulls[check](...args);
  parentPort.postMessage('ok');
} else if (!isMainThread && workerData.cycle) {
  parentPort.on('message', i => parentPort.postMessage({ i, r: cycle(cycled[i]) }));
} else if (!isMainThread) { // one random model: simulates within bounds, or refuses with SimError
  let p;
  try { p = fromOps(workerData.ops); } catch (e) {
    if (!(e instanceof SimError)) throw e;
    parentPort.postMessage({ refused: e.message });
  }
  if (p) {
    const { worst, ends } = ease(createSim(p), [0.5, 1, 0]);
    parentPort.postMessage({ worst, ends: ends.map(s => s.maxStrain), fold: ends.map(s => s.meanFoldDeg) });
  }
} else {
  const randomRuns = randomModels(23, 16, 4).map(ops => new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { ops } });
    w.once('message', resolve); w.once('error', reject);
  }));
  const handRuns = Promise.all(pullJobs.map(pull => new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { pull } });
    w.once('message', resolve); w.once('error', reject);
  })));
  const cores = availableParallelism();
  const cycleRuns = new Promise((resolve, reject) => {
    const out = []; let next = 0, done = 0;
    for (let k = 0; k < cores; k++) {
      const w = new Worker(new URL(import.meta.url), { workerData: { cycle: true } });
      const feed = () => (next < cycled.length ? w.postMessage(next++) : w.terminate());
      w.on('message', ({ i, r }) => { out[i] = r; if (++done === cycled.length) resolve(out); feed(); });
      w.once('error', reject); feed();
    }
  });
  const t0 = performance.now();

  // 1. the three patterns land where the prototype (after Liu & Paulino's MERLIN) did
  const proto = { // fold % → [mean fold °, max strain]
    waterbomb: { 25: [43.6, 0.000216], 50: [88.7, 0.000123], 75: [134.7, 0.000042], 90: [162.0, 0.000007] },
    miura: { 25: [37.4, 0.000951], 50: [89.1, 0.002001], 75: [141.7, 0.000981], 90: [165.2, 0.000382] },
    hypar: { 25: [22.2, 0.008178], 50: [38.7, 0.013759], 75: [51.5, 0.017891], 90: [58.3, 0.019860] }, // stalls: it can't close without bending its panels
  };
  const timing = [];
  for (const [name, ref] of Object.entries(proto)) {
    const sim = createSim(patterns[name]);
    for (const [pct, [deg, strain]] of Object.entries(ref)) {
      sim.setTarget(pct / 100); sim.advance(Infinity);
      const s = sim.stats();
      assert.ok(s.settled, `${name} settles at ${pct}%`);
      assert.ok(Math.abs(s.meanFoldDeg - deg) < 0.5, `${name} at ${pct}%: ${s.meanFoldDeg.toFixed(2)}°, prototype ${deg}°`);
      assert.ok(Math.abs(s.maxStrain - strain) < Math.max(0.05 * strain, 5e-5), `${name} at ${pct}%: strain ${s.maxStrain}, prototype ${strain}`);
    }
    const fresh = createSim(patterns[name]); fresh.setTarget(0.9);
    const t = performance.now(); fresh.advance(Infinity); const ms = performance.now() - t;
    timing.push(`${name} ${ms.toFixed(0)} ms, ${fresh.stats().steps} steps (${(fresh.stats().steps / ms).toFixed(0)}k steps/s)`);
  }

  // 2. flat stays flat at 0, and 0 → 0.9 → 0 comes back flat
  for (const [name, p] of Object.entries(patterns)) {
    const sim = createSim(p);
    assert.equal(sim.advance(1000), false, `${name} at rest when flat`);
    assert.ok(sim.positions.every((x, i) => i % 3 !== 2 || x === 0), `${name} starts flat`);
    sim.setTarget(0.9); sim.advance(Infinity);
    sim.setTarget(0); sim.advance(Infinity);
    const s = sim.stats();
    assert.ok(flat(p, sim.positions) < 1e-4 && s.meanFoldDeg < 0.5 && s.maxStrain < 1e-4, `${name} back flat: ${s.meanFoldDeg}°, ${s.maxStrain}`);
  }

  // 3. hinge gradients match finite differences, in random poses
  { let seed = 5; const r = () => (seed = 48271 * seed % 2147483647) / 2147483647 - 0.5, g = new Float64Array(12);
    let worst = 0;
    for (let t = 0; t < 500; t++) {
      const x = Float64Array.from({ length: 12 }, () => 2 * r());
      if (Number.isNaN(hingeAngle(x, 0, 1, 2, 3, g))) continue;
      for (let c = 0; c < 12; c++) {
        const h = 1e-6, xp = x.slice(), xm = x.slice(); xp[c] += h; xm[c] -= h;
        let d = hingeAngle(xp, 0, 1, 2, 3) - hingeAngle(xm, 0, 1, 2, 3); d -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
        worst = Math.max(worst, Math.abs(d / (2 * h) - g[c]) / (1 + Math.abs(g[c])));
      }
    }
    assert.ok(worst < 1e-6, `hinge gradient off by ${worst}`);
    // a valley seen from +z is positive
    assert.ok(hingeAngle([0, 0, 0, 1, 0, 0.3, 1, 1, 0, 0, 1, 0.3], 1, 0, 2, 3) > 0); }

  // 4. jerking the target between 0 and 1 never blows up
  for (const p of [...Object.values(patterns), fromOps(starts.cup.ops)]) {
    const sim = createSim(p);
    for (let i = 0; i < 300; i++) { sim.setTarget(i % 2); sim.advance(16); }
    assert.ok(finite(sim.positions), `${p.name} NaN after jerking`);
    assert.ok(sim.stats().maxStrain < 0.05, `${p.name} strain ${sim.stats().maxStrain} after jerking`);
    sim.setTarget(0.5); sim.advance(Infinity);
    assert.ok(finite(sim.positions) && sim.stats().settled && sim.stats().maxStrain < 0.03, `${p.name} settles after jerking`);
  }

  // 5. builder models start at the engine's folded state and ease open with little strain
  const inv = M => { const d = M[0] * M[4] - M[1] * M[3], a = M[4] / d, b = -M[1] / d, c = -M[3] / d, e = M[0] / d;
    return [a, b, -(a * M[2] + b * M[5]), c, e, -(c * M[2] + e * M[5])]; };
  const ap = (M, q) => [M[0] * q[0] + M[1] * q[1] + M[2], M[3] * q[0] + M[4] * q[1] + M[5]];
  const cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (const k of ['cup', 'kite', 'blintz']) {
    const st = build(starts[k].ops), p = fromOps(starts[k].ops), cp = creasePattern(st);
    // every paper point sits where the engine folded it
    const engineAt = q => { for (const poly of st.polys) { const o = poly.pts.map(w => ap(inv(poly.M), w));
      if (o.every((a, i) => Math.abs(cr(a, o[(i + 1) % o.length], q)) < 1e-9 || cr(a, o[(i + 1) % o.length], q) * Math.sign(cr(o[0], o[1], o[2])) > 0)) return ap(poly.M, q); } };
    p.v.forEach((q, j) => { const e = engineAt(q);
      assert.ok(Math.hypot(e[0] - p.folded[3 * j], e[1] - p.folded[3 * j + 1]) < 1e-9 && Math.abs(p.folded[3 * j + 2]) < 0.01, `${k} vertex ${j} starts where the engine has it`); });
    // creases match the engine's labels, and each folds the way its label says
    const tris = new Map(); p.f.forEach(t => t.forEach((a, e) => tris.set(`${a}>${t[(e + 1) % 3]}`, t[(e + 2) % 3])));
    let creases = 0;
    for (const [e, t] of Object.entries(p.c)) {
      const [a, b] = e.split('-').map(Number), m = [(p.v[a][0] + p.v[b][0]) / 2, (p.v[a][1] + p.v[b][1]) / 2];
      const seg = cp.find(s => { const u = [s.b[0] - s.a[0], s.b[1] - s.a[1]], L = Math.hypot(...u), w = [m[0] - s.a[0], m[1] - s.a[1]], tt = (w[0] * u[0] + w[1] * u[1]) / L / L;
        return Math.abs(u[0] * w[1] - u[1] * w[0]) / L < 1e-7 && tt > 0 && tt < 1; });
      assert.equal(seg.t === 'U' ? 'F' : seg.t, t, `${k} crease ${e}`);
      if (t === 'F') continue;
      const phi = hingeAngle(p.folded, tris.get(`${b}>${a}`), a, b, tris.get(`${a}>${b}`));
      assert.ok(Math.abs(phi) > 0.97 * Math.PI && Math.sign(phi) === (t === 'V' ? 1 : -1), `${k} crease ${e} (${t}) folded at ${(phi * 180 / Math.PI).toFixed(1)}°`);
      creases++;
    }
    assert.ok(creases >= 2, `${k} has folded creases`);
    const sim = createSim(p);
    assert.equal(sim.stats().target, 1);
    sim.advance(Infinity);
    const drift = Math.max(...p.v.map((_, j) => Math.hypot(sim.positions[3 * j] - p.folded[3 * j], sim.positions[3 * j + 1] - p.folded[3 * j + 1], sim.positions[3 * j + 2] - p.folded[3 * j + 2])));
    assert.ok(drift < 0.01, `${k} holds its folded state: drifts ${drift}`);
    const { worst, ends } = ease(sim, [0.5, 1, 0]);
    assert.ok(worst < 0.01, `${k} strain ${worst} easing to 0.5 and back`);
    assert.ok(ends[1].meanFoldDeg > 170 && ends[1].maxStrain < 1e-3, `${k} folds back up`);
    assert.ok(ends[2].meanFoldDeg < 0.5 && flat(p, sim.positions) < 1e-4, `${k} opens flat`);
  }
  // refusals are SimErrors with a sentence a visitor can read
  for (const ops of [[], starts.kite.ops.slice(0, 2)]) assert.throws(() => fromOps(ops), e => e instanceof SimError && /fold the paper/.test(e.message));
  assert.throws(() => fromOps([{ p: [5, 0], d: [0, 1], side: -1 }]), e => e instanceof SimError && /don’t fold/.test(e.message));

  // 6. random builder models: within bounds, or a SimError
  const random = await Promise.all(randomRuns);
  let simulated = 0;
  random.forEach((r, i) => {
    if (r.refused) { assert.match(r.refused, /^[A-Z].*\.$/, `model ${i} refusal reads as a sentence`); return; }
    simulated++;
    assert.ok(r.worst < 0.1, `model ${i}: strain reached ${r.worst}`);
    assert.ok(r.ends.every(s => s < 5e-3), `model ${i} settles unstrained: ${r.ends}`);
    assert.ok(r.fold[2] < 0.5, `model ${i} opens flat: ${r.fold[2]}°`);
  });
  assert.ok(simulated >= random.length / 2, `only ${simulated} of ${random.length} random models simulate`);

  // 7. builder models fold, open and fold again: right where they settle, or stopped
  const cycles = await cycleRuns;
  tangled.forEach((_, i) => assert.ok(!cycles[i].refused && !cycles[i].guarded, `model ${i}, which used to tangle, simulates: ${cycles[i].refused || cycles[i].guarded}`));
  let cycledOk = 0, guarded = 0;
  cycles.forEach((r, i) => {
    if (r.refused) return;
    if (r.guarded) { guarded++; assert.match(r.guarded, /^[A-Z].*\.$/, `model ${i} stops with a sentence`); return; }
    assert.ok(r.wrong.length === 0 && r.worst < 0.05, `cycled model ${i}: ${r.wrong.join('; ')}, strain reached ${r.worst}`);
    cycledOk++;
  });
  assert.ok(cycledOk + guarded >= 60, `only ${cycledOk + guarded} cycled models simulate`);

  // 8. a fold the paper can't make stops with a SimError instead of settling wrong: the cup
  //    with its steps in reverse order jams, the reviewer's model with every step at once tangles
  { const cup = fromOps(starts.cup.ops), review = fromOps(tangled[0]);
    for (const [p, why] of [[{ ...cup, stage: Object.fromEntries(Object.entries(cup.stage).map(([e, s]) => [e, cup.stages - 1 - s])) }, /jammed/], [{ ...review, stage: {} }, /tangled/]]) {
      const sim = createSim(p);
      assert.throws(() => { for (const t of [0, 1, 0]) { sim.setTarget(t); while (sim.advance(1e9)); } }, e => e instanceof SimError && why.test(e.message) && /^[A-Z].*\.$/.test(e.message));
    } }

  await handRuns; // 9. the pulls above

  console.log(`all checks pass in ${((performance.now() - t0) / 1000).toFixed(1)} s (${simulated}/${random.length} random models simulate, the rest refuse; ${cycledOk} of ${cycledOk + guarded} models fold, open and fold again cleanly, ${guarded} stopped)`);
  console.log('0 → 90%: ' + timing.join('; '));
}
