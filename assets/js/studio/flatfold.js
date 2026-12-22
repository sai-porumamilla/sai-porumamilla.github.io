// Fold-by-fold engine. Paper = convex polygons, each with an affine map from original
// paper coords, a layer index and which side faces up. A fold clips every polygon by a
// line, reflects the moving pieces and restacks them; creases are recorded in original
// coords. Every step is a plain-data op, so a step list replays exactly.
// ponytail: one straight fold at a time (all layers, or the top flap with whatever is
// hinged to it). No squash/reverse/petal ops and no general layer-order solving
// (flat-foldability is NP-hard, Bern & Hayes 1996): folds that would tear the paper or
// pass through other layers are refused instead.

const EPS = 1e-9;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const apply = (M, p) => [M[0] * p[0] + M[1] * p[1] + M[2], M[3] * p[0] + M[4] * p[1] + M[5]];
const mul = (A, B) => [ // A∘B
  A[0] * B[0] + A[1] * B[3], A[0] * B[1] + A[1] * B[4], A[0] * B[2] + A[1] * B[5] + A[2],
  A[3] * B[0] + A[4] * B[3], A[3] * B[1] + A[4] * B[4], A[3] * B[2] + A[4] * B[5] + A[5]];
const inv = M => { const d = M[0] * M[4] - M[1] * M[3];
  const a = M[4] / d, b = -M[1] / d, c = -M[3] / d, e = M[0] / d;
  return [a, b, -(a * M[2] + b * M[5]), c, e, -(c * M[2] + e * M[5])]; };
function reflectM(p, d) { // reflection across the line through p with unit dir d
  const [c, s] = [d[0] * d[0] - d[1] * d[1], 2 * d[0] * d[1]];
  const t = apply([c, s, 0, s, -c, 0], p);
  return [c, s, p[0] - t[0], s, -c, p[1] - t[1]];
}
const side = (p, d, q) => d[0] * (q[1] - p[1]) - d[1] * (q[0] - p[0]); // >0 left of the line
const near = (a, b) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
const area = pts => pts.reduce((s, a, i) => { const b = pts[(i + 1) % pts.length]; return s + a[0] * b[1] - a[1] * b[0]; }, 0) / 2;
function clean(pts) { const out = []; for (const v of pts) if (!out.length || !near(out.at(-1), v)) out.push(v);
  while (out.length > 1 && near(out[0], out.at(-1))) out.pop(); return out.length >= 3 && Math.abs(area(out)) > EPS ? out : null; }
function clip(pts, p, d, sgn) { // keep sgn*side >= 0; points within EPS of the line count as on it
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const A = pts[i], B = pts[(i + 1) % pts.length];
    const sa = sgn * side(p, d, A), sb = sgn * side(p, d, B);
    if (sa >= -EPS) out.push(A);
    if ((sa > EPS && sb < -EPS) || (sa < -EPS && sb > EPS)) {
      const t = sa / (sa - sb); out.push([A[0] + t * (B[0] - A[0]), A[1] + t * (B[1] - A[1])]);
    }
  }
  return clean(out);
}
function convexOverlap(P, Q) { // area of intersection of two convex polygons
  let R = P;
  for (let i = 0; i < Q.length && R; i++) {
    const a = Q[i], b = Q[(i + 1) % Q.length], s = Math.sign(area(Q));
    R = clip(R, a, sub(b, a), s);
  }
  return R ? Math.abs(area(R)) : 0;
}
const orig = q => { const Mi = inv(q.M); return q.pts.map(v => apply(Mi, v)); };
const edges = pts => pts.map((a, i) => [a, pts[(i + 1) % pts.length]]);
function sharedEdge(P, Q) { // collinear overlapping edge (orig coords) between two pieces, or null
  for (const [a, b] of edges(P)) for (const [c, e] of edges(Q)) {
    const u = sub(b, a), L = Math.hypot(...u); if (L < EPS) continue;
    const dn = [u[0] / L, u[1] / L];
    if (Math.abs(side(a, dn, c)) > 1e-7 || Math.abs(side(a, dn, e)) > 1e-7) continue;
    const t0 = dot(sub(c, a), dn), t1 = dot(sub(e, a), dn);
    const lo = Math.max(0, Math.min(t0, t1)), hi = Math.min(L, Math.max(t0, t1));
    if (hi - lo > 1e-7) return [[a[0] + dn[0] * lo, a[1] + dn[1] * lo], [a[0] + dn[0] * hi, a[1] + dn[1] * hi]];
  }
  return null;
}
const onLine = (q, seg, p, d) => seg.every(v => Math.abs(side(p, d, apply(q.M, v))) < 1e-7);
const contains = (pts, v) => { const s = Math.sign(area(pts)); // on or inside, within 1e-6
  return edges(pts).every(([a, b]) => s * side(a, sub(b, a), v) / Math.hypot(...sub(b, a)) > -1e-6); };

export class FoldError extends Error {}
// Limits that keep a fold, and a share link, from freezing the page: polygons double with
// every fold through all layers.
export const MAX_STEPS = 100, MAX_POLYS = 256;

