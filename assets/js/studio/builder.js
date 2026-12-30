// The builder page: draws the paper, turns drags, clicks and keys into folds, and keeps the
// step strip, branches, previews and share link in step with one document (builder-model.js).
import { creasePattern, FoldError, MAX_STEPS } from './flatfold.js';
import {
  square, starts, build, encode, decode, normalize, newDoc, addStep, editStep, lineage,
  tryFold, snapGrab, snapFold, landmarks, caption, toFold, opKey,
} from './builder-model.js';
import { U, el, xy, outline, span, defs, sheet, tableShadow, peel, above, motion, flatFaces, stepFaces, frame, mix, viewBox, solid } from './builder-paper.js';

const root = document.querySelector('.builder');
const $ = s => root.querySelector(s);
const canvas = $('.b-canvas'), model = $('.b-model'), pattern = $('.b-pattern');
const film = $('.b-film'), reel = $('.b-reel');
const reduced = matchMedia('(prefers-reduced-motion: reduce)'), coarse = matchMedia('(pointer: coarse)');
const why = {
  'another layer is in the way': 'That fold would push paper through another layer. Try All layers, or fold the other way.',
  'nothing stays put: use Turn over': 'Nothing would stay put. To unfold a flap, pick Top layer. To flip the whole model, use Turn over.',
  'fold line misses the paper': 'That fold line misses the paper.',
  'fold line has no direction': 'Drag a little farther to make a fold.',
  'step no longer fits': 'That edit changes the step itself too much to replay.',
  'nothing to pick up there': 'Top layer folds the flap you pick up. Start the drag on a flap on the side that moves.',
  'too many layers to fold': 'That fold makes more layers than the builder can keep track of. Try Top layer, or fold fewer layers at once.',
  'too many steps': `A model holds at most ${MAX_STEPS} steps.`,
};

// A start's step list as a fresh document, which remembers the start it came from. A blank
// start's branch is just "Branch 1".
const fresh = key => ({ ...newDoc(key === 'blank' ? 'Branch 1' : starts[key].name, starts[key].ops.map(o => (o.flip ? o : normalize(o)))), start: key });
let doc = fresh('blank'), past = [], future = [];
let kind = 'V', layers = 'all', editing = null; // editing: the 0-based step being refolded
let full, st; // the whole branch, and the paper as shown
let drag = null; // what is picked up: { grab, to, slip, mode: 'drag' | 'click', moved, from, snap, op, result, error, marks, todo }
let air = null; // how it looks on the way: { base, grab, goal, off, key, lift, f, end: null | 'drop' | 'back' | 'nudge' }
let reeling = null; // the replay between steps: { pos, goal, playing }; doc.at is always the step it would rest on
let cursor = null, hover = null, mark = -1, view, from = null, yaw = -28, turn = 0;

const branch = () => doc.branches[doc.cur];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const foldLine = (p, d, cls) => el('line', {
  x1: (p[0] - d[0] * 4) * U, y1: -(p[1] - d[1] * 4) * U, x2: (p[0] + d[0] * 4) * U, y2: -(p[1] + d[1] * 4) * U, class: cls,
});

function say(msg, refused = false) {
  const out = $('.b-status');
  out.textContent = msg;
  out.classList.toggle('refused', refused);
}
function refuse(e) {
  if (!(e instanceof FoldError)) throw e;
  say(why[e.message] || e.message, true);
}

// ---------- Drawing ----------
// The canvas, bottom to top. `flat` always holds the committed paper as polygons. While paper
// moves, `flat` hides and `moving` draws instead, so nothing that moves can change the state.
const svgDefs = defs(), [flat, moving, hit, spark, over] = ['b-flat', 'b-moving', 'b-hit', 'b-spark', 'b-over'].map(c => el('g', { class: c }));
const camera = el('g', {}, [flat, moving, spark, over]);
canvas.replaceChildren(svgDefs, hit, camera); // `hit` stays out of the camera: touches belong to the paper at rest
const pixel = () => 1 / (canvas.getScreenCTM()?.a || 2); // SVG units per screen pixel
const dot = (v, r, cls, more) => el('circle', { cx: v[0] * U, cy: -v[1] * U, r: r * pixel(), class: cls, ...more });

function fit(polys) { // the square of paper the canvas shows
  const { cx, cy, w, h } = span(polys);
  return { cx, cy, half: Math.max(1.2, Math.max(w, h) * 1.34) / 2 };
}
// Show the canvas as if its viewBox were `v`. The real viewBox only changes in sync(), so
// pointer coordinates always belong to the paper at rest.
function look(v) {
  if (!v) { camera.removeAttribute('transform'); return; }
  const k = view.half / v.half;
  camera.setAttribute('transform', `translate(${view.cx * U} ${-view.cy * U}) scale(${k}) translate(${-v.cx * U} ${v.cy * U})`);
}
const mixView = (a, b, k) => Object.fromEntries(Object.keys(a).map(x => [x, a[x] + (b[x] - a[x]) * k]));

