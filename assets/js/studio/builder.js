// The builder page: draws the paper, turns drags, clicks and keys into folds, and keeps the
// step strip, branches, previews and share link in step with one document (builder-model.js).
import { pose, heights, creasePattern, FoldError, MAX_STEPS } from './flatfold.js';
import {
  square, starts, build, encode, decode, normalize, newDoc, addStep, editStep, lineage,
  tryFold, snapGrab, snapFold, landmarks, caption, toFold,
} from './builder-model.js';

const root = document.querySelector('.builder');
const $ = s => root.querySelector(s);
const canvas = $('.b-canvas'), model = $('.b-model'), pattern = $('.b-pattern');
const NS = 'http://www.w3.org/2000/svg', U = 100; // SVG units per paper unit
const FRONT = '#ff633c', BACK = '#f4ecd6';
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
let drag = null; // { grab, to, mode: 'drag' | 'click', moved, from, snap, op, result, error }
let cursor = null, mark = -1, anim = 0, view, yaw = -28;

const branch = () => doc.branches[doc.cur];
const el = (name, attrs = {}, kids = []) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
};
const xy = v => `${+(v[0] * U).toFixed(2)},${+(-v[1] * U).toFixed(2)}`;
const sheet = (polys, extra = '') => [...polys].sort((a, b) => a.layer - b.layer)
  .map(q => el('polygon', { points: q.pts.map(xy).join(' '), class: (q.up ? 'front' : 'back') + extra }));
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
function renderPaper() {
  const kids = [], px = 1 / (canvas.getScreenCTM()?.a || 2); // SVG units per screen pixel
  const dot = (v, r, cls) => el('circle', { cx: v[0] * U, cy: -v[1] * U, r: r * px, class: cls });
  if (drag?.snap) {
    const { snap, op, result } = drag;
    if (result) {
      kids.push(...sheet(result.polys), ...sheet(result.steps.at(-1).moving, ' ghost'));
    } else kids.push(...sheet(st.polys));
    kids.push(foldLine(op.p, op.d, 'b-line ' + (result ? kind : 'refused')), dot(drag.grab, 5, 'b-grab'));
    if (result) kids.push(dot(snap.land, 7, 'b-land'));
    else { // an × where it would have landed
      const [x, y] = [snap.land[0] * U, -snap.land[1] * U], r = 6 * px;
      kids.push(el('path', { d: `M${x - r} ${y - r}L${x + r} ${y + r}M${x - r} ${y + r}L${x + r} ${y - r}`, class: 'b-x' }));
    }
    $('.b-hint').textContent = result
      ? `${snap.label === 'free' ? 'Free fold' : 'Snaps ' + snap.label} · ${snap.angle.toFixed(1)}° · release to fold${coarse.matches ? '' : ', Esc cancels'}`
      : 'This fold won’t work: ' + (why[drag.error.message] || drag.error.message);
  } else {
    kids.push(...sheet(st.polys));
    const blank = !full.steps.length && editing === null && !drag;
    if (blank) { // the first fold, suggested: bottom corner up to the top, along the diagonal
      kids.push(foldLine([0, 0], [1, 0], 'b-line b-suggest'), dot([0, -1], 16, 'b-cue'),
        el('text', { x: 22 * px, y: U + 5 * px, 'font-size': 13 * px, class: 'b-cue-label' }, ['Drag me']));
    }
    if (editing !== null && !branch().ops[editing].flip) { const o = branch().ops[editing]; kids.push(foldLine(o.p, o.d, 'b-line old')); }
    if (drag) kids.push(dot(drag.grab, 5, 'b-grab'));
    else kids.push(...landmarks(st).filter(v => st.polys.some(q => q.pts.some(w => Math.hypot(w[0] - v[0], w[1] - v[1]) < 1e-6))).map(v => dot(v, 3, 'b-handle')));
    $('.b-hint').textContent = drag ? (coarse.matches ? 'Picked up. Tap where it should land.' : 'Picked up. Move to where it should land and click, or press Esc.')
      : blank ? 'Step 1: drag the bottom corner up to the top corner. Folds snap to corners, midpoints and edges.'
        : `Drag a corner where it should land. It snaps to corners, midpoints, crease ends and edge-to-edge folds.${coarse.matches ? '' : ' Hold Shift to fold freely.'}`;
  }
  if (cursor && document.activeElement === canvas) kids.push(dot(cursor, 9, 'b-cursor'));
  canvas.replaceChildren(...kids);
}

