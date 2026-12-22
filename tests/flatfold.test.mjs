// Checks for the fold engine and the builder model. Run: node tests/flatfold.test.mjs
// 1-10 are the regression checks from the engine's adversarial review; 11 on cover the builder.
import assert from 'node:assert/strict';
import { paper, fold, flip, pose, heights, LAYER_Z, ops, replay, replayFit, creasePattern, FoldError, MAX_STEPS } from '../assets/js/studio/flatfold.js';
import { square as diamond, starts, build, encode, decode, normalize, newDoc, addStep, editStep, lineage, snapFold, snapGrab, landmarks, caption, toFold, tryFold } from '../assets/js/studio/builder-model.js';

const cup = () => build(starts.cup.ops);
function forkDiamond() { // after step 1, take a different path
  const st = paper(diamond, { up: false });
  fold(st, { p: [0, 0], d: [1, 0], side: -1, text: 'Valley-fold the bottom corner up to the top' });
  fold(st, { p: [0.5, 0.5], d: [1, 1], side: -1, text: 'Fold the right corner up to the top' });
  fold(st, { p: [-0.5, 0.5], d: [1, -1], side: -1, text: 'Fold the left corner up to the top' });
  return st;
}
function forkHalf() {
  const st = paper(diamond, { up: false });
  fold(st, { p: [0, 0], d: [1, 0], side: -1, text: 'Valley-fold the bottom corner up to the top' });
  fold(st, { p: [0, 0], d: [0, 1], side: -1, kind: 'V', text: 'Fold in half, right to left' });
  return st;
}

const r = a => [Math.cos(a * Math.PI / 180), Math.sin(a * Math.PI / 180)];
const H = 2 - Math.SQRT2;
const throwsFold = (fn, msg) => assert.throws(fn, e => e instanceof FoldError && (!msg || e.message.includes(msg)));
const key = st => JSON.stringify(st.polys.map(q => [q.layer, q.up, q.pts.map(v => v.map(x => +x.toFixed(6)))]).sort());
const creaseKey = st => JSON.stringify(creasePattern(st).map(c => [c.t, ...c.a, ...c.b].map(x => typeof x === 'number' ? +x.toFixed(6) : x)).sort());

// Kawasaki + Maekawa at every interior vertex of the planar crease graph
function flatFoldable(st) {
  const segs = creasePattern(st).filter(c => c.t !== 'U'), byV = new Map(), at = [];
  const k = p => { const v = at.find(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-6) || (at.push(p), p); return v.map(x => x.toFixed(5)).join(','); };
  for (const c of segs) for (const [a, b] of [[c.a, c.b], [c.b, c.a]]) {
    if (Math.abs(a[0]) + Math.abs(a[1]) > 1 - 1e-6) continue; // on the diamond's boundary
    (byV.get(k(a)) || byV.set(k(a), []).get(k(a))).push({ ang: Math.atan2(b[1] - a[1], b[0] - a[0]), t: c.t });
  }
  for (const [v, rays] of byV) {
    rays.sort((p, q) => p.ang - q.ang);
    const M = rays.filter(x => x.t === 'M').length, V = rays.length - M;
    assert.equal(Math.abs(M - V), 2, `Maekawa at ${v}: M=${M} V=${V}`);
    let alt = 0; rays.forEach((x, i) => { const nx = rays[(i + 1) % rays.length]; let a = nx.ang - x.ang; if (a <= 0) a += 2 * Math.PI; alt += i % 2 ? -a : a; });
    assert.ok(Math.abs(alt) < 1e-6, `Kawasaki at ${v}: ${alt}`);
  }
  return byV.size;
}

// 1. step lists replay exactly (GPT #2, Muse F1, Gemini #1) and survive JSON
for (const make of [cup, forkDiamond, forkHalf]) {
  const st = make(), again = replay(diamond, false, JSON.parse(JSON.stringify(ops(st))));
  assert.equal(key(again), key(st)); assert.equal(creaseKey(again), creaseKey(st));
  flatFoldable(st);
}
assert.deepEqual(cup().steps.map(s => s.sig.moving), [1, 2, 2, 1, 0, 1]);

// 2. "Top layer" moves the flap with what is hinged to it, never tears (GPT #1, Gemini #3b)
{ const st = paper(diamond, { up: false });
  fold(st, { p: [0, 0], d: [1, 0], side: -1 });
  fold(st, { p: [0, 0], d: [0, 1], side: -1, layers: 'top', grab: [1, 0] });
  assert.equal(st.steps[1].sig.moving, 2); flatFoldable(st); }
