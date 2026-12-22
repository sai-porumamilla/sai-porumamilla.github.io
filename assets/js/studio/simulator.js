import { decode } from './builder-model.js';
import { createPaper, paperEdges } from './paper-gl.js';

const $ = selector => document.querySelector(selector);
const names = { waterbomb: 'Waterbomb base', miura: 'Miura-ori', hypar: 'Hypar' };
const percent = value => (value * 100).toFixed(2) + '%';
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

function workbench() {
  const root = $('.workbench'), canvas = $('.sim-stage canvas'), status = $('#sim-status');
  const patterns = root.querySelectorAll('.sim-patterns button');
  const slider = $('#fold'), play = $('#play'), back = $('.sim-back');
  let id = 0, mesh, frame, name, draw, worker;
  let yaw = 35, pitch = 28, mode = 'paper', pending = 0;

  function redraw() {
    if (pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      if (frame) draw(mesh, frame, mode, yaw, pitch);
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
  window.addEventListener('resize', redraw);
  canvas.addEventListener('webglcontextlost', () => {
    stop();
    status.textContent = 'The 3D view lost its WebGL connection. Waiting for it to return.';
  });
  canvas.addEventListener('webglcontextrestored', () => { status.textContent = ''; });

  function setFold(value, send = true) {
    slider.value = value;
    $('.sim-controls label span').textContent = slider.value + '%';
    if (send) worker.postMessage({ type: 'target', value: slider.valueAsNumber / 100 });
  }
  function stop() {
    cancelAnimationFrame(animation);
    animation = 0;
    play.setAttribute('aria-label', 'Play fold');
    play.querySelector('path').setAttribute('d', 'M5 3L17 10L5 17Z');
  }
  function tick(now) {
    const value = slider.valueAsNumber + direction;
    if (now - last >= 45) {
      last = now;
      setFold(value);
      if (value === 0 || value === 100) return stop();
    }
    animation = requestAnimationFrame(tick);
  }
  play.onclick = () => {
    if (animation) return stop();
    direction = slider.valueAsNumber === 100 ? -1 : 1;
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
    redraw();
  };

  function load() {
    const query = new URLSearchParams(location.hash.slice(1));
    if (id && location.hash && !query.has('s') && !query.has('p')) return;
    const pattern = query.has('s') ? null : Object.hasOwn(names, query.get('p')) ? query.get('p') : 'waterbomb';
    stop();
    id++;
    frame = null;
    status.textContent = '';
    back.hidden = !!pattern;
    name = names[pattern] || 'Builder model';
    for (const button of patterns) button.setAttribute('aria-pressed', button.value === pattern);
    const message = { type: 'load', id };
    if (pattern) message.pattern = pattern;
    else {
      back.hash = 's=' + query.get('s');
      try {
        message.ops = decode(query.get('s'));
        if (!message.ops.length) throw new Error();
      } catch {
        return failed('This builder link has no readable steps. Choose another pattern.');
      }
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
    if (data.type === 'error') return failed(data.message);
    if (data.type === 'loaded') {
      mesh = { ...data, edges: paperEdges(data) };
      diagram(mesh, name);
      setFold(data.start * 100, false);
      $('.sim-caption h2').textContent = name;
      canvas.setAttribute('aria-label', name + ' in 3D');
      root.classList.remove('sim-failed');
      root.hidden = false;

      $('#sim-announcement').textContent = name + ' loaded.';
    } else if (data.type === 'frame') {
      frame = data;
      $('#angle').textContent = degrees(data.stats.meanFoldDeg);
      $('#strain').textContent = percent(data.stats.maxStrain);
      redraw();
    }
  };
  for (const button of patterns) button.onclick = () => { location.hash = 'p=' + button.value; };
  window.addEventListener('hashchange', load);
  load();
}

workbench();
