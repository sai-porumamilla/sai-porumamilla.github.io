import { models, patterns, sides } from './models.js';

const tree = document.querySelector('.fold-tree');
const branches = tree.querySelector('fieldset');
const buttons = [...branches.querySelectorAll('button')];
const viewport = tree.querySelector('.fold-model');
const faceGroup = viewport.querySelector('.fold-faces');
const yawLabel = tree.querySelector('.fold-yaw');
const crane = branches.querySelector('[value="crane"]');
const compact = matchMedia('(max-width: 539px)');
const pitch = 26 * Math.PI / 180;
let yaw = 35;
let selected;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = v => v.map(n => n / Math.hypot(...v));

// Blend a side's shadow color toward its lit color.
function shade([lit, dark], amount) {
  const channel = (hex, i) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
  return '#' + [0, 1, 2].map(i => Math.round(channel(dark, i) + (channel(lit, i) - channel(dark, i)) * amount)
    .toString(16).padStart(2, '0')).join('');
}

// The face's normal by Newell's method, which holds for quads that are not quite flat.
function normal(vertices) {
  const n = [0, 0, 0];
  vertices.forEach((a, i) => {
    const b = vertices[(i + 1) % vertices.length];
    n[0] += (a[1] - b[1]) * (a[2] + b[2]);
    n[1] += (a[2] - b[2]) * (a[0] + b[0]);
    n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  });
  return unit(n);
}

function project({ points, faces }) {
  const angle = yaw * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  // The light follows the camera, from above and to the left, so every angle reads the same way.
  const toward = [sin * Math.cos(pitch), Math.sin(pitch), cos * Math.cos(pitch)];
  const up = [-sin * Math.sin(pitch), Math.cos(pitch), -cos * Math.sin(pitch)];
  const right = [cos, 0, -sin];
  const light = unit([0, 1, 2].map(i => 0.35 * toward[i] + 0.8 * up[i] - 0.6 * right[i]));
  const projected = points.map(([x, height, z]) => {
    const distance = x * sin + z * cos;
    const depth = distance * Math.cos(pitch) + (height - 115) * Math.sin(pitch);
    const scale = 1100 / (1100 - depth);
    return {
      x: (x * cos - z * sin) * scale,
      y: (distance * Math.sin(pitch) - (height - 115) * Math.cos(pitch)) * scale,
      depth
    };
  });

  // Paint the far faces first, using the mean depth of their vertices.
  const polygons = faces.map(([side, ...indices]) => {
    const vertices = indices.map(i => projected[i]);
    const depth = vertices.reduce((sum, v) => sum + v.depth, 0) / vertices.length;
    const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    const lighting = Math.abs(dot(normal(indices.map(i => points[i])), light));
    polygon.setAttribute('fill', shade(sides[side], 0.15 + 0.85 * lighting));
    polygon.setAttribute('points', vertices.map(v => Math.round(v.x) + ',' + Math.round(v.y)).join(' '));
    return { depth, polygon };
  });
  polygons.sort((a, b) => a.depth - b.depth);
  faceGroup.replaceChildren(...polygons.map(face => face.polygon));
  yawLabel.textContent = yaw + '°';
  tree.style.setProperty('--yaw', yaw + 'deg');
}

// Base buttons expand and collapse their branch only in the one-column layout.
function setExpanded() {
  for (const item of branches.querySelectorAll('.branches > li')) {
    const button = item.firstElementChild;
    if (compact.matches) button.setAttribute('aria-expanded', item.classList.contains('on-path'));
    else button.removeAttribute('aria-expanded');
  }
}

function selectFold() {
  const name = location.hash.slice(1);
  // A hash that names no fold, such as the skip link's #main, keeps the current one.
  const next = buttons.find(button => button.value === (name || 'crane')) || (!selected && crane);
  if (!next) return;
  selected = next;
  const path = [];
  for (let item = selected.parentElement; item; item = item.parentElement.closest('li')) {
    path.unshift(item.firstElementChild);
  }
  for (const button of buttons) {
    if (button === selected) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
    button.parentElement.classList.toggle('on-path', path.includes(button));
  }

  const base = path[0];
  const pattern = patterns[base.value];
  const inset = tree.querySelector('.fold-pattern');
  inset.setAttribute('aria-label', base.textContent + ' crease pattern');
  for (const kind of ['mountain', 'valley', 'precrease']) {
    inset.querySelector('.' + kind).setAttribute('d', pattern[kind] || '');
  }
  tree.querySelector('.fold-lineage').textContent = path.map(button => button.textContent).join(' → ');
  tree.querySelector('.fold-kind').textContent = selected === base ? 'Base'
    : selected.nextElementSibling ? 'Intermediate base' : 'Model';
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
  viewport.setAttribute('aria-label', 'Folded paper ' + selected.textContent.toLowerCase());
  setExpanded();
  project(models[selected.value]);
}

for (const button of buttons) {
  button.addEventListener('click', () => { location.hash = button.value; });
}
window.addEventListener('hashchange', selectFold);
compact.addEventListener('change', setExpanded);

for (const button of tree.querySelectorAll('[data-turn]')) {
  button.addEventListener('click', () => {
    yaw += Number(button.dataset.turn);
    if (yaw > 180) yaw -= 360;
    if (yaw < -180) yaw += 360;
    project(models[selected.value]);
  });
}

selectFold();
branches.disabled = false;
tree.querySelector('.fold-orbit').hidden = false;