// cup step 4 picks the front flap, not the topmost corner flap (Gemini #3a)
{ const st = cup(); assert.equal(st.steps[3].sig.moving, 1); assert.equal(st.steps[3].sig.creases, 1); }

// 3. nothing passes through other layers (Muse F3, Gemini #3c)
{ const st = cup(); const s = paper(diamond, { up: false }); for (const o of ops(st).slice(0, 3)) fold(s, o);
  throwsFold(() => fold(s, { p: [0, H], d: [1, 0], side: 1, kind: 'M', layers: 'top', grab: [0, 1] }), 'in the way'); }

// 4. folds where nothing stays put are refused, so no contradictory creases (GPT #3, Muse F2)
{ const st = paper(diamond, { up: false }); fold(st, { p: [0, 0], d: [1, 0], side: -1 });
  throwsFold(() => fold(st, { p: [0, 0], d: [1, 0], side: 1, kind: 'M' }), 'nothing stays put');
  throwsFold(() => fold(st, { p: [0, 0], d: [1, 0], side: 1 }), 'nothing stays put'); }
// folding the top flap back along its crease unfolds it to 'U', one segment, no duplicates
{ const st = paper(diamond, { up: false }); fold(st, { p: [0, 0], d: [1, 0], side: -1 });
  fold(st, { p: [0, 0], d: [1, 0], side: 1, layers: 'top', grab: [0, 1] });
  assert.deepEqual(st.creases.map(c => c.t), ['U']); assert.equal(st.polys.length, 2); }

// 5. degenerate drags are refused, never recorded (GPT #6, Muse F4, Gemini #3d)
{ const st = paper(diamond);
  throwsFold(() => fold(st, { p: [0, 0], d: [0, 0] }), 'no direction');
  throwsFold(() => fold(st, { p: [5, 0], d: [0, 1], side: -1 }), 'misses');
  throwsFold(() => fold(st, { p: [5, 0], d: [0, 1], side: 1 }), 'nothing stays put');
  assert.equal(st.steps.length, 0); assert.equal(st.polys.length, 1); }

// 6. no duplicate points (Muse F6, Gemini #5)
for (const make of [cup, forkDiamond, forkHalf]) for (const s of make().steps) for (const q of s.after)
  q.pts.forEach((v, i) => { const w = q.pts[(i + 1) % q.pts.length]; assert.ok(Math.hypot(v[0] - w[0], v[1] - w[1]) > 1e-7, 'duplicate point'); });

// 7. crease pattern is planar: no crease ends inside another (Gemini #4)
for (const make of [cup, forkDiamond, forkHalf]) { const cp = creasePattern(make());
  for (const c of cp) for (const e of cp) for (const q of [e.a, e.b]) {
    const u = [c.b[0] - c.a[0], c.b[1] - c.a[1]], L2 = u[0] ** 2 + u[1] ** 2, t = ((q[0] - c.a[0]) * u[0] + (q[1] - c.a[1]) * u[1]) / L2;
    const off = Math.abs(u[0] * (q[1] - c.a[1]) - u[1] * (q[0] - c.a[0])) / Math.sqrt(L2);
    assert.ok(!(t > 1e-6 && t < 1 - 1e-6 && off < 1e-6), 'T-junction'); } }

// 8. labels follow the side that started face up (Gemini #7)
{ const a = paper(diamond); fold(a, { p: [0, 0], d: [1, 0], side: -1 }); assert.equal(a.creases[0].t, 'V');
  const b = paper(diamond, { up: false }); fold(b, { p: [0, 0], d: [1, 0], side: -1 }); assert.equal(b.creases[0].t, 'V'); }

// 9. editing step 2 replays later steps only while they still fit (Muse F5, Gemini #2)
{ const st = cup();
  for (const ang of [55, 60, 75]) { const list = JSON.parse(JSON.stringify(ops(st)));
    list[1] = { ...list[1], d: r(ang) };
    const res = replayFit(diamond, false, list, st);
    assert.ok(res.fitted < list.length, `${ang}° should branch`); flatFoldable(res.st); }
  const same = replayFit(diamond, false, ops(st), st); assert.equal(same.fitted, 6); }