function renderFlat() {
  const corners = landmarks(st).filter(isCorner);
  flat.replaceChildren(tableShadow(st.polys), ...sheet(st.polys));
  // what a finger can pick up; the page scrolls from anywhere else
  hit.replaceChildren(el('path', { d: outline(st.polys) }), ...corners.map(v => dot(v, 24)));
}
const isCorner = v => st.polys.some(q => q.pts.some(w => dist(w, v) < 1e-6));
function renderOver() {
  const kids = [], px = pixel();
  if (reeling) { over.replaceChildren(); return; }
  if (drag) for (const v of drag.marks) { // where this corner could land, nearer ones stronger
    const near = Math.exp(-((dist(v, drag.to) / view.half / 0.55) ** 2));
    kids.push(dot(v, 3.5 + 2.5 * near, 'b-mark', { opacity: (0.4 + 0.6 * near).toFixed(3) }));
  }
  if (drag?.snap) {
    const { snap, op, result } = drag;
    kids.push(foldLine(op.p, op.d, 'b-line ' + (result ? kind : 'refused') + (snap.label === 'free' ? ' free' : '')));
    if (result) kids.push(dot(snap.land, 5, 'b-grab'), ...(snap.label === 'free' ? [] : [dot(snap.land, 9, 'b-land')]));
    else { // an × where it would have landed
      const [x, y] = [snap.land[0] * U, -snap.land[1] * U], r = 6 * px;
      const d = `M${x - r} ${y - r}L${x + r} ${y + r}M${x - r} ${y + r}L${x + r} ${y - r}`;
      kids.push(el('path', { d, class: 'b-x-edge' }), el('path', { d, class: 'b-x' })); // edged, to show on the red side too
    }
    $('.b-hint').textContent = result
      ? `${snap.label === 'free' ? 'Free fold' : 'Snaps ' + snap.label} · ${snap.angle.toFixed(1)}° · release to fold${coarse.matches ? '' : ', Esc cancels'}`
      : 'This fold won’t work: ' + (why[drag.error.message] || drag.error.message);
  } else {
    const blank = !full.steps.length && editing === null && !drag;
    if (blank) { // the first fold, suggested: bottom corner up to the top, along the diagonal
      kids.push(foldLine([0, 0], [1, 0], 'b-line b-suggest'), dot([0, -1], 16, 'b-cue'),
        el('text', { x: 24 * px, y: U + 5 * px, 'font-size': 14 * px, class: 'b-cue-label' }, ['Drag me']));
    }
    if (editing !== null && !branch().ops[editing].flip) { const o = branch().ops[editing]; kids.push(foldLine(o.p, o.d, 'b-line old')); }
    if (!drag) kids.push(...landmarks(st).filter(isCorner).map(v => dot(v, 3, 'b-handle' + (hover && dist(hover, v) < 1e-6 ? ' on' : ''))));
    $('.b-hint').textContent = drag ? `Rings mark the corners and midpoints it can fold to. ${coarse.matches ? 'Tap where it should land.' : 'Click where it should land, or press Esc.'}`
      : blank ? 'Step 1: drag the bottom corner up to the top corner. Folds snap to corners, midpoints and edges.'
        : `Drag a corner where it should land. It snaps to corners, midpoints, crease ends and edge-to-edge folds.${coarse.matches ? '' : ' Hold Shift to fold freely.'}`;
  }
  if (cursor && document.activeElement === canvas) kids.push(dot(cursor, 9, 'b-cursor'));
  over.replaceChildren(...kids);
}
function showMotion(m) {
  flat.style.visibility = m ? 'hidden' : '';
  moving.replaceChildren(...(m ? motion(m, svgDefs) : []));
}
let scene; // the 3D view's faces and framing, kept so orbiting can redraw them
function show3d(faces, framing = frame(faces)) {
  scene = { faces, framing };
  model.setAttribute('viewBox', viewBox(framing, yaw));
  model.replaceChildren(...solid(faces, yaw));
}
function rest() { // everything as committed
  air = reeling = from = null;
  canvas.classList.remove('holding');
  look(null); showMotion(null); renderOver();
  show3d(flatFaces(st.polys));
}

// ---------- Motion ----------
// One loop runs everything that moves and stops when nothing does.
let raf = 0, last = 0;
function wake() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } }
function tick(now) {
  const dt = Math.min(50, Math.max(0, now - last));
  last = now; raf = 0;
  const busy = [moveAir(dt), moveReel(dt), orbit(dt)]; // each one draws, and says if it has farther to go
  if (busy.some(Boolean)) raf = requestAnimationFrame(tick);
}
// The share of a gap to close in dt ms, so any motion can change its goal at any moment.
const ease = (dt, tau) => (reduced.matches ? 1 : 1 - Math.exp(-dt / tau));