// Perspective view of faces with heights (z), lit from above; screen y points down.
function project(faces, { elev = 40, D = 7 } = {}) {
  const cy = Math.cos(yaw * Math.PI / 180), sy = Math.sin(yaw * Math.PI / 180);
  const ce = Math.cos(elev * Math.PI / 180), se = Math.sin(elev * Math.PI / 180);
  const L = [-0.3, -0.7, 0.65], ln = Math.hypot(...L);
  const area = pts => pts.reduce((s, a, i) => { const c = pts[(i + 1) % pts.length]; return s + a[0] * c[1] - a[1] * c[0]; }, 0);
  return faces.map(f => {
    const P = f.pts.map(([x, y, z]) => {
      const x1 = x * cy - y * sy, y1 = x * sy + y * cy, depth = y1 * ce - z * se, k = D / (D + depth);
      return [x1 * k, -(y1 * se + z * ce) * k, depth];
    });
    const [p0, p1, p2] = f.pts, u = [0, 1, 2].map(i => p1[i] - p0[i]), v = [0, 1, 2].map(i => p2[i] - p0[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    // a sheet lying flat gets full light, so the cream side reads as paper; tilted flaps darken
    const light = Math.min(1, 0.6 + 0.62 * Math.abs(n[0] * L[0] + n[1] * L[1] + n[2] * L[2]) / (Math.hypot(...n) || 1) / ln);
    const ref = f.ref || f.pts;
    const same = Math.sign(area(P)) === Math.sign(area(ref.map(q => [q[0], -q[1]]))); // mirrored: we see the other side
    return { pts: P, depth: P.reduce((s, q) => s + q[2], 0) / P.length, layer: f.layer, up: same ? f.up : !f.up, moving: f.moving, light };
  }).sort((p, q) => (!p.moving && !q.moving ? p.layer - q.layer : q.depth - p.depth));
}
const shade = (hex, k) => '#' + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
const flatFaces = s => { const z = heights(s.polys);
  return s.polys.map(q => ({ pts: q.pts.map(v => [v[0], v[1], z.get(q.layer)]), up: q.up, layer: q.layer, moving: false })); };
// A square viewBox around points, padded, no smaller than `least` paper units across.
function fit(points, pad, least) {
  const xs = points.map(v => v[0]), ys = points.map(v => v[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const s = Math.max(least, (Math.max(...xs) - Math.min(...xs)) * pad, (Math.max(...ys) - Math.min(...ys)) * pad) * U;
  return { box: `${cx * U - s / 2} ${cy * U - s / 2} ${s} ${s}`, cx, cy, half: s / U / 2 };
}
const projected = faces => project(faces).flatMap(f => f.pts);
const svgPts = pts => pts.map(v => `${+(v[0] * U).toFixed(2)},${+(v[1] * U).toFixed(2)}`).join(' ');
const shadowDefs = el('defs', {}, [el('radialGradient', { id: 'b-shade' }, [['0', '.7'], ['.5', '.35'], ['1', '0']]
  .map(([offset, a]) => el('stop', { offset, 'stop-color': '#04100d', 'stop-opacity': a })))]);
function render3d(faces) {
  // a soft contact shadow: the paper's outline dropped to the table, as a blurred ellipse
  const ground = projected(faces.map(f => ({ ...f, pts: f.pts.map(([x, y]) => [x, y, -0.02]) })));
  const xs = ground.map(v => v[0]), ys = ground.map(v => v[1]);
  const shadow = el('ellipse', { class: 'b-shadow', cx: (Math.min(...xs) + Math.max(...xs)) / 2 * U, cy: ((Math.min(...ys) + Math.max(...ys)) / 2 + 0.04) * U,
    rx: (Math.max(...xs) - Math.min(...xs)) * 0.56 * U, ry: (Math.max(...ys) - Math.min(...ys)) * 0.56 * U });
  model.replaceChildren(shadowDefs, shadow, ...project(faces).map(f => el('polygon', { points: svgPts(f.pts), fill: shade(f.up ? FRONT : BACK, f.light) })));
}
// The paper at rest, framed to fit.
function settle() {
  cancelAnimationFrame(anim);
  model.setAttribute('viewBox', fit(projected(flatFaces(st)), 1.35, 1.2).box);
  render3d(flatFaces(st));
}
// The newest fold swings into place, framed to hold every frame, then settles; with reduced
// motion it just appears folded.
function play(step) {
  if (!step || step.flip || reduced.matches) { settle(); return; }
  cancelAnimationFrame(anim);
  model.setAttribute('viewBox', fit([0, 0.25, 0.5, 0.75].flatMap(f => projected(pose(step, f))).concat(projected(flatFaces(st))), 1.35, 1.2).box);
  const t0 = performance.now();
  const frame = now => {
    const f = Math.min(1, (now - t0) / 700);
    if (f < 1) { render3d(pose(step, 1 - (1 - f) ** 3)); anim = requestAnimationFrame(frame); } else settle();
  };
  anim = requestAnimationFrame(frame);
}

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
  return el('svg', { viewBox: `${cx - s / 2} ${cy - s / 2} ${s} ${s}`, 'aria-hidden': 'true' }, sheet(polys));
}
function renderSteps() {
  const n = full.steps.length, shown = editing !== null ? editing + 1 : doc.at;
  const items = [{ k: 0, polys: build([]).polys, text: 'The blank square' },
    ...full.steps.map((s, i) => ({ k: i + 1, polys: s.after, text: caption(s) }))];
  $('.b-strip').replaceChildren(...items.map(({ k, polys, text }) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.at = k;
    if (k === shown) b.setAttribute('aria-current', 'step');
    const num = document.createElement('span'), t = document.createElement('span');
    num.className = 'b-n'; num.textContent = k ? String(k).padStart(2, '0') : 'Start';
    t.className = 'b-t'; t.textContent = text;
    b.append(num, thumb(polys), t);
    const li = document.createElement('li');
    li.append(b);
    return li;
  }));
  const k = doc.at, strip = $('.b-strip'), current = strip.querySelector('[aria-current]');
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

function render() {
  const b = branch();
  const simulator = $('.b-sim');
  simulator.hidden = !b.ops.some(op => !op.flip);
  simulator.hash = simulator.hidden ? '' : 's=' + encode(b.ops);
  full = build(b.ops);
  st = editing !== null ? build(b.ops.slice(0, editing)) : doc.at === b.ops.length ? full : build(b.ops.slice(0, doc.at));
  cursor = null;
  const f = fit(st.polys.flatMap(q => q.pts.map(([x, y]) => [x, -y])), 1.7, 1.4); // SVG y points down
  view = { ...f, cy: -f.cy };
  canvas.setAttribute('viewBox', f.box);
  renderPaper(); renderPattern(); renderSteps(); renderBranches();
  settle();
  for (const x of root.querySelectorAll('[data-kind]')) x.setAttribute('aria-pressed', x.dataset.kind === kind);
  for (const x of root.querySelectorAll('[data-layers]')) x.setAttribute('aria-pressed', x.dataset.layers === layers);
  $('[data-act="undo"]').disabled = !past.length;
  $('[data-act="redo"]').disabled = !future.length;
  const editBar = $('.b-editing');
  editBar.hidden = editing === null;
  editBar.firstElementChild.textContent = editing === null ? '' : `Editing step ${editing + 1}: fold again to replace it.`;
  const shown = editing !== null ? editing : doc.at;
  canvas.setAttribute('aria-label', `Paper, ${shown ? `after step ${shown} of ${full.steps.length}: ${caption(full.steps[shown - 1])}` : 'a blank square'}. ${new Set(st.polys.map(q => q.layer)).size} layers.`);
}

// ---------- Document changes ----------
function save() {
  const ops = branch().ops;
  history.replaceState(null, '', ops.length ? '#s=' + encode(ops) : location.pathname + location.search);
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
  play(st.steps.at(-1));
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
  drag.snap = snapFold(st, drag.grab, drag.to, tol(e), { snap });
  drag.result = drag.error = null;
  if (drag.snap) {
    drag.op = normalize({ ...drag.snap.op, kind, layers });
    try { drag.result = tryFold(st, drag.op); } catch (err) { if (!(err instanceof FoldError)) throw err; drag.error = err; }
  }
  renderPaper();
}
function drop() {
  const d = drag;
  drag = null;
  if (!d.snap) { say(why['fold line has no direction'], true); renderPaper(); return; }
  if (!commit(d.op)) renderPaper();
}
function cancel() { drag = null; renderPaper(); }
function pickUp(at, e) {
  const grab = snapGrab(st, at, tol(e));
  if (!grab) { say('Start on the paper.', true); return false; }
  say('');
  drag = { grab, to: at, mode: 'click', moved: false };
  return true;
}

canvas.addEventListener('pointerdown', e => {
  if (e.button !== 0) return;
  cursor = null; // the keyboard cursor and focus ring are for keyboard use only
  canvas.classList.add('pointer');
  if (drag?.mode === 'click') return; // the second click drops on pointerup
  if (!pickUp(toPaper(e), e)) return;
  Object.assign(drag, { mode: 'drag', from: [e.clientX, e.clientY] });
  canvas.setPointerCapture(e.pointerId);
  preview(e);
});
canvas.addEventListener('pointermove', e => {
  if (!drag) return;
  if (drag.mode === 'drag' && Math.hypot(e.clientX - drag.from[0], e.clientY - drag.from[1]) > 6) drag.moved = true;
  drag.to = toPaper(e);
  preview(e);
});
canvas.addEventListener('pointerup', e => {
  if (!drag) return;
  if (drag.mode === 'drag' && !drag.moved) { drag.mode = 'click'; drag.snap = null; renderPaper(); say('Picked up. Click where it should land.'); return; }
  drag.to = toPaper(e);
  preview(e);
  drop();
});
canvas.addEventListener('pointercancel', cancel);
const keys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '[', ']', 'Enter', ' ', 'Escape']);
canvas.addEventListener('keydown', e => {
  if (!keys.has(e.key) || (e.key === 'Escape' && !drag)) return; // Shift alone, mid-drag, changes nothing
  canvas.classList.remove('pointer');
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
  } else renderPaper();
});
canvas.addEventListener('focus', renderPaper);
addEventListener('resize', () => { if (!drag) renderPaper(); });
canvas.addEventListener('blur', () => { canvas.classList.remove('pointer'); renderPaper(); });

