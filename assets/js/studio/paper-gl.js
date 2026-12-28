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
layout(location=1) in vec3 color;
layout(location=2) in vec2 dash;
out vec3 ink;
out vec2 line;
void main() {
  gl_Position = vec4(position, 1.);
  ink = color / 255.;
  line = dash;
}`;

const fragment = `#version 300 es
precision highp float;
in vec3 ink;
in vec2 line;
out vec4 pixel;
void main() {
  float d = mod(line.x, 18.);
  if (line.y == 1. && ((d > 9. && d < 12.) || d > 14.)) discard;
  if (line.y == 2. && mod(line.x, 10.) > 6.) discard;
  pixel = vec4(ink, 1.);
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
  for (const [index, size, offset] of [[0, 3, 0], [1, 3, 12], [2, 2, 24]]) {
    gl.enableVertexAttribArray(index);
    gl.vertexAttribPointer(index, size, gl.FLOAT, false, 32, offset);
  }
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
}

// Lines lie on the paper, LIFT paper units in front of it. Builder layers sit 0.0005 apart,
// so a crease on a buried layer stays behind the layer over it. Depth spans the model's
// diameter, about 3 units, so a 24-bit depth buffer resolves about 2e-7.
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

// The flat sheet's radius about its centre. Folding only draws the paper in, so one scale fits
// the model at every fold and from every side.
function radius(v) {
  const xs = v.map(p => p[0]), ys = v.map(p => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return Math.max(...v.map(([x, y]) => Math.hypot(x - cx, y - cy)));
}

function faceColor(normal, mode, strain, whiteUp, heat, top) {
  const [x, y, z] = normal;
  const light = Math.abs(-.55 * x + .62 * y - .56 * z) / (Math.hypot(x, y, z) || 1);
  const cream = [250, 241, 215];
  if (mode === 'strain') {
    const t = 2 * Math.min(1, strain / top);
    const i = t < 1 ? 0 : 1;
    return heat[i].map((n, j) => (n + (heat[i + 1][j] - n) * (t - i)) * (.91 + .09 * light));
  }
  if (mode === 'mv') return cream.map(n => n * (.86 + .14 * light));
  return ((z >= 0) !== whiteUp ? [255, 99, 60] : cream).map(n => n * (.63 + .4 * light));
}

const sub = (a, b) => a.map((n, i) => n - b[i]);
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];

export function createPaper(canvas, redraw) {
  const gl = canvas.getContext('webgl2', { antialias: true, depth: true });
  if (!gl) throw new Error('WebGL2 unavailable');
  setup(gl);
  canvas.addEventListener('webglcontextlost', event => event.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => { setup(gl); redraw(); });
  new ResizeObserver(redraw).observe(canvas);
  const style = getComputedStyle(canvas);
  const heat = ['--mint', '--yellow', '--hot'].map(name =>
    style.getPropertyValue(name).trim().match(/\w\w/g).map(hex => parseInt(hex, 16)));
  const subpixels = 2 ** gl.getParameter(gl.SUBPIXEL_BITS);
  const models = new WeakMap();

  // Draws one frame and returns the shadow's ellipse in CSS pixels, or null from below.
  return function draw(mesh, { positions, strain }, mode, yaw, pitch) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h || gl.isContextLost()) return null;
    const width = Math.round(w * devicePixelRatio), height = Math.round(h * devicePixelRatio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    let model = models.get(mesh);
    if (!model) models.set(mesh, model = { strips: strips(mesh), radius: radius(mesh.v) });

    const all = Array.from({ length: positions.length / 3 }, (_, i) => [...positions.subarray(3 * i, 3 * i + 3)]);
    const lo = [0, 1, 2].map(k => Math.min(...all.map(p => p[k]))), hi = [0, 1, 2].map(k => Math.max(...all.map(p => p[k])));
    const center = lo.map((n, k) => (n + hi[k]) / 2);
    // ponytail: grows only if a fold ever reaches past the flat sheet's radius, so nothing clips.
    model.radius = Math.max(model.radius, ...all.map(p => Math.hypot(...sub(p, center))));
    const r = model.radius, scale = Math.min(w, h) * .46 / r;
    const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180;
    // Orthographic camera in CSS pixels: x right, y up, z away from the eye.
    function view(p) {
      const [x, y, z] = sub(p, center), depth = y * Math.cos(a) - x * Math.sin(a);
      return [x * Math.cos(a) + y * Math.sin(a), z * Math.cos(b) + depth * Math.sin(b),
        depth * Math.cos(b) - z * Math.sin(b)].map(n => n * scale);
    }
    const points = all.map(view);
    const data = [];
    // Rasterization rounds x and y to subpixels. Keep z on the same face plane
    // after rounding, or a narrow tilted crease can poke through the layer above.
    const gx = width * subpixels / w, gy = height * subpixels / h;
    function add([x, y, z], normal, color, distance = 0, dash = 0) {
      const sx = Math.round(x * gx) / gx, sy = Math.round(y * gy) / gy;
      if (normal[2]) z -= ((sx - x) * normal[0] + (sy - y) * normal[1]) / normal[2];
      data.push(sx * 2 / w, sy * 2 / h, z / (r * scale) * .99, ...color, distance, dash);
    }
    mesh.f.forEach((face, i) => {
      const [p, q, s] = face.map(j => points[j]);
      const normal = cross(sub(q, p), sub(s, p));
      const color = faceColor(normal, mode, strain[i], mesh.whiteUp, heat, mesh.top);
      for (const j of face) add(points[j], normal, color);
    });

    // Strip widths are in CSS pixels on the flat sheet. A tilted face shows its strip foreshortened.
    for (const [i, j, k, kind] of model.strips) {
      const p = all[i], q = all[j], o = all[k];
      const edge = sub(q, p), length = Math.hypot(...edge);
      if (!length) continue;
      const dash = mode !== 'mv' || kind === 'B' ? 0 : kind === 'M' ? 1 : 2;
      const color = dash === 1 ? [180, 50, 26] : dash === 2 ? [0, 102, 119] : [42, 55, 48];
      const wide = (dash ? 1.5 : kind === 'B' ? 1.2 : .5) / scale;
      const t = Math.min(1, wide * length / Math.hypot(...cross(edge, sub(o, p))));
      const inner = [p, q].map(n => n.map((m, l) => m + (o[l] - m) * t));
      const [P, Q, Pi, Qi] = [p, q, ...inner].map(n => {
        const v = view(n);
        v[2] -= LIFT * scale;
        return v;
      });
      const normal = cross(sub(points[j], points[i]), sub(points[k], points[i]));
      const run = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
      for (const [v, d] of [[P, 0], [Q, run], [Qi, run], [P, 0], [Qi, run], [Pi, 0]]) add(v, normal, color, d, dash);
    }
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, data.length / 8);

    // A soft shadow on a floor a little below the paper, under the model's footprint.
    if (pitch < 8) return null;
    const floor = view([center[0], center[1], lo[2] - .3 * r]);
    const across = Math.max(hi[0] - lo[0], hi[1] - lo[1]) * .6 * scale;
    return { x: w / 2 + floor[0], y: h / 2 - floor[1], rx: across, ry: across * Math.sin(b), alpha: Math.min(1, Math.sin(b) * 2) };
  };
}
