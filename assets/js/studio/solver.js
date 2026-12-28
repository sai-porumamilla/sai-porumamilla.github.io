// Bar-and-hinge origami solver. Every mesh edge is an axial spring (bar) that keeps the
// paper from stretching; every edge between two triangles is a rotational spring (hinge)
// that drives its dihedral angle toward a goal: creases fold, facets stay flat. Damped
// explicit integration on typed arrays, after Liu & Paulino's MERLIN and Ghassaei's
// Origami Simulator. Pure module, no DOM: runs in node and in a worker.
// ponytail: no collision handling, so layers can pass through each other.

import { build } from './builder-model.js';
import { FoldError } from './flatfold.js';

export class SimError extends Error {}

const KA = 1500, KC = 0.9, KF = 2.5; // axial, crease and facet stiffness per unit length
const DAMPING = 10; // velocity damping per unit of sim time
const RAMP = 0.0125; // fold fraction per unit of sim time: slow enough to stay at equilibrium
const FOLD_MS = 3000; // a whole fold, 0 to 1, takes this long when the machine keeps up
const SIM_PER_MS = 1 / (RAMP * FOLD_MS);
const SETTLED_SPEED = 1e-4; // sheet widths per unit of sim time
// A builder model folds one step at a time, and its creases trail their goal on soft springs.
// Left to the ramp, a step moves before the one under it has landed, folds layers that aren't
// stacked yet, and the paper goes the wrong way round. So the ramp waits while any step's
// crease is further than this from its goal. On 216 seeded random models, 0.5 and 0.35 kept
// every one clean through fold, open and fold again; 0.7 let one tangle.
const LAG = 0.5; // radians
const LANDED = 0.05; // radians: a settled step sits this close to its goal, or the paper jammed
const MAX_STRAIN = 0.1; // paper stretched further than this has tangled
// A hand on the paper is a spring that never pulls harder than this. 30 pops the hypar at
// any fold from 40% up when it has hold of a corner, and strains no pattern past 5%. The thin
// pieces of a builder model take less: in about 130 violent random pulls on two of them, 8 never
// tangled one, and 12 did 16 times.
const GRAB_K = 60, GRAB_MAX = 30, GRAB_THIN = 8;
const TAU = 2 * Math.PI;
const key = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);

// Bars on every edge, hinges on every edge with two triangles. Hinge i-j-k-l: j-k is the
// shared edge, i and l the opposite corners, ordered so the angle is positive for a valley
// seen from +z when triangles wind counter-clockwise.
function topology(p) {
  const edges = new Map();
  p.f.forEach((tri, fi) => {
    for (let e = 0; e < 3; e++) {
      const a = tri[e], b = tri[(e + 1) % 3], o = tri[(e + 2) % 3], k = key(a, b);
      const rec = edges.get(k) || { a: Math.min(a, b), b: Math.max(a, b), wings: [], faces: [] };
      rec.wings.push({ o, dir: a < b ? 1 : -1 }); rec.faces.push(fi);
      edges.set(k, rec);
    }
  });
  const bars = [], hinges = [], faceBars = new Int32Array(3 * p.f.length), filled = new Uint8Array(p.f.length);
  for (const [k, e] of edges) {
    if (e.wings.length > 2) throw new SimError('The paper overlaps itself here.');
    for (const fi of e.faces) faceBars[3 * fi + filled[fi]++] = bars.length;
    if (e.wings.length === 2) {
      const w1 = e.wings.find(w => w.dir === -1) || e.wings[0], w2 = e.wings.find(w => w !== w1);
      hinges.push({ i: w1.o, j: e.a, k: e.b, l: w2.o, t: p.c[k] || 'F', bar: bars.length, stage: p.stage?.[k] ?? -1 });
    }
    bars.push([e.a, e.b]);
  }
  return { bars, hinges, faceBars };
}

