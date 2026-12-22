// The builder without the DOM: saved step lists, the document of branches, the share-link
// codec, snapping a drag to a fold, step captions and FOLD export. tests/flatfold.test.mjs
// imports it too.
import { flip, fold, replay, replayFit, creasePattern, FoldError, MAX_STEPS } from './flatfold.js';

export const square = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // the sheet, drawn as a diamond
const UP = false; // white side up, so colour shows as flaps fold
export const build = ops => replay(square, UP, label(ops));

const r = deg => [Math.cos(deg * Math.PI / 180), Math.sin(deg * Math.PI / 180)];
const H = 2 - Math.SQRT2; // the cup's flap edge height
const A = 3 - 2 * Math.SQRT2; // where the cup's 67.5° crease meets the bottom edge

// Bases and recipes are plain step lists. Square and waterbomb bases need a collapse, which
// one straight fold at a time can't make, so they aren't here.
export const starts = {
  blank: { name: 'Blank square', ops: [] },
  kite: { name: 'Kite base', ops: [
    { p: [0, 0], d: [0, 1], side: 1, text: 'Fold the left corner to the right corner' },
    { p: [0, 0], d: [0, 1], side: -1, layers: 'top', grab: [1, 0], text: 'Unfold it. The crease marks the diagonal' },
    { p: [0, -1], d: r(112.5), side: 1, text: 'Fold the lower left edge to the diagonal' },
    { p: [0, -1], d: r(67.5), side: -1, text: 'Fold the lower right edge to the diagonal' },
  ] },
  blintz: { name: 'Blintz base', ops: [
    { p: [0, 0], d: [0, 1], side: 1, text: 'Fold the left corner to the right corner' },
    { p: [0, 0], d: [0, 1], side: -1, layers: 'top', grab: [1, 0], text: 'Unfold it. The crease marks the diagonal' },
    { p: [0, 0], d: [1, 0], side: -1, text: 'Fold the bottom corner to the top corner' },
    { p: [0, 0], d: [1, 0], side: 1, layers: 'top', grab: [0, 1], text: 'Unfold it. The creases cross at the center' },
    { p: [0, -0.5], d: [1, 0], side: -1, text: 'Fold the bottom corner to the center' },
    { p: [0.5, 0], d: [0, 1], side: -1, text: 'Fold the right corner to the center' },
    { p: [0, 0.5], d: [1, 0], side: 1, text: 'Fold the top corner to the center' },
    { p: [-0.5, 0], d: [0, 1], side: 1, text: 'Fold the left corner to the center' },
  ] },
  cup: { name: 'Cup', ops: [
    { p: [0, 0], d: [1, 0], side: -1, text: 'Valley-fold the bottom corner up to the top' },
    { p: [A, 0], d: r(67.5), side: -1, text: 'Fold the right corner to the left edge, top edge level' },
    { p: [-A, 0], d: r(112.5), side: 1, text: 'Fold the left corner across to match' },
    { p: [0, H], d: [1, 0], side: 1, layers: 'top', grab: [0, 1], text: 'Fold the front flap down (top layer only)' },
    { flip: true, text: 'Turn the model over' },
    { p: [0, H], d: [1, 0], side: 1, text: 'Fold the last flap down. Open the pocket: it’s a cup' },
  ] },
};

