// Origami interactions: fold-out project cards, sections that unfold on scroll,
// and a soft light that follows the cursor across the paper.
(function () {
  var root = document.documentElement;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!root.classList.contains('js')) root.classList.add('js');

  // ----- Fold-out cards -----
  function setOpen(card, open) {
    card.classList.toggle('is-open', open);
    var toggle = card.querySelector('.fold-toggle');
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', (open ? 'Fold up ' : 'Unfold ') + card.querySelector('h3').textContent);
    // Hidden panels shouldn't be reachable by keyboard or screen readers.
    card.querySelectorAll('.face.front').forEach(function (face) {
      if (open) face.removeAttribute('inert'); else face.setAttribute('inert', '');
    });
    card.querySelectorAll('.face.back.cover').forEach(function (face) {
      face.setAttribute('aria-hidden', String(open));
    });
  }

  document.querySelectorAll('[data-fold]').forEach(function (card) {
    setOpen(card, false);
    card.querySelector('.fold-toggle').addEventListener('click', function () {
      setOpen(card, !card.classList.contains('is-open'));
    });
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    var card = document.activeElement && document.activeElement.closest('[data-fold].is-open');
    if (card) { setOpen(card, false); card.querySelector('.fold-toggle').focus(); }
  });

  // ----- Sections unfold as they scroll into view -----
  var sheets = Array.prototype.slice.call(document.querySelectorAll('.fold-in'));
  if (reduceMotion) {
    sheets.forEach(function (s) { s.style.setProperty('--unfold', 1); });
  } else if (sheets.length) {
    var ticking = false;
    var update = function () {
      ticking = false;
      var vh = window.innerHeight;
      sheets.forEach(function (s) {
        var top = s.getBoundingClientRect().top;
        // 0 when the top edge is at the bottom of the screen, 1 once it's 40% of the way up.
        var p = (vh - top) / (vh * 0.4);
        p = Math.max(0, Math.min(1, p));
        s.style.setProperty('--unfold', p.toFixed(3));
      });
    };
    var request = function () { if (!ticking) { ticking = true; requestAnimationFrame(update); } };
    window.addEventListener('scroll', request, { passive: true });
    window.addEventListener('resize', request);
    update();
  }

  // ----- Light that follows the cursor -----
  if (!reduceMotion && window.matchMedia('(pointer: fine)').matches) {
    window.addEventListener('pointermove', function (e) {
      root.style.setProperty('--mx', e.clientX + 'px');
      root.style.setProperty('--my', e.clientY + 'px');
    }, { passive: true });
  }
})();
