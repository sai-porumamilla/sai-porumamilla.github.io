import { patterns } from './models.js';
import { stages, fold, lineage, locate } from './tree-fold.js';
import { camera, frame, drawPaper, drawShadow, drawGrid, panel } from './tree-scene.js';

const tree = document.querySelector('.fold-tree');
const branches = tree.querySelector('fieldset');
const buttons = [...branches.querySelectorAll('button')];
const byName = Object.assign(Object.create(null), Object.fromEntries(buttons.map(button => [button.value, button]))); // #constructor names no fold
const stage = tree.querySelector('.fold-model');
const faceGroup = stage.querySelector('.fold-faces');
const inset = tree.querySelector('.fold-pattern');
const slider = tree.querySelector('.fold-scrub input');
const stops = tree.querySelector('.fold-stops');
const compact = matchMedia('(max-width: 539px)');
const still = matchMedia('(prefers-reduced-motion: reduce)');
const { min, max, abs, exp, floor, round } = Math;

// The paper is `at` stops along `path`: 0 is the flat sheet and 2 is the end of the second fold.
// It heads for goal.at along goal.path, back through the closest shape both paths share.
let path = [], at = 0, speed = 0, goal;
let hand = false;     // the slider is being moved, so the paper catches up with it
let caught = false;   // and once it has, follows it exactly
let pressed = false;  // until the first move, which can be a jump along the track
let showing = false;  // the first showing stops at each base
const view = { yaw: -25, pitch: 26, yawSpeed: 0, pitchSpeed: 0, to: null };
let drag, lit, last, frameId = 0;

const label = name => name ? byName[name].textContent : 'Flat sheet';
const samePath = () => path.at(-1) === goal.path.at(-1);
const shared = () => goal.path.findLastIndex((name, i) => name === path[i]) + 1;

function describe(path, t) {
  const from = floor(t + 0.005), part = t - from;
  return part < 0.005 ? label(path[from - 1]) : `${label(path[from - 1])} to ${label(path[from]).toLowerCase()}, ${round(part * 100)}%`;
}

// Critically damped, so it can be sent somewhere else at any moment without a jolt.
function spring(value, velocity, target, rate, dt) {
  const x = value - target, c = velocity + rate * x, decay = exp(-rate * dt);
  return [target + (x + c * dt) * decay, (velocity - rate * c * dt) * decay];
}

// Each step returns true while there is more to do.
function stepFold(dt) {
  if (!samePath() && at <= shared() + 0.01) path = goal.path;
  const joined = samePath();
  if (joined && hand && (caught ||= abs(at - goal.at) < 0.05)) { at = goal.at; speed = 0; return false; }
  const target = joined ? showing ? min(goal.at, floor(at + 0.02) + 1) : goal.at : shared();
  if (still.matches) { path = goal.path; at = goal.at; speed = 0; return false; }
  [at, speed] = spring(at, speed, target, hand ? 24 : showing ? 6.5 : joined ? 11 : 19, dt);
  at = max(0, min(path.length, at));
  if (!joined || abs(at - goal.at) > 0.002 || abs(speed) > 0.02) return true;
  at = goal.at; speed = 0; showing = false;
  return false;
}

function stepView(dt) {
  if (drag?.held) return false;
  if (view.to) {
    if (still.matches) Object.assign(view, view.to);
    else for (const axis of ['yaw', 'pitch']) {
      [view[axis], view[axis + 'Speed']] = spring(view[axis], view[axis + 'Speed'], view.to[axis], 10, dt);
    }
    if (abs(view.yaw - view.to.yaw) + abs(view.pitch - view.to.pitch) > 0.05) return true;
    Object.assign(view, view.to, { to: null, yawSpeed: 0, pitchSpeed: 0 });
    return false;
  }
  turnBy(view.yawSpeed * dt, view.pitchSpeed * dt);
  const decay = exp(-dt / 0.3);
  view.yawSpeed *= decay; view.pitchSpeed *= decay;
  if (abs(view.yawSpeed) + abs(view.pitchSpeed) > 3) return true;
  view.yawSpeed = view.pitchSpeed = 0;
  return false;
}

