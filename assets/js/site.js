// Hash router for the four quadrants, the Cmd+K palette and Copy email.
(function () {
  var root = document.documentElement;
  var views = Array.prototype.slice.call(document.querySelectorAll('[data-view]'));
  var routeIds = views.map(function (v) { return v.getAttribute('data-view'); });

  // ----- Router (home page only) -----
  function routeFromHash() {
    var id = decodeURIComponent(location.hash.replace(/^#/, ''));
    if (!id || id === 'sheet') return { route: '', target: null };
    if (routeIds.indexOf(id) !== -1) return { route: id, target: null };
    // A hash pointing inside a view (e.g. #card-vinyl) opens that view.
    var el = document.getElementById(id);
    var view = el && el.closest('[data-view]');
    if (view) return { route: view.getAttribute('data-view'), target: el };
    return { route: '', target: null };
  }

  function show(state, fromUser) {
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
    if (state.target) {
      state.target.scrollIntoView();
    } else {
      window.scrollTo(0, 0);
    }
    if (fromUser && active) {
      var heading = state.target || active.querySelector('h1, h2');
      if (heading) heading.focus({ preventScroll: true });
    }
  }

  if (views.length) {
    root.classList.add('has-router');
    show(routeFromHash(), false);
    window.addEventListener('hashchange', function () { show(routeFromHash(), true); });
  }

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
    var done = function () { say('Copied ' + email); };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(email).then(done, function () { fallbackCopy(email); done(); });
    } else { fallbackCopy(email); done(); }
  }
  function fallbackCopy(text) {
    var t = document.createElement('textarea');
    t.value = text; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); } catch (e) { /* ignore */ }
    document.body.removeChild(t);
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-copy-email]');
    if (b) copyEmail(b.getAttribute('data-copy-email'));
  });

  // ----- Command palette -----
  var dialog = document.querySelector('.palette');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  var input = dialog.querySelector('input');
  var items = Array.prototype.slice.call(dialog.querySelectorAll('[role="option"]'));
  var opener = null;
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
  }
  function activate(li) {
    if (!li) return;
    dialog.close();
    if (li.getAttribute('data-action') === 'copy-email') {
      var b = document.querySelector('[data-copy-email]');
      if (b) copyEmail(b.getAttribute('data-copy-email'));
      return;
    }
    var href = li.getAttribute('data-href');
    if (href) location.href = href;
  }
  function open() {
    if (dialog.open) return;
    opener = document.activeElement;
    input.value = '';
    filter();
    dialog.showModal();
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
    var list = visible();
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
    if (opener && document.contains(opener)) opener.focus();
  });
})();
