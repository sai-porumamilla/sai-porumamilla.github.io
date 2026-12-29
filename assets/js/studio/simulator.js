import { decode } from './builder-model.js';
import { createPaper, extent, fit, paperEdges } from './paper-gl.js';

const $ = selector => document.querySelector(selector);
const names = { waterbomb: 'Waterbomb base', miura: 'Miura-ori', hypar: 'Hypar' };
const percent = value => (value * 100).toFixed(2) + '%';
const share = value => +(value * 100).toPrecision(3) + '%';
// At 100% these fold flat, every layer in one plane, and the model can't say which is on top.
const flatFolds = new Set(['waterbomb', 'miura']);
const BUILDER_TOP = .001; // builder models measured 0.02% to 0.4% while they move

// Each model's strain colors run from 0 to a round number just above its worst recorded strain.
function roundUp(peak) {
  const step = 10 ** Math.floor(Math.log10(peak));
  return [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(m => m * step >= peak) * step;
}
const strainTop = sweep => (sweep ? roundUp(Math.max(...sweep.map(row => row.maxStrain))) : BUILDER_TOP);
const degrees = value => value.toFixed(1) + '°';

function svg(tag, attrs) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
  return element;
}

function diagram({ v, f, edges }, name) {
  const map = $('.sim-map > svg');
  const points = v.map(([x, y]) => [x, -y]);
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  map.setAttribute('viewBox', [x, y, Math.max(...xs) - x, Math.max(...ys) - y].join(' '));
  map.setAttribute('aria-label', name + ' crease pattern');
  map.replaceChildren(...edges.map(([a, b, kind]) => svg('path', {
    class: kind, d: 'M' + points[a] + 'L' + points[b]
  })));
  $('#creases').textContent = edges.filter(edge => edge[2] !== 'B').length;
  $('#triangles').textContent = f.length;
}