// 10. animation starts and ends at the drawn layer heights (GPT #5)
for (const s of [...cup().steps, ...build(starts.blintz.ops).steps].filter(s => !s.flip)) {
  const at = f => pose(s, f).map(q => +q.pts[0][2].toFixed(9)), za = heights(s.after), zb = heights(s.before);
  assert.deepEqual(at(1), s.after.map(q => +za.get(q.layer).toFixed(9)));
  assert.deepEqual(at(0), [...s.after.slice(0, s.stayN), ...s.moving].map(q => +zb.get(q.layer).toFixed(9))); }
// the blintz's 12 pieces sit on 12 ranked heights, not on layer numbers up to 28 (Gemini r2 #7)
{ const z = [...heights(build(starts.blintz.ops).polys).values()];
  assert.equal(Math.max(...z) - Math.min(...z), 11 * LAYER_Z); }

// 11. kite and blintz bases are straight folds that Maekawa and Kawasaki accept
{ const kite = build(starts.kite.ops), blintz = build(starts.blintz.ops);
  for (const st of [kite, blintz]) { flatFoldable(st); for (const o of ops(st)) assert.ok(o.flip || o.kind === 'V'); }
  // kite: the diagonal is folded and unfolded, then two valleys 22.5° off it meet at the bottom corner
  assert.deepEqual(kite.creases.map(c => c.t).sort(), ['U', 'V', 'V']);
  for (const c of kite.creases.filter(c => c.t === 'V')) {
    const lo = c.a[1] < c.b[1] ? c.a : c.b, hi = lo === c.a ? c.b : c.a;
    assert.deepEqual(lo.map(x => +x.toFixed(9) || 0), [0, -1]);
    assert.ok(Math.abs(Math.abs(Math.atan2(hi[0] - lo[0], hi[1] - lo[1])) * 180 / Math.PI - 22.5) < 1e-9);
  }
  // blintz: both diagonals unfolded, four valley lines (each split where a diagonal crosses it),
  // and a square half the size with four flaps on top
  const t = creasePattern(blintz).map(c => c.t);
  assert.equal(t.filter(x => x === 'V').length, 8); assert.equal(t.filter(x => x === 'U').length, 8);
  const lines = kind => new Set(blintz.creases.filter(c => c.t === kind).map(c => c.step)).size;
  assert.equal(lines('V'), 4); assert.equal(lines('U'), 2);
  assert.ok(Math.max(...blintz.polys.flatMap(q => q.pts.map(v => Math.max(Math.abs(v[0]), Math.abs(v[1]))))) < 0.5 + 1e-9);
  const area = q => Math.abs(q.pts.reduce((s, a, i) => { const b = q.pts[(i + 1) % q.pts.length]; return s + a[0] * b[1] - a[1] * b[0]; }, 0)) / 2;
  const upArea = blintz.polys.filter(q => q.up).reduce((s, q) => s + area(q), 0);
  assert.ok(Math.abs(upArea - 1) < 1e-9, `the four flaps cover the blintzed square: ${upArea}`);
}

// 12. share links: decode(encode(x)) replays to the same paper, and a 15-step model stays short
const fifteen = [...starts.blintz.ops, { flip: true },
  { p: [0.25, 0.25], d: [1, -1], side: 1 }, { p: [-0.25, 0.25], d: [1, 1], side: 1 },
  { p: [-0.25, -0.25], d: [1, -1], side: -1 }, { p: [0.25, -0.25], d: [1, 1], side: -1 },
  { p: [0, 0.1], d: r(8), side: -1, kind: 'M' }, { p: [0, 0], d: [0, 1], side: 1 }];
for (const list of [starts.cup.ops, starts.kite.ops, starts.blintz.ops, ops(forkDiamond()), ops(forkHalf()), fifteen]) {
  const st = build(list), back = decode(encode(list));
  assert.equal(back.length, list.length);
  assert.equal(key(build(back)), key(st)); assert.equal(creaseKey(build(back)), creaseKey(st));
  back.forEach((o, i) => { assert.equal(!!o.flip, !!list[i].flip); if (!o.flip) { assert.equal(o.kind, list[i].kind || 'V'); assert.equal(o.layers, list[i].layers || 'all'); } });
}
assert.equal(build(fifteen).steps.length, 15);
const link = encode(fifteen);
assert.ok(link.length <= 240, `15-step link is ${link.length} characters`);
assert.equal(caption(build(decode(encode(starts.cup.ops))).steps[1]), starts.cup.ops[1].text); // recipe captions survive a link
assert.deepEqual(decode('AQ'), [{ flip: true, text: 'Turn the model over' }]);
for (const bad of ['!!', 'A', 'AA', '_'.repeat(5000), 'EA', 'Ag']) assert.throws(() => decode(bad));
assert.deepEqual(decode(''), []);
{ const o = normalize({ p: [0.3, 0.1], d: r(31), side: -1, kind: 'M', layers: 'top', grab: [0.4, 0.3] });
  assert.equal(encode([o]), encode([normalize(o)])); } // normal form is a fixed point

