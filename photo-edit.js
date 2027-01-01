/* The photo editor of Spec Photos. PhotoEdit.make(blob, adj) → the edited JPEG.  PhotoEdit.open(blob, adj, {count, save}) → the editor on screen.
   An edit is a small list of numbers (adj) put on the untouched original every time, so nothing is lost by editing twice. */
(function () {
  'use strict';
  var P = window.PhotoTools, KEYS = ['light', 'contrast', 'shadows', 'highlights', 'warmth', 'tint', 'color', 'sharp', 'noise', 'glare', 'clear'];
  var TABS = [['Light', [['light', 'Brightness', -60, 60], ['contrast', 'Contrast', -50, 60], ['shadows', 'Dark areas', -40, 80], ['highlights', 'Bright areas', 0, 80]]],
    ['Color', [['warmth', 'Cold / warm', -50, 50], ['tint', 'Green / pink', -40, 40], ['color', 'Color', -100, 60]]],
    ['Detail', [['sharp', 'Sharpen', 0, 100], ['noise', 'Smooth grain', 0, 100], ['glare', 'Reduce glare', 0, 100]]],
    ['Straighten', []], ['Crop', []], ['Press screen', []]];
  function num(v) { return typeof v === 'number' && isFinite(v) ? v : 0; }
  function clean(a) { var o = {}; a = a || {}; KEYS.forEach(function (k) { o[k] = num(a[k]); }); o.match = a.match || null; o.turn = num(a.turn) & 3; o.angle = num(a.angle); o.crop = a.crop ? a.crop.slice() : null; return o; }
  function plain(a) { a = clean(a); return !a.match && !a.turn && !a.angle && !a.crop && KEYS.every(function (k) { return !a[k]; }); }
  function image(blob) { return new Promise(function (ok, no) { var u = URL.createObjectURL(blob), im = new Image(); im.onload = function () { ok(im); setTimeout(function () { URL.revokeObjectURL(u); }, 2000); }; im.onerror = function () { URL.revokeObjectURL(u); no(new Error('Could not open that picture')); }; im.src = u; }); }
  function pause() { return new Promise(function (r) { setTimeout(r, 30); }); }
  // turned, straightened and cropped; never bigger than the original
  function shape(im, a, max, whole) {
    var iw = im.naturalWidth || im.width, ih = im.naturalHeight || im.height, side = a.turn & 1, W = side ? ih : iw, H = side ? iw : ih, c = a.crop && !whole ? a.crop : [0, 0, 1, 1], k = Math.min(1, max / Math.max(W * (c[2] - c[0]), H * (c[3] - c[1]))), cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(W * (c[2] - c[0]) * k)); cv.height = Math.max(1, Math.round(H * (c[3] - c[1]) * k));
    var g = cv.getContext('2d', { willReadFrequently: true }), t = a.angle * Math.PI / 180, z = Math.cos(Math.abs(t)) + Math.sin(Math.abs(t)) * Math.max(W / H, H / W);   // zoomed just enough to leave no empty corners
    g.imageSmoothingQuality = 'high'; g.translate((W / 2 - c[0] * W) * k, (H / 2 - c[1] * H) * k); g.rotate(t); g.scale(z * k, z * k); g.rotate(a.turn * Math.PI / 2); g.drawImage(im, -iw / 2, -ih / 2); g.setTransform(1, 0, 0, 1, 0, 0);
    cv.full = cv.width / k; return cv;
  }
  function tint(cv, a) { if (KEYS.some(function (k) { return a[k]; }) || a.match) { var g = cv.getContext('2d'), d = g.getImageData(0, 0, cv.width, cv.height); P.render(d, a); g.putImageData(d, 0, 0); } return cv; }
  async function make(blob, adj) {
    var a = clean(adj), im = await image(blob); await pause(); var cv = tint(shape(im, a, 4000), a);
    return new Promise(function (ok, no) { cv.toBlob(function (b) { cv.width = cv.height = 1; b ? ok(b) : no(new Error('Could not save the edited picture')); }, 'image/jpeg', .9); });
  }
  async function pixels(blob, w) { var im = await image(blob), cv = shape(im, clean(), w), d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height); cv.width = cv.height = 1; return d; }
  async function auto(blob) { return clean(P.auto(await pixels(blob, 500))); }

  /* ---------- on screen ---------- */
  var css = '#pe{position:fixed;inset:0;z-index:50;background:#111;color:#fff;display:flex;flex-direction:column;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom);touch-action:manipulation}#pe .top,#pe .bot{display:flex;gap:8px;padding:10px 12px;align-items:center}#pe .top b{flex:1;text-align:center}' +
    '#pe .view{flex:1;min-height:0;position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden;background:#000}#pe canvas{max-width:100%;max-height:100%;display:block;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}#pe .tag{position:absolute;left:10px;top:10px;background:#000b;border-radius:12px;padding:5px 11px;font-size:14px;pointer-events:none}' +
    '#pe .tabs{display:flex;gap:8px;overflow-x:auto;padding:10px 12px 4px;scrollbar-width:none}#pe .tabs button{flex:none;background:#2b2b2b;border-radius:20px;padding:11px 16px;font-size:15px}#pe .tabs button.act{background:#ffd54a;color:#000;font-weight:700}#pe .box{padding:6px 14px;height:188px;overflow-y:auto}#pe .row{display:grid;grid-template-columns:104px 1fr 40px;align-items:center;gap:8px;min-height:44px;font-size:15px}#pe .row output{text-align:right;color:#ffd54a;font-weight:700}' +
    '#pe input[type=range]{width:100%;height:34px;padding:0;margin:0;background:none;border:0;accent-color:#ffd54a}#pe .btns{display:flex;flex-wrap:wrap;gap:8px;margin:6px 0}#pe .btns button{flex:1 1 40%;min-height:48px}#pe p{color:#bbb;font-size:14px;margin:6px 0}#pe .bot button{flex:1;min-height:52px}#pe .crop{position:absolute;border:2px solid #ffd54a;box-shadow:0 0 0 999px #000a;touch-action:none}#pe .crop i{position:absolute;width:44px;height:44px;margin:-22px;touch-action:none}#pe .crop i::after{content:"";position:absolute;inset:12px;background:#ffd54a;border-radius:50%}@media (orientation:landscape){#pe .box{height:96px}}';
  function el(t, c, x) { var e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; if (t === 'button') e.type = 'button'; return e; }
  function look(v) { try { if (v) localStorage.setItem('specMyLook', JSON.stringify(v)); return clean(JSON.parse(localStorage.getItem('specMyLook') || 'null')); } catch (e) { return clean(); } }
  async function open(blob, adj, opt) {
    if (document.getElementById('pe')) return; if (!document.getElementById('peCss')) { var st = el('style'); st.id = 'peCss'; st.textContent = css; document.head.appendChild(st); }
    var a = clean(adj), im = await image(blob), root = el('div'), tab = 0, base = null, key = '', due = 0, peek = false; root.id = 'pe'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Edit photo');
    var top = el('div', 'top'), reset = el('button', '', 'Reset'), cmp = el('button', '', '👁 Hold: before'), view = el('div', 'view'), cv = el('canvas'), tag = el('span', 'tag'), tabs = el('div', 'tabs'), box = el('div', 'box'), bot = el('div', 'bot'), no = el('button', '', 'Cancel'), go = el('button', 'pri', 'Save');
    top.append(reset, el('b', '', 'Edit photo'), cmp); view.append(cv, tag); bot.append(no, go); root.append(top, view, tabs, box, bot); document.body.appendChild(root); tag.hidden = true;
    function draw() { if (due) return; due = requestAnimationFrame(function () { due = 0; paint(); }); }
    function paint() {
      var cropping = tab === 4, k = [a.turn, a.angle, cropping ? '' : a.crop, peek].join(); if (k !== key) { base = peek ? shape(im, clean({ turn: a.turn, angle: a.angle, crop: a.crop }), 820, cropping) : shape(im, a, 820, cropping); key = k; }
      cv.width = base.width; cv.height = base.height; var g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(base, 0, 0); if (!peek) tint(cv, a); tag.hidden = !peek; tag.textContent = 'Before'; cropBox();
    }
    function slider(k, name, lo, hi, step, after) { var r = el('label', 'row'), i = el('input'), o = el('output', '', a[k]); i.type = 'range'; i.min = lo; i.max = hi; i.step = step || 1; i.value = a[k]; i.setAttribute('aria-label', name); i.dataset.k = k; i.oninput = function () { a[k] = +i.value; o.textContent = a[k]; draw(); if (after) after(); }; r.append(el('span', '', name), i, o); return r; }
    function btn(t, fn, c) { var b = el('button', c, t); b.onclick = fn; return b; }
    function panel() {
      tabs.innerHTML = ''; var au = btn('✨ Auto', function () { au.disabled = true; var s = shape(im, a, 500), x = P.auto(s.getContext('2d').getImageData(0, 0, s.width, s.height)); KEYS.forEach(function (k) { a[k] = num(x[k]); }); var none = KEYS.every(function (k) { return !a[k]; }); panel(); draw(); if (none) { box.prepend(el('p', '', 'This is a press screen. It stays as shot: Tooling Job Log reads the untouched photo best.')); } }); tabs.appendChild(au);
      TABS.forEach(function (t, i) { var b = btn(t[0], function () { tab = i; panel(); draw(); }); b.classList.toggle('act', i === tab); tabs.appendChild(b); });
      box.innerHTML = ''; TABS[tab][1].forEach(function (s) { box.appendChild(slider(s[0], s[1], s[2], s[3])); });
      var b = el('div', 'btns'), q = el('p');
      if (tab === 0) { var L = look(); b.append(btn('⭐ Save as my look', function () { look(a); q.textContent = 'Saved. Use “My look” on any photo.'; if (!b.children[1]) panel(); })); if (!plain(L)) b.append(btn('Use my look', function () { KEYS.forEach(function (k) { a[k] = L[k]; }); panel(); draw(); })); box.append(b, q); }
      if (tab === 3) { box.appendChild(slider('angle', 'Level', -10, 10, .1)); b.append(btn('📐 Level it for me', function () { var s = shape(im, clean({ turn: a.turn }), 700), d = P.tilt(s.getContext('2d').getImageData(0, 0, s.width, s.height)); if (d) { a.angle = d; panel(); draw(); } else q.textContent = 'No clear level line in this photo. Use the slider.'; }), btn('⟲ Turn', function () { a.turn = (a.turn + 3) & 3; a.crop = null; draw(); }), btn('⟳ Turn', function () { a.turn = (a.turn + 1) & 3; a.crop = null; draw(); })); box.append(b, q); }
      if (tab === 4) { q.textContent = 'Drag the yellow dots.'; b.append(btn('Whole photo', function () { a.crop = null; draw(); })); box.append(q, b); }
      if (tab === 5) { box.appendChild(slider('clear', 'Clear screen', 0, 100)); q.textContent = 'Takes reflections off an amber press screen so people can read it. Leave it at 0 for photos that Tooling Job Log has to read: it reads the untouched photo best.'; box.append(q); }
    }
    var cb = null; function cropBox() {
      if (tab !== 4) { if (cb) cb.remove(); cb = null; return; } var r = cv.getBoundingClientRect(), v = view.getBoundingClientRect(), c = a.crop || [0, 0, 1, 1];
      if (!cb) { cb = el('div', 'crop'); [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(function (p) { var h = el('i'); h.style.left = p[0] * 100 + '%'; h.style.top = p[1] * 100 + '%'; h.onpointerdown = function (e) { e.preventDefault(); h.setPointerCapture(e.pointerId); h.onpointermove = function (m) { var R = cv.getBoundingClientRect(), x = Math.max(0, Math.min(1, (m.clientX - R.left) / R.width)), y = Math.max(0, Math.min(1, (m.clientY - R.top) / R.height)), n = (a.crop || [0, 0, 1, 1]).slice(); if (p[0]) n[2] = Math.max(n[0] + .1, x); else n[0] = Math.min(n[2] - .1, x); if (p[1]) n[3] = Math.max(n[1] + .1, y); else n[1] = Math.min(n[3] - .1, y); a.crop = n[0] < .004 && n[1] < .004 && n[2] > .996 && n[3] > .996 ? null : n; cropBox(); }; h.onpointerup = h.onpointercancel = function () { h.onpointermove = null; }; }; cb.appendChild(h); }); view.appendChild(cb); }
      cb.style.left = r.left - v.left + c[0] * r.width + 'px'; cb.style.top = r.top - v.top + c[1] * r.height + 'px'; cb.style.width = (c[2] - c[0]) * r.width + 'px'; cb.style.height = (c[3] - c[1]) * r.height + 'px';
    }
    function close() { if (due) cancelAnimationFrame(due); window.removeEventListener('resize', cropBox); root.remove(); }
    cmp.onpointerdown = function (e) { e.preventDefault(); peek = true; draw(); }; cmp.onpointerup = cmp.onpointerleave = cmp.onpointercancel = function () { if (peek) { peek = false; draw(); } }; cmp.oncontextmenu = function (e) { e.preventDefault(); };
    reset.onclick = function () { a = clean(); panel(); draw(); }; no.onclick = close; window.addEventListener('resize', cropBox);
    go.onclick = async function () { go.disabled = no.disabled = true; go.textContent = 'Saving…'; try { await opt.save(a); close(); } catch (e) { go.disabled = no.disabled = false; go.textContent = 'Save'; box.prepend(el('p', 'err', 'Could not save: ' + (e.message || e))); } };
    panel(); paint();
  }
  window.PhotoEdit = { make: make, open: open, auto: auto, pixels: pixels, plain: plain, clean: clean, look: look };
})();