// Dihedral fold angle at hinge h (0 = flat, ±π = folded flat) and, when g is given, its
// gradient for the four vertices i, j, k, l as 12 numbers.
export function hingeAngle(x, i, j, k, l, g) {
  const i3 = 3 * i, j3 = 3 * j, k3 = 3 * k, l3 = 3 * l;
  const ax = x[i3] - x[j3], ay = x[i3 + 1] - x[j3 + 1], az = x[i3 + 2] - x[j3 + 2]; // rij
  const bx = x[k3] - x[j3], by = x[k3 + 1] - x[j3 + 1], bz = x[k3 + 2] - x[j3 + 2]; // rkj
  const cx = x[k3] - x[l3], cy = x[k3 + 1] - x[l3 + 1], cz = x[k3 + 2] - x[l3 + 2]; // rkl
  const mx = ay * bz - az * by, my = az * bx - ax * bz, mz = ax * by - ay * bx; // m = rij × rkj
  const nx = by * cz - bz * cy, ny = bz * cx - bx * cz, nz = bx * cy - by * cx; // n = rkj × rkl
  const mm = mx * mx + my * my + mz * mz, nn = nx * nx + ny * ny + nz * nz;
  const bb = bx * bx + by * by + bz * bz, lb = Math.sqrt(bb);
  if (mm < 1e-24 || nn < 1e-24 || bb < 1e-24) return NaN; // a collapsed triangle has no angle
  const sx = my * nz - mz * ny, sy = mz * nx - mx * nz, sz = mx * ny - my * nx; // m × n
  const phi = Math.atan2(-(sx * bx + sy * by + sz * bz) / lb, -(mx * nx + my * ny + mz * nz));
  if (g) {
    const fi = lb / mm, fl = -lb / nn;
    const A = (ax * bx + ay * by + az * bz) / bb, B = (cx * bx + cy * by + cz * bz) / bb;
    g[0] = mx * fi; g[1] = my * fi; g[2] = mz * fi;
    g[9] = nx * fl; g[10] = ny * fl; g[11] = nz * fl;
    for (let d = 0; d < 3; d++) {
      g[3 + d] = g[d] * (A - 1) - g[9 + d] * B;
      g[6 + d] = g[9 + d] * (B - 1) - g[d] * A;
    }
  }
  return phi;
}