// ---------- Fold lines in normal form ----------
// A fold line as its angle t in [0, π) and signed distance c from the origin. Angles on the
// 11.25° grid are stored as k = t / 11.25°, so the usual origami folds cost one byte.
// A decoded op keeps its t and c, so encode(decode(x)) gives x back bit for bit: atan2 of a
// cos/sin pair can come back an ulp off.
function canon(o) {
  if (o.t !== undefined) return { t: o.t, k: o.k ?? -1, c: o.c, side: o.side };
  let t = Math.atan2(o.d[1], o.d[0]) % Math.PI;
  if (t < 0) t += Math.PI;
  let k = Math.round(t * 16 / Math.PI);
  if (Math.abs(t - k * Math.PI / 16) < 1e-9) { k %= 16; t = k * Math.PI / 16; } else k = -1;
  const d = [Math.cos(t), Math.sin(t)], turn = Math.sign(d[0] * o.d[0] + d[1] * o.d[1]);
  return { t, k, c: d[0] * o.p[1] - d[1] * o.p[0], side: (o.side ?? 1) * turn };
}
const fix = x => (Math.abs(x) < 5e-6 ? 0 : x).toFixed(5); // no '-0.00000'
export const opKey = o => {
  if (o.flip) return 'F';
  const { t, c, side } = canon(o);
  return `${o.kind === 'M' ? 'M' : 'V'}${o.layers === 'top' ? `t${o.grab.map(fix)}` : 'a'}${side}:${t.toFixed(7)}:${c.toFixed(7)}`;
};
// ---------- Share links ----------
// One flag byte per step (1 turn over, 2 mountain, 4 top layer, 8 other side, 16 grid angle),
// then the angle (one byte on the grid, else a float64), the offset (float64) and, for a top
// layer fold, the point picked up (two float32s), base64url. At most MAX_STEPS steps.
const MAX_LINK = Math.ceil(MAX_STEPS * 25 / 3) * 4; // 25 bytes is the longest step
export function encode(ops) {
  if (ops.length > MAX_STEPS) throw new Error(`a link holds at most ${MAX_STEPS} steps`);
  const bytes = [], view = new DataView(new ArrayBuffer(8));
  const num = x => { view.setFloat64(0, x); for (let i = 0; i < 8; i++) bytes.push(view.getUint8(i)); };
  const f32 = x => { view.setFloat32(0, x); for (let i = 0; i < 4; i++) bytes.push(view.getUint8(i)); };
  for (const o of ops) {
    if (o.flip) { bytes.push(1); continue; }
    const { t, k, c, side } = canon(o), top = o.layers === 'top';
    bytes.push((o.kind === 'M' ? 2 : 0) | (top ? 4 : 0) | (side < 0 ? 8 : 0) | (k >= 0 ? 16 : 0));
    if (k >= 0) bytes.push(k); else num(t);
    num(c);
    if (top) o.grab.forEach(f32);
  }
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
// Throws on anything malformed: the hash is visitor input.
export function decode(s) {
  if (s.length > MAX_LINK || /[^\w-]/.test(s)) throw new Error('not a step list');
  const b = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), ch => ch.charCodeAt(0));
  const view = new DataView(b.buffer), ops = [];
  let i = 0;
  const take = n => { if (i + n > b.length) throw new Error('step list ends early'); i += n; return i - n; };
  const num = (x, lo = -1e3, hi = 1e3) => { if (!(x >= lo && x <= hi)) throw new Error('bad number'); return x; };
  while (i < b.length) {
    if (ops.length === MAX_STEPS) throw new Error('too many steps');
    const f = b[take(1)];
    if (f === 1) { ops.push({ flip: true, text: 'Turn the model over' }); continue; }
    if (f & ~30) throw new Error('bad step'); // only the fold flags 2, 4, 8 and 16
    const k = f & 16 ? num(b[take(1)], 0, 15) : -1;
    const t = k >= 0 ? k * Math.PI / 16 : num(view.getFloat64(take(8)), 0, Math.PI - 1e-12);
    const c = num(view.getFloat64(take(8))), d = [Math.cos(t), Math.sin(t)];
    const o = { p: [-d[1] * c, d[0] * c], d, t, k, c, side: f & 8 ? -1 : 1, kind: f & 2 ? 'M' : 'V', layers: f & 4 ? 'top' : 'all' };
    if (f & 4) o.grab = [num(view.getFloat32(take(4))), num(view.getFloat32(take(4)))];
    ops.push(o);
  }
  return ops;
}
// The form a share link gives back, so a link replays exactly what was folded.
export const normalize = o => decode(encode([o]))[0];

// Recipe captions, keyed by every step up to and including theirs: a recipe's caption only
// shows after the recipe's own earlier steps. Any other step gets one made from the fold.
const prefixes = list => { let k = ''; return list.map(o => (k += ' ' + opKey(o))); };
const recipeText = new Map(Object.values(starts).flatMap(s => {
  const keys = prefixes(s.ops.map(o => (o.flip ? o : normalize(o))));
  return s.ops.map((o, i) => [keys[i], o.text]);
}));
function label(ops) {
  const keys = prefixes(ops);
  return ops.map(({ text, ...o }, i) => (recipeText.has(keys[i]) ? { ...o, text: recipeText.get(keys[i]) } : o));
}