function workbench(sweeps, plotLive) {
  const root = $('.workbench'), canvas = $('.sim-stage canvas'), status = $('#sim-status');
  const patterns = root.querySelectorAll('.sim-patterns button');
  const slider = $('#fold'), play = $('#play'), back = $('.sim-back'), overlay = $('.sim-hand'), pull = $('#pull');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const HOME = { yaw: 35, pitch: 28 };
  let id = 0, mesh, frame, name, shown, draw, worker, mode = 'paper', pending = 0, painted = 0;
  let opening = 0; // the bare page folds the hypar part way, since a flat sheet barely gives when pulled
  // The camera eases from where it is to its aim, at a pace of glide ms. Its look, what it
  // centers on and how wide it sees, follows the paper, and holds still while a hand pulls.
  let yaw = HOME.yaw, pitch = HOME.pitch, aim = { ...HOME }, glide = 110, look, view;
  // hand: the point being pulled { face, w, to }, plus z, pointer, x, y when a pointer has it.
  // picked: the point last tapped, which Pull takes next.
  let hand = null, picked = null, touched = -1, orbit = null, peak = 0, grips = 0;

  const dragging = () => hand?.pointer !== undefined; // an id can be 0: Firefox's mouse is
  function redraw() { pending ||= requestAnimationFrame(paint); }
  function paint(now) {
    pending = 0;
    if (!frame) return;
    const dt = painted ? Math.min(50, now - painted) : 16;
    let moving = false;
    const ease = (from, to, pace, close) => {
      if (calm.matches || Math.abs(to - from) < close) return to;
      moving = true;
      return from + (to - from) * (1 - Math.exp(-dt / pace));
    };
    yaw = ease(yaw, aim.yaw, glide, .05);
    pitch = ease(pitch, aim.pitch, glide, .05);
    const next = fit(mesh, frame);
    if (!look) look = next;
    else if (hand) {
      look.span = Math.max(look.span, extent(frame.positions, look.center));
      look.floor = Math.min(look.floor, next.floor);
    } else {
      look = { center: look.center.map((n, k) => ease(n, next.center[k], 140, 5e-4)),
        floor: ease(look.floor, next.floor, 140, 5e-4), span: Math.max(ease(look.span, next.span, 140, 5e-4), extent(frame.positions, look.center)) };
    }
    mesh.top = ease(mesh.top, scaleTop(), 140, scaleTop() * .01);
    view = draw(mesh, frame, mode, yaw, pitch, look, touched);
    if (view && dragging()) reach();
    showHand();
    painted = moving ? now : 0;
    if (moving) redraw();
  }
  try {
    draw = createPaper(canvas, redraw);
  } catch {
    root.style.display = 'none';
    status.textContent = 'The 3D view needs WebGL2. Try a browser with hardware acceleration enabled.';
    return;
  }
  function unavailable() {
    stop();
    root.style.display = 'none';
    status.textContent = 'The simulator needs a browser that supports module workers. The worker could not start.';
  }
  let animation = 0, last = 0, direction;
  try {
    worker = new Worker(new URL('./sim-worker.js', import.meta.url), { type: 'module' });
  } catch {
    unavailable();
    return;
  }
  worker.onerror = unavailable;
  canvas.addEventListener('webglcontextlost', () => {
    stop();
    letGo();
    status.textContent = 'The 3D view lost its WebGL connection. Waiting for it to return.';
  });
  canvas.addEventListener('webglcontextrestored', () => { status.textContent = ''; });

  function setFold(value, send = true) {
    slider.value = value;
    peak = 0;
    $('.sim-controls label span').textContent = slider.value + '%';
    slider.setAttribute('aria-valuetext', slider.value + '%');
    if (send) worker.postMessage({ type: 'target', value: slider.valueAsNumber / 100 });
  }
  function stop() {
    cancelAnimationFrame(animation);
    animation = 0;
    play.setAttribute('aria-label', 'Play fold');
    play.querySelector('path').setAttribute('d', 'M5 3L17 10L5 17Z');
  }
  // With reduced motion, Play moves the target in quarters a second apart.
  function tick(now) {
    if (now - last >= (calm.matches ? 1000 : 45)) {
      last = now;
      const max = Number(slider.max), step = calm.matches ? 25 : 1;
      const value = Math.max(0, Math.min(max, slider.valueAsNumber + direction * step));
      setFold(value);
      if (value === 0 || value === max) return stop();
    }
    animation = requestAnimationFrame(tick);
  }
  play.onclick = () => {
    if (animation) return stop();
    letGo();
    last = 0;
    direction = slider.value === slider.max ? -1 : 1;
    play.setAttribute('aria-label', 'Pause fold');
    play.querySelector('path').setAttribute('d', 'M4 3H8V17H4ZM12 3H16V17H12Z');
    animation = requestAnimationFrame(tick);
  };
  slider.oninput = () => { stop(); letGo(); setFold(slider.value); };
  $('#reset').onclick = () => {
    stop();
    letGo();
    home();
    setFold(0);
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { letGo(); aim = { yaw, pitch }; }
    worker.postMessage({ type: document.hidden ? 'pause' : 'resume' });
  });

  const level = angle => Math.max(-90, Math.min(90, angle));
  function home() {
    glide = 110;
    aim = { yaw: HOME.yaw + 360 * Math.round((yaw - HOME.yaw) / 360), pitch: HOME.pitch };
    redraw();
  }
  function turn(dx, dy) { // at once, for keys and for a pointer that has hold of the view
    yaw = aim.yaw + dx;
    pitch = level(aim.pitch + dy);
    aim = { yaw, pitch };
    redraw();
  }
  for (const button of root.querySelectorAll('[data-turn]')) {
    button.onclick = () => { glide = 110; aim.yaw += Number(button.dataset.turn); redraw(); };
  }
  canvas.ondblclick = home;

  // ---------- Pulling the paper ----------
  const placeOf = ({ face, w }) => [0, 1, 2].map(k =>
    mesh.f[face].reduce((sum, j, q) => sum + w[q] * frame.positions[3 * j + k], 0));
  // While a hand pulls, and until the paper rests, the strain colors stretch to fit the pull.
  const scaleTop = () => (peak ? Math.max(mesh.rest, roundUp(peak)) : mesh.rest);

  function take(point) {
    stop();
    hand = { ...point, grip: ++grips };
    peak = 0;
    picked = null;
    touched = -1;
    worker.postMessage({ type: 'grab', id, grip: grips, face: hand.face, w: hand.w, to: hand.to });
    holding();
    redraw();
  }
  function reach() { // the hand is a point on the screen, at the depth where it took the paper
    const to = view.toPaper(hand.x, hand.y, hand.z);
    if (Math.hypot(...to.map((n, k) => n - hand.to[k])) < 1e-5) return;
    hand.to = to;
    worker.postMessage({ type: 'move', id, to });
  }
  function letGo() {
    if (!hand) return;
    if (!dragging()) $('#sim-announcement').textContent = '';
    hand = null;
    worker.postMessage({ type: 'drop' });
    holding();
    redraw();
  }
  function holding() {
    const byKeys = !!hand && !dragging();
    canvas.classList.toggle('pulling', dragging());
    pull.textContent = byKeys ? 'Let go' : 'Pull';
    canvas.setAttribute('aria-describedby', byKeys ? 'hold-help' : 'turn-help');
    $('#turn-help').hidden = byKeys;
    $('#hold-help').hidden = !byKeys;
  }
  // The line from the hand to the point it holds shows how far the paper falls short of it.
  // After a tap, the ring marks the point the Pull button takes next.
  function showHand() {
    const point = hand || picked;
    overlay.toggleAttribute('hidden', !point || !view);
    if (overlay.hasAttribute('hidden')) return;
    const [x, y] = view.toScreen(placeOf(point)), [hx, hy] = hand ? view.toScreen(hand.to) : [x, y];
    const [line, ring, tip] = overlay.children;
    for (const [node, attrs] of [[line, { x1: x, y1: y, x2: hx, y2: hy }], [ring, { cx: x, cy: y }], [tip, { cx: hx, cy: hy }]]) {
      for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value.toFixed(1));
    }
  }

  // Pull without dragging: takes the tapped point, or the lowest corner of the sheet, and
  // carries it out and through to the other side. The arrow keys move it from there.
  function pullPoint() {
    if (picked) return picked;
    // the sheet's four corners; between two as low as each other, the one nearer the viewer
    const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([sx, sy]) =>
      mesh.v.reduce((best, [x, y], j) => (x * sx + y * sy > mesh.v[best][0] * sx + mesh.v[best][1] * sy ? j : best), 0));
    const spot = j => frame.positions.subarray(3 * j, 3 * j + 3), height = j => spot(j)[2] + 1e-5 * view.toScreen(spot(j))[2];
    const low = corners.reduce((a, b) => (height(b) < height(a) ? b : a));
    const face = mesh.f.findIndex(tri => tri.includes(low));
    return { face, w: mesh.f[face].map(j => (j === low ? 1 : 0)) };
  }
  function togglePull() {
    if (hand) return letGo();
    if (!view) return;
    const { face, w } = pullPoint(), at = placeOf({ face, w }), { center } = look, { half } = mesh;
    const x = at[0] - center[0], y = at[1] - center[1], out = .4 * half / (Math.hypot(x, y) || 1);
    take({ face, w, to: [at[0] + x * out, at[1] + y * out, at[2] + (at[2] > center[2] + .02 * half ? -1.2 : 1.2) * half] });
    $('#sim-announcement').textContent = 'Holding a point of the paper. Arrow keys move it. Escape lets go.';
  }
  pull.onclick = togglePull;
  $('.sim-stage').onkeydown = event => {
    if (event.key === 'Escape') return letGo();
    if (event.target === canvas && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      return event.repeat || togglePull();
    }
    const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key] || [];
    if (dx === undefined) return;
    event.preventDefault();
    if (!hand) return turn(15 * dx, 15 * dy);
    if (dragging() || !view) return;
    const [x, y, z] = view.toScreen(hand.to);
    hand.to = view.toPaper(x + 20 * dx, y - 20 * dy, z);
    worker.postMessage({ type: 'move', id, to: hand.to });
    redraw();
  };

  // ---------- Pointer: on the paper it pulls, off the paper it orbits ----------
  const under = (event, slop) => {
    const box = canvas.getBoundingClientRect(), x = event.clientX - box.left, y = event.clientY - box.top;
    return { x, y, spot: view && frame && view.hit(x, y, slop) };
  };
  canvas.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0 || !view || !frame) return;
    canvas.setPointerCapture(event.pointerId);
    aim = { yaw, pitch }; // catches a view that is still turning
    letGo();
    const { x, y, spot } = under(event, event.pointerType === 'touch' ? 14 : 4);
    if (!spot) return orbit = { pointer: event.pointerId, x, y, trail: [{ yaw, pitch, at: event.timeStamp }] };
    const { face, w } = spot, to = placeOf(spot), [px, py, z] = view.toScreen(to);
    // off: a finger just outside the edge keeps that distance
    take({ face, w, to, z, pointer: event.pointerId, x: px, y: py, off: [px - x, py - y], still: true });
  };
  canvas.onpointermove = event => {
    const { x, y, spot } = under(event, 4);
    if (hand?.pointer === event.pointerId) {
      const [ox, oy] = hand.off;
      if (Math.hypot(x + ox - hand.x, y + oy - hand.y) > 2) hand.still = false;
      if (hand.still || !view) return;
      hand.x = x + ox;
      hand.y = y + oy;
      reach();
      redraw();
    } else if (orbit?.pointer === event.pointerId) {
      // the near side of the paper keeps up with the pointer
      const pace = 180 / Math.PI / Math.max(60, view?.radius || 0);
      turn((x - orbit.x) * pace, (y - orbit.y) * pace);
      orbit.x = x;
      orbit.y = y;
      orbit.trail.push({ yaw, pitch, at: event.timeStamp });
    } else if (event.pointerType !== 'touch' && !event.buttons) {
      const over = spot?.face ?? -1;
      canvas.classList.toggle('over', over >= 0);
      if (over !== touched && !hand) { touched = over; redraw(); }
    }
  };
  canvas.onpointerleave = () => { if (touched >= 0) { touched = -1; redraw(); } };
  canvas.onpointerup = event => {
    if (hand?.pointer === event.pointerId && hand.still) picked = { face: hand.face, w: hand.w };
    if (orbit?.pointer !== event.pointerId) return;
    // Carry on at the speed of the last tenth of a second, and coast to a stop.
    const from = orbit.trail.find(p => event.timeStamp - p.at < 100);
    if (!from || calm.matches) return;
    const time = Math.max(16, event.timeStamp - from.at);
    glide = 280;
    aim = { yaw: yaw + (yaw - from.yaw) / time * glide, pitch: level(pitch + (pitch - from.pitch) / time * glide) };
    redraw();
  };
  canvas.onlostpointercapture = event => {
    if (orbit?.pointer === event.pointerId) orbit = null;
    if (hand?.pointer === event.pointerId) letGo();
  };
  // pointerdown came first: a finger that has the paper pulls it, any other still scrolls the page.
  canvas.addEventListener('touchstart', event => { if (hand?.pointer) event.preventDefault(); }, { passive: false });

  const views = root.querySelectorAll('.sim-settings button');
  for (const button of views) button.onclick = () => {
    mode = button.value;
    for (const other of views) other.setAttribute('aria-pressed', other === button);
    $('.heat').hidden = mode !== 'strain';
    $('.mv-key').hidden = mode !== 'mv';
    redraw();
  };

  function load() {
    const query = new URLSearchParams(location.hash.slice(1));
    if (id && location.hash && !query.has('s') && !query.has('p')) return;
    const requested = query.get('p');
    const pattern = query.has('s') ? null : Object.hasOwn(names, requested) ? requested : 'hypar';
    opening = !query.has('s') && !requested ? 60 : 0;
    stop();
    letGo();
    id++;
    frame = view = look = picked = null;
    status.textContent = '';
    back.hidden = !!pattern;
    back.hash = '';
    name = names[pattern] || 'Builder model';
    shown = pattern;
    for (const button of patterns) button.setAttribute('aria-pressed', button.value === pattern);
    const message = { type: 'load', id };
    if (pattern) message.pattern = pattern;
    else {
      try {
        message.ops = decode(query.get('s'));
        if (!message.ops.length) throw new Error();
      } catch {
        return failed('This builder link has no readable steps. Choose another pattern.');
      }
      back.hash = 's=' + query.get('s');
    }
    worker.postMessage(message);
    if (document.hidden) worker.postMessage({ type: 'pause' });
  }
  function failed(message) {
    stop();
    letGo();
    root.hidden = false;
    root.classList.add('sim-failed');
    plotLive(null);
    status.textContent = message;
  }
  let scale;
  function showScale() {
    const top = scaleTop();
    if (top === scale) return;
    scale = top;
    $('.heat p').replaceChildren(...[0, top / 2, top].map((n, i) =>
      Object.assign(document.createElement('span'), { textContent: share(n) + (i === 2 ? '+' : '') })));
    $('.heat small').textContent = top > mesh.rest ? 'Scale widened for this pull.' : 'Strain scale for this model. Each pattern has its own.';
  }
  worker.onmessage = ({ data }) => {
    if (data.id !== id) return;
    if (data.type === 'error') {
      if (mesh?.id !== id) return failed(data.message);
      stop();
      letGo();
      return status.textContent = data.message; // the model so far stays on screen
    }
    if (data.type === 'loaded') {
      // Builder sheets start white side up, the patterns colored side up.
      mesh = { ...data, edges: paperEdges(data), whiteUp: data.start === 1, rest: strainTop(sweeps?.[shown]?.sweep),
        half: Math.max(...[0, 1].map(k => Math.max(...data.v.map(p => p[k])) - Math.min(...data.v.map(p => p[k])))) / 2 };
      mesh.top = mesh.rest;
      diagram(mesh, name);
      slider.max = flatFolds.has(shown) ? 99 : 100;
      setFold(opening || data.start * 100); // also undoes a target sent while this model loaded
      peak = 0;
      showScale();
      $('.sim-tip').hidden = shown !== 'hypar';
      $('.sim-caption h2').textContent = name;
      canvas.setAttribute('aria-label', name + ' in 3D');
      root.classList.remove('sim-failed');
      root.hidden = false;
      $('#sim-announcement').textContent = name + ' loaded.';
    } else if (data.type === 'frame') {
      frame = data;
      const { held, settled, fold, maxStrain } = data.stats;
      if (hand && data.slipped === hand.grip) letGo();
      if (hand || peak) peak = settled && !hand ? 0 : Math.max(peak, maxStrain);
      showScale();
      plotLive(shown, 100 * fold, data.stats);
      $('.settling').hidden = settled || held;
      $('#angle').textContent = degrees(data.stats.meanFoldDeg);
      $('#strain').textContent = percent(data.stats.maxStrain);
      redraw();
    }
  };
  for (const button of patterns) button.onclick = () => { location.hash = 'p=' + button.value; };
  window.addEventListener('hashchange', load);
  load();
}