const tilt = pitch => max(5, min(80, pitch));
function turnBy(yaw, pitch) {
  view.yaw += yaw;
  view.pitch = tilt(view.pitch + pitch);
}

function tick(now) {
  const dt = min(0.05, (now - (last ?? now - 16)) / 1000);
  last = now;
  const folding = stepFold(dt), turning = stepView(dt);
  render();
  frameId = folding || turning ? requestAnimationFrame(tick) : 0;
  if (!frameId) last = undefined;
}
function wake() { frameId ||= requestAnimationFrame(tick); }

const set = (element, name, value) => { if (element.getAttribute(name) !== value) element.setAttribute(name, value); };

function render() {
  const step = max(1, Math.ceil(at)), paper = stages[path[step - 1]], points = fold(paper.name, at - step + 1);
  const seen = camera({ ...view, ...frame(points) });
  const marks = lit && lit.stage === paper ? panel(paper, points, lit.face) : [];
  const onSheet = marks.filter(i => paper.faces[i].every(v => paper.sheet[v])); // the tulip's stem is another sheet

  // Reuse the elements from frame to frame. Each facet is a fill, then its visible edges.
  let used = 0;
  const next = () => faceGroup.children[used++] || faceGroup.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path'));
  for (const { face, d, fill, strokes } of drawPaper(paper, points, seen)) {
    const shape = next();
    shape.face = face;
    set(shape, 'class', marks.includes(face) ? 'facet lit' : 'facet');
    set(shape, 'd', d);
    shape.style.color = fill;
    strokes.forEach((d, level) => {
      const line = next();
      set(line, 'class', 'edge e' + level);
      set(line, 'd', d);
    });
  }
  while (faceGroup.children.length > used) faceGroup.lastChild.remove();
  set(stage.querySelector('.fold-shadow'), 'd', drawShadow(paper, points, seen));
  set(stage.querySelector('.fold-grid'), 'd', drawGrid(seen));
  set(inset.querySelector('.fold-spot'), 'd', onSheet.map(i => 'M' + paper.faces[i].map(v => paper.sheet[v].join(' ')).join('L') + 'Z').join(''));

  const yaw = round(view.yaw - 360 * round(view.yaw / 360));
  tree.querySelector('.fold-yaw').textContent = yaw + '°';
  tree.querySelector('.fold-pitch').textContent = round(view.pitch) + '°';

  // The slider belongs to the goal's path. Until the paper gets there, it waits at the shape both share.
  const along = hand ? goal.at : samePath() ? at : min(at, shared());
  if (!hand) slider.value = along;
  set(slider, 'aria-valuetext', describe(goal.path, along));
  slider.style.setProperty('--at', along / goal.path.length);
  [...stops.children].forEach((stop, i) => stop.classList.toggle('reached', along > i - 0.02));
  tree.querySelectorAll('.fold-lineage span').forEach((word, i) => word.classList.toggle('reached', along > i + 0.98));
  tree.querySelector('.fold-kind').textContent = along > goal.path.length - 0.005 ? kind() : describe(goal.path, along);
  buttons.forEach(button => {
    const i = path.indexOf(button.value);
    button.parentElement.classList.toggle('on-path', i >= 0 && at > i + 0.02);
  });
  // Creases ink in from the center of the sheet, or from the kite's point, as the base folds.
  const root = goal.path[0], corner = root === 'kite';
  const ink = inset.querySelector('circle');
  set(ink, 'cx', corner ? '0' : '200');
  set(ink, 'cy', corner ? '0' : '200');
  set(ink, 'r', (min(1, along) * (corner ? 440 : 290)).toFixed(0));
}

const kind = () => goal.path.length === 1 ? 'Base' : byName[goal.path.at(-1)].nextElementSibling ? 'Intermediate base' : 'Model';