// 13. branches: folding at an earlier step forks and keeps the old branch; editing replays or forks
{ const cupOps = starts.cup.ops, alt = normalize({ p: [0.5, 0.5], d: [1, 1], side: -1 });
  let doc = { ...newDoc('Cup', cupOps), at: 1 };
  doc = addStep(doc, alt);
  assert.equal(doc.branches.length, 2); assert.equal(doc.cur, 1); assert.equal(doc.at, 2);
  assert.equal(doc.branches[0].ops, cupOps); // untouched
  assert.deepEqual(lineage(doc), [{ parent: -1, at: 0 }, { parent: 0, at: 1 }]);
  const again = addStep({ ...doc, cur: 0, at: 1 }, alt); // the same fold from the same step: no duplicate
  assert.equal(again.branches.length, 2); assert.equal(again.cur, 1);
  const ext = addStep(doc, { flip: true });
  assert.equal(ext.branches.length, 2); assert.equal(ext.branches[1].ops.length, 3);

  // edit step 2 to an angle the rest no longer fits: a new branch, the old one whole
  const cupDoc = newDoc('Cup', cupOps);
  const moved = editStep(cupDoc, 1, { ...cupOps[1], d: r(60) });
  assert.equal(moved.doc.branches.length, 2); assert.equal(moved.doc.branches[0].ops, cupOps);
  assert.ok(moved.kept > 0 && moved.from > 2); assert.equal(moved.doc.branches[1].ops.length + moved.kept, 6);
  // edit to the same fold: everything replays in place
  const same = editStep(cupDoc, 1, normalize(cupOps[1]));
  assert.equal(same.kept, 0); assert.equal(same.doc.branches.length, 1); assert.equal(same.doc.branches[0].ops.length, 6);
  // edit step 1 to the mirror fold (top corner down): later steps are tried on the new paper
  const first = editStep(cupDoc, 0, normalize({ p: [0, 0], d: [1, 0], side: 1 }));
  assert.ok(first.doc.branches.some(b => b.ops === cupOps));
  assert.throws(() => editStep(cupDoc, 0, { p: [5, 0], d: [0, 1], side: 1 }), FoldError);
}

// 14. folding by hand: snapped drags from near the right spots give back the exact recipes
const handFold = (steps, tol = 0.06) => {
  let st = build([]); const out = [];
  for (const s of steps) {
    if (s.flip) { out.push({ flip: true }); st = tryFold(st, { flip: true }); continue; }
    const grab = snapGrab(st, [s.grab[0] + 0.02, s.grab[1] - 0.015], tol);
    const snap = snapFold(st, grab, [s.to[0] - 0.02, s.to[1] + 0.02], tol);
    assert.ok(snap, 'a fold');
    const op = normalize({ ...snap.op, kind: s.kind || 'V', layers: s.layers || 'all' });
    st = tryFold(st, op); out.push(op);
  }
  return out;
};
{ const land2 = [1 - Math.SQRT2, H];
  const byHand = handFold([
    { grab: [0, -1], to: [0, 1] }, { grab: [1, 0], to: land2 }, { grab: [-1, 0], to: [-land2[0], H] },
    { grab: [0, 1], to: [0, 2 * H - 1], layers: 'top' }, { flip: true }, { grab: [0, 1], to: [0, 2 * H - 1] }]);
  assert.equal(key(build(byHand)), key(cup())); assert.equal(creaseKey(build(byHand)), creaseKey(cup()));
  const kite = handFold([{ grab: [-1, 0], to: [1, 0] }, { grab: [1, 0], to: [-1, 0], layers: 'top' },
    { grab: [-1, 0], to: [0, Math.SQRT2 - 1] }, { grab: [1, 0], to: [0, Math.SQRT2 - 1] }]);
  assert.equal(creaseKey(build(kite)), creaseKey(build(starts.kite.ops)));
  const blintz = handFold([{ grab: [-1, 0], to: [1, 0] }, { grab: [1, 0], to: [-1, 0], layers: 'top' },
    { grab: [0, -1], to: [0, 1] }, { grab: [0, 1], to: [0, -1], layers: 'top' },
    { grab: [0, -1], to: [0, 0] }, { grab: [1, 0], to: [0, 0] }, { grab: [0, 1], to: [0, 0] }, { grab: [-1, 0], to: [0, 0] }]);
  assert.equal(key(build(blintz)), key(build(starts.blintz.ops)));
  // without snapping the same drag folds where the pointer is
  const free = snapFold(build([]), [0, -1], [0.03, 0.9], 0.06, { snap: false });
  assert.equal(free.label, 'free'); assert.ok(Math.abs(free.angle - 179.1) < 0.01);
  assert.equal(snapGrab(build([]), [2, 2], 0.06), null); // off the paper picks up nothing
}

