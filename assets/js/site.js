// Cmd/Ctrl+K palette, Copy email and the toast that confirms it. Pages reach the toast and
// copy through window.site.
(function () {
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

  // ----- Copy, with a toast either way -----
  function copy(text, done, failed) {
    var report = function (ok) { say(ok ? done : failed); };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(function () { report(true); }, function () { report(fallbackCopy(text)); });
    } else { report(fallbackCopy(text)); }
  }
  function copyEmail(email) { copy(email, 'Copied ' + email, 'Couldn\'t copy. Email: ' + email); }
  window.site = { say: say, copy: copy }; // for page scripts, such as the Studio builder's Copy link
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

  // ----- Wide tables scroll sideways, so the keyboard has to reach them (Safari skips them otherwise) -----
  document.querySelectorAll('.prose table').forEach(function (t) {
    if (t.scrollWidth > t.clientWidth) t.tabIndex = 0;
  });

  // ----- Command palette -----
  var dialog = document.querySelector('.palette');
  if (!dialog || typeof dialog.showModal !== 'function') return;
  var input = dialog.querySelector('input');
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
    // Only a real navigation leaves focus alone; otherwise focus goes back to the opener.
    navigated = !!href && new URL(href, location.href).href !== location.href;
    dialog.close();
    if (li.getAttribute('data-action') === 'copy-email') { copyEmail(li.getAttribute('data-email')); return; }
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
    // Restore focus only when the palette was dismissed, not when it navigated.
    if (!navigated && opener && document.contains(opener)) opener.focus();
  });
})();
