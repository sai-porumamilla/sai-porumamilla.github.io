// Runs the origami solver off the main thread. Messages: load a pattern or a builder step list,
// set a target, grab a point, move and drop it, pause and resume. Frames go out about 60 times
// a second while the paper moves, then stop once it settles.
import { createSim, fromOps, patterns } from './solver.js';

const FRAME_MS = 16;
let sim = null, id = null, timer = 0, paused = false, last = 0, due = 0, held = null, grip = 0;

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
  const face = f.reduce((best, t) => (size(t) > size(best) ? t : best)), home = axes(P, face);
  return { face, home, from: home, to: home };
}
// The point p, fixed to the axes A, after A moves onto B.
function carry(p, A, B) {
  const local = A.basis.map(e => e.reduce((s, n, k) => s + n * (p[k] - A.o[k]), 0));
  return B.o.map((o, k) => o + local.reduce((s, n, i) => s + n * B.basis[i][k], 0));
}
// While a hand pulls, the triangle is free to move like the rest: the solver keeps the sheet in
// place then. Let go, and the triangle eases home from wherever the pull left it.
function steady(P) {
  if (!held) return P;
  if (!sim.stats().held) {
    held.from = axes(P, held.face);
    const mix = (u, v) => u.map((n, k) => n + (v[k] - n) * .12), { to, home } = held;
    const a = mix(to.o, home.o), at = i => mix(to.basis[i], home.basis[i]).map((n, k) => n + a[k]);
    held.to = axes([...a, ...at(0), ...at(1)], [0, 1, 2]);
  }
  for (let i = 0; i < P.length; i += 3) P.set(carry(P.subarray(i, i + 3), held.from, held.to), i);
  return P;
}
const reach = to => (held ? carry(to, held.to, held.from) : to);
function drop() {
  grip = 0;
  if (!sim?.stats().held) return;
  if (held) held.to = axes(steady(sim.positions.slice()), held.face);
  sim.drop();
}

function frame() {
  const stats = sim.stats();
  // slipped: which grab lost the paper, when the solver let go of it before the hand did
  postMessage({ type: 'frame', id, positions: steady(sim.positions.slice()), strain: sim.faceStrain(), stats, slipped: stats.held ? 0 : grip });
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
// Answers a hand at once instead of on the next beat.
function respond() {
  if (paused) return;
  if (timer) stop(); else last = performance.now() - FRAME_MS;
  due = performance.now();
  tick();
}

onmessage = ({ data: m }) => {
  if (m.type === 'load') {
    stop(); sim = null; id = m.id; grip = 0;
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
  else if (m.type === 'grab' && sim && m.id === id) { drop(); grip = m.grip; sim.grab(m.face, m.w, reach(m.to)); respond(); }
  else if (m.type === 'move' && sim && m.id === id) { sim.move(reach(m.to)); respond(); }
  else if (m.type === 'drop') { drop(); run(); }
  else if (m.type === 'pause') { paused = true; drop(); stop(); }
  else if (m.type === 'resume') { paused = false; run(); }
};