// Base buttons expand and collapse their branch only in the one-column layout.
function setExpanded() {
  for (const item of branches.querySelectorAll('.branches > li')) {
    const button = item.firstElementChild, open = button.value === goal.path[0];
    item.classList.toggle('open', open);
    if (compact.matches) button.setAttribute('aria-expanded', open);
    else button.removeAttribute('aria-expanded');
  }
}

function selectFold() {
  const name = location.hash.slice(1);
  // A hash that names no fold, such as the skip link's #main, keeps the current one.
  const selected = byName[name || 'crane'] || (!goal && byName.crane);
  if (!selected) return;
  const steps = lineage(selected.value);
  goal = { path: steps, at: steps.length };
  hand = showing = false;
  for (const button of buttons) {
    if (button === selected) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }

  const base = steps[0];
  inset.setAttribute('aria-label', label(base) + ' crease pattern');
  const { mountain = '', valley, precrease } = patterns[base];
  inset.querySelector('.mountain').setAttribute('d', mountain);
  inset.querySelector('.valley').setAttribute('d', valley);
  inset.querySelector('.precrease').setAttribute('d', precrease);
  inset.querySelector('.fold-ghost').setAttribute('d', mountain + valley);
  tree.querySelector('.fold-lineage').innerHTML = steps.map(step => `<span>${label(step)}</span>`).join(' → ');
  slider.max = steps.length;
  stops.replaceChildren(...[undefined, ...steps].map((step, i) => {
    const stop = document.createElement('button');
    stop.type = 'button';
    stop.textContent = label(step);
    stop.setAttribute('aria-label', 'Fold to ' + label(step));
    stop.addEventListener('click', () => foldTo(i));
    return stop;
  }));
  tree.querySelector('h3').textContent = selected.textContent;
  tree.querySelector('.fold-caption').textContent = selected.dataset.caption;
  // Bases the builder can fold with straight folds open it from that base.
  const build = tree.querySelector('.fold-build');
  build.hidden = !selected.dataset.build;
  if (selected.dataset.build) {
    const link = build.firstElementChild;
    link.hash = 'start=' + selected.dataset.build;
    link.firstChild.textContent = `Fold the ${selected.textContent.toLowerCase()} in the builder\u00a0`;
  }
  stage.setAttribute('aria-label', `Folded paper ${selected.textContent.toLowerCase()}. Arrow keys turn it.`);
  setExpanded();
  wake();
}

function foldTo(stop) {
  goal.at = max(0, min(goal.path.length, stop));
  hand = showing = false;
  wake();
}

for (const button of buttons) {
  button.addEventListener('click', () => {
    if (location.hash.slice(1) === button.value) selectFold();
    else location.hash = button.value;
  });
}
window.addEventListener('hashchange', selectFold);
compact.addEventListener('change', setExpanded);

slider.addEventListener('input', () => {
  goal.at = Number(slider.value);
  if (pressed && abs(goal.at - at) > 0.3) caught = false;
  hand = true; pressed = false;
  wake();
});
// Pressing the slider catches the paper where it is.
slider.addEventListener('pointerdown', () => { goal.at = Number(slider.value); hand = pressed = true; caught = samePath(); showing = false; wake(); });
for (const type of ['change', 'pointerup', 'pointercancel']) slider.addEventListener(type, () => { hand = false; wake(); });
slider.addEventListener('keydown', event => {
  const from = goal.at, ways = {
    ArrowRight: from + 0.1, ArrowUp: from + 0.1, ArrowLeft: from - 0.1, ArrowDown: from - 0.1,
    PageUp: floor(from + 0.001) + 1, PageDown: Math.ceil(from - 0.001) - 1, Home: 0, End: goal.path.length
  };
  if (!(event.key in ways) || event.ctrlKey || event.metaKey || event.altKey) return;
  event.preventDefault();
  foldTo(round(ways[event.key] * 1000) / 1000);
});