// p: { v, f, c } flat, starting at target 0, or fromOps' model, starting folded at target 1.
export function createSim(p) {
  const n = p.v.length, { bars, hinges, faceBars } = topology(p);
  const nb = bars.length, nh = hinges.length;
  const ba = new Int32Array(nb), bb = new Int32Array(nb), bL = new Float64Array(nb), bk = new Float64Array(nb);
  bars.forEach(([a, b], e) => {
    ba[e] = a; bb[e] = b;
    bL[e] = Math.hypot(p.v[a][0] - p.v[b][0], p.v[a][1] - p.v[b][1]);
    if (!(bL[e] > 1e-9)) throw new SimError('Two corners of the paper sit on the same point.');
    bk[e] = KA / bL[e];
  });
  // full: each hinge's angle at target 1. stage: which slice of the target opens it, or -1
  // to follow the target all the way.
  const hv = new Int32Array(4 * nh), hk = new Float64Array(nh), full = new Float64Array(nh), last = new Float64Array(nh);
  const crease = new Uint8Array(nh), stage = new Float64Array(nh), S = p.stages || 1;
  // Facets rest a hair off flat, seeded: a perfectly symmetric sheet can balance on a
  // saddle point (the hypar does) and never pick a way to buckle.
  let seed = 7; const jitter = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2e-3;
  hinges.forEach((h, e) => {
    hv.set([h.i, h.j, h.k, h.l], 4 * e);
    crease[e] = h.t === 'M' || h.t === 'V' ? 1 : 0;
    hk[e] = (crease[e] ? KC : KF) * bL[h.bar];
    full[e] = h.t === 'M' ? -Math.PI : h.t === 'V' ? Math.PI : jitter();
    stage[e] = h.stage;
  });

  const x = new Float64Array(3 * n), vel = new Float64Array(3 * n), F = new Float64Array(3 * n), g = new Float64Array(12);
  p.v.forEach(([a, b], i) => { x[3 * i] = a; x[3 * i + 1] = b; });

  // Time step from the stiffest vertex: a Gershgorin bound on the largest eigenvalue of the
  // stiffness matrix, bars plus hinges, measured on the flat sheet. Half the stable step.
  const stiff = new Float64Array(n);
  for (let e = 0; e < nb; e++) { stiff[ba[e]] += bk[e]; stiff[bb[e]] += bk[e]; }
  for (let e = 0; e < nh; e++) {
    hingeAngle(x, hv[4 * e], hv[4 * e + 1], hv[4 * e + 2], hv[4 * e + 3], g);
    const gn = [0, 1, 2, 3].map(q => Math.hypot(g[3 * q], g[3 * q + 1], g[3 * q + 2])), sum = gn[0] + gn[1] + gn[2] + gn[3];
    for (let q = 0; q < 4; q++) stiff[hv[4 * e + q]] += hk[e] * gn[q] * sum;
  }
  let maxStiff = 0; for (let i = 0; i < n; i++) maxStiff = Math.max(maxStiff, stiff[i]);
  const dt = 0.5 * 2 / Math.sqrt(2 * maxStiff), damp = 1 - DAMPING * dt, rampStep = RAMP * dt;

  let pct = 0, target = 0, steps = 0, settled = false, behind = 0, grab = null, before = null;
  if (p.folded) { // a builder model starts folded: each hinge's full angle is the one it has now
    x.set(p.folded); pct = target = 1;
    for (let e = 0; e < nh; e++) {
      const raw = hingeAngle(x, hv[4 * e], hv[4 * e + 1], hv[4 * e + 2], hv[4 * e + 3]);
      if (raw !== raw) throw new SimError('A piece of this model is too thin to simulate.');
      let d = raw - full[e]; d -= TAU * Math.round(d / TAU); // near ±π for a crease, 0 for a facet
      full[e] = last[e] = full[e] + d;
    }
  }

  const strongest = p.folded ? GRAB_THIN : GRAB_MAX;
  // Pulls the held point toward the hand. Nothing pins the sheet, so the part of the pull that
  // would only carry or spin it whole is spread back over every corner and taken out: the
  // middle and the way it faces stay put, and all that is left bends the paper.
  function pull() {
    const { tri, w, to } = grab, at = [0, 0, 0], c = [0, 0, 0];
    for (let d = 0; d < 3; d++) {
      for (let q = 0; q < 3; q++) at[d] += w[q] * x[3 * tri[q] + d];
      for (let i = d; i < 3 * n; i += 3) c[d] += x[i] / n;
    }
    let f = to.map((t, d) => GRAB_K * (t - at[d]));
    const size = Math.hypot(...f);
    if (size > strongest) f = f.map(v => v * strongest / size);
    let xx = 0, yy = 0, zz = 0, xy = 0, yz = 0, zx = 0;
    for (let i = 0; i < 3 * n; i += 3) {
      const a = x[i] - c[0], b = x[i + 1] - c[1], e = x[i + 2] - c[2];
      xx += b * b + e * e; yy += a * a + e * e; zz += a * a + b * b; xy -= a * b; yz -= b * e; zx -= a * e;
    }
    // spin: the angular acceleration the pull would give the sheet, inertia⁻¹ × torque
    const [r0, r1, r2] = at.map((v, d) => v - c[d]), t = [r1 * f[2] - r2 * f[1], r2 * f[0] - r0 * f[2], r0 * f[1] - r1 * f[0]];
    const A = yy * zz - yz * yz, B = zx * yz - xy * zz, C = xy * yz - yy * zx, det = xx * A + xy * B + zx * C;
    const D = xx * zz - zx * zx, E = xy * zx - xx * yz, G = xx * yy - xy * xy;
    const [p, q, r] = [A * t[0] + B * t[1] + C * t[2], B * t[0] + D * t[1] + E * t[2], C * t[0] + E * t[1] + G * t[2]].map(v => v / det);
    for (let i = 0; i < 3 * n; i += 3) {
      const a = x[i] - c[0], b = x[i + 1] - c[1], e = x[i + 2] - c[2];
      F[i] -= f[0] / n + q * e - r * b; F[i + 1] -= f[1] / n + r * a - p * e; F[i + 2] -= f[2] / n + p * b - q * a;
    }
    for (let k = 0; k < 3; k++) for (let d = 0; d < 3; d++) F[3 * tri[k] + d] += w[k] * f[d];
  }

  function step() {
    if (behind <= LAG) pct = Math.abs(target - pct) <= rampStep ? target : pct + Math.sign(target - pct) * rampStep;
    behind = 0;
    F.fill(0);
    for (let e = 0; e < nb; e++) {
      const a = 3 * ba[e], b = 3 * bb[e];
      const dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2];
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (!(len > 1e-12)) continue;
      const s = bk[e] * (len - bL[e]) / len;
      F[a] += s * dx; F[a + 1] += s * dy; F[a + 2] += s * dz;
      F[b] -= s * dx; F[b + 1] -= s * dy; F[b + 2] -= s * dz;
    }
    for (let e = 0; e < nh; e++) {
      const e4 = 4 * e, raw = hingeAngle(x, hv[e4], hv[e4 + 1], hv[e4 + 2], hv[e4 + 3], g);
      if (raw !== raw) continue;
      let d = raw - last[e]; d -= TAU * Math.round(d / TAU); // unwrap: past ±π keeps counting
      const phi = last[e] + d; last[e] = phi;
      const w = stage[e] < 0 ? pct : Math.max(0, Math.min(1, pct * S - stage[e]));
      const tq = -hk[e] * (phi - w * full[e]);
      if (crease[e] && stage[e] >= 0) behind = Math.max(behind, Math.abs(phi - w * full[e]));
      for (let q = 0; q < 4; q++) {
        const o = 3 * hv[e4 + q];
        F[o] += tq * g[3 * q]; F[o + 1] += tq * g[3 * q + 1]; F[o + 2] += tq * g[3 * q + 2];
      }
    }
    if (grab) pull();
    for (let i = 0; i < 3 * n; i++) { vel[i] = (vel[i] + F[i] * dt) * damp; x[i] += vel[i] * dt; }
    steps++;
  }
  const strainOf = e => {
    const a = 3 * ba[e], b = 3 * bb[e];
    return Math.abs(Math.hypot(x[b] - x[a], x[b + 1] - x[a + 1], x[b + 2] - x[a + 2]) - bL[e]) / bL[e];
  };
  const worstStrain = () => { let m = 0; for (let e = 0; e < nb; e++) m = Math.max(m, strainOf(e)); return m; };
  const still = () => { let m = 0; for (let i = 0; i < 3 * n; i++) m = Math.max(m, Math.abs(vel[i])); return m < SETTLED_SPEED; };

  // A pull that tangled or jammed the paper: it slips out of the hand, back as it was before.
  function slip() {
    x.set(before.x); last.set(before.last); pct = before.pct;
    vel.fill(0); grab = before = null; behind = 0;
  }

  const sim = {
    positions: new Float32Array(3 * n),
    setTarget(t) {
      target = Math.max(0, Math.min(1, Number.isFinite(+t) ? +t : 0));
      if (target !== pct) settled = false;
    },
    // Holds the point at barycentric weights w on a face and pulls it toward a point in space.
    grab(face, w, to) {
      before ||= { x: x.slice(), last: last.slice(), pct };
      grab = { tri: p.f[face], w, to }; settled = false;
    },
    move(to) { if (grab) { grab.to = to; settled = false; } },
    drop() { if (grab) { grab = null; settled = false; } },
    // Integrates at most ms of wall time and ms * SIM_PER_MS of sim time, so a fold takes
    // FOLD_MS on a machine that keeps up and slows down, rather than jumps, on one that doesn't.
    advance(ms) {
      if (settled) return false;
      const until = performance.now() + ms;
      for (let t = ms * SIM_PER_MS, s = 1; t > 0; t -= dt, s++) {
        step();
        if (s % 32) continue;
        const tangled = worstStrain() > MAX_STRAIN;
        if (tangled && before) { slip(); break; }
        if (tangled) throw new SimError('The paper tangled up while folding, so this model can’t be simulated.');
        if (still()) {
          const jammed = !grab && behind > (pct === target ? LANDED : LAG);
          if (jammed && before) { slip(); break; }
          if (jammed) throw new SimError('The paper jammed while folding, so this model can’t be simulated.');
          if (pct === target) { settled = true; if (!grab) before = null; break; }
        }
        if (performance.now() > until) break;
      }
      sim.positions.set(x);
      return !settled;
    },
    faceStrain() {
      const out = new Float32Array(p.f.length);
      for (let fi = 0; fi < p.f.length; fi++)
        out[fi] = Math.max(strainOf(faceBars[3 * fi]), strainOf(faceBars[3 * fi + 1]), strainOf(faceBars[3 * fi + 2]));
      return out;
    },
    stats() {
      let sum = 0, nc = 0;
      for (let e = 0; e < nh; e++) if (crease[e]) { sum += Math.abs(last[e]); nc++; }
      return { target, fold: pct, meanFoldDeg: nc ? sum / nc * 180 / Math.PI : 0, maxStrain: worstStrain(), settled, held: !!grab, steps, dt };
    },
  };
  sim.positions.set(x);
  return sim;
}

