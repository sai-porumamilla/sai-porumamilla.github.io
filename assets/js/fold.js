// Origami interactions: fold-out project cards, sections that unfold on scroll,
// and a soft light that follows the cursor across the paper.
(function () {
  var root = document.documentElement;
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!root.classList.contains('js')) root.classList.add('js');

  // ----- Fold-out cards -----
  var cards = Array.prototype.slice.call(document.querySelectorAll('[data-fold]'));
  var openStack = []; // most recently opened last
  var wide = window.matchMedia('(min-width: 1000px)');

  function setOpen(card, open) {
    card.classList.toggle('is-open', open);
    openStack = openStack.filter(function (c) { return c !== card; });
    if (open) openStack.push(card);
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
  }

  // Desktop tri-fold: size every panel to its tallest content, so nothing is ever clipped
  // (long text, larger default fonts, text zoom). Narrow screens use content-sized panels.
  var MIN_H = 470;
  function sizeCards() {
    if (!wide.matches) { cards.forEach(function (c) { c.style.removeProperty('--h'); }); return; }
    cards.forEach(function (card) {
      card.style.setProperty('--h', '10px');
      var need = 0;
      card.querySelectorAll('.panel-a, .face').forEach(function (f) { need = Math.max(need, f.scrollHeight); });
      card.style.setProperty('--h', Math.max(MIN_H, Math.ceil(need) + 2) + 'px');
    });
  }

  cards.forEach(function (card) {
    setOpen(card, false);
    var toggle = card.querySelector('.fold-toggle');
    function flip() {
      var open = !card.classList.contains('is-open');
      setOpen(card, open);
      // Opening can move the card to its own row; keep it in view.
      if (open) card.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' });
    }
    toggle.addEventListener('click', flip);
    // Browsers hit-test 3D layers differently (Firefox and Safari can hand the click to the
    // cover's text), so a click anywhere on a folded card opens it.
    card.addEventListener('click', function (e) {
      if (card.classList.contains('is-open') || e.target.closest('a, .fold-toggle')) return;
      flip();
      toggle.focus({ preventScroll: true });
    });
  });
  if (cards.length) {
    root.classList.add('cards-ready');
    sizeCards();
    var resizeTimer;
    window.addEventListener('resize', function () { clearTimeout(resizeTimer); resizeTimer = setTimeout(sizeCards, 150); });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(sizeCards);
    window.addEventListener('load', sizeCards);
    // Views start hidden; size cards again when Projects becomes visible.
    window.addEventListener('hashchange', function () { requestAnimationFrame(sizeCards); });
  }

  // Escape folds the card with focus, else the most recently opened visible card.
  // The router only refolds the whole view once no card is open.
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (document.querySelector('dialog[open]')) return; // the palette closes itself
    var card = document.activeElement && document.activeElement.closest('[data-fold].is-open');
    if (!card) {
      for (var i = openStack.length - 1; i >= 0; i--) {
        if (openStack[i].classList.contains('is-open') && openStack[i].offsetParent) { card = openStack[i]; break; }
      }
    }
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