// ---------- Branches ----------
// doc = { branches: [{ name, ops }], cur, at }: every branch is a whole step list from the
// blank sheet, `at` is the step being viewed on branch `cur`. Updates return a new doc, so
// undo is a stack of docs.
export const newDoc = (name, ops = []) => ({ branches: [{ name, ops }], cur: 0, at: ops.length });
const setBranch = (doc, b) => ({ ...doc, branches: doc.branches.map((x, j) => (j === doc.cur ? b : x)), at: b.ops.length });
const addBranch = (doc, b) => ({ ...doc, branches: [...doc.branches, b], cur: doc.branches.length, at: b.ops.length });
const shared = (a, b) => { let n = 0; while (n < a.length && n < b.length && opKey(a[n]) === opKey(b[n])) n++; return n; };

// A fold at the end of the branch extends it; a fold at an earlier step forks a new branch
// and keeps the old one. Folding what another branch already folded there switches to it.
export function addStep(doc, op) {
  const b = doc.branches[doc.cur], ops = [...b.ops.slice(0, doc.at), op];
  if (doc.at === b.ops.length) return setBranch(doc, { ...b, ops });
  const same = doc.branches.findIndex(x => shared(x.ops, ops) === ops.length);
  if (same >= 0) return { ...doc, cur: same, at: ops.length };
  return addBranch(doc, { name: `Branch ${doc.branches.length + 1}`, ops });
}

// Replace step i (0-based) and replay the later steps while they still fit. When one no
// longer fits, the edit goes on a new branch and the old branch keeps every step it had.
export function editStep(doc, i, op) {
  const b = doc.branches[doc.cur], list = b.ops.map((o, j) => (j === i ? op : o));
  // replayFit checks each step against the original run; the edited step is new on purpose
  const was = build(b.ops).steps.map((s, j) => (j <= i ? {} : s));
  const res = replayFit(square, UP, list, { steps: was });
  if (res.fitted <= i) throw new FoldError(res.reason);
  const ops = list.slice(0, res.fitted);
  if (res.fitted === list.length) return { doc: setBranch(doc, { ...b, ops }), kept: 0 };
  return { doc: addBranch(doc, { name: `${b.name} · edited`, ops }), kept: list.length - res.fitted, from: res.fitted + 1, on: b.name };
}

// For each branch, the earlier branch it shares the most steps with, and how many.
export const lineage = doc => doc.branches.map((b, k) => {
  let parent = -1, at = 0;
  for (let j = 0; j < k; j++) { const n = shared(b.ops, doc.branches[j].ops); if (parent < 0 || n > at) { parent = j; at = n; } }
  return { parent, at };
});

// A copy folded, so a preview never touches the state it starts from.
export function tryFold(st, op) {
  const copy = { ...st, creases: st.creases.map(c => ({ ...c })), steps: [...st.steps] };
  return op.flip ? flip(copy, op.text) : fold(copy, op);
}

// ---------- Snapping ----------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const reflect = (q, p, d) => { const n = [-d[1], d[0]], s = 2 * ((q[0] - p[0]) * n[0] + (q[1] - p[1]) * n[1]); return [q[0] - s * n[0], q[1] - s * n[1]]; };
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const key = v => v.map(x => (Math.abs(x) < 5e-7 ? 0 : x).toFixed(6)).join(',');
const uniq = (list, k) => [...new Map(list.map(x => [k(x), x])).values()];

// Corners, edge midpoints and crease ends (every crease end is a polygon corner), plus the
// lines the paper's edges and creases lie on, all where they sit now.
function references(st) {
  const corners = uniq(st.polys.flatMap(q => q.pts), key);
  const segs = uniq(st.polys.flatMap(q => q.pts.map((a, i) => [a, q.pts[(i + 1) % q.pts.length]])),
    ([a, b]) => [key(a), key(b)].sort().join(' '));
  const mids = uniq(segs.map(([a, b]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]), key).filter(m => !corners.some(v => dist(v, m) < 1e-6));
  const lines = uniq(segs.map(([a, b]) => { const d = sub(b, a), n = Math.hypot(...d); return { p: a, d: [d[0] / n, d[1] / n], a, b }; }),
    l => { const { t, c } = canon(l); return t.toFixed(5) + ':' + c.toFixed(5); });
  return { corners, mids, segs, lines };
}
// The points a keyboard cursor can jump between, in reading order.
export const landmarks = st => { const { corners, mids } = references(st);
  return [...corners, ...mids].sort((a, b) => b[1] - a[1] || a[0] - b[0]); };
