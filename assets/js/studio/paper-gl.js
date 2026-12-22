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

// Orthographic camera. In view space +y is up and +z points away.
function project(positions, yaw, pitch, width, height) {
  const a = yaw * Math.PI / 180, b = pitch * Math.PI / 180;
  const points = [];
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    const depth = y * Math.cos(a) - x * Math.sin(a);
    points.push([x * Math.cos(a) + y * Math.sin(a),
      z * Math.cos(b) + depth * Math.sin(b), depth * Math.cos(b) - z * Math.sin(b)]);
  }
  const bounds = [0, 1, 2].map(axis => {
    const values = points.map(p => p[axis]);
    return [Math.min(...values), Math.max(...values)];
  });
  const span = bounds.map(([lo, hi]) => hi - lo);
  const center = bounds.map(([lo, hi]) => (lo + hi) / 2);
  const scale = Math.min(width * .88 / span[0], height * .86 / span[1], Math.min(width, height) / 1.7);
  return points.map(p => p.map((v, i) => (v - center[i]) * scale));
}

function faceColor([a, b, c], mode, strain, whiteUp) {
  const u = b.map((v, i) => v - a[i]), v = c.map((n, i) => n - a[i]);
  const x = u[1] * v[2] - u[2] * v[1], y = u[2] * v[0] - u[0] * v[2], z = u[0] * v[1] - u[1] * v[0];
  const light = Math.abs(-.55 * x + .62 * y - .56 * z) / (Math.hypot(x, y, z) || 1);
  const cream = [250, 241, 215];
  if (mode === 'strain') {
    const t = Math.min(2, strain * 100);
    const stops = [[189, 237, 221], [255, 206, 103], [255, 70, 32]];
    const i = t < 1 ? 0 : 1;
    return stops[i].map((n, j) => (n + (stops[i + 1][j] - n) * (t - i)) * (.91 + .09 * light));
  }
  if (mode === 'mv') return cream.map(n => n * (.86 + .14 * light));
  return ((z >= 0) !== whiteUp ? [255, 99, 60] : cream).map(n => n * (.63 + .4 * light));
}

export function createPaper(canvas, redraw) {
  const gl = canvas.getContext('webgl2', { antialias: true, depth: true });
  if (!gl) throw new Error('WebGL2 unavailable');
  setup(gl);
  canvas.addEventListener('webglcontextlost', event => event.preventDefault());
  canvas.addEventListener('webglcontextrestored', () => { setup(gl); redraw(); });
  new ResizeObserver(redraw).observe(canvas);

  return function draw({ f, edges, whiteUp = false }, { positions, strain }, mode, yaw, pitch) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h || gl.isContextLost()) return;
    const width = Math.round(w * devicePixelRatio), height = Math.round(h * devicePixelRatio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const points = project(positions, yaw, pitch, w, h);
    const data = [];
    function add([x, y, z], color, distance = 0, dash = 0) {
      data.push(x * 2 / w, y * 2 / h, z / (4 * Math.max(w, h)), ...color, distance, dash);
    }
    f.forEach((face, i) => {
      const triangle = face.map(j => points[j]);
      const color = faceColor(triangle, mode, strain[i], whiteUp);
      for (const p of triangle) add(p, color);
    });

    // Two triangles per line keep stroke widths and dash lengths in CSS pixels.
    for (const [a, b, kind] of edges) {
      const p = points[a], q = points[b];
      const dx = q[0] - p[0], dy = q[1] - p[1], length = Math.hypot(dx, dy);
      if (!length) continue;
      const dash = mode !== 'mv' || kind === 'B' ? 0 : kind === 'M' ? 1 : 2;
      const color = dash === 1 ? [180, 50, 26] : dash === 2 ? [0, 102, 119] : [42, 55, 48];
      const r = (dash ? 1.5 : kind === 'B' ? .8 : .5) / length;
      for (const [point, side] of [[p, 1], [p, -1], [q, 1], [q, 1], [p, -1], [q, -1]]) {
        add([point[0] - side * dy * r, point[1] + side * dx * r, point[2] - .5],
          color, point === p ? 0 : length, dash);
      }
    }
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, data.length / 8);
  };
}