function foldAt(land) { // the paper folded so the held corner lands there, or null if it can't
  const line = snapFold(air.base, air.grab, land, 0, { snap: false });
  if (!line) return null;
  try { return tryFold(air.base, normalize({ ...line.op, ...air.how })); } catch (e) { if (!(e instanceof FoldError)) throw e; return null; }
}
const shown = () => air.goal.map((x, i) => x + air.off[i]);
// Send the held corner somewhere new. It eases over only when what it follows changes: along
// the same free drag it stays exactly under the finger.
function steer(goal, key) {
  if (key !== air.key) { const at = shown(); air.off = at.map((x, i) => x - goal[i]); }
  Object.assign(air, { goal, key });
}
// A corner that is held but not folding strains a little toward `to`, if the paper lets it.
function strain(to, most) {
  const n = dist(to, air.grab), k = Math.min(most * view.half, n * 0.4) / (n || 1);
  const at = air.grab.map((x, i) => x + (to[i] - x) * k);
  return foldAt(at) ? at : [...air.grab];
}
function follow() {
  air.how = { kind, layers };
  const { snap, result, to } = drag;
  if (!snap) steer(strain([view.cx, view.cy], 0.12), 'held');
  else if (!result) steer(strain(to, 0.16), 'refused');
  else steer(snap.land, snap.label === 'free' ? 'free' : snap.land.join());
  wake();
}
function moveAir(dt) {
  if (!air) return false;
  if (drag?.todo.length) { feed(); renderOver(); }
  const { end } = air, slide = 1 - ease(dt, end ? 70 : 30);
  if (end === 'nudge') { // the blank sheet's corner lifts and drops, a few times
    air.t += dt;
    const up = Math.sin(Math.PI * air.t / 2600) ** 2;
    air.goal = [air.grab[0], air.grab[1] + 0.36 * up];
    air.lift = up;
    if (air.t > 2600 * 6) { rest(); return false; }
  } else air.lift += ((end ? 0 : 1) - air.lift) * ease(dt, end === 'back' ? 90 : end ? 75 : 55);
  air.off = air.off.map(x => x * slide);
  if (Math.hypot(...air.off) < 5e-4) air.off = [0, 0];
  const at = shown(), D = dist(at, air.grab), still = !Math.hypot(...air.off);
  const result = D < 2e-3 ? null : (still && drag?.result) || foldAt(at) || air.result; // between two legal folds, hold the last one
  air.result = result;
  const held = 0.72 * (1 - Math.exp(-D / 0.7)) * Math.min(1, air.lift);
  air.f = end === 'drop' ? air.f + (1 - air.f) * ease(dt, 95) : end === 'back' ? Math.min(air.f, 0.72 * (1 - Math.exp(-D / 0.7))) : held;
  if (end === 'drop' ? air.f > 0.997 && air.lift < 0.01 && still : end === 'back' && !result) { rest(); return false; }
  showMotion(result && peel(air.base, result, air.grab, at, air.lift, (from || view).half));
  const before = flatFaces(air.base.polys);
  if (!result) show3d(before);
  else {
    const step = result.steps.at(-1), faces = stepFaces(step, air.base.polys, air.f), room = frame([...before, ...faces]);
    show3d(faces, end === 'drop' ? mix(room, frame(flatFaces(step.after)), Math.min(1, (air.f - air.f0) / (1 - air.f0))) : mix(frame(before), room, Math.min(1, air.f * 4)));
  }
  if (from) { // the canvas moves on to the folded paper as the flap goes down
    from.k *= 1 - ease(dt, 60 + 160 * air.lift);
    look(mixView(view, from, from.k));
  }
  return !!end || !still || air.lift < 0.996 || !!drag?.todo.length;
}
// Released: the flap presses down from where it was, or springs back to where it came from.
function press(was) {
  Object.assign(air, { end: 'drop', f0: air.f });
  from = { ...was, k: 1 };
  look(was);
  // the new crease lights up once
  const { op: { p, d }, moving: pieces } = st.steps.at(-1), on = v => Math.abs(d[0] * (v[1] - p[1]) - d[1] * (v[0] - p[0])) < 1e-6;
  const ends = pieces.map(q => q.pts.filter(on)).filter(e => e.length > 1);
  spark.replaceChildren(el('path', { d: ends.map(e => `M${xy(e[0])}L${xy(e.at(-1))}`).join(''), class: 'b-flash' }));
  wake();
}
function letGo() {
  drag = null;
  if (!air) { rest(); return; }
  steer([...air.grab], 'back');
  air.end = 'back';
  renderOver();
  wake();
}