// 15. captions come from the fold when a step has no text
{ const st = build([{ p: [0, 0], d: [1, 0], side: -1 }, { p: [0.5, 0.5], d: [1, 1], side: -1, kind: 'M', layers: 'top', grab: [1, 0] }, { flip: true }]);
  assert.equal(caption(st.steps[0]), starts.cup.ops[0].text); // the cup starts the same way
  assert.equal(caption(st.steps[1]), 'Mountain-fold the bottom right corner to the top corner (top layer only)');
  assert.equal(caption(st.steps[2]), 'Turn the model over');
  assert.equal(caption(cup().steps[1]), starts.cup.ops[1].text); }

// 16. FOLD export: the cup's crease pattern on the unit square, with its border split at crease ends
{ const f = toFold(cup(), 'Cup'), n = f.vertices_coords.length;
  assert.equal(f.file_spec, 1.2); assert.deepEqual(f.frame_classes, ['creasePattern']);
  assert.equal(f.edges_vertices.length, f.edges_assignment.length); assert.equal(f.edges_foldAngle.length, f.edges_assignment.length);
  for (const [u, v] of f.edges_vertices) assert.ok(u < n && v < n && u !== v);
  for (const [x, y] of f.vertices_coords) assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1);
  const count = a => f.edges_assignment.filter(x => x === a).length;
  assert.equal(count('M') + count('V'), creasePattern(cup()).length);
  const ends = new Set(f.edges_vertices.flatMap((e, i) => (f.edges_assignment[i] === 'B' ? e : [])));
  assert.equal(count('B'), ends.size); // the border is one closed loop
  assert.ok(count('B') > 4); }


// ---------- Second review round ----------
// 17. a crease that is unfolded and folded again takes the new fold's assignment (GPT r2 #1)
{ const [a, b] = starts.kite.ops.map(normalize), s = build([a, b, a]);
  assert.deepEqual(s.creases.map(c => c.t), ['V']);
  assert.deepEqual(toFold(s, 't').edges_assignment.filter(x => x !== 'B'), ['V']);
  const m = build([a, b, normalize({ ...a, kind: 'M' })]);
  assert.deepEqual(m.creases.map(c => c.t), ['M']); }

// 18. seeded fuzz of random drags: Maekawa and Kawasaki hold at every interior vertex after
// every fold, and each sequence replays exactly from its share link
{ let seed = 97; const rand = () => (seed = 48271 * seed % 2147483647) / 2147483647, pick = a => a[Math.floor(rand() * a.length)];
  let folds = 0;
  for (let i = 0; i < 400; i++) {
    let s = build([]); const list = [];
    for (let j = 0; j < 8; j++) {
      const marks = landmarks(s), snap = snapFold(s, pick(marks), pick(marks), 0.05);
      if (!snap) continue;
      const op = normalize({ ...snap.op, kind: pick(['M', 'V']), layers: pick(['all', 'top']) });
      try { s = tryFold(s, op); } catch (e) { if (!(e instanceof FoldError)) throw e; continue; }
      list.push(op); folds++;
      flatFoldable(s);
      const vs = toFold(s, 't').vertices_coords; // the FOLD export joins crease ends into one vertex
      vs.forEach((v, a) => vs.forEach((w, b) => assert.ok(a === b || Math.hypot(v[0] - w[0], v[1] - w[1]) > 1e-6, `FOLD vertices ${a} and ${b} coincide`)));
    }
    assert.equal(key(build(decode(encode(list)))), key(s), `sequence ${i} replays from its link`);
  }
  assert.ok(folds > 1500, `the fuzz folds: ${folds}`); }