const series = Object.keys(names);
const colors = { waterbomb: '#b4321a', miura: '#006d78', hypar: '#6944ab' };
const dashes = { waterbomb: '', miura: '8 4', hypar: '2 3' };

// Circles, squares and triangles tell the lines apart without color.
function marker(key, x, y) {
  const fill = colors[key];
  if (key === 'waterbomb') return svg('circle', { cx: x, cy: y, r: 3, fill });
  if (key === 'miura') return svg('rect', { x: x - 2.75, y: y - 2.75, width: 5.5, height: 5.5, fill });
  return svg('path', { d: `M${x} ${y - 3.8}L${x + 3.6} ${y + 2.4}H${x - 3.6}Z`, fill });
}
function swatch(key) {
  const icon = svg('svg', { width: 28, height: 10, viewBox: '0 0 28 10', 'aria-hidden': 'true' });
  icon.append(svg('line', { x1: 0, x2: 28, y1: 5, y2: 5, stroke: colors[key], 'stroke-width': 2.5, 'stroke-dasharray': dashes[key] }), marker(key, 14, 5));
  return icon;
}

function chart(container, data, field, format, max, unit) {
  const plot = svg('svg', { 'aria-hidden': 'true' });
  const readout = document.createElement('p');
  readout.className = 'reading';
  const range = document.createElement('input');
  const steps = data.waterbomb.sweep;
  range.type = 'range';
  range.min = 0;
  range.max = steps.length - 1;
  range.value = Math.floor(steps.length / 2);
  range.setAttribute('aria-label', container.querySelector('h3').textContent + ' by fold target');
  container.append(plot, range, readout);

  const left = 42, top = 14, bottom = 204;
  let right, cursor, now;
  // Where the workbench model is: a ring at its fold target, on a stem from the recorded line.
  const live = svg('g', { class: 'live' }), stem = svg('line', {}), ring = svg('circle', { r: 6 });
  live.append(stem, ring);
  function place() {
    live.toggleAttribute('hidden', !now?.key);
    if (!now?.key || !right) return;
    const { key, fold, value } = now, rows = data[key].sweep, i = Math.min(rows.length - 2, Math.floor(fold / 5));
    const part = (fold - rows[i].fold) / 5, recorded = rows[i][field] + (rows[i + 1][field] - rows[i][field]) * part;
    const x = left + (right - left) * fold / 100;
    const y = value => bottom - (bottom - top) * Math.min(1, value / max); // past the top, it waits at the edge
    live.setAttribute('stroke', colors[key]);
    for (const [name, n] of Object.entries({ x1: x, x2: x, y1: y(recorded), y2: y(value) })) stem.setAttribute(name, n);
    ring.setAttribute('cx', x);
    ring.setAttribute('cy', y(value));
  }
  function read() {
    const i = range.valueAsNumber;
    const fold = steps[i].fold;
    const x = left + (right - left) * fold / 100;
    cursor.setAttribute('x1', x);
    cursor.setAttribute('x2', x);
    const values = series.map(key => names[key] + ' ' + format(data[key].sweep[i][field]));
    readout.replaceChildren('Fold ' + fold + '%', ...values.map((text, j) => {
      const span = document.createElement('span');
      span.append(swatch(series[j]), text);
      span.style.color = colors[series[j]];
      return span;
    }));
    range.setAttribute('aria-valuetext', ['Fold ' + fold + '%', ...values].join(', '));
  }
  range.oninput = read;
  // pointerdown lets a tap move the reading. Nothing cancels the touch, so the page still scrolls.
  plot.onpointerdown = plot.onpointermove = event => {
    const x = event.clientX - plot.getBoundingClientRect().left;
    range.value = Math.round((x - left) / (right - left) * (steps.length - 1));
    read();
  };

  function draw() {
    right = plot.clientWidth - 84;
    const x = fold => left + (right - left) * fold / 100;
    const y = value => bottom - (bottom - top) * value / max;
    plot.replaceChildren();
    function label(x, y, text, anchor = 'end', fill = 'currentColor') {
      const node = svg('text', { x, y, 'text-anchor': anchor, fill });
      node.textContent = text;
      plot.append(node);
    }
    for (let i = 0; i <= 4; i++) {
      const tick = i * max / 4;
      plot.append(svg('line', { x1: left, x2: right, y1: y(tick), y2: y(tick), stroke: '#c3d3c9' }));
      label(left - 6, y(tick) + 4, +(unit === '%' ? tick * 100 : tick).toFixed(2) + unit);
      if (right - left > 165 || i % 2 === 0) label(x(25 * i), bottom + 21, 25 * i + '%', 'middle');
    }
    label((left + right) / 2, bottom + 42, 'Fold target', 'middle');
    cursor = svg('line', { y1: top, y2: bottom, stroke: '#405f55', 'stroke-dasharray': '3 3' });
    plot.append(cursor);

    const ends = [];
    for (const key of series) {
      const points = data[key].sweep.map(row => [x(row.fold), y(row[field])]);
      plot.append(svg('polyline', { points: points.join(' '), fill: 'none', stroke: colors[key], 'stroke-width': 2.5, 'stroke-dasharray': dashes[key] }));
      points.forEach(([cx, cy], i) => { if (i % 2 === 0) plot.append(marker(key, cx, cy)); });
      ends.push({ key, y: points.at(-1)[1] });
    }
    // Separate labels where two patterns finish at nearly the same angle or strain.
    ends.sort((a, b) => a.y - b.y);
    let next = top;
    ends.forEach(({ key, y }, i) => {
      const row = Math.min(bottom - (ends.length - 1 - i) * 18, Math.max(next, y));
      plot.append(svg('line', { x1: right, y1: y, x2: right + 10, y2: row, stroke: colors[key] }));
      label(right + 13, row + 4, names[key].split(' ')[0], 'start', colors[key]);
      next = row + 18;
    });
    plot.append(live);
    place();
    read();
  }
  new ResizeObserver(draw).observe(plot);
  return (key, fold, stats) => { now = { key, fold, value: stats?.[field] }; place(); };
}

function lab(data) {
  const root = $('.lab-data');
  root.hidden = false;
  if (!data) {
    root.textContent = 'The strain data could not load. Reload the page to try again.';
    return () => {};
  }
  const peak = Math.max(...series.flatMap(key => data[key].sweep.map(row => row.maxStrain)));
  const plots = [chart($('#fold-plot'), data, 'meanFoldDeg', degrees, 180, '°'),
    chart($('#strain-plot'), data, 'maxStrain', percent, Math.max(.02, Math.ceil(peak * 100) / 100), '%')];
  const body = root.querySelector('tbody');
  data.waterbomb.sweep.forEach(({ fold }, i) => {
    for (const key of series) {
      const row = body.insertRow();
      const { meanFoldDeg, maxStrain } = data[key].sweep[i];
      for (const value of [fold + '%', names[key], degrees(meanFoldDeg), percent(maxStrain)]) {
        row.insertCell().textContent = value;
      }
    }
  });
  return (...point) => plots.forEach(plot => plot(...point));
}

// The workbench waits for the sweep too: it sets each pattern's strain scale.
fetch(new URL('./strain-data.json', import.meta.url))
  .then(response => (response.ok ? response.json() : null)).catch(() => null)
  .then(data => workbench(data, lab(data)));
