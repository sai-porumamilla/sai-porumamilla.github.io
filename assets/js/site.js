// Hash router for the four quadrants, the Cmd+K palette and Copy email.
(function () {
  var root = document.documentElement;
  // Fragment targets clear the sticky header, whatever height it wraps to.
  var header = document.querySelector('.site-header');
  // If it grows past a quarter of the screen (large text, short windows), it stops being sticky.
  function setHeaderH() {
    if (!header) return;
    var h = Math.ceil(header.getBoundingClientRect().height);
    var tall = h > window.innerHeight * 0.25;
    root.classList.toggle('header-static', tall);
    root.style.setProperty('--header-h', (tall ? 0 : h) + 'px');
  }
  setHeaderH();
  if (header && 'ResizeObserver' in window) new ResizeObserver(setHeaderH).observe(header);
  window.addEventListener('resize', setHeaderH);
  var views = Array.prototype.slice.call(document.querySelectorAll('[data-view]'));
  var routeIds = views.map(function (v) { return v.getAttribute('data-view'); });

  // ----- Router (home page only) -----
  function routeFromHash() {
    var id;
    try { id = decodeURIComponent(location.hash.replace(/^#/, '')); } catch (e) { id = ''; }
    if (!id || id === 'sheet') return { route: '', target: null };
    if (routeIds.indexOf(id) !== -1) return { route: id, target: null };
    // A hash pointing inside a view (e.g. #card-vinyl) opens that view.
    var el = document.getElementById(id);
    var view = el && el.closest('[data-view]');
    if (view) return { route: view.getAttribute('data-view'), target: el };
    return { route: '', target: null };
  }

  var current = null;
  function show(state, fromUser, savedY) {
    var previous = current;
    current = state.route;
    root.setAttribute('data-route', state.route);
    views.forEach(function (v) {
      v.classList.toggle('is-active', v.getAttribute('data-view') === state.route);
    });
    document.querySelectorAll('[data-route-link]').forEach(function (a) {
      if (a.getAttribute('data-route-link') === state.route && state.route) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    var active = views.filter(function (v) { return v.classList.contains('is-active'); })[0];
    var title = active && active.getAttribute('aria-labelledby');
    document.title = (state.route && title ? document.getElementById(title).textContent + ' · ' : '') + 'Sai Porumamilla';
    // On first load leave scrolling to the browser (restores position on reload/back).
    if (!fromUser) {
      // A deep link to a card or heading: the browser scrolls there, we move focus there too.
      if (state.target && state.target.hasAttribute('tabindex')) {
        state.target.scrollIntoView({ behavior: 'instant' });
        state.target.focus({ preventScroll: true });
      }
      return;
    }
    if (savedY != null) window.scrollTo({ top: savedY, left: 0, behavior: 'instant' });
    else if (state.target) state.target.scrollIntoView({ behavior: 'instant' });
    else window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    if (!active) return;
    if (state.route === '' && previous) {
      // Back on the sheet: refold, then return focus to the quadrant you came from.
      var back = active.querySelector('.hit[data-route-link="' + previous + '"]') || active.querySelector('h1');
      if (back) back.focus({ preventScroll: true });
      playRefold(function () {});
      return;
    }
    var focusEl = state.target || active.querySelector('h1, h2');
    if (focusEl) focusEl.focus({ preventScroll: true });
  }

  // ----- Fold animations for the landing sheet -----
  var sheet = document.querySelector('.crease-sheet');
  var motionOK = function () {
    return !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
      window.matchMedia('(min-width: 761px)').matches;
  };
  // Timing comes from the stylesheet's --fold-dur, so CSS stays the single source of truth.
  function foldMs() {
    var v = getComputedStyle(document.documentElement).getPropertyValue('--fold-dur').trim();
    var n = parseFloat(v);
    if (isNaN(n)) n = 450;
    if (n === 0) return 0;
    return (/m?s$/.test(v) && !/ms$/.test(v) ? n * 1000 : n) + 60;
  }
  var pendingUnfold = null;
  function cancelUnfold() {
    if (!pendingUnfold) return;
    clearTimeout(pendingUnfold.timer);
    sheet.classList.remove('is-unfolding');
    pendingUnfold.flap && pendingUnfold.flap.classList.remove('is-chosen');
    pendingUnfold = null;
  }
  if (sheet) {
    sheet.addEventListener('click', function (e) {
      var hit = e.target.closest('.hit');
      if (hit && sheet.classList.contains('is-refolding')) { e.preventDefault(); return; }
      if (!hit || !motionOK() || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      if (pendingUnfold || sheet.classList.contains('is-refolding')) return;
      var route = hit.getAttribute('data-route-link');
      var flap = sheet.querySelector('[data-flap="' + route + '"]');
      if (flap) flap.classList.add('is-chosen');
      sheet.classList.add('is-unfolding');
      var startHash = location.hash;
      pendingUnfold = {
        flap: flap,
        timer: setTimeout(function () {
          var still = location.hash === startHash;
          cancelUnfold();
          // Something else navigated meanwhile (header, palette, Back): don't override it.
          if (still) location.hash = route;
        }, foldMs())
      };
    });
  }
  var refoldTimer = null;
  function playRefold(after) {
    if (!sheet || !motionOK() || foldMs() === 0) { after(); return; }
    clearTimeout(refoldTimer);
    sheet.classList.remove('is-refolding');
    void sheet.offsetWidth; // restart the animation
    sheet.classList.add('is-refolding');
    refoldTimer = setTimeout(function () { refoldTimer = null; sheet.classList.remove('is-refolding'); after(); }, foldMs() + 140);
  }

  if (views.length) {
    root.classList.add('has-router');
    show(routeFromHash(), false);
    // Each history entry remembers its scroll, so Back and Forward land where you left off.
    // New entries have no state, so they still scroll to their target or the top.
    var saveTimer;
    window.addEventListener('scroll', function () {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(function () {
        history.replaceState(Object.assign({}, history.state, { y: window.scrollY }), '');
      }, 150);
    }, { passive: true });
    window.addEventListener('hashchange', function () {
      cancelUnfold();
      clearTimeout(saveTimer);
      var y = history.state && typeof history.state.y === 'number' ? history.state.y : null;
      show(routeFromHash(), true, y);
    });
    // Escape refolds a section back to the sheet (cards and the palette handle Escape first).
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape' || e.defaultPrevented || !current) return;
      if (document.querySelector('.palette[open]')) return;
      var t = e.target;
      if (t && (t.closest('[data-fold].is-open') || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      location.hash = '';
    });
  }

  // Skip link: move focus without changing the hash (the hash is the route).
  var skip = document.querySelector('.skip-link');
  if (skip) skip.addEventListener('click', function (e) {
    e.preventDefault();
    var main = document.getElementById('main');
    var active = views.filter(function (v) { return v.classList.contains('is-active'); })[0];
    var target = (active && active.querySelector('h1, h2')) || main;
    target.focus();
  });

  // ----- Toast -----
  var toast = document.querySelector('.toast');
  var toastTimer;
  function say(msg) {
    if (!toast) return;
    toast.textContent = msg;
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toast.hidden = true; }, 2200);
  }

  // ----- Copy email -----
  function copyEmail(email) {
    var report = function (ok) { say(ok ? 'Copied ' + email : 'Couldn\'t copy. Email: ' + email); };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(email).then(function () { report(true); }, function () { report(fallbackCopy(email)); });
    } else { report(fallbackCopy(email)); }
  }
  function fallbackCopy(text) {
    var t = document.createElement('textarea');
    t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(t);
    return ok;
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-copy-email]');
    if (b) copyEmail(b.getAttribute('data-copy-email'));
  });

  // ----- Command palette -----
  var dialog = document.querySelector('.palette');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  var input = dialog.querySelector('input');
  // Shortcut label: ⌘K on Apple devices, Ctrl K elsewhere, "Search" on touch-only devices.
  var isApple = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  var touchOnly = window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches;
  document.querySelectorAll('[data-shortcut-label]').forEach(function (k) {
    k.textContent = touchOnly ? 'Search' : (isApple ? '⌘K' : 'Ctrl K');
  });
  var items = Array.prototype.slice.call(dialog.querySelectorAll('[role="option"]'));
  var empty = dialog.querySelector('.palette-empty');
  var status = dialog.querySelector('.palette-status');
  var opener = null;
  var navigated = false;
  items.forEach(function (li, i) {
    li.id = 'palette-opt-' + i;
    li.setAttribute('data-label', li.textContent.toLowerCase() + ' ' + (li.getAttribute('data-kind') || '').toLowerCase());
  });

  function visible() { return items.filter(function (li) { return !li.hidden; }); }
  function select(li) {
    items.forEach(function (x) { x.setAttribute('aria-selected', String(x === li)); });
    if (li) { input.setAttribute('aria-activedescendant', li.id); li.scrollIntoView({ block: 'nearest' }); }
    else input.removeAttribute('aria-activedescendant');
  }
  function filter() {
    var q = input.value.trim().toLowerCase();
    items.forEach(function (li) { li.hidden = q && li.getAttribute('data-label').indexOf(q) === -1; });
    select(visible()[0] || null);
    if (empty) empty.hidden = visible().length > 0;
    if (status) status.textContent = visible().length ? '' : 'No matching results.';
  }
  function activate(li) {
    if (!li) return;
    var href = li.getAttribute('data-href');
    // Only a real navigation hands focus to the router; otherwise focus goes back to the opener.
    navigated = !!href && new URL(href, location.href).href !== location.href;
    dialog.close();
    if (li.getAttribute('data-action') === 'copy-email') {
      var b = document.querySelector('[data-copy-email]');
      if (b) copyEmail(b.getAttribute('data-copy-email'));
      return;
    }
    if (navigated) location.href = href;
  }
  function open() {
    if (dialog.open) return;
    opener = document.activeElement;
    navigated = false;
    input.value = '';
    dialog.showModal();
    filter(); // after showModal, so the first result can scroll into view
    var list = dialog.querySelector('[role="listbox"]');
    if (list) list.scrollTop = 0;
    input.focus();
  }

  document.querySelectorAll('[data-palette-open]').forEach(function (b) { b.addEventListener('click', open); });
  document.addEventListener('keydown', function (e) {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (dialog.open) dialog.close(); else open();
    }
  });
  input.addEventListener('input', filter);
  input.addEventListener('keydown', function (e) {
    if (e.isComposing || e.keyCode === 229) return;
    var list = visible();
    if (!list.length) { if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') e.preventDefault(); return; }
    var cur = list.indexOf(dialog.querySelector('[aria-selected="true"]'));
    if (e.key === 'ArrowDown') { e.preventDefault(); select(list[(cur + 1) % list.length]); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); select(list[(cur - 1 + list.length) % list.length]); }
    else if (e.key === 'Enter') { e.preventDefault(); activate(list[cur]); }
  });
  dialog.addEventListener('click', function (e) {
    var li = e.target.closest('[role="option"]');
    if (li) { activate(li); return; }
    if (e.target === dialog) dialog.close(); // backdrop click
  });
  dialog.addEventListener('close', function () {
    // Restore focus only when the palette was dismissed; after navigating, the router owns focus.
    if (!navigated && opener && document.contains(opener)) opener.focus();
  });
})();