// ---------- Replay ----------
// Show the model part way through its steps: at 2.4, step 3 is 40% folded.
function showAt(pos) {
  const k = Math.min(Math.floor(pos), full.steps.length - 1), f = pos - k, step = full.steps[k];
  const before = k ? full.steps[k - 1].after : build([]).polys, faces = stepFaces(step, before, f);
  const m = above(faces, f), { cx, cy } = span([...m.stay, ...m.flap]), a = fit(before), b = fit(step.after);
  showMotion(m);
  look({ cx, cy, half: a.half + (b.half - a.half) * f * f * (3 - 2 * f) });
  show3d(faces);
}
const inStep = f => { const t = Math.min(1, f / 0.8); return t * t * (3 - 2 * t); }; // each step pauses before the next
function moveReel(dt) {
  if (!reeling) return false;
  const r = reeling, n = full.steps.length;
  if (r.playing) {
    r.t += dt / Math.max(350, Math.min(1000, 16000 / n)); // long models play faster
    if (reduced.matches) r.pos = Math.floor(r.t);
    else r.pos = Math.floor(r.t) + inStep(r.t % 1);
    if (r.t >= n) {
      Object.assign(r, { pos: n, goal: n, playing: false });
      if (doc.at !== n) { doc = { ...doc, at: n }; sync(); } // reduced motion gets here straight from the step before
    }
  } else if (r.goal !== undefined) r.pos += (r.goal - r.pos) * ease(dt, 90);
  if (r.goal !== undefined && Math.abs(r.goal - r.pos) < 0.003) { rest(); labelFilm(); return false; }
  const busy = r.playing || r.goal !== undefined;
  if (r.pos === r.drawn) return busy; // nothing new to draw: a zero-length frame, or reduced motion between steps
  film.value = r.drawn = r.pos;
  if (r.goal === undefined && Math.round(r.pos) !== doc.at) { doc = { ...doc, at: Math.round(r.pos) }; sync(); }
  showAt(r.pos);
  return busy;
}
// Settle on a whole step, folding or unfolding whatever lies between.
function goTo(k, pos = reeling?.pos ?? doc.at) {
  doc = { ...doc, at: k };
  render();
  if (pos !== k && !reduced.matches) { reeling = { pos, goal: k }; renderOver(); showAt(pos); wake(); }
  labelFilm();
}
const land = () => { if (reeling && reeling.goal === undefined) goTo(Math.round(reeling.pos)); };
function labelFilm() {
  const n = full.steps.length, k = doc.at;
  $('.b-replay').hidden = !n;
  film.max = n;
  film.step = reduced.matches ? 1 : 'any';
  if (!reeling) film.value = k;
  film.style.setProperty('--n', n || 1);
  film.setAttribute('aria-valuetext', k ? `Step ${k} of ${n}: ${caption(full.steps[k - 1])}` : `Start: the blank square, ${n} steps to go`);
  reel.textContent = reeling?.playing ? 'Pause' : 'Play';
}
// Its own query: reading `reduced.matches` every frame makes Chromium skip that object's change event.
matchMedia(reduced.media).addEventListener('change', () => { if (reeling || air?.end) rest(); labelFilm(); });
film.addEventListener('input', () => {
  const pos = +film.value;
  if (editing !== null || drag || air) { editing = null; render(); }
  reeling = { pos };
  if (reduced.matches) { goTo(Math.round(pos), Math.round(pos)); return; }
  renderOver(); labelFilm(); wake();
});
for (const type of ['change', 'pointerup', 'pointercancel']) film.addEventListener(type, land);
film.addEventListener('keydown', e => { // keys move by whole steps
  const by = { ArrowLeft: -1, ArrowDown: -1, PageDown: -1, ArrowRight: 1, ArrowUp: 1, PageUp: 1, Home: -Infinity, End: Infinity }[e.key];
  if (!by) return;
  e.preventDefault();
  editing = null;
  goTo(Math.max(0, Math.min(full.steps.length, doc.at + by)));
});
reel.addEventListener('click', () => {
  if (reeling?.playing) { delete reeling.playing; land(); return; }
  const n = full.steps.length, t = reeling?.pos ?? (doc.at < n && editing === null ? doc.at : 0);
  editing = null;
  doc = { ...doc, at: Math.round(t) };
  render();
  reeling = { pos: t, t, playing: true };
  renderOver(); labelFilm(); wake();
});

// ---------- Orbit ----------
function orbit(dt) { // `turn` is how many degrees are still to go, from a button or a flick
  if (!turn) return false;
  const by = Math.abs(turn) < 0.05 ? turn : turn * ease(dt, 130);
  yaw = (yaw + by + 540) % 360 - 180;
  turn -= by;
  show3d(scene.faces, scene.framing);
  return !!turn;
}
let spin = null; // a drag on the 3D view: { x, t, v } with v in degrees per ms
model.addEventListener('pointerdown', e => {
  if (e.button !== 0 || !e.isPrimary) return;
  turn = 0;
  spin = { x: e.clientX, t: e.timeStamp, v: 0 };
  model.setPointerCapture(e.pointerId);
});
model.addEventListener('pointermove', e => {
  if (!spin || !e.isPrimary) return;
  // the paper's near edge stays under the pointer
  const by = (e.clientX - spin.x) / (scene.framing.R * U * model.getScreenCTM().a) * 180 / Math.PI, dt = e.timeStamp - spin.t;
  spin = { x: e.clientX, t: e.timeStamp, v: dt > 0 ? spin.v * 0.4 + by / dt * 0.6 : spin.v };
  yaw = (yaw + by + 540) % 360 - 180;
  show3d(scene.faces, scene.framing);
});
model.addEventListener('pointerup', e => {
  if (!e.isPrimary) return;
  if (spin && !reduced.matches && e.timeStamp - spin.t < 60) turn = Math.max(-120, Math.min(120, spin.v * 130));
  spin = null;
  if (turn) wake();
});
for (const type of ['pointercancel', 'lostpointercapture']) model.addEventListener(type, e => { if (e.isPrimary) spin = null; });

