// Runs the origami solver off the main thread. Messages are in PHASE5-CONTRACT: load a
// pattern or a builder step list, set a target, pause and resume. Frames go out about 30
// times a second while the paper moves, then stop once it settles.
import { createSim, fromOps, patterns } from './solver.js';

const FRAME_MS = 33;
let sim = null, id = null, timer = 0, paused = false, last = 0, due = 0, held = null;

// Nothing pins a builder model in space, so it turns as it opens. Hold its largest triangle
// where it started: the folded model and the open sheet then both lie flat.
function axes(P, [a, b, c]) {
  const at = i => [P[3 * i], P[3 * i + 1], P[3 * i + 2]], cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const unit = u => { const l = Math.hypot(...u); return u.map(n => n / l); };
  const o = at(a), e = unit(at(b).map((n, i) => n - o[i])), n = unit(cross(e, at(c).map((m, i) => m - o[i])));
  return { o, basis: [e, cross(n, e), n] };
}
function hold({ v, f }, P) {
  const size = ([a, b, c]) => Math.abs((v[b][0] - v[a][0]) * (v[c][1] - v[a][1]) - (v[b][1] - v[a][1]) * (v[c][0] - v[a][0]));
  const face = f.reduce((best, t) => (size(t) > size(best) ? t : best));
  return { face, start: axes(P, face) };
}
function steady(P) {
  if (!held) return P;
  const { o, basis } = axes(P, held.face), { start } = held;
  for (let i = 0; i < P.length; i += 3) {
    const local = basis.map(e => e[0] * (P[i] - o[0]) + e[1] * (P[i + 1] - o[1]) + e[2] * (P[i + 2] - o[2]));
    for (let k = 0; k < 3; k++) P[i + k] = start.o[k] + local[0] * start.basis[0][k] + local[1] * start.basis[1][k] + local[2] * start.basis[2][k];
  }
  return P;
}

function frame() {
  postMessage({ type: 'frame', id, positions: steady(sim.positions.slice()), strain: sim.faceStrain(), stats: sim.stats() });
}
function tick() {
  timer = 0;
  const now = performance.now(), ms = Math.min(50, now - last); // after a stall, catch up slowly
  last = now;
  let moving;
  try { moving = sim.advance(ms); } catch (e) { // the paper tangled or jammed: stop, and say so
    sim = null;
    postMessage({ type: 'error', id, message: e.message || String(e) });
    return;
  }
  frame();
  due = Math.max(due + FRAME_MS, performance.now()); // on a fixed beat, unless it fell behind
  if (moving) timer = setTimeout(tick, due - performance.now());
}
function run() {
  if (!sim || paused || timer) return;
  last = due = performance.now() - FRAME_MS;
  timer = setTimeout(tick, 0);
}
function stop() { clearTimeout(timer); timer = 0; }

onmessage = ({ data: m }) => {
  if (m.type === 'load') {
    stop(); sim = null; id = m.id;
    try {
      const p = m.ops ? fromOps(m.ops) : Object.hasOwn(patterns, m.pattern) ? patterns[m.pattern] : null;
      if (!p) throw new Error(`No pattern called ${m.pattern}.`);
      sim = createSim(p);
      held = m.ops ? hold(p, sim.positions) : null;
      postMessage({ type: 'loaded', id, v: p.v, f: p.f, c: p.c, start: m.ops ? 1 : 0 });
      frame();
      run();
    } catch (e) {
      postMessage({ type: 'error', id, message: e.message || String(e) });
    }
  } else if (m.type === 'target' && sim) { sim.setTarget(m.value); run(); }
  else if (m.type === 'pause') { paused = true; stop(); }
  else if (m.type === 'resume') { paused = false; run(); }
};