export function paper(outline, { up = true } = {}) {
  return { polys: [{ pts: outline.map(v => [...v]), M: [1, 0, 0, 0, 1, 0], layer: 0, up }], creases: [], steps: [], up0: up };
}
const snap = st => st.polys.map(q => ({ ...q, pts: q.pts.map(v => [...v]) }));

// op: { p, d, side: ±1 (which side of the line moves), kind: 'V' over the top | 'M' behind,
//       layers: 'all' | 'top', grab: the point picked up (top only), text }
export function fold(st, op) {
  const { p, kind = 'V', layers = 'all' } = op, sgn = op.side ?? 1;
  if (st.steps.length >= MAX_STEPS) throw new FoldError('too many steps');
  const n = Math.hypot(op.d[0], op.d[1]);
  if (!(n > EPS)) throw new FoldError('fold line has no direction');
  const d = [op.d[0] / n, op.d[1] / n], R = reflectM(p, d);
  const pieces = [];
  st.polys.forEach((q, i) => {
    const a = clip(q.pts, p, d, -sgn), b = clip(q.pts, p, d, sgn);
    if (a) pieces.push({ ...q, pts: a, parent: i, moving: false, split: !!b });
    if (b) pieces.push({ ...q, pts: b, parent: i, moving: true, split: !!a });
  });
  const cand = pieces.filter(x => x.moving);
  if (!cand.length) throw new FoldError('fold line misses the paper');
  cand.forEach(x => { x.o = orig(x); });
  let sel;
  if (layers === 'all') sel = new Set(cand);
  else { // the topmost flap under the picked-up point, plus every piece hinged to it by an edge off the fold line
    const under = op.grab ? cand.filter(x => contains(x.pts, op.grab)) : [];
    if (!under.length) throw new FoldError('nothing to pick up there');
    const seed = under.reduce((a, b) => (b.layer > a.layer ? b : a));
    sel = new Set([seed]); const queue = [seed];
    while (queue.length) { const s = queue.pop();
      for (const c of cand) if (!sel.has(c)) { const e = sharedEdge(s.o, c.o);
        if (e && !onLine(s, e, p, d)) { sel.add(c); queue.push(c); } } }
    for (const s of sel) for (const u of cand) if (!sel.has(u)) { // anything it would pass through?
      const inWay = kind === 'V' ? u.layer > s.layer : u.layer < s.layer;
      if (inWay && convexOverlap(s.pts, u.pts) > 1e-7) throw new FoldError('another layer is in the way');
    }
  }
  const move = pieces.filter(x => sel.has(x)), movedParents = new Set(move.map(x => x.parent));
  // layers that don't move stay whole; only a moving polygon leaves its other half behind
  const stay = [...pieces.filter(x => !x.moving && movedParents.has(x.parent)),
    ...st.polys.map((q, i) => ({ ...q, parent: i, moving: false, split: false })).filter(x => !movedParents.has(x.parent))];
  if (!stay.length) throw new FoldError('nothing stays put: use Turn over');
  if (stay.length + move.length > MAX_POLYS) throw new FoldError('too many layers to fold');
  // creases: a split piece gets a new crease along the line; an unsplit piece hinged to a
  // stationary piece along the line unfolds an existing crease
  const stayO = stay.map(x => ({ x, o: orig(x) }));
  const added = [];
  for (const q of move) {
    const on = q.pts.filter(v => Math.abs(side(p, d, v)) < 1e-7);
    if (on.length < 2) continue;
    const Mi = inv(q.M), seg = [apply(Mi, on[0]), apply(Mi, on.at(-1))];
    const t = (kind === 'V') === (q.up === st.up0) ? 'V' : 'M';
    if (q.split) { const c = { a: seg[0], b: seg[1], t, step: st.steps.length + 1 }; st.creases.push(c); added.push(c); continue; }
    const hinge = stayO.find(s => sharedEdge(q.o, s.o));
    if (!hinge) continue; // a raw edge lying on the line: no crease
    // the hinged piece lying on the moving side means the flap was folded onto it: this
    // opens the crease flat. On the other side the crease was flat: this folds it again.
    const [cx, cy] = hinge.x.pts.reduce((m, v) => [m[0] + v[0], m[1] + v[1]], [0, 0]);
    const opens = sgn * side(p, d, [cx / hinge.x.pts.length, cy / hinge.x.pts.length]) > 0;
    for (const c of st.creases) if (sharedEdge([c.a, c.b, c.a], [seg[0], seg[1], seg[0]])) c.t = opens ? 'U' : t;
  }
  const all = st.polys, lo = Math.min(...all.map(q => q.layer)), hi = Math.max(...all.map(q => q.layer));
  const mlo = Math.min(...move.map(q => q.layer)), mhi = Math.max(...move.map(q => q.layer));
  const before = snap(st);
  const strip = ({ parent, moving, split, o, ...q }) => q;
  const moved = move.map(q => strip({
    ...q, pts: q.pts.map(v => apply(R, v)).reverse(), M: mul(R, q.M), up: !q.up,
    layer: kind === 'V' ? hi + 1 + (mhi - q.layer) : lo - 1 - (q.layer - mlo),
  }));
  st.polys = [...stay.map(strip), ...moved];
  st.steps.push({ op: { p: [...p], d, side: sgn, kind, layers, ...(layers === 'top' && { grab: [...op.grab] }), text: op.text || '' }, text: op.text || '',
    before, stayN: stay.length, moving: move.map(strip), after: snap(st), sig: { moving: move.length, creases: added.length } });
  return st;
}
export function flip(st, text = 'Turn the model over') { // turn over, left to right
  if (st.steps.length >= MAX_STEPS) throw new FoldError('too many steps');
  const F = [-1, 0, 0, 0, 1, 0], hi = Math.max(...st.polys.map(q => q.layer));
  st.polys = st.polys.map(q => ({ ...q, pts: q.pts.map(v => apply(F, v)).reverse(), M: mul(F, q.M), up: !q.up, layer: hi - q.layer }));
  st.steps.push({ op: { flip: true, text }, text, flip: true, after: snap(st), sig: { moving: 0, creases: 0 } });
  return st;
}
export const ops = st => st.steps.map(s => s.op);
export function replay(outline, up, list) { const st = paper(outline, { up });
  for (const o of list) o.flip ? flip(st, o.text) : fold(st, o); return st; }