function turnTo(yaw, pitch) {
  const from = view.to || view;
  view.to = { yaw: from.yaw + yaw, pitch: tilt(from.pitch + pitch) };
  wake();
}
for (const button of tree.querySelectorAll('[data-turn]')) {
  button.addEventListener('click', () => turnTo(Number(button.dataset.turn), 0));
}
stage.addEventListener('keydown', event => {
  const turn = { ArrowLeft: [15, 0], ArrowRight: [-15, 0], ArrowUp: [0, -8], ArrowDown: [0, 8] }[event.key];
  if (!turn || event.ctrlKey || event.metaKey || event.altKey) return;
  event.preventDefault();
  turnTo(...turn);
});

// The near side of the paper follows the pointer. A touch has to set off sideways, so vertical swipes scroll.
stage.addEventListener('pointerdown', event => {
  if (event.button || !event.isPrimary) return;
  Object.assign(view, { to: null, yawSpeed: 0, pitchSpeed: 0 });
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp, held: event.pointerType !== 'touch', face: event.target.face };
  stage.setPointerCapture(event.pointerId);
  light(null);
});
stage.addEventListener('pointermove', event => {
  if (!drag) {
    if (event.pointerType === 'mouse') light(event.target.face === undefined ? null : { stage: shown(), face: event.target.face });
    return;
  }
  if (event.pointerId !== drag.id) return; // a second finger never takes over
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  if (!drag.held) {
    if (abs(dx) < 5 || abs(dx) < abs(dy)) return;
    drag.held = true;
  } else {
    const degrees = 180 / Math.PI / (160 * stage.getScreenCTM().a), dt = max(1, event.timeStamp - drag.time) / 1000;
    const before = view.pitch, blend = min(1, dt / 0.04);
    turnBy(-dx * degrees, dy * degrees);
    view.yawSpeed += (-dx * degrees / dt - view.yawSpeed) * blend;
    view.pitchSpeed += ((view.pitch - before) / dt - view.pitchSpeed) * blend;
    wake();
  }
  Object.assign(drag, { x: event.clientX, y: event.clientY, time: event.timeStamp });
});
function release(event) {
  if (event.pointerId !== drag?.id) return;
  // A pause before letting go, a scroll taking over or reduced motion leaves the paper where it is.
  if (still.matches || event.type !== 'pointerup' || event.timeStamp - drag.time > 80) view.yawSpeed = view.pitchSpeed = 0;
  // A tap has no hover, so it lights the panel it lands on.
  if (event.type === 'pointerup' && !drag.held && drag.face !== undefined) light({ stage: shown(), face: drag.face });
  drag = null;
  wake();
}
stage.addEventListener('pointerup', release);
stage.addEventListener('pointercancel', release);
stage.addEventListener('lostpointercapture', release);
stage.addEventListener('pointerleave', event => { if (!drag && event.pointerType === 'mouse') light(null); });

// Point at the paper to find that panel on the sheet, or at the sheet to find it on the paper.
const shown = () => stages[path[max(1, Math.ceil(at)) - 1]];
function light(target) {
  if (lit?.stage === target?.stage && lit?.face === target?.face) return;
  lit = target;
  wake();
}
for (const type of ['pointerdown', 'pointermove']) inset.addEventListener(type, event => {
  const box = inset.getBoundingClientRect();
  const point = [(event.clientX - box.left) / box.width * 400, (event.clientY - box.top) / box.height * 400];
  light({ stage: shown(), face: locate(point, shown()).index });
});
inset.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') light(null); });

selectFold();
path = goal.path;
branches.disabled = false;
tree.querySelector('.fold-orbit').hidden = tree.querySelector('.fold-scrub').hidden = false;
faceGroup.replaceChildren();
stage.setAttribute('role', 'application');
stage.setAttribute('tabindex', '0');

// The first time the stage comes into view, the sheet folds itself, unless the visitor got there first.
if (still.matches) at = goal.at;
else {
  goal.at = 0;
  const watch = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    watch.disconnect();
    if (!goal.at && !hand) { foldTo(goal.path.length); showing = true; }
  }, { threshold: 0.6 });
  watch.observe(stage);
}
render();