const inside = (q, v) => q.pts.every((a, i) => cross(sub(q.pts[(i + 1) % q.pts.length], a), sub(v, a)) >= -1e-9);

// The point a drag picks up: the nearest corner within tol, else the spot itself if it is on the paper.
export function snapGrab(st, at, tol) {
  const { corners } = references(st);
  const near = corners.reduce((best, v) => (dist(v, at) < dist(best, at) ? v : best), corners[0]);
  if (dist(near, at) < tol) return near;
  return st.polys.some(q => inside(q, at)) ? at : null;
}

// Where the picked-up point lands decides the fold: the line is the perpendicular bisector of
// the two. A landing snaps when a reference is within tol of the pointer: another corner or a
// midpoint (corner to corner), the mirror image across an edge or crease line or across the
// bisector of two of them (edge to edge), or the point on an edge where a fold at one of those
// lines' angles takes it (edge to edge, angle kept). Returns { op, land, label, angle }.
export function snapFold(st, grab, to, tol, { snap = true } = {}) {
  let best = { land: to, label: 'free', e: Infinity };
  if (snap) {
    const { corners, mids, segs, lines } = references(st);
    const offer = (land, label, reach) => {
      const e = dist(land, to) / reach;
      if (e < tol && e < best.e && dist(land, grab) > 1e-6) best = { land, label, e };
    };
    for (const v of corners) offer(v, 'to a corner', 1);
    for (const v of mids) offer(v, 'to a midpoint', 1);
    const mirrors = [...lines];
    for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
      const L = lines[i], M = lines[j], det = cross(L.d, M.d);
      if (Math.abs(det) < 1e-9) { // parallel: the line halfway between
        mirrors.push({ p: [(L.p[0] + M.p[0]) / 2, (L.p[1] + M.p[1]) / 2], d: L.d, bisects: true });
        continue;
      }
      const s = cross(sub(M.p, L.p), M.d) / det, X = [L.p[0] + L.d[0] * s, L.p[1] + L.d[1] * s];
      const u = [L.d[0] + M.d[0], L.d[1] + M.d[1]], w = [L.d[0] - M.d[0], L.d[1] - M.d[1]];
      for (const v of [u, w]) { const n = Math.hypot(...v); mirrors.push({ p: X, d: [v[0] / n, v[1] / n], bisects: true }); }
    }
    for (const m of mirrors) offer(reflect(grab, m.p, m.d), m.bisects ? 'edge to edge' : 'along a crease or edge', 0.7);
    const angles = uniq(mirrors.map(m => m.d), d => canon({ p: [0, 0], d }).t.toFixed(6));
    for (const d of angles) {
      const n = [-d[1], d[0]];
      for (const [a, b] of segs) { // grab + s·n meets the edge a→b
        const e = sub(b, a), det = cross(n, e);
        if (Math.abs(det) < 1e-9) continue;
        const ga = sub(a, grab), s = cross(ga, e) / det, t = cross(ga, n) / det;
        if (t > -1e-9 && t < 1 + 1e-9) offer([grab[0] + n[0] * s, grab[1] + n[1] * s], 'to an edge, angle kept', 0.6);
      }
    }
  }
  const v = sub(best.land, grab), len = Math.hypot(...v);
  if (len < 1e-6) return null;
  const d = [-v[1] / len, v[0] / len], p = [(grab[0] + best.land[0]) / 2, (grab[1] + best.land[1]) / 2];
  const angle = ((Math.atan2(d[1], d[0]) * 180 / Math.PI) % 180 + 180) % 180;
  return { op: { p, d, side: 1, grab: [...grab] }, land: best.land, label: best.label, angle };
}

