// Keep the same boundaries and creases in the flat diagram and the 3D view.
// A triangle edge that occurs twice is internal, and may just split a panel.
export function paperEdges({ f, c }) {
  const edges = new Map();
  for (const face of f) {
    face.forEach((a, i) => {
      const b = face[(i + 1) % 3];
      const key = a < b ? a + '-' + b : b + '-' + a;
      if (!edges.has(key)) edges.set(key, [a, b, 'B']);
      else if (c[key] === 'M' || c[key] === 'V') edges.set(key, [a, b, c[key]]);
      else edges.delete(key);
    });
  }
  return [...edges.values()];
}

const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec4 color;
layout(location=2) in vec2 dash;
out vec4 ink;
out vec2 line;
void main() {
  gl_Position = vec4(position, 1.);
  ink = vec4(color.rgb / 255. * color.a, color.a);
  line = dash;
}`;

const fragment = `#version 300 es
precision highp float;
in vec4 ink;
in vec2 line;
out vec4 pixel;
void main() {
  float d = mod(line.x, 18.);
  if (line.y == 1. && ((d > 9. && d < 12.) || d > 14.)) discard;
  if (line.y == 2. && mod(line.x, 10.) > 6.) discard;
  pixel = ink;
}`;

function setup(gl) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  for (const [index, size, offset] of [[0, 3, 0], [1, 4, 12], [2, 2, 28]]) {
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index, size, gl.FLOAT, false, 36, offset);
  }
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
}

// Lines lie on the paper, LIFT paper units in front of it. Builder layers sit 0.0005 apart,
// so a crease on a buried layer stays behind the layer over it. Depth spans at
// most twice the model's diameter, about 6 units, so a 24-bit depth buffer resolves about 4e-7.
const LIFT = 1e-4;

// Each crease or edge becomes a strip painted on every face beside it, inside that face.
function strips({ f, edges }) {
  const kinds = new Map(edges.map(([a, b, kind]) => [Math.min(a, b) + '-' + Math.max(a, b), kind]));
  const out = [];
  for (const face of f) face.forEach((a, i) => {
    const b = face[(i + 1) % 3], kind = kinds.get(Math.min(a, b) + '-' + Math.max(a, b));
    if (kind) out.push([Math.min(a, b), Math.max(a, b), face[(i + 2) % 3], kind]); // both halves dash from one end
  });
  return out;
}

export function extent(P, [x, y, z]) {
  let far = 0;
  for (let i = 0; i < P.length; i += 3) far = Math.max(far, Math.hypot(P[i] - x, P[i + 1] - y, P[i + 2] - z));
  return far;
}
function middle(P) {
  const lo = [0, 1, 2].map(() => Infinity), hi = lo.map(n => -n);
  P.forEach((n, i) => { lo[i % 3] = Math.min(lo[i % 3], n); hi[i % 3] = Math.max(hi[i % 3], n); });
  return { lo, hi, center: lo.map((n, k) => (n + hi[k]) / 2) };
}

// Where the camera looks: at the middle of the paper, wide enough for its reach from there, so
// nothing clips from any side. A folded model gets back part of the room it gave up, and still
// reads as smaller than the sheet it came from.
export function fit({ v }, { positions }) {
  const { lo, center } = middle(positions), sheet = v.flatMap(p => [...p, 0]);
  const flat = extent(sheet, middle(sheet).center), reach = extent(positions, center);
  return { center, floor: lo[2] - .1 * flat, span: Math.max(reach, flat * (reach / flat) ** .75) };
}

const sub = (a, b) => a.map((n, i) => n - b[i]);
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const unit = u => { const l = Math.hypot(...u) || 1; return u.map(n => n / l); };

const RED = [255, 99, 60], CREAM = [250, 241, 215], SHADE = [0, 20, 17], HOVER = [255, 206, 103];
const KEY = [-.42, -.3]; // the key light leans this far left and toward the viewer per unit of height
const FILL = unit([.7, .15, -.7]);
// The key light is a disc, so shadows soften with height: one faint copy of the paper for each
// of these points on it.
const SPOTS = Array.from({ length: 36 }, (_, i) => { const r = .36 * Math.sqrt((i + .5) / 36), a = i * 2.4; return [r * Math.cos(a), r * Math.sin(a)]; });
const DARK = .032; // each copy's share

// normal and key are in view space, the normal on the side the viewer sees.
function faceColor(normal, key, colored, mode, strain, heat, top) {
  const lit = dot(normal, key), light = .5 + .48 * Math.max(0, lit) + .14 * Math.max(0, dot(normal, FILL));
  if (mode === 'strain') {
    const t = 2 * Math.min(1, strain / top);
    const i = t < 1 ? 0 : 1;
    return heat[i].map((n, j) => (n + (heat[i + 1][j] - n) * (t - i)) * (.84 + .16 * light));
  }
  if (mode === 'mv') return CREAM.map(n => n * (.78 + .22 * light));
  // Lit from behind, thin paper glows a little in the color of its other side.
  const [near, far] = colored ? [RED, CREAM] : [CREAM, RED], glow = .3 * Math.max(0, -lit);
  return near.map((n, i) => n * light + far[i] * glow);
}

export function createPaper(canvas, redraw) {
  const gl = canvas.getContext('webgl2', { antialias: true, depth: true });
  if (!gl) throw new Error('WebGL2 unavailable');
  setup(gl);
  canvas.addEventListener('webglcontextlost', event => event.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => { setup(gl); redraw(); });
  new ResizeObserver(redraw).observe(canvas);
  let heat;
  const subpixels = 2 ** gl.getParameter(gl.SUBPIXEL_BITS);
  const models = new WeakMap();

  // Draws one frame, with the touched face lightened. Returns the way from the screen to the
  // paper and back, in CSS pixels from the canvas's top left, or null with nothing to draw on.
  return function draw(mesh, { positions, strain }, mode, yaw, pitch, look = fit(mesh, { positions }), touched = -1) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h || gl.isContextLost()) return null;
    const width = Math.round(w * devicePixelRatio), height = Math.round(h * devicePixelRatio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // Read on first use: WebKit can run this module before the stylesheet applies.
    if (mode === 'strain') heat ||= ['--mint', '--yellow', '--hot'].map(name =>
      getComputedStyle(canvas).getPropertyValue(name).trim().match(/\w\w/g).map(hex => parseInt(hex, 16)));
    if (!models.has(mesh)) models.set(mesh, strips(mesh));

    const all = Array.from({ length: positions.length / 3 }, (_, i) => [...positions.subarray(3 * i, 3 * i + 3)]);
    const { center, floor } = look, scale = Math.min(w, h) * .46 / look.span, far = 2 * extent(positions, center) * scale;
    const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180;
    // Orthographic camera in CSS pixels. Its axes in paper space: right, up, and away from the eye.
    const away = [-Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b), -Math.sin(b)];
    const axes = [[Math.cos(a), Math.sin(a), 0], [-Math.sin(a) * Math.sin(b), Math.cos(a) * Math.sin(b), Math.cos(b)], away];
    const view = p => { const q = sub(p, center); return axes.map(e => dot(e, q) * scale); };
    const points = all.map(view);
    const data = [];
    // Rasterization rounds x and y to subpixels. Keep z on the same face plane
    // after rounding, or a narrow tilted crease can poke through the layer above.
    const gx = width * subpixels / w, gy = height * subpixels / h;
    function add([x, y, z], normal, color, alpha = 1, distance = 0, dash = 0) {
      const sx = Math.round(x * gx) / gx, sy = Math.round(y * gy) / gy;
      if (normal[2]) z -= ((sx - x) * normal[0] + (sy - y) * normal[1]) / normal[2];
      data.push(sx * 2 / w, sy * 2 / h, z / far, ...color, alpha, distance, dash);
    }

    // The shadow lies on a floor just under the paper, so from above the paper always covers it.
    // Each copy sits flat at its own depth, nearer than the last, and darkens a pixel once.
    const dim = DARK * Math.min(1, Math.sin(b) * 2.5);
    if (dim > 0) SPOTS.forEach(([dx, dy], k) => {
      const cast = all.map(p => {
        const up = p[2] - floor, x = up * (dx - KEY[0]), y = up * (dy - KEY[1]);
        const [sx, sy] = view([p[0] + x * Math.cos(a) - y * Math.sin(a), p[1] + x * Math.sin(a) + y * Math.cos(a), floor]);
        return [sx * 2 / w, sy * 2 / h, .999 - k * 1e-3, ...SHADE, dim, 0, 0];
      });
      for (const face of mesh.f) for (const j of face) data.push(...cast[j]);
    });

    const low = Math.min(...all.map(p => p[2])), rise = Math.max(...all.map(p => p[2])) - low;
    const deep = mode === 'paper' ? .22 * Math.min(1, rise / .4) : 0; // folds are darker further down
    const key = unit([KEY[0], KEY[1] * Math.sin(b) + Math.cos(b), KEY[1] * Math.cos(b) - Math.sin(b)]);
    mesh.f.forEach((face, i) => {
      const [p, q, s] = face.map(j => points[j]);
      const normal = cross(sub(q, p), sub(s, p)), front = unit(normal[2] > 0 ? normal.map(n => -n) : normal);
      let color = faceColor(front, key, (normal[2] >= 0) !== mesh.whiteUp, mode, strain[i], heat, mesh.top);
      if (i === touched) color = color.map((n, k) => n + ((mode === 'paper' ? HOVER[k] : 255) - n) * .4);
      for (const j of face) {
        const dark = deep * (1 - (all[j][2] - low) / (rise || 1));
        add(points[j], normal, color.map(n => n * (1 - dark)));
      }
    });

    // Strip widths are in CSS pixels on the flat sheet. A tilted face shows its strip foreshortened.
    for (const [i, j, k, kind] of models.get(mesh)) {
      const p = all[i], q = all[j], o = all[k];
      const edge = sub(q, p), length = Math.hypot(...edge);
      if (!length) continue;
      const dash = mode !== 'mv' || kind === 'B' ? 0 : kind === 'M' ? 1 : 2;
      const color = dash === 1 ? [180, 50, 26] : dash === 2 ? [0, 102, 119] : [42, 25, 20];
      const alpha = dash ? 1 : kind === 'B' ? .45 : .5;
      const wide = (dash ? 1.5 : kind === 'B' ? .9 : .6) / scale;
      const t = Math.min(1, wide * length / Math.hypot(...cross(edge, sub(o, p))));
      const inner = [p, q].map(n => n.map((m, l) => m + (o[l] - m) * t));
      const [P, Q, Pi, Qi] = [p, q, ...inner].map(n => {
        const v = view(n);
        v[2] -= LIFT * scale;
        return v;
      });
      const normal = cross(sub(points[j], points[i]), sub(points[k], points[i]));
      const run = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
      for (const [v, d] of [[P, 0], [Q, run], [Qi, run], [P, 0], [Qi, run], [Pi, 0]]) add(v, normal, color, alpha, d, dash);
    }
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, data.length / 9);

    const screen = ([x, y, z]) => [w / 2 + x, h / 2 - y, z];
    return {
      radius: scale * extent(positions, center),
      toScreen: p => screen(view(p)),
      toPaper: (x, y, z) => center.map((n, k) => n + ((x - w / 2) * axes[0][k] + (h / 2 - y) * axes[1][k] + z * axes[2][k]) / scale),
      // The nearest paper under a point, or within slop of it: which face, the weights of its
      // three corners there, and the depth.
      hit(x, y, slop) {
        let best = null;
        const spots = points.map(screen);
        mesh.f.forEach((face, i) => {
          const [p, q, s] = face.map(j => spots[j]), area = turn(p, q, s);
          if (Math.abs(area) < 1e-6) return;
          let w = [turn(q, s, [x, y]) / area, turn(s, p, [x, y]) / area, turn(p, q, [x, y]) / area], miss = 0;
          if (Math.min(...w) < 0) {
            const near = [[0, 1], [1, 2], [2, 0]].map(([m, n]) => {
              const [A, B] = [spots[face[m]], spots[face[n]]], dx = B[0] - A[0], dy = B[1] - A[1];
              const t = Math.max(0, Math.min(1, ((x - A[0]) * dx + (y - A[1]) * dy) / (dx * dx + dy * dy || 1)));
              return { m, n, t, miss: Math.hypot(A[0] + t * dx - x, A[1] + t * dy - y) };
            }).reduce((a, b) => (b.miss < a.miss ? b : a));
            miss = near.miss;
            w = [0, 0, 0];
            w[near.m] = 1 - near.t;
            w[near.n] = near.t;
          }
          if (miss > slop) return;
          const z = w[0] * p[2] + w[1] * q[2] + w[2] * s[2];
          if (!best || miss < best.miss - .01 || (miss <= best.miss + .01 && z < best.z)) best = { face: i, w, z, miss };
        });
        return best;
      }
    };
  };
}
const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