// Replay an edited step list against the original run: a step "still fits" when it folds
// the same number of pieces and adds the same number of creases. The first step that
// doesn't (or can't fold at all), and everything after it, goes to a new branch.
export function replayFit(outline, up, list, original) {
  const st = paper(outline, { up });
  for (let i = 0; i < list.length; i++) {
    const o = list[i], was = original.steps[i]?.sig;
    try { o.flip ? flip(st, o.text) : fold(st, o); } catch (e) { if (e instanceof FoldError) return { st, fitted: i, reason: e.message }; throw e; }
    const now = st.steps.at(-1).sig;
    if (i > 0 && was && (now.moving !== was.moving || now.creases !== was.creases)) {
      return { st: replay(outline, up, list.slice(0, i)), fitted: i, reason: 'step no longer fits' };
    }
  }
  return { st, fitted: list.length, reason: null };
}
// Crease pattern as a planar graph: creases split wherever another crease ends on them.
// Labels are as seen from the side that started face up; 'U' = folded and unfolded again.
export function creasePattern(st) {
  const pts = st.creases.flatMap(c => [c.a, c.b]), out = [];
  for (const c of st.creases) {
    const u = sub(c.b, c.a), L2 = dot(u, u);
    const ts = pts.map(q => { const t = dot(sub(q, c.a), u) / L2;
      return t > 1e-7 && t < 1 - 1e-7 && Math.abs(side(c.a, u, q)) / Math.sqrt(L2) < 1e-7 ? t : null; })
      .filter(t => t !== null).sort((a, b) => a - b);
    const cuts = [0, ...ts.filter((t, i) => !i || t - ts[i - 1] > 1e-7), 1];
    for (let i = 0; i < cuts.length - 1; i++) out.push({ a: [c.a[0] + u[0] * cuts[i], c.a[1] + u[1] * cuts[i]],
      b: [c.a[0] + u[0] * cuts[i + 1], c.a[1] + u[1] * cuts[i + 1]], t: c.t, step: c.step });
  }
  return out;
}

// Drawing heights: the layers in use ranked 0, 1, 2…, one thin step apart, so gaps in the
// layer numbers (a blintz uses 0 to 28) don't stack the paper into a tower.
export const LAYER_Z = 0.004;
export function heights(polys) {
  const used = [...new Set(polys.map(q => q.layer))].sort((a, b) => a - b);
  return new Map(used.map((l, i) => [l, i * LAYER_Z]));
}

// 3D pose of a fold step at fraction f (0..1): moving pieces rotate about the fold line, and
// every piece moves from its height before the fold to its height after.
export function pose(step, f) {
  const zb = heights(step.before), za = heights(step.after), { p, d, kind } = step.op;
  const faces = step.after.slice(0, step.stayN).map(q => {
    const z = zb.get(q.layer) * (1 - f) + za.get(q.layer) * f;
    return { pts: q.pts.map(v => [v[0], v[1], z]), ref: q.pts, up: q.up, layer: q.layer, moving: false };
  });
  const th = f * Math.PI * (kind === 'V' ? 1 : -1), nx = [-d[1], d[0]];
  step.moving.forEach((q, i) => {
    const layer = step.after[step.stayN + i].layer, z = zb.get(q.layer) * (1 - f) + za.get(layer) * f;
    faces.push({ up: q.up, moving: true, ref: q.pts, layer, pts: q.pts.map(v => {
      const r = dot(sub(v, p), nx), along = dot(sub(v, p), d);
      const rr = r * Math.cos(th), zz = Math.abs(r) * Math.sin(Math.abs(th)) * Math.sign(th);
      return [p[0] + d[0] * along + nx[0] * rr, p[1] + d[1] * along + nx[1] * rr, zz + z];
    }) });
  });
  return faces;
}
