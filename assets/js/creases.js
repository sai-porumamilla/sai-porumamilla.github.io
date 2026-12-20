// Interactive crease-pattern preview for the Origami Studio view.
// Segments are [x1, y1, x2, y2, type] on a 400 x 400 sheet. M = mountain, V = valley, P = precrease.
(function () {
  var root = document.querySelector('[data-crease-viewer]');
  if (!root) return;
  var C = 200, T = 400 * Math.tan(Math.PI / 8); // 22.5 degree kite folds

  // Square (preliminary) base: the center vertex has 8 creases, valley diagonals and
  // mountain book folds, except one book-fold ray that collapses as a valley (Maekawa: |M - V| = 2).
  var square = [
    [C, C, 0, 0, 'V'], [C, C, 400, 0, 'V'], [C, C, 400, 400, 'V'], [C, C, 0, 400, 'V'],
    [C, C, C, 0, 'M'], [C, C, 400, C, 'M'], [C, C, C, 400, 'M'], [C, C, 0, C, 'V']
  ];
  function flip(segs) {
    return segs.map(function (s) { return [s[0], s[1], s[2], s[3], s[4] === 'M' ? 'V' : s[4] === 'V' ? 'M' : 'P']; });
  }
  var patterns = {
    square: {
      segs: square, vertex: [C, C],
      blurb: 'The square base (preliminary base) starts the crane and many flowers. Valley-fold both diagonals, mountain-fold the book folds, and collapse.'
    },
    waterbomb: {
      segs: flip(square), vertex: [C, C],
      blurb: 'The waterbomb base uses the same creases as the square base with every mountain and valley swapped, which is what you get by turning the paper over.'
    },
    kite: {
      segs: [[0, 0, 400, 400, 'P'], [0, 0, 400, T, 'V'], [0, 0, T, 400, 'V']],
      blurb: 'The kite base folds two edges to a diagonal. Each valley fold bisects a 45 degree angle, so it meets the edge at 22.5 degrees.'
    },
    blintz: {
      segs: [[0, 0, 400, 400, 'P'], [400, 0, 0, 400, 'P'], [C, 0, C, 400, 'P'], [0, C, 400, C, 'P'],
        [C, 0, 400, C, 'V'], [400, C, C, 400, 'V'], [C, 400, 0, C, 'V'], [0, C, C, 0, 'V']],
      blurb: 'Blintzing folds all four corners to the center, making a smaller square with the same base points. Many modular units start here.'
    }
  };

  var g = root.querySelector('.cv-lines');
  var blurb = root.querySelector('.cv-blurb');
  var check = root.querySelector('.cv-check');
  var tabs = root.querySelectorAll('[data-pattern]');
  var current = 'square', swapped = false;
  var NS = 'http://www.w3.org/2000/svg';

  function draw() {
    var p = patterns[current];
    var segs = swapped ? flip(p.segs) : p.segs;
    while (g.firstChild) g.removeChild(g.firstChild);
    var counts = { M: 0, V: 0 };
    segs.forEach(function (s) {
      var l = document.createElementNS(NS, 'line');
      l.setAttribute('x1', s[0]); l.setAttribute('y1', s[1]);
      l.setAttribute('x2', s[2]); l.setAttribute('y2', s[3]);
      l.setAttribute('class', s[4].toLowerCase());
      var t = document.createElementNS(NS, 'title');
      t.textContent = s[4] === 'M' ? 'Mountain fold' : s[4] === 'V' ? 'Valley fold' : 'Precrease';
      l.appendChild(t);
      g.appendChild(l);
      if (counts[s[4]] !== undefined) counts[s[4]]++;
    });
    root.querySelector('[data-count="M"]').textContent = '(' + counts.M + ')';
    root.querySelector('[data-count="V"]').textContent = '(' + counts.V + ')';
    blurb.textContent = p.blurb;
    if (p.vertex) {
      var m = 0, v = 0;
      segs.forEach(function (s) {
        if (s[0] === p.vertex[0] && s[1] === p.vertex[1]) { if (s[4] === 'M') m++; if (s[4] === 'V') v++; }
      });
      check.textContent = 'Center vertex: ' + m + ' mountain, ' + v + ' valley. |M - V| = ' + Math.abs(m - v) +
        (Math.abs(m - v) === 2 ? ', so it passes Maekawa\u2019s theorem for flat folding.' : '.');
    } else {
      check.textContent = 'No interior vertex has folds, so there is nothing for Maekawa\u2019s theorem to check.';
    }
  }
  tabs.forEach(function (b) {
    b.addEventListener('click', function () {
      current = b.getAttribute('data-pattern'); swapped = false;
      tabs.forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      draw();
    });
  });
  root.querySelector('[data-swap]').addEventListener('click', function () { swapped = !swapped; draw(); });
  draw();
})();