function renderPattern() {
  const cp = creasePattern(st), last = st.steps.length, names = { M: 'mountain', V: 'valley', U: 'precrease' };
  pattern.replaceChildren(el('polygon', { points: square.map(xy).join(' '), class: 'b-edge' }),
    ...cp.map(c => el('line', { x1: c.a[0] * U, y1: -c.a[1] * U, x2: c.b[0] * U, y2: -c.b[1] * U, class: names[c.t] + (c.step === last ? ' newest' : '') })));
  const lines = new Set(st.creases.map(c => c.step)).size;
  $('.b-count').textContent = lines ? `${lines} crease line${lines > 1 ? 's' : ''}, as seen from the white side. The newest is drawn thicker.` : 'No creases yet.';
  pattern.setAttribute('aria-label', `Crease pattern, ${lines} crease line${lines === 1 ? '' : 's'}`);
}

function thumb(polys) {
  const vs = polys.flatMap(q => q.pts), xs = vs.map(v => v[0] * U), ys = vs.map(v => -v[1] * U);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), s = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0) * 1.15;
  const cx = (x0 + Math.max(...xs)) / 2, cy = (y0 + Math.max(...ys)) / 2;
  return el('svg', { viewBox: `${cx - s / 2} ${cy - s / 2} ${s} ${s}`, 'aria-hidden': 'true' }, sheet(polys).filter(e => e.tagName === 'polygon'));
}
let stripOf; // the branch the strip was built for, so replaying it only moves the highlight
function renderStrip() {
  if (stripOf === full) return;
  stripOf = full;
  const items = [{ k: 0, polys: build([]).polys, text: 'The blank square' },
    ...full.steps.map((s, i) => ({ k: i + 1, polys: s.after, text: caption(s) }))];
  $('.b-strip').replaceChildren(...items.map(({ k, polys, text }) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.at = k;
    const num = document.createElement('span'), t = document.createElement('span');
    num.className = 'b-n'; num.textContent = k ? String(k).padStart(2, '0') : 'Start';
    t.className = 'b-t'; t.textContent = text;
    b.append(num, thumb(polys), t);
    const li = document.createElement('li');
    li.append(b);
    return li;
  }));
}
function renderSteps() {
  renderStrip();
  const n = full.steps.length, k = doc.at, strip = $('.b-strip'), current = strip.querySelector(`[data-at="${editing !== null ? editing + 1 : k}"]`);
  strip.querySelector('[aria-current]')?.removeAttribute('aria-current');
  current?.setAttribute('aria-current', 'step');
  // keep the current step in view by scrolling the strip only, never the page under the pointer
  if (current && strip.scrollWidth > strip.clientWidth) strip.scrollLeft = current.offsetLeft - (strip.clientWidth - current.offsetWidth) / 2;
  // phones list every caption in the strip, so there the caption after "Step k of n" hides
  const [head, cap] = editing !== null ? [`Editing step ${editing + 1} of ${n}`, '']
    : k ? [`Step ${k} of ${n}`, ` · ${caption(full.steps[k - 1])}`] : n ? ['Start', ` · the blank square, ${n} steps to go`] : ['Step 1 · drag a corner to begin', ''];
  const capEl = document.createElement('span');
  capEl.className = 'b-step-cap'; capEl.textContent = cap;
  $('.b-step').replaceChildren(head, capEl);
  $('.b-step-note').textContent = editing !== null ? 'Fold again to replace this step. Later steps replay on top while they still fit; any that don’t stay on this branch.'
    : k < n ? `Folding now starts a new branch from here. Steps ${k + 1}–${n} stay on ${branch().name}.`
      : n ? '' : 'Try the bottom corner up to the top corner.';
  $('[data-act="edit"]').hidden = editing !== null || k === 0;
  $('.b-cancel-edit').hidden = editing === null;
  $('[data-act="last"]').hidden = editing !== null || k === n;
}
function renderBranches() {
  const lin = lineage(doc);
  $('.b-branches').replaceChildren(...doc.branches.map((b, j) => {
    const btn = document.createElement('button'), meta = document.createElement('span');
    btn.type = 'button';
    btn.dataset.branch = j;
    if (j === doc.cur) btn.setAttribute('aria-current', 'true');
    const { parent, at } = lin[j], n = b.ops.length;
    meta.textContent = [j === doc.cur && doc.at < n ? `at step ${doc.at} of ${n}` : `${n} step${n === 1 ? '' : 's'}`,
      parent >= 0 && (at ? `from step ${at} of ${doc.branches[parent].name}` : 'from the start')].filter(Boolean).join(' · ');
    btn.append(b.name, meta);
    const li = document.createElement('li');
    li.append(btn);
    return li;
  }));
  for (const x of root.querySelectorAll('[data-start]')) {
    if (x.dataset.start === doc.start) x.setAttribute('aria-current', 'true'); else x.removeAttribute('aria-current');
  }
}