// ---------- Buttons ----------
const actions = {
  flip: () => commit({ flip: true, text: 'Turn the model over' }),
  undo: () => { if (!past.length) return; future.push(doc); doc = past.pop(); editing = null; save(); render(); say('Undone.'); },
  redo: () => { if (!future.length) return; past.push(doc); doc = future.pop(); editing = null; save(); render(); say('Redone.'); },
  edit: () => {
    editing = doc.at - 1; drag = null; render(); say(`Editing step ${editing + 1}. Fold again to replace it.`);
    canvas.scrollIntoView({ block: 'center', behavior: reduced.matches ? 'auto' : 'smooth' }); // the paper and the edit bar's Cancel
  },
  'cancel-edit': () => { editing = null; render(); say(''); },
  last: () => { doc = { ...doc, at: branch().ops.length }; render(); },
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
  const { act, kind: k, layers: l, start, at, branch: j, view, turn } = b.dataset;
  if (act) actions[act]();
  else if (turn) { yaw = (yaw + +turn + 540) % 360 - 180; settle(); }
  else if (k || l) { kind = k || kind; layers = l || layers; render(); }
  else if (start) { editing = null; push(fresh(start)); say(`${starts[start].name} loaded.`); }
  else if (at !== undefined) { editing = null; doc = { ...doc, at: +at }; render(); }
  else if (j !== undefined) { editing = null; doc = { ...doc, cur: +j, at: doc.branches[+j].ops.length }; save(); render(); }
  else if (view) {
    root.dataset.view = view;
    for (const x of root.querySelectorAll('[data-view]:not(.builder)')) x.setAttribute('aria-pressed', x === b);
  }
});
window.addEventListener('hashchange', () => { const next = load(location.hash); if (next) { editing = null; push(next); } });

doc = load(location.hash) || doc;
root.hidden = false;
render();
if (location.hash) save();