// ---------- Captions ----------
// A caption from the fold itself: the moving point farthest from the line, and where it lands.
export function caption(step) {
  if (step.flip) return step.text || 'Turn the model over';
  if (step.op.text) return step.op.text;
  const { p, d, kind, layers } = step.op, n = [-d[1], d[0]];
  const off = v => Math.abs((v[0] - p[0]) * n[0] + (v[1] - p[1]) * n[1]);
  const P = step.moving.flatMap(q => q.pts).reduce((a, b) => (off(b) > off(a) ? b : a)), Q = reflect(P, p, d);
  const all = step.before.flatMap(q => q.pts), xs = all.map(v => v[0]), ys = all.map(v => v[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const hw = (Math.max(...xs) - Math.min(...xs)) / 2 || 1, hh = (Math.max(...ys) - Math.min(...ys)) / 2 || 1;
  const rel = v => [(v[0] - cx) / hw, (v[1] - cy) / hh];
  const where = v => { const [u, w] = rel(v);
    return [w > 0.34 ? 'top' : w < -0.34 ? 'bottom' : '', u < -0.34 ? 'left' : u > 0.34 ? 'right' : ''].filter(Boolean).join(' ') || 'middle'; };
  const edge = v => { const [u, w] = rel(v); return Math.max(Math.abs(u), Math.abs(w)) > 0.9; };
  const [dx, dy] = sub(Q, P);
  const dest = dist(Q, [cx, cy]) < 0.02 ? 'to the center'
    : edge(Q) && all.some(v => dist(v, Q) < 0.02) ? `to the ${where(Q)} corner`
    : Math.abs(dy) > 2 * Math.abs(dx) ? (dy > 0 ? 'up' : 'down')
    : Math.abs(dx) > 2 * Math.abs(dy) ? `across to the ${dx > 0 ? 'right' : 'left'}`
    : `${dy > 0 ? 'up' : 'down'} and to the ${dx > 0 ? 'right' : 'left'}`;
  return `${kind === 'M' ? 'Mountain' : 'Valley'}-fold the ${where(P)} ${edge(P) ? 'corner' : 'point'} ${dest}${layers === 'top' ? ' (top layer only)' : ''}`;
}

// ---------- FOLD export ----------
// The crease pattern as a FOLD 1.2 file (github.com/edemaine/fold), on the unit square, with
// mountains and valleys as seen from the white side. Folded-and-unfolded creases are "F".
export function toFold(st, title) {
  const vertices = [], edges = [], assignment = [];
  // by distance, not a rounded key: 0.8203125 can round either way. ponytail: linear scan,
  // fine under the polygon cap; a grid hash if vertices ever number in the thousands.
  const vid = v => { const j = vertices.findIndex(w => dist(v, w) < 1e-7); return j >= 0 ? j : vertices.push(v) - 1; };
  const cp = creasePattern(st);
  for (const c of cp) { edges.push([vid(c.a), vid(c.b)]); assignment.push(c.t === 'U' ? 'F' : c.t); }
  square.forEach(vid);
  square.forEach((a, i) => { // the border, split wherever a crease meets it
    const b = square[(i + 1) % 4], e = sub(b, a), L = Math.hypot(...e);
    const on = vertices.map((v, j) => ({ j, t: ((v[0] - a[0]) * e[0] + (v[1] - a[1]) * e[1]) / (L * L), off: Math.abs(cross(e, sub(v, a))) / L }))
      .filter(x => x.off < 1e-6 && x.t > -1e-6 && x.t < 1 + 1e-6).sort((x, y) => x.t - y.t);
    for (let k = 1; k < on.length; k++) { edges.push([on[k - 1].j, on[k].j]); assignment.push('B'); }
  });
  return {
    file_spec: 1.2, file_creator: 'Studio builder, sai-porumamilla.github.io', file_title: title,
    file_classes: ['singleModel'], frame_classes: ['creasePattern'], frame_unit: 'unit',
    vertices_coords: vertices.map(([x, y]) => [+((x - y + 1) / 2).toFixed(10), +((x + y + 1) / 2).toFixed(10)]),
    edges_vertices: edges, edges_assignment: assignment,
    edges_foldAngle: assignment.map(a => (a === 'V' ? 180 : a === 'M' ? -180 : 0)),
  };
}
