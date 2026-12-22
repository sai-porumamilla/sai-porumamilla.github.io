import { decode } from './builder-model.js';
import { createPaper, paperEdges } from './paper-gl.js';

const $ = selector => document.querySelector(selector);
const names = { waterbomb: 'Waterbomb base', miura: 'Miura-ori', hypar: 'Hypar' };
const percent = value => (value * 100).toFixed(2) + '%';
const share = value => +(value * 100).toPrecision(3) + '%';
// At 100% these fold flat, every layer in one plane, and the model can't say which is on top.
const flatFolds = new Set(['waterbomb', 'miura']);
const BUILDER_TOP = .001; // builder models measured 0.02% to 0.4% while they move

// Each model's strain colors run from 0 to a round number just above its worst recorded strain.
function strainTop(sweep) {
  if (!sweep) return BUILDER_TOP;
  const peak = Math.max(...sweep.map(row => row.maxStrain)), step = 10 ** Math.floor(Math.log10(peak));
  return [1, 2, 2.5, 5, 10].find(m => m * step >= peak) * step;
}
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

function workbench(sweeps) {
  const root = $('.workbench'), canvas = $('.sim-stage canvas'), status = $('#sim-status');
  const patterns = root.querySelectorAll('.sim-patterns button');
  const slider = $('#fold'), play = $('#play'), back = $('.sim-back'), shadow = $('.sim-shadow');
  let id = 0, mesh, frame, name, shown, draw, worker;
  let yaw = 35, pitch = 28, mode = 'paper', pending = 0;

  function redraw() {
    if (pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      if (!frame) return;
      const floor = draw(mesh, frame, mode, yaw, pitch);
      shadow.hidden = !floor;
      if (floor) Object.assign(shadow.style, {
        left: canvas.offsetLeft + floor.x - floor.rx + 'px', top: canvas.offsetTop + floor.y - floor.ry + 'px',
        width: 2 * floor.rx + 'px', height: 2 * floor.ry + 'px', opacity: floor.alpha
      });
    });
  }
  try {
    draw = createPaper(canvas, redraw);
  } catch {
    status.textContent = 'The 3D view needs WebGL2. Try a browser with hardware acceleration enabled.';
    return;
  }
  function unavailable() {
    stop();
    root.hidden = true;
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
    status.textContent = 'The 3D view lost its WebGL connection. Waiting for it to return.';
  });
  canvas.addEventListener('webglcontextrestored', () => { status.textContent = ''; });

  function setFold(value, send = true) {
    slider.value = value;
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
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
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
    last = 0;
    direction = slider.value === slider.max ? -1 : 1;
    play.setAttribute('aria-label', 'Pause fold');
    play.querySelector('path').setAttribute('d', 'M4 3H8V17H4ZM12 3H16V17H12Z');
    animation = requestAnimationFrame(tick);
  };
  slider.oninput = () => { stop(); setFold(slider.value); };
  $('#reset').onclick = () => {
    stop();
    yaw = 35;
    pitch = 28;
    setFold(0);
    redraw();
  };
  document.addEventListener('visibilitychange', () => {
    worker.postMessage({ type: document.hidden ? 'pause' : 'resume' });
  });

  function turn(dx, dy) {
    yaw = (yaw + dx) % 360;
    pitch = Math.max(-90, Math.min(90, pitch + dy));
    redraw();
  }
  for (const button of root.querySelectorAll('[data-turn]')) {
    button.onclick = () => turn(Number(button.dataset.turn), 0);
  }
  canvas.onkeydown = event => {
    const delta = { ArrowLeft: [-15, 0], ArrowRight: [15, 0], ArrowUp: [0, 15], ArrowDown: [0, -15] }[event.key];
    if (!delta) return;
    event.preventDefault();
    turn(...delta);
  };
  let drag;
  canvas.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    drag = event;
  };
  canvas.onpointermove = event => {
    if (drag?.pointerId !== event.pointerId) return;
    turn((event.clientX - drag.clientX) * .5, (event.clientY - drag.clientY) * .5);
    drag = event;
  };
  canvas.onlostpointercapture = () => { drag = null; };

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
    const pattern = query.has('s') ? null : Object.hasOwn(names, requested) ? requested : 'waterbomb';
    stop();
    id++;
    frame = null;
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
    root.hidden = false;
    root.classList.add('sim-failed');
    status.textContent = message;
  }
  worker.onmessage = ({ data }) => {
    if (data.id !== id) return;
    if (data.type === 'error') {
      if (mesh?.id !== id) return failed(data.message);
      stop();
      return status.textContent = data.message; // the model so far stays on screen
    }
    if (data.type === 'loaded') {
      // Builder sheets start white side up, the patterns colored side up.
      mesh = { ...data, edges: paperEdges(data), whiteUp: data.start === 1, top: strainTop(sweeps?.[shown]?.sweep) };
      diagram(mesh, name);
      slider.max = flatFolds.has(shown) ? 99 : 100;
      setFold(data.start * 100); // also undoes a target sent while this model loaded
      $('.heat p').replaceChildren(...[0, mesh.top / 2, mesh.top].map((n, i) =>
        Object.assign(document.createElement('span'), { textContent: share(n) + (i === 2 ? '+' : '') })));
      $('.sim-caption h2').textContent = name;
      canvas.setAttribute('aria-label', name + ' in 3D');
      root.classList.remove('sim-failed');
      root.hidden = false;
      $('#sim-announcement').textContent = name + ' loaded.';
    } else if (data.type === 'frame') {
      frame = data;
      $('.settling').hidden = data.stats.settled;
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
  let right, cursor;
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
    read();
  }
  new ResizeObserver(draw).observe(plot);
}

function lab(data) {
  const root = $('.lab-data');
  root.hidden = false;
  if (!data) {
    root.textContent = 'The strain data could not load. Reload the page to try again.';
    return;
  }
  const peak = Math.max(...series.flatMap(key => data[key].sweep.map(row => row.maxStrain)));
  chart($('#fold-plot'), data, 'meanFoldDeg', degrees, 180, '°');
  chart($('#strain-plot'), data, 'maxStrain', percent, Math.max(.02, Math.ceil(peak * 100) / 100), '%');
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
}

// The workbench waits for the sweep too: it sets each pattern's strain scale.
fetch(new URL('./strain-data.json', import.meta.url))
  .then(response => (response.ok ? response.json() : null)).catch(() => null)
  .then(data => { workbench(data); lab(data); });