function tools() {
  for (const x of root.querySelectorAll('[data-kind]')) x.setAttribute('aria-pressed', x.dataset.kind === kind);
  for (const x of root.querySelectorAll('[data-layers]')) x.setAttribute('aria-pressed', x.dataset.layers === layers);
}
// Bring everything that shows the document in line with it.
let ops; // the step list `full` was built from
function sync() {
  const b = branch();
  const simulator = $('.b-sim');
  simulator.hidden = !b.ops.some(op => !op.flip);
  simulator.hash = simulator.hidden ? '' : 's=' + encode(b.ops);
  if (ops !== b.ops) full = build(ops = b.ops);
  st = editing !== null ? build(b.ops.slice(0, editing)) : doc.at === b.ops.length ? full : build(b.ops.slice(0, doc.at));
  cursor = hover = null;
  view = fit(st.polys);
  canvas.setAttribute('viewBox', [view.cx - view.half, -view.cy - view.half, view.half * 2, view.half * 2].map(x => +(x * U).toFixed(3)).join(' '));
  spark.replaceChildren();
  renderFlat(); renderPattern(); renderSteps(); renderBranches(); labelFilm(); tools();
  $('[data-act="undo"]').disabled = !past.length;
  $('[data-act="redo"]').disabled = !future.length;
  const editBar = $('.b-editing');
  editBar.hidden = editing === null;
  editBar.firstElementChild.textContent = editing === null ? '' : `Editing step ${editing + 1}: fold again to replace it.`;
  const shown = editing !== null ? editing : doc.at;
  canvas.setAttribute('aria-label', `Paper, ${shown ? `after step ${shown} of ${full.steps.length}: ${caption(full.steps[shown - 1])}` : 'a blank square'}. ${new Set(st.polys.map(q => q.layer)).size} layers.`);
}
let touched = false; // the first press or key ends the "Drag me" hint for good
function render() {
  drag = reeling = null;
  sync();
  rest();
  if (full.steps.length || editing !== null || touched || reduced.matches) return;
  air = { base: st, grab: [0, -1], goal: [0, -1], off: [0, 0], how: { kind: 'V', layers: 'all' }, lift: 0, f: 0, t: 0, end: 'nudge' };
  wake();
}

// ---------- Document changes ----------
// The session (document and Undo/Redo stacks) in sessionStorage, so leaving for the 3D view
// and coming back keeps every branch. It is restored only when the address hash is exactly
// the current branch's share link, so any other link loads as it always has. Stored data is
// visitor input: anything that does not rebuild cleanly is ignored.
const SESSION = 'studio-builder-session';
function stash() {
  try { sessionStorage.setItem(SESSION, JSON.stringify({ doc, past, future })); } catch {}
}
function stored() {
  try {
    const s = JSON.parse(sessionStorage.getItem(SESSION));
    if (!s || !Array.isArray(s.past) || !Array.isArray(s.future)) return null;
    const seen = new Set();
    for (const d of [s.doc, ...s.past, ...s.future]) {
      if (!d || !Array.isArray(d.branches) || !Number.isInteger(d.cur) || d.cur < 0 || d.cur >= d.branches.length
        || !Number.isInteger(d.at) || d.at < 0 || d.at > d.branches[d.cur]?.ops?.length) return null;
      for (const b of d.branches) {
        if (!b || typeof b.name !== 'string' || !Array.isArray(b.ops)) return null;
        const link = encode(b.ops);
        b.ops = decode(link);
        if (!seen.has(link)) { seen.add(link); build(b.ops); }
      }
    }
    const link = new URLSearchParams(location.hash.slice(1)).get('s');
    return link && link === encode(s.doc.branches[s.doc.cur].ops) ? s : null;
  } catch { return null; }
}
function save() {
  const ops = branch().ops;
  history.replaceState(null, '', ops.length ? '#s=' + encode(ops) : location.pathname + location.search);
  stash();
}
function push(next) {
  past.push(doc);
  if (past.length > 200) past.shift();
  future = [];
  doc = next;
  save();
  render();
}
function commit(op) {
  try { tryFold(st, op); } catch (e) { refuse(e); return false; }
  if (editing !== null) {
    let res;
    try { res = editStep(doc, editing, op); } catch (e) { refuse(e); return false; }
    const i = editing;
    editing = null;
    push(res.doc);
    say(res.kept ? `Step ${res.from} no longer fits, so steps ${res.from}–${res.from + res.kept - 1} stay on ${res.on}. Your edit is on ${branch().name}.`
      : `Step ${i + 1} changed and every later step replayed.`);
  } else {
    const count = doc.branches.length, forking = doc.at < branch().ops.length, from = doc.at;
    push(addStep(doc, op));
    say(!forking ? '' : doc.branches.length > count ? `New branch: ${branch().name}, from step ${from}. The old branch is still in the list.`
      : `${branch().name} already folds this, so you’re on it now.`);
  }
  return true;
}
function load(hash) {
  const q = new URLSearchParams(hash.slice(1));
  if (Object.hasOwn(starts, q.get('start'))) return fresh(q.get('start'));
  if (!q.has('s')) return null;
  let ops;
  try { ops = decode(q.get('s')); } catch { say('That link doesn’t hold steps this builder can read, so here’s a blank square.', true); return fresh('blank'); }
  let paper = build([]), ok = 0;
  for (const o of ops) { try { paper = tryFold(paper, o); ok++; } catch (e) { if (!(e instanceof FoldError)) throw e; break; } }
  if (ok < ops.length) say(`Step ${ok + 1} of that link can’t be folded, so it stops at step ${ok}.`, true);
  return newDoc('Shared model', ops.slice(0, ok));
}

