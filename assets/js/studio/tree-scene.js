// Draws a folded sheet as shaded facets, far ones first, with its shadow and the floor grid.
import { cross } from './tree-fold.js';
import { sides } from './models.js';

const { sin, cos, min, max, hypot, floor, round } = Math;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = v => { const length = hypot(...v) || 1; return v.map(n => n / length); };
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const colors = Object.fromEntries(Object.entries(sides).map(([side, pair]) => [side, pair.map(rgb)]));
const LEVELS = 4;
const distance = 1100;

// A camera that orbits a point above the center of the floor, and frames everything within `radius` of it.
export function camera({ yaw, pitch, focus, zoom }) {
  const y = yaw * Math.PI / 180, p = pitch * Math.PI / 180;
  const toward = [sin(y) * cos(p), sin(p), cos(y) * cos(p)];
  const up = [-sin(y) * sin(p), cos(p), -cos(y) * sin(p)];
  const right = [cos(y), 0, -sin(y)];
  return {
    // The light follows the camera, from above and to the left, so the paper turns under a fixed lamp.
    light: unit([0, 1, 2].map(i => 0.45 * toward[i] + 0.75 * up[i] - 0.6 * right[i])),
    eye: toward.map((n, i) => n * distance / zoom + (i === 1 ? focus : 0)),
    project([x, height, z]) {
      const from = [x, height - focus, z], scale = zoom * distance / (distance - zoom * dot(from, toward));
      return [dot(from, right) * scale, -dot(from, up) * scale];
    }
  };
}

export function frame(points) {
  const focus = max(...points.map(p => p[1])) / 2; // tall shapes need more room than wide ones
  return { focus, zoom: min(1.35, 250 / max(...points.map(([x, y, z]) => hypot(x, 1.27 * (y - focus), z)))) };
}

const path = points => 'M' + points.map(p => p.map(n => n.toFixed(1)).join(' ')).join('L');

// Split the facets by each other's planes until every one has a clear place in front or behind.
function backToFront(facets, eye, out) {
  if (!facets.length) return;
  // Of a few candidates, split along the plane that cuts the fewest others.
  let normal, offset, fewest = Infinity;
  for (let i = 0, step = max(1, facets.length / 8); i < facets.length && fewest; i += step) {
    const { normal: n, vertices } = facets[floor(i)], at = dot(n, vertices[0]);
    let cuts = 0;
    for (const facet of facets) {
      let above = false, below = false;
      for (const v of facet.vertices) { const h = dot(n, v) - at; above ||= h > 0.05; below ||= h < -0.05; }
      if (above && below) cuts++;
    }
    if (cuts < fewest) { fewest = cuts; normal = n; offset = at; }
  }
  const front = [], back = [], flush = [];
  for (const facet of facets) {
    const heights = facet.vertices.map(v => dot(normal, v) - offset);
    const above = max(...heights) > 0.05, below = min(...heights) < -0.05;
    if (!above && !below) flush.push(facet);
    else if (!below) front.push(facet);
    else if (!above) back.push(facet);
    else {
      const halves = [{ ...facet, vertices: [], lines: [] }, { ...facet, vertices: [], lines: [] }];
      facet.vertices.forEach((v, i) => {
        const j = (i + 1) % heights.length, a = heights[i], b = heights[j], line = facet.lines[i];
        const add = (half, point, edge) => { halves[half].vertices.push(point); halves[half].lines.push(edge); };
        // The seam of a cut is not a crease, so it gets no line.
        if (a >= 0) add(0, v, a || b >= 0 ? line : 0);
        if (a <= 0) add(1, v, a || b <= 0 ? line : 0);
        if (a * b < 0) {
          const w = facet.vertices[j], cut = v.map((n, k) => n + (w[k] - n) * a / (a - b));
          add(0, cut, b > 0 ? line : 0);
          add(1, cut, b > 0 ? 0 : line);
        }
      });
      if (halves[0].vertices.length > 2) front.push(halves[0]);
      if (halves[1].vertices.length > 2) back.push(halves[1]);
    }
  }
  const [first, last] = dot(normal, eye) > offset ? [back, front] : [front, back];
  backToFront(first, eye, out);
  out.push(...flush);
  backToFront(last, eye, out);
}

export function drawPaper(stage, points, view) {
  const { light, eye, project } = view;
  const normals = stage.faces.map(face => unit(cross(...face.map(i => points[i]))));
  // Raw edges and folds are drawn firmly. Creases that lie flat stay faint, or hidden until they fold.
  const strength = new Map(stage.edges.map(edge => {
    const [a, b] = edge.sides, open = b === undefined ? 1 : (1 - dot(normals[a], normals[b])) * 5;
    return [edge, round(LEVELS * min(1, max(edge.scored ? 0.25 : 0, open)))];
  }));
  const facets = [];
  stage.faces.forEach((face, i) => {
    if (hypot(...normals[i]) > 0.5) facets.push({
      face: i, normal: normals[i], vertices: face.map(v => points[v]), lines: stage.sideEdges[i].map(edge => strength.get(edge))
    });
  });
  const sorted = [];
  backToFront(facets, eye, sorted);
  return sorted.map(({ face, normal, vertices, lines }) => {
    const seen = dot(normal, eye) > dot(normal, vertices[0]);
    const side = stage.stem?.includes(face) ? 'g' : seen ? 'c' : 'w';
    const facing = dot(normal, light) * (seen ? 1 : -1);
    const amount = max(0, min(1, 0.45 + 0.6 * facing));
    const [lit, dark] = colors[side], at = vertices.map(project);
    const strokes = [];
    lines.forEach((level, i) => {
      if (level) strokes[level] = (strokes[level] || '') + path([at[i], at[(i + 1) % at.length]]);
    });
    return { face, d: path(at) + 'Z', fill: `rgb(${lit.map((n, i) => round(dark[i] + (n - dark[i]) * amount))})`, strokes };
  });
}

// The facets that lie flat with this one, reached across edges that are not folded here.
export function panel(stage, points, face) {
  const normal = i => unit(cross(...stage.faces[i].map(v => points[v])));
  const found = [face], n = normal(face);
  for (const i of found) for (const { sides } of stage.sideEdges[i]) for (const other of sides) {
    if (!found.includes(other) && dot(n, normal(other)) > 0.98) found.push(other);
  }
  return found;
}

// Every facet's shadow on the floor, wound one way so overlaps stay filled.
export function drawShadow(stage, points, { light, project }) {
  return stage.faces.map(face => {
    const at = face.map(i => {
      const [x, y, z] = points[i];
      return project([x - 0.5 * y * light[0] / light[1], 0, z - 0.5 * y * light[2] / light[1]]);
    });
    const turn = (at[1][0] - at[0][0]) * (at[2][1] - at[0][1]) - (at[1][1] - at[0][1]) * (at[2][0] - at[0][0]);
    return path(turn < 0 ? at.reverse() : at) + 'Z';
  }).join('');
}

export function drawGrid({ project }) {
  let d = '';
  for (let n = -480; n <= 480; n += 80) d += path([[n, 0, -480], [n, 0, 480]].map(project)) + path([[-480, 0, n], [480, 0, n]].map(project));
  return d;
}