// ---------- Builder models ----------
const inv = M => { const d = M[0] * M[4] - M[1] * M[3];
  const a = M[4] / d, b = -M[1] / d, c = -M[3] / d, e = M[0] / d;
  return [a, b, -(a * M[2] + b * M[5]), c, e, -(c * M[2] + e * M[5])]; };
const apply = (M, p) => [M[0] * p[0] + M[1] * p[1] + M[2], M[3] * p[0] + M[4] * p[1] + M[5]];
const area2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const height = (a, b, c) => Math.abs(area2(a, b, c)) / Math.max(Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(b[0] - c[0], b[1] - c[1]), Math.hypot(c[0] - a[0], c[1] - a[1]));
const inside = (q, w) => q.pts.every((a, i) => area2(a, q.pts[(i + 1) % q.pts.length], w) > -1e-9);

// Thinner triangles than this turn the stiff bars into a hair trigger: a fraction of a
// percent of stretch inverts one. On seeded random builder models, every one that blew up
// had a triangle under 0.002 high, and none above 0.0044 did.
const MIN_HEIGHT = 0.004;
const LAYER_GAP = 0.0005, MAX_SLOPE = 0.03; // stacked layers sit this far apart, never steeper than this
const MAX_WRONG = 0.2; // share of the folded model, seen from above, allowed to show the wrong layer

