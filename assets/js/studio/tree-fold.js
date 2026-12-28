// The paper of the fold tree. One sheet unit is one unit in 3D, and a sheet is 400 units wide.
// A stage folds its parent's shape into its own as t runs from 0 to 1:
//   sheet  points on the crease pattern, seen from the colored side
//   faces  triangles between those points
//   pose   t => where each point is, as [x, height, z]
import { models } from './models.js';

const rad = Math.PI / 180;
const { sin, cos, tan, atan, hypot, sqrt, min, max, abs } = Math;

// The sheet flat on the floor, colored side up, with its corners on the x and z axes.
const flat = ([x, y]) => [(400 - x - y) / sqrt(2), 0, (x - y) / sqrt(2)];

export const cross = (a, b, c) => {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
};

// Turn a point about the line through a and b.
function hinge(point, a, b, angle) {
  const length = hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const k = [0, 1, 2].map(i => (b[i] - a[i]) / length), v = [0, 1, 2].map(i => point[i] - a[i]);
  const along = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
  const side = cross([0, 0, 0], k, v);
  return [0, 1, 2].map(i => a[i] + v[i] * cos(angle) + side[i] * sin(angle) + k[i] * along * (1 - cos(angle)));
}

const ring = [[200, 200], [0, 0], [200, 0], [400, 0], [400, 200], [400, 400], [200, 400], [0, 400], [0, 200]];
const fan = ring.slice(1).map((_, i) => [0, i + 1, (i + 1) % 8 + 1]);
const near = 400 * tan(22.5 * rad); // where a 22.5° crease from a corner meets the edge

const bases = {
  // Eight rays from the center, 45° apart on the paper. Corners drop by d and edge midpoints by m.
  // Neighbors stay 45° apart when sin d sin m + cos d cos m / √2 = 1 / √2.
  square: {
    sheet: ring, faces: fan,
    pose(t) {
      const d = 80 * rad * t, m = atan(sqrt(2) * tan(d)) - atan(sin(d));
      return ring.map((point, i) => {
        if (!i) return [0, 0, 0];
        const [x, , z] = flat(point), drop = i % 2 ? d : m;
        return [x * cos(drop), -hypot(x, z) * sin(drop), z * cos(drop)];
      });
    }
  },
  // The front and back stay flat triangles, tilted by a. The sides tuck in between them by b,
  // and cos b + sin a sin b = 1 keeps their 45° angles. It turns 45° as it folds, to show its front.
  waterbomb: {
    sheet: ring, faces: fan,
    pose(t) {
      const a = 70 * rad * t, b = 2 * atan(sin(a)), turn = 45 * rad * (1 - t);
      return ring.map(([px, py]) => {
        const x = 200 - px, z = 200 - py;
        const [u, v, w] = z ? [x, -200 * sin(a), z * cos(a)] : [x * cos(b), -abs(x) * sin(b), 0];
        return [u * cos(turn) + w * sin(turn), v, w * cos(turn) - u * sin(turn)];
      });
    }
  },
  kite: {
    sheet: [[0, 0], [400, 0], [400, near], [400, 400], [near, 400], [0, 400]],
    faces: [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 5]],
    pose(t) {
      const p = this.sheet.map(flat), angle = 155 * rad * t;
      p[1] = hinge(p[1], p[0], p[2], angle);
      p[5] = hinge(p[5], p[4], p[0], angle);
      return p;
    }
  },
  blintz: {
    sheet: [...ring, [100, 100], [300, 100], [300, 300], [100, 300]],
    faces: [0, 1, 2, 3].flatMap(i => {
      const corner = 1 + 2 * i, before = i ? 2 * i : 8, after = 2 + 2 * i, mid = 9 + i;
      return [[0, before, mid], [0, mid, after], [corner, before, mid], [corner, mid, after]];
    }),
    pose(t) {
      const p = this.sheet.map(flat);
      for (const i of [1, 3, 5, 7]) p[i] = hinge(p[i], p[i - 1 || 8], p[i + 1], 150 * rad * t);
      return p;
    }
  }
};

const area = ([ax, ay], [bx, by], [cx, cy]) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

