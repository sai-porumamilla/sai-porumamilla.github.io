// Drawing for the builder: the sheet at rest, a fold in motion seen from above, and the 3D view.
// Nothing here keeps state. builder.js decides what to show.
import { pose, heights } from './flatfold.js';

const NS = 'http://www.w3.org/2000/svg';
export const U = 100; // SVG units per paper unit
const FRONT = '#ff633c', BACK = '#f4ecd6';
export const el = (name, attrs = {}, kids = []) => {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  e.append(...kids);
  return e;
};
export const xy = v => `${+(v[0] * U).toFixed(2)},${+(-v[1] * U).toFixed(2)}`;
export const outline = polys => polys.map(q => `M${q.pts.map(xy).join('L')}Z`).join('');
export const span = polys => {
  const vs = polys.flatMap(q => q.pts), xs = vs.map(v => v[0]), ys = vs.map(v => v[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 };
};

// ---------- Seen from above ----------
export const defs = () => el('defs', {}, [
  el('filter', { id: 'b-soft', x: '-30%', y: '-30%', width: '160%', height: '160%' }, [el('feGaussianBlur', { stdDeviation: 3.2 })]),
  el('linearGradient', { id: 'b-bend', gradientUnits: 'userSpaceOnUse' }, [['0', '#103a33', '.42'], ['.22', '#103a33', '.12'], ['.42', '#fff', '.3'], ['1', '#fff', '0']]
    .map(([offset, c, a]) => el('stop', { offset, 'stop-color': c, 'stop-opacity': a }))),
]);
const face = (q, tag) => el(tag, { ...(tag === 'polygon' ? { points: q.pts.map(xy).join(' ') } : { d: outline([q]) }), class: `face ${q.up ? 'front' : 'back'}` });
// Faces from the bottom layer up. Each layer drops a thin shadow on the ones below it.
export function sheet(polys, tag = 'polygon') {
  const layers = polys.reduce((m, q) => m.set(q.layer, [...(m.get(q.layer) || []), q]), new Map());
  return [...layers].sort((a, b) => a[0] - b[0]).flatMap(([, qs], i) => [
    ...(i ? [el('path', { d: outline(qs), class: 'b-under', transform: 'translate(.5 1.2)' })] : []), ...qs.map(q => face(q, tag))]);
}
export const tableShadow = polys => el('path', { d: outline(polys), class: 'b-table', transform: 'translate(1.5 4)' });

const cut = (pts, p, u) => { // the part of a convex polygon on the u side of the line through p
  const s = v => (v[0] - p[0]) * u[0] + (v[1] - p[1]) * u[1];
  return pts.flatMap((a, i) => {
    const b = pts[(i + 1) % pts.length], sa = s(a), sb = s(b), t = sa / (sa - sb);
    return [...(sa >= 0 ? [a] : []), ...(sa * sb < 0 ? [[a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]] : [])];
  });
};
// A fold held open: { stay, flap, shadow, behind, bend }, for `result` (the finished fold), the
// corner's way from grab to land, and lift (0 pressed flat to 1 in hand).
// The held flap is rolled over a radius r, not creased. Its flat part still lies exactly where
// the finished fold puts it, so the corner stays under the finger; only the bend sits
// (π/2 − 1)r short of the crease, and pressing down rolls it out to the crease.
export function peel(base, result, grab, land, lift, size) {
  const step = result.steps.at(-1), { p, kind } = step.op, D = Math.hypot(land[0] - grab[0], land[1] - grab[1]);
  const u = [(land[0] - grab[0]) / D, (land[1] - grab[1]) / D], r = Math.min(size * 0.055, D * 0.28) * lift;
  const e = r * (Math.PI / 2 - 1), q = [p[0] + u[0] * e, p[1] + u[1] * e];
  const whole = new Set(base.polys.map(b => b.pts)); // layers the fold leaves alone keep their points
  const trim = b => ({ ...b, pts: cut(b.pts, q, u) }), some = b => b.pts.length > 2;
  const stay = result.polys.slice(0, step.stayN).map(b => (whole.has(b.pts) ? b : trim(b))).filter(some);
  const flap = result.polys.slice(step.stayN).map(trim).filter(some);
  const up = v => ((v[0] - q[0]) * u[0] + (v[1] - q[1]) * u[1]) / (D / 2); // 0 at the bend, 1 at the held corner
  const drop = z => lift * size * (0.02 + 0.07 * Math.min(1.4, z));
  return { stay, flap, behind: kind === 'M', moving: step.moving, lift,
    shadow: flap.map(b => ({ pts: b.pts.map(v => { const s = drop(up(v)); return [v[0] + s * 0.45, v[1] - s]; }) })),
    bend: { from: q, to: [q[0] + u[0] * (r * 3.2 + 1e-4), q[1] + u[1] * (r * 3.2 + 1e-4)] } };
}
// The same shape for a step part way through, from its 3D pose looked at from straight above.
export function above(faces, f) {
  const over = f < 0.5, moving = faces.filter(q => q.over);
  const flap = moving.map(q => ({ ...q, up: over ? q.up : !q.up, layer: over ? -q.layer : q.layer }));
  const lean = Math.sin(f * Math.PI);
  return { stay: faces.filter(q => !q.over), flap, behind: moving[0]?.over < 0, lift: Math.min(1, lean * 2), tilt: lean,
    shadow: flap.map(q => ({ pts: q.pts.map(([x, y, z]) => { const s = Math.abs(z) * 0.16; return [x + s * 0.45, y - s]; }) })) };
}
export function motion({ stay, flap, shadow, behind, moving, lift, bend, tilt }, defs) {
  const cast = el('path', { d: outline(behind ? stay : shadow), class: 'b-cast', opacity: lift, ...(behind && { transform: 'translate(1 2.5)' }) });
  const over = [...sheet(flap, 'path')], d = outline(flap);
  if (bend) {
    const g = defs.querySelector('#b-bend'), [[x1, y1], [x2, y2]] = [bend.from, bend.to];
    for (const [k, v] of Object.entries({ x1, y1: -y1, x2, y2: -y2 })) g.setAttribute(k, v * U);
    over.push(el('path', { d, fill: 'url(#b-bend)', opacity: lift }));
  }
  if (tilt) over.push(el('path', { d, class: 'b-tilt', opacity: tilt * 0.3 }));
  const under = sheet(stay, 'path');
  return [tableShadow(behind ? [...flap, ...stay] : stay),
    ...(moving ? [el('path', { d: outline(moving), class: 'b-left', opacity: lift })] : []),
    ...(behind ? [...over, cast, ...under, el('path', { d, class: 'b-through', opacity: lift })] : [...under, cast, ...over])];
}

// ---------- In 3D ----------
export const flatFaces = polys => { const z = heights(polys);
  return polys.map(q => ({ pts: q.pts.map(v => [v[0], v[1], z.get(q.layer)]), up: q.up, layer: q.layer, over: 0 })); };
// A step at fraction f. `over` says which side of the resting paper a moving piece is on.
export function stepFaces(step, before, f) {
  if (!step.flip) return pose(step, f).map(q => ({ ...q, over: q.moving ? (step.op.kind === 'V' ? 1 : -1) : 0 }));
  // turning over swings about the vertical axis, raised so the low side clears the table
  const c = Math.cos(f * Math.PI), s = Math.sin(f * Math.PI), z = heights(before);
  const far = Math.max(...before.flatMap(q => q.pts.map(v => Math.abs(v[0])))), top = Math.max(...z.values());
  return before.map(q => ({ up: q.up, layer: -q.layer, over: 1, ref: q.pts,
    pts: q.pts.map(([x, y]) => { const h = z.get(q.layer); return [x * c + h * s, y, h * c - x * s + far * s + top * f]; }) }));
}
const ELEV = 40 * Math.PI / 180, FAR = 7;
const eye = yaw => { const cy = Math.cos(yaw * Math.PI / 180), sy = Math.sin(yaw * Math.PI / 180), ce = Math.cos(ELEV), se = Math.sin(ELEV);
  return ([x, y, z]) => { const y1 = x * sy + y * cy, k = FAR / (FAR + y1 * ce - z * se); return [(x * cy - y * sy) * k, -(y1 * se + z * ce) * k]; }; };
// What the 3D view frames: a ball round the paper, so orbiting never changes the zoom.
export function frame(faces) {
  const { cx, cy } = span(faces), zs = faces.flatMap(q => q.pts.map(v => v[2]));
  const cz = faces.every(q => q.over) ? (Math.min(...zs) + Math.max(...zs)) / 2 : 0; // turning over lifts the whole model
  return { c: [cx, cy, cz], R: Math.max(0.5, ...faces.flatMap(q => q.pts.map(v => Math.hypot(v[0] - cx, v[1] - cy, v[2] - cz)))) };
}
export const mix = (a, b, k) => ({ c: a.c.map((x, i) => x + (b.c[i] - x) * k), R: a.R + (b.R - a.R) * k });
export const viewBox = ({ c, R }, yaw) => { const [x, y] = eye(yaw)(c), s = R * 2.1 * U; return [x * U - s / 2, y * U - s / 2, s, s].map(v => +v.toFixed(3)).join(' '); };

const LIGHT = [-0.3, -0.7, 0.65], ln = Math.hypot(...LIGHT);
const area = pts => pts.reduce((s, a, i) => { const c = pts[(i + 1) % pts.length]; return s + a[0] * c[1] - a[1] * c[0]; }, 0);
const shade = (hex, k) => '#' + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
const shadeDefs = el('defs', {}, [el('radialGradient', { id: 'b-shade' }, [['0', '.7'], ['.5', '.35'], ['1', '0']]
  .map(([offset, a]) => el('stop', { offset, 'stop-color': '#04100d', 'stop-opacity': a })))]);
export function solid(faces, yaw) {
  const see = eye(yaw);
  const shown = faces.map(f => {
    const pts = f.pts.map(see), [p0, p1, p2] = f.pts, u = [0, 1, 2].map(i => p1[i] - p0[i]), v = [0, 1, 2].map(i => p2[i] - p0[i]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    // a sheet lying flat gets full light, so the cream side reads as paper; tilted flaps darken
    const light = Math.min(1, 0.6 + 0.62 * Math.abs(n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]) / (Math.hypot(...n) || 1) / ln);
    const same = area(pts) * area((f.ref || f.pts).map(q => [q[0], -q[1]])) > 0; // mirrored: we see the other side
    // The resting paper is one flat stack and the flap another, hinged on it and seen from
    // above, so whole stacks sort by side. A flap's layers count down until it turns away.
    return { pts, fill: shade(same ? (f.up ? FRONT : BACK) : (f.up ? BACK : FRONT), light), over: f.over, rank: f.over && same ? -f.layer : f.layer };
  }).sort((a, b) => a.over - b.over || a.rank - b.rank);
  // a soft contact shadow: the paper's outline dropped to the table, as a blurred ellipse
  const { cx, cy, w, h } = span(faces.map(f => ({ pts: f.pts.map(([x, y]) => see([x, y, -0.02])) })));
  return [shadeDefs, el('ellipse', { class: 'b-shadow', cx: cx * U, cy: (cy + 0.04) * U, rx: w * 0.56 * U, ry: h * 0.56 * U }),
    ...shown.map(f => el('polygon', { points: f.pts.map(v => `${+(v[0] * U).toFixed(2)},${+(v[1] * U).toFixed(2)}`).join(' '), fill: f.fill }))];
}