// A finished flat fold as a mesh: the engine's convex pieces, in paper coordinates, welded
// where they meet and fanned into triangles. Two pieces showing different sides are folded
// against each other, and the layer order says which way. Creases open in reverse: the last
// fold opens first, so each stage is the rigid unfolding of one step.
export function fromOps(ops) {
  let st;
  try { st = build(ops); } catch (e) { if (e instanceof FoldError) throw new SimError(`These steps don’t fold: ${e.message}.`); throw e; }
  if (!st.creases.some(c => c.t !== 'U')) throw new SimError('Nothing is folded yet: fold the paper first.');
  const v = [], at = [], owners = [];
  // ponytail: linear scan to weld, fine under the engine's 256-piece cap
  const vid = (p, world, piece) => {
    let j = v.findIndex(w => Math.hypot(w[0] - p[0], w[1] - p[1]) < 1e-7);
    if (j < 0) { j = v.push(p) - 1; at.push(world); owners.push([]); }
    owners[j].push(piece);
    return j;
  };
  const pieces = st.polys.map((q, i) => { const Mi = inv(q.M); return q.pts.map(w => vid(apply(Mi, w), w, i)); });
  // T-junctions: a corner of one piece on the edge of another splits that edge
  const rings = pieces.map(ring => ring.flatMap((a, r) => {
    const b = ring[(r + 1) % ring.length], A = v[a], B = v[b], L2 = (B[0] - A[0]) ** 2 + (B[1] - A[1]) ** 2, on = [];
    v.forEach((P, j) => {
      const t = ((P[0] - A[0]) * (B[0] - A[0]) + (P[1] - A[1]) * (B[1] - A[1])) / L2;
      if (j !== a && j !== b && t > 1e-9 && t < 1 - 1e-9 && Math.abs(area2(A, B, P)) / Math.sqrt(L2) < 1e-7) on.push([t, j]);
    });
    return [a, ...on.sort((p, q) => p[0] - q[0]).map(o => o[1])];
  }));
  // Each piece fanned from its centre, which sits at the piece's own layer height and so
  // keeps it above or below its neighbours there. A piece too thin for that is fanned from
  // the corner whose thinnest triangle is thickest.
  const f = [], facePiece = [];
  rings.forEach((ring, pi) => {
    const m = ring.length, P = j => v[j], cpt = ring.reduce((s, j) => [s[0] + v[j][0] / m, s[1] + v[j][1] / m], [0, 0]);
    const tri = (a, b, c) => { f.push(area2(v[a], v[b], v[c]) > 0 ? [a, b, c] : [a, c, b]); facePiece.push(pi); };
    if (ring.every((j, r) => height(cpt, P(j), P(ring[(r + 1) % m])) >= MIN_HEIGHT)) {
      const c = v.push(cpt) - 1; at.push(apply(st.polys[pi].M, cpt)); owners.push([pi]);
      for (let r = 0; r < m; r++) tri(c, ring[r], ring[(r + 1) % m]);
      return;
    }
    let best = { h: 0, apex: -1 };
    for (let s = 0; s < m; s++) {
      let h = Infinity;
      for (let r = 1; r < m - 1; r++) h = Math.min(h, height(P(ring[s]), P(ring[(s + r) % m]), P(ring[(s + r + 1) % m])));
      if (h > best.h) best = { h, apex: s };
    }
    if (best.h < MIN_HEIGHT) throw new SimError('A sliver of paper in this model is too thin to simulate. Try lining the folds up exactly.');
    for (let r = 1; r < m - 1; r++) tri(ring[best.apex], ring[(best.apex + r) % m], ring[(best.apex + r + 1) % m]);
  });
  // creases from the folded state: pieces showing different sides are folded flat together
  const c = {}, sideOf = q => (q.up === st.up0 ? 1 : -1), wing = new Map();
  f.forEach((t, fi) => { for (let e = 0; e < 3; e++) {
    const k = key(t[e], t[(e + 1) % 3]); (wing.get(k) || wing.set(k, []).get(k)).push(fi); } });
  const centroid = fi => f[fi].reduce((s, j) => [s[0] + v[j][0] / 3, s[1] + v[j][1] / 3], [0, 0]);
  const upAt = (polys, p) => polys.find(q => inside(q, apply(q.M, p)))?.up;
  const foldStep = {};
  for (const [k, [fa, fb]] of wing) {
    if (fb === undefined || facePiece[fa] === facePiece[fb]) continue;
    const A = st.polys[facePiece[fa]], B = st.polys[facePiece[fb]];
    if (A.up === B.up) { c[k] = 'F'; continue; }
    c[k] = (B.layer > A.layer) === (sideOf(A) > 0) ? 'V' : 'M';
    // the step that last folded it: its two sides show the same side before, different after
    const pa = centroid(fa), pb = centroid(fb);
    let was = false;
    st.steps.forEach((s, i) => { const now = upAt(s.after, pa) !== upAt(s.after, pb); if (now && !was) foldStep[k] = i; was = now; });
    // never found: it follows the target with the rest instead of opening in its own stage
  }
  const order = [...new Set(Object.values(foldStep))].sort((a, b) => a - b);
  const stage = Object.fromEntries(Object.entries(foldStep).map(([k, s]) => [k, order.indexOf(s)]));
  // Layer separation: each corner at the mean height of the pieces it belongs to, then pulled
  // in wherever an edge would climb steeper than MAX_SLOPE, so short edges don't stretch.
  const rank = new Map([...new Set(st.polys.map(q => q.layer))].sort((a, b) => a - b).map((l, i) => [l, i]));
  const z = owners.map(o => o.reduce((s, pi) => s + rank.get(st.polys[pi].layer), 0) / o.length * LAYER_GAP);
  const edges = [...wing.keys()].map(k => { const [a, b] = k.split('-').map(Number); return [a, b, MAX_SLOPE * Math.hypot(v[a][0] - v[b][0], v[a][1] - v[b][1])]; });
  for (let pass = 0, moved = true; moved && pass < 500; pass++) {
    moved = false;
    for (const [a, b, lim] of edges) {
      const d = z[a] - z[b], over = Math.abs(d) - lim;
      if (over > 1e-12) { const s = Math.sign(d) * over / 2; z[a] -= s; z[b] += s; moved = true; }
    }
  }
  const folded = new Float64Array(3 * v.length);
  at.forEach((w, j) => folded.set([w[0], w[1], z[j]], 3 * j));
  // ponytail: one height per corner can't stack every model (where two corners of different
  // layers meet, zero-thickness paper has to pinch), so check what it shows from above
  if (wrongOnTop(folded, f, facePiece.map(pi => st.polys[pi].layer)) > MAX_WRONG)
    throw new SimError('Too many layers are stacked in one place to show this model in 3D.');
  return { name: 'Builder model', v, f, c, folded, stage, stages: order.length };
}

