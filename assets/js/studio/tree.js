import { models, patterns } from './models.js';

const tree = document.querySelector('.fold-tree');
const branches = tree.querySelector('fieldset');
const buttons = [...branches.querySelectorAll('button')];
const viewport = tree.querySelector('.fold-model');
const yawLabel = tree.querySelector('.fold-yaw');
const crane = branches.querySelector('[value="crane"]');
const compact = matchMedia('(max-width: 539px)');
const pitch = 26 * Math.PI / 180;
let yaw = 35;
let selected;

function project({ points, faces }) {
  const angle = yaw * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle);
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
  const polygons = faces.map(([fill, ...indices]) => {
    const vertices = indices.map(i => projected[i]);
    const depth = vertices.reduce((sum, v) => sum + v.depth, 0) / vertices.length;
    const polygon = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    polygon.setAttribute('fill', fill);
    polygon.setAttribute('points', vertices.map(v => Math.round(v.x) + ',' + Math.round(v.y)).join(' '));
    return { depth, polygon };
  });
  polygons.sort((a, b) => a.depth - b.depth);
  viewport.replaceChildren(...polygons.map(face => face.polygon));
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
