// Origami interactions: fold-out project cards, sections that unfold on scroll,
// and a soft light that follows the cursor across the paper.
(function () {
  var root = document.documentElement;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!root.classList.contains('js')) root.classList.add('js');

  // ----- Fold-out cards -----
  var lastOpened = null;
  function setOpen(card, open) {
    var wasOpen = card.classList.contains('is-open');
    card.classList.toggle('is-open', open);
    // Phones: keep the card tall until its flaps have folded back up.
    if (wasOpen && !open) {
      card.classList.add('is-closing');
      clearTimeout(card._closeTimer);
      card._closeTimer = setTimeout(function () { card.classList.remove('is-closing'); }, reduceMotion ? 0 : 700);
    } else if (open) {
      card.classList.remove('is-closing');
    }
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
    // Folded, panel A sits under the cover: hide it so titles aren't read twice.
    var a = card.querySelector('.panel-a');
    if (a) a.setAttribute('aria-hidden', String(!open));
    if (open) lastOpened = card;
  }

  document.querySelectorAll('[data-fold]').forEach(function (card) {
    setOpen(card, false);
    card.querySelector('.fold-toggle').addEventListener('click', function () {
      var open = !card.classList.contains('is-open');
      setOpen(card, open);
      // Opening moves the card to its own row; keep it in view.
      if (open) card.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
    });
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (document.querySelector('dialog[open]')) return; // the palette closes itself
    var card = document.activeElement && document.activeElement.closest('[data-fold].is-open');
    // Mouse users may have focus elsewhere (e.g. Safari doesn't focus clicked buttons).
    if (!card && lastOpened && lastOpened.classList.contains('is-open') && lastOpened.offsetParent) card = lastOpened;
    if (card) { e.preventDefault(); setOpen(card, false); card.querySelector('.fold-toggle').focus(); }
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
    var light = document.createElement('div');
    light.className = 'cursor-light';
    light.setAttribute('aria-hidden', 'true');
    document.body.prepend(light);
    var lx = 0, ly = 0, queued = false;
    window.addEventListener('pointermove', function (e) {
      lx = e.clientX; ly = e.clientY;
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () {
        queued = false;
        light.style.transform = 'translate3d(' + lx + 'px,' + ly + 'px,0)';
      });
    }, { passive: true });
  }
})();