// Share of the model's area, seen from above, where the highest triangle isn't on the top
// layer the engine stacked there. A coarse z-buffer is plenty.
function wrongOnTop(x, f, layerOf, W = 96) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let j = 0; j < x.length; j += 3) { x0 = Math.min(x0, x[j]); x1 = Math.max(x1, x[j]); y0 = Math.min(y0, x[j + 1]); y1 = Math.max(y1, x[j + 1]); }
  const s = (W - 1) / Math.max(x1 - x0, y1 - y0, 1e-9), topZ = new Float64Array(W * W).fill(-Infinity);
  const zLayer = new Float64Array(W * W), topLayer = new Float64Array(W * W).fill(-Infinity);
  f.forEach((t, fi) => {
    const P = t.map(j => [(x[3 * j] - x0) * s, (x[3 * j + 1] - y0) * s, x[3 * j + 2]]), A = area2(...P);
    if (Math.abs(A) < 1e-12) return;
    const xs = P.map(p => p[0]), ys = P.map(p => p[1]);
    for (let py = Math.max(0, Math.floor(Math.min(...ys))); py <= Math.min(W - 1, Math.max(...ys)); py++)
      for (let px = Math.max(0, Math.floor(Math.min(...xs))); px <= Math.min(W - 1, Math.max(...xs)); px++) {
        const q = [px + 0.5, py + 0.5], a = area2(P[1], P[2], q) / A, b = area2(P[2], P[0], q) / A, k = py * W + px;
        if (a < 0 || b < 0 || a + b > 1) continue;
        const zq = a * P[0][2] + b * P[1][2] + (1 - a - b) * P[2][2];
        if (zq > topZ[k]) { topZ[k] = zq; zLayer[k] = layerOf[fi]; }
        if (layerOf[fi] > topLayer[k]) topLayer[k] = layerOf[fi];
      }
  });
  let covered = 0, wrong = 0;
  for (let k = 0; k < W * W; k++) if (topLayer[k] > -Infinity) { covered++; if (zLayer[k] !== topLayer[k]) wrong++; }
  return covered ? wrong / covered : 0;
}