// Where a point of the sheet is while another stage is posed: the same mix of the same facet's corners.
export function locate([x, y], { sheet, faces }) {
  let best;
  faces.forEach((face, index) => {
    const [a, b, c] = face.map(i => sheet[i]);
    if (!a || !b || !c) return;
    const whole = area(a, b, c), mix = [area([x, y], b, c) / whole, area(a, [x, y], c) / whole, area(a, b, [x, y]) / whole];
    if (!best || min(...mix) > min(...best.mix)) best = { index, face, mix };
  });
  return best;
}
const place = (point, stage, points) => {
  const { face, mix } = locate(point, stage);
  return [0, 1, 2].map(k => face.reduce((sum, i, j) => sum + mix[j] * points[i][k], 0));
};

// A smooth path through evenly timed poses (Catmull-Rom).
function between(frames, t) {
  const last = frames.length - 1, i = min(last - 1, Math.floor(t * last)), s = t * last - i;
  const at = n => frames[max(0, min(last, n))];
  const [w0, w1, w2, w3] = [-s * (1 - s) ** 2, 2 - 5 * s * s + 3 * s ** 3, s * (1 + 4 * s - 3 * s * s), -s * s * (1 - s)].map(w => w / 2);
  return frames[0].map((_, p) => [0, 1, 2].map(k =>
    w0 * at(i - 1)[p][k] + w1 * at(i)[p][k] + w2 * at(i + 1)[p][k] + w3 * at(i + 2)[p][k]));
}

export const stages = {};

// Wind every facet the same way, so its normal leaves the colored side, and list the edges once.
function addStage(name, stage) {
  const faces = stage.faces.map(face => {
    const [a, b, c] = face.map(i => stage.sheet[i]);
    return a && area(a, b, c) > 0 ? [face[0], face[2], face[1]] : face;
  });
  const root = stage.parent ? stages[stage.parent].root : name;
  const scores = root === name ? null : stages[root];
  const edges = new Map();
  faces.forEach((face, f) => face.forEach((a, i) => {
    const b = face[(i + 1) % 3], key = min(a, b) + '-' + max(a, b);
    if (edges.has(key)) edges.get(key).sides.push(f);
    else edges.set(key, { ends: [a, b], sides: [f], scored: !scores || onCrease(stage.sheet[a], stage.sheet[b], scores) });
  }));
  stages[name] = { ...stage, name, root, faces, edges: [...edges.values()], sideEdges: faces.map(face =>
    face.map((a, i) => edges.get(min(a, face[(i + 1) % 3]) + '-' + max(a, face[(i + 1) % 3])))) };
}
// True when the segment runs along one of the base's own creases.
const onCrease = (a, b, { sheet, edges }) => !!a && !!b && edges.some(({ ends: [c, d] }) =>
  abs(area(sheet[c], sheet[d], a)) + abs(area(sheet[c], sheet[d], b)) < 200
  && hypot(a[0] + b[0] - sheet[c][0] - sheet[d][0], a[1] + b[1] - sheet[c][1] - sheet[d][1])
    <= hypot(sheet[c][0] - sheet[d][0], sheet[c][1] - sheet[d][1]) + 1);

for (const [name, base] of Object.entries(bases)) addStage(name, base);
for (const [name, { poses, turns, ...model }] of Object.entries(models)) {
  const parent = stages[model.parent], end = parent.pose(1);
  const frames = [model.sheet.map((point, i) => point ? place(point, parent, end) : poses[0][i]), ...poses];
  addStage(name, { ...model, pose: t => between(frames, t), turn: turns && (t => {
    const at = t * turns.length, i = min(turns.length - 1, Math.floor(at)), from = i ? turns[i - 1] : 0;
    return (from + (turns[i] - from) * (at - i)) * rad;
  }) });
}

// The stage's points at t, resting on the floor.
export function fold(name, t) {
  const stage = stages[name], turn = stage.turn?.(t);
  let points = stage.pose(t);
  if (turn) points = points.map(([x, y, z]) => [x, y * cos(turn) - z * sin(turn), y * sin(turn) + z * cos(turn)]);
  const floor = min(...points.map(p => p[1]));
  return points.map(([x, y, z]) => [x, y - floor, z]);
}

// Flat sheet, base, and on down to the named model.
export function lineage(name) {
  const path = [];
  for (let at = name; at; at = stages[at].parent) path.unshift(at);
  return path;
}