// ---------- Folding by hand ----------
const toPaper = e => {
  const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(canvas.getScreenCTM().inverse());
  return [q.x / U, -q.y / U];
};
const tol = e => (e?.pointerType === 'touch' ? 24 : 14) / (canvas.getScreenCTM().a * U); // px → paper units
function preview(e, snap = !e?.shiftKey) {
  const was = drag.snap;
  drag.snap = snapFold(st, drag.grab, drag.to, tol(e), { snap });
  drag.result = drag.error = null;
  if (drag.snap) {
    drag.op = normalize({ ...drag.snap.op, kind, layers });
    try { drag.result = tryFold(st, drag.op); } catch (err) { if (!(err instanceof FoldError)) throw err; drag.error = err; }
    if (e?.pointerType === 'touch' && drag.result && drag.snap.label !== 'free' && !(was && dist(was.land, drag.snap.land) < 1e-6) && !reduced.matches) navigator.vibrate?.(8);
  }
  if (!e) air.key = ''; // the keyboard cursor moves in jumps, so each one eases
  follow();
  renderOver();
}
// Every corner and midpoint this grab can fold to, found once per pick-up, a few ms per frame.
function survey() {
  drag.marks = [];
  drag.todo = landmarks(st).filter(v => dist(v, drag.grab) > 1e-6);
  feed();
}
function feed() {
  for (const end = performance.now() + 4; drag.todo.length && performance.now() < end;) {
    const v = drag.todo.pop(), { op } = snapFold(st, drag.grab, v, 0, { snap: false });
    try { tryFold(st, normalize({ ...op, kind, layers })); drag.marks.push(v); } catch (e) { if (!(e instanceof FoldError)) throw e; }
  }
}
function drop() {
  const d = drag, held = air, was = view;
  if (!d.snap) { say(why['fold line has no direction'], true); letGo(); return; }
  if (!commit(d.op)) { letGo(); return; }
  if (reduced.matches) return;
  const last = st.steps.at(-1);
  if (st.steps.length === held.base.steps.length + 1 && opKey(last.op) === opKey(d.op)) { air = held; press(was); }
  else goTo(doc.at, doc.at - 1); // an edited step has later ones on top, so show the last of those
}
function cancel() { if (drag) letGo(); }
function pickUp(at, e) {
  if (reeling) { rest(); labelFilm(); } // the replay jumps to its step, which is already in place underneath
  const grab = snapGrab(st, at, tol(e));
  if (!grab) { if (e?.pointerType !== 'touch') say('Start on the paper.', true); return false; }
  say('');
  // caught on its way back, the corner carries on from where it is
  const caught = (air?.end === 'back' || air?.end === 'nudge') && dist(air.grab, grab) < 1e-6 && { goal: shown(), lift: air.lift, f: air.f, result: air.result };
  if (!caught) rest();
  air = { base: st, grab, goal: [...grab], off: [0, 0], key: '', lift: 0, f: 0, end: null, ...caught };
  drag = { grab, to: at, slip: [0, 0], mode: 'click', moved: false };
  canvas.classList.add('holding');
  survey(); follow(); renderOver();
  return true;
}

canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0 || !e.isPrimary) return; // a second finger never takes over a fold
  cursor = null; // the keyboard cursor and focus ring are for keyboard use only
  canvas.classList.add('pointer');
  if (drag?.mode === 'click') return; // the second click drops on pointerup
  if (!pickUp(toPaper(e), e)) return;
  const at = toPaper(e);
  // the corner keeps its distance from the pointer, so picking it up doesn't nudge it
  Object.assign(drag, { mode: 'drag', from: [e.clientX, e.clientY], slip: [drag.grab[0] - at[0], drag.grab[1] - at[1]] });
  canvas.setPointerCapture(e.pointerId);
});
// Pages scroll by touch from anywhere but the paper (touch-action in builder.css). iOS Safari
// ignores touch-action inside an SVG, so a held corner stops the scroll here as well.
canvas.addEventListener('touchstart', e => { if (drag) e.preventDefault(); }, { passive: false });
canvas.addEventListener('pointermove', e => {
  if (!e.isPrimary) return;
  if (!drag) {
    const at = e.pointerType === 'touch' || reeling ? null : snapGrab(st, toPaper(e), tol(e));
    canvas.classList.toggle('can-grab', !!at);
    if ((at && isCorner(at) ? xy(at) : '') !== (hover ? xy(hover) : '')) { hover = at && isCorner(at) ? at : null; renderOver(); }
    return;
  }
  if (drag.mode === 'drag' && Math.hypot(e.clientX - drag.from[0], e.clientY - drag.from[1]) > 6) drag.moved = true;
  if (drag.mode === 'drag' && !drag.moved) return;
  aimAt(e);
});
const aimAt = e => { drag.to = toPaper(e).map((x, i) => x + drag.slip[i]); preview(e); };
canvas.addEventListener('pointerleave', () => { if (hover) { hover = null; renderOver(); } });
canvas.addEventListener('pointerup', e => {
  if (!drag || !e.isPrimary) return;
  if (e.button) { if (drag.mode === 'drag') cancel(); return; } // only the main button folds
  if (drag.mode === 'drag' && !drag.moved) { Object.assign(drag, { mode: 'click', slip: [0, 0] }); say('Picked up. Click where it should land.'); return; }
  aimAt(e);
  drop();
});
canvas.addEventListener('pointercancel', e => { if (e.isPrimary) cancel(); });
canvas.addEventListener('lostpointercapture', e => { if (e.isPrimary && drag?.mode === 'drag') cancel(); });
const keys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '[', ']', 'Enter', ' ', 'Escape']);
canvas.addEventListener('keydown', e => {
  if (!keys.has(e.key) || (e.key === 'Escape' && !drag)) return; // Shift alone, mid-drag, changes nothing
  canvas.classList.remove('pointer');
  if (reeling) { rest(); labelFilm(); }
  const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }, step = e.shiftKey ? 0.01 : 0.04;
  cursor ||= drag?.to || landmarks(st).at(-1); // starts on the lowest corner
  if (moves[e.key]) {
    const c = [view.cx, view.cy];
    cursor = cursor.map((x, i) => Math.max(c[i] - view.half, Math.min(c[i] + view.half, x + moves[e.key][i] * step)));
  } else if (e.key === '[' || e.key === ']') {
    const marks = landmarks(st);
    mark = (mark + (e.key === ']' ? 1 : marks.length - 1)) % marks.length;
    cursor = marks[mark];
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    if (drag) { drag.to = cursor; preview(null, true); drop(); return; }
    if (pickUp(cursor, null)) say('Picked up. Move the cursor to where it should land, then press Enter.');
  } else { // Escape, with something picked up
    say('Cancelled.');
    cancel();
    return;
  }
  e.preventDefault();
  if (drag) {
    drag.to = cursor;
    preview(null, true);
    if (drag.snap) say(drag.result ? `${drag.snap.label === 'free' ? 'Free fold' : 'Snaps ' + drag.snap.label}, ${drag.snap.angle.toFixed(1)} degrees` : $('.b-hint').textContent, !drag.result);
  } else renderOver();
});
canvas.addEventListener('focus', renderOver);
addEventListener('resize', () => { renderFlat(); renderOver(); });
for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => { touched = true; if (air?.end === 'nudge') rest(); });
canvas.addEventListener('blur', () => { canvas.classList.remove('pointer'); renderOver(); });

// ---------- Buttons ----------
const actions = {
  flip: () => { if (commit({ flip: true, text: 'Turn the model over' })) goTo(doc.at, doc.at - 1); },
  undo: () => { if (!past.length) return; future.push(doc); doc = past.pop(); editing = null; save(); render(); say('Undone.'); },
  redo: () => { if (!future.length) return; past.push(doc); doc = future.pop(); editing = null; save(); render(); say('Redone.'); },
  edit: () => {
    editing = doc.at - 1; render(); say(`Editing step ${editing + 1}. Fold again to replace it.`);
    canvas.scrollIntoView({ block: 'center', behavior: reduced.matches ? 'auto' : 'smooth' }); // the paper and the edit bar's Cancel
  },
  'cancel-edit': () => { editing = null; render(); say(''); },
  last: () => goTo(full.steps.length),
  copy: () => {
    save();
    if (window.site) window.site.copy(location.href, 'Link copied', 'Couldn’t copy. The link is in the address bar.');
  },
  'fold-file': () => {
    const name = branch().name, a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(toFold(full, name), null, 1)], { type: 'application/json' }));
    a.download = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.fold';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    if (window.site) window.site.say('Downloaded ' + a.download);
  },
};
root.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const { act, kind: k, layers: l, start, at, branch: j, view: tab, turn: by } = b.dataset;
  if (act) actions[act]();
  else if (by) { turn += +by; if (orbit(16)) wake(); }
  else if (k || l) {
    kind = k || kind; layers = l || layers;
    tools();
    if (drag) { survey(); if (drag.snap) preview(null); else { follow(); renderOver(); } } // still in hand
  }
  else if (start) { editing = null; push(fresh(start)); say(`${starts[start].name} loaded.`); }
  else if (at !== undefined) { editing = null; goTo(+at); }
  else if (j !== undefined) { editing = null; doc = { ...doc, cur: +j, at: doc.branches[+j].ops.length }; save(); render(); }
  else if (tab) {
    root.dataset.view = tab;
    for (const x of root.querySelectorAll('[data-view]:not(.builder)')) x.setAttribute('aria-pressed', x === b);
    renderFlat(); renderOver(); // sized in screen pixels, which a hidden canvas doesn't have
  }
});
window.addEventListener('hashchange', () => { const next = load(location.hash); if (next) { editing = null; push(next); } });
addEventListener('pagehide', stash); // leaving keeps the step being viewed, which folds alone don't save

const saved = stored();
doc = saved ? saved.doc : load(location.hash) || doc;
if (saved) { past = saved.past; future = saved.future; }
root.hidden = false; // before the first render, which measures the canvas
render();
if (location.hash) save();