// 19. "Top layer" moves the flap under the grabbed point, with what is hinged to it, or refuses (GPT r2 #2)
{ let moved = 0;
  for (const first of [[-0.5, 0], [0, 0], [0.5, 0], [0.75, 0]]) {
    const f = normalize(snapFold(build([]), [-1, 0], first, 0.06).op), s = build([f]);
    for (const target of landmarks(s)) {
      const snap = snapFold(s, [1, 0], target, 0.06); if (!snap) continue;
      let z; try { z = build([f, normalize({ ...snap.op, layers: 'top' })]); } catch (e) { if (e instanceof FoldError) continue; throw e; }
      assert.ok(z.steps.at(-1).moving.some(q => q.pts.some(v => Math.hypot(v[0] - 1, v[1]) < 1e-7)), `grabbed [1,0], landed ${target}`);
      moved++;
    }
  }
  assert.ok(moved > 0);
  // a top-layer fold needs the point it picks up, and a point off every moving flap is refused
  throwsFold(() => fold(paper(diamond), { p: [0, 0], d: [0, 1], side: 1, layers: 'top' }), 'pick up');
  throwsFold(() => fold(paper(diamond), { p: [0, 0], d: [0, 1], side: 1, layers: 'top', grab: [0.5, 0] }), 'pick up'); }

// 20. a pathological share link stops at a clear refusal in bounded time (GPT r2 #3)
{ const ops15 = Array.from({ length: 15 }, (_, i) => ({ p: [i % 2 ? 0 : i < 2 ? 0 : 2 ** -(i / 2), i % 2 && i > 1 ? 2 ** -Math.floor(i / 2) : 0],
    d: i % 2 ? [1, 0] : [0, 1], side: i < 2 ? (i % 2 ? -1 : 1) : (i % 2 ? 1 : -1) }));
  const t0 = performance.now(); let s = build([]), err = null;
  for (const o of decode(encode(ops15))) { try { s = tryFold(s, o); } catch (e) { if (!(e instanceof FoldError)) throw e; err = e; break; } }
  creasePattern(s); toFold(s, 't');
  const ms = performance.now() - t0;
  assert.ok(err && /too many layers/.test(err.message), err?.message);
  assert.ok(ms < 1000, `pathological link took ${ms.toFixed(0)} ms`); }

// 21. recipe captions only where the steps before match the recipe too (GPT r2 #4)
{ const fromBlank = op => caption(build([normalize(op)]).steps[0]);
  assert.equal(fromBlank(starts.blintz.ops[3]), 'Valley-fold the top corner to the bottom corner (top layer only)');
  assert.equal(fromBlank(starts.blintz.ops[7]), 'Valley-fold the left corner to the center');
  for (const k of ['kite', 'blintz', 'cup']) assert.deepEqual(build(decode(encode(starts[k].ops))).steps.map(caption), starts[k].ops.map(o => o.text));
  const kite = starts.kite.ops.map(normalize); // a recipe step after a freeform one is freeform too
  assert.notEqual(caption(build([...kite.slice(0, 2), kite[3]]).steps[2]), starts.kite.ops[3].text); }

// 22. the share-link codec: one step limit on both sides, and no undefined bytes (GPT r2 #5)
{ const flips = n => Array(n).fill({ flip: true });
  assert.equal(decode(encode(flips(MAX_STEPS))).length, MAX_STEPS);
  assert.throws(() => encode(flips(MAX_STEPS + 1)), /steps/);
  assert.throws(() => decode(encode(flips(MAX_STEPS)) + 'AQ'));
  let s = build([]); for (let i = 0; i < MAX_STEPS; i++) s = tryFold(s, { flip: true });
  throwsFold(() => tryFold(s, { flip: true }), 'steps');
  const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const ok = b64([16, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(decode(ok).length, 1);
  for (const bytes of [[16, 255, 0, 0, 0, 0, 0, 0, 0, 0], [16, 16, 0, 0, 0, 0, 0, 0, 0, 0], [32], [3], [17, 0], [48, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 64, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]]) // the last angle is 5 rad, past π
    assert.throws(() => decode(b64(bytes)), `bytes ${bytes}`);
  assert.throws(() => decode('EP8AAAAAAAAAAA')); }

console.log(`all checks pass (15-step share link: ${link.length} characters)`);