// ---------- Patterns ----------
// Each flat at target 0, centred on the origin, about 2 across.
function fit(name, v, f, c) {
  const xs = v.map(p => p[0]), ys = v.map(p => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const s = 2 / Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  return { name, v: v.map(([x, y]) => [(x - cx) * s, (y - cy) * s]), f, c };
}
function waterbomb() { // four diagonal mountains, a horizontal valley, the vertical book fold left flat
  const ring = [[1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0]], f = [], c = {};
  ring.forEach(([x, y], i) => { f.push([0, 1 + i, 1 + ((i + 1) % 8)]); c[key(0, 1 + i)] = x && y ? 'M' : y === 0 ? 'V' : 'F'; });
  return fit('Waterbomb base', [[0, 0], ...ring], f, c);
}
function miura(nx = 6, ny = 5, d = 0.35) { // zig-zag rows of parallelograms
  const v = [], f = [], c = {}, id = (i, j) => j * (nx + 1) + i, Z = j => (j % 2 ? 'M' : 'V'), opp = t => (t === 'M' ? 'V' : 'M');
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) v.push([i, j + (i % 2) * d]);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) f.push([id(i, j), id(i + 1, j), id(i + 1, j + 1)], [id(i, j), id(i + 1, j + 1), id(i, j + 1)]);
  for (let j = 1; j < ny; j++) for (let i = 0; i < nx; i++) c[key(id(i, j), id(i + 1, j))] = Z(j);
  for (let i = 1; i < nx; i++) for (let j = 0; j < ny; j++) c[key(id(i, j), id(i, j + 1))] = i % 2 === 0 ? opp(Z(j)) : Z(j);
  return fit('Miura-ori', v, f, c);
}
function hypar(n = 5) { // concentric squares alternating M and V
  const v = [[0, 0]], f = [], c = {}, Q = [[1, 1], [-1, 1], [-1, -1], [1, -1]], corner = (k, q) => 1 + (k - 1) * 4 + q, R = k => (k % 2 ? 'M' : 'V');
  for (let k = 1; k <= n; k++) for (const [sx, sy] of Q) v.push([sx * k / n, sy * k / n]);
  for (let q = 0; q < 4; q++) f.push([0, corner(1, q), corner(1, (q + 1) % 4)]);
  for (let k = 2; k <= n; k++) for (let q = 0; q < 4; q++) {
    const a = corner(k - 1, q), b = corner(k - 1, (q + 1) % 4), A = corner(k, q), B = corner(k, (q + 1) % 4);
    f.push([a, A, B], [a, B, b]);
  }
  for (let k = 1; k < n; k++) for (let q = 0; q < 4; q++) c[key(corner(k, q), corner(k, (q + 1) % 4))] = R(k);
  // the diagonals are left free: it can't close without bending its panels, so it stalls in a saddle
  for (let q = 0; q < 4; q++) { c[key(0, corner(1, q))] = 'F'; for (let k = 2; k <= n; k++) c[key(corner(k - 1, q), corner(k, q))] = 'F'; }
  return fit('Hypar', v, f, c);
}
export const patterns = { waterbomb: waterbomb(), miura: miura(), hypar: hypar() };
