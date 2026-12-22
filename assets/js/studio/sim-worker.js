// Runs the origami solver off the main thread. Messages are in PHASE5-CONTRACT: load a
// pattern or a builder step list, set a target, pause and resume. Frames go out about 30
// times a second while the paper moves, then stop once it settles.
import { createSim, fromOps, patterns } from './solver.js';

const FRAME_MS = 33;
let sim = null, id = null, timer = 0, paused = false, last = 0, due = 0;

function frame() {
  postMessage({ type: 'frame', id, positions: sim.positions.slice(), strain: sim.faceStrain(), stats: sim.stats() });
}
function tick() {
  timer = 0;
  const now = performance.now(), ms = Math.min(50, now - last); // after a stall, catch up slowly
  last = now;
  const moving = sim.advance(ms);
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
