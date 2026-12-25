/* Login + administrator controls. The same file is in Spec Photos and Tooling Job Log.
   Every app has its own logins: "pat" in Spec Photos is the account pat@spec.login.uniquelyurs.com, "pat" in the Job Log is
   pat@tooling.login.uniquelyurs.com, each with its own password and approval. (Accounts live in Firebase project tooling-job-log.)
   The administrator is config/app.ownerUid and signs in to both with their own email.
   logins/{uid} in Firestore says who may come in. Only the administrator can approve, block or delete. That is enforced by
   firestore.rules, and by the "Spec Photo Upload" Apps Script, which also does the two things only a Google account can do:
   erase an account completely and set a new password. This file is only the screen.
   Uses Google's REST addresses directly, so there is no library to download. */
(function () {
  'use strict';
  var KEY = 'AIzaSyAlq2gpHBKFWHbS2axqpQiuv5SR0qf5-aI', PROJECT = 'tooling-job-log';   // public by design: it only names the project
  var ID = 'https://identitytoolkit.googleapis.com/v1/accounts:', TOK = 'https://securetoken.googleapis.com/v1/token';
  var ROOT = 'projects/' + PROJECT + '/databases/(default)/documents', FS = 'https://firestore.googleapis.com/v1/';
  var DOMAIN = '.login.uniquelyurs.com';
  var SCRIPT = 'https://script.google.com/macros/s/AKfycbzZhfG4_W7a8hduNiqqUc7HDSWd6AHH0cunM_culXl-u4lFacQjityzqfEdnEv21I_u8w/exec';
  var APPS = { spec: 'Spec Photos', tooling: 'Tooling Job Log' };
  var OFFLINE_DAYS = 30, RECHECK = 2 * 60000, WAIT_POLL = 10000;
  var S_KEY = 'login.session', A_KEY = 'login.access';

  var app = '', session = null, state = 'start', note = '', signup = false, owner = false, people = [], waiting = 0;
  var opened = false, resolveStart, listeners = [], timer = 0, lastCheck = 0, checking = null, refreshing = null, root = null, panel = null, tab = 0, tabs = [], said = '', lastSeen = 0, fresh = '';

  function read(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function write(k, v) { try { if (v) localStorage.setItem(k, JSON.stringify(v)); else localStorage.removeItem(k); } catch (e) {} }
  function fail(code, msg) { var e = new Error(msg || code); e.code = code; return e; }

  /* ---------- Google calls ---------- */
  async function http(url, opts) {
    var r, j = {}, ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, 20000);
    try {
      r = await fetch(url, Object.assign({ cache: 'no-store', signal: ctl.signal }, opts));
      try { j = await r.json(); } catch (e) {}
    } catch (e) { throw fail('NETWORK'); }
    finally { clearTimeout(t); }
    if (r.ok) return j;
    var er = (Array.isArray(j) ? j[0] : j).error || {};
    if (r.status >= 500 || r.status === 429 && !er.message) throw fail('NETWORK');
    var m = String(er.message || er.status || 'HTTP ' + r.status);
    if (/referer|API_KEY_HTTP_REFERRER/i.test(m + JSON.stringify(er.details || ''))) throw fail('REFERRER');
    throw Object.assign(fail((m.match(/^[A-Z][A-Z_]{3,}/) || [er.status || 'ERROR'])[0], m), { status: r.status });
  }
  function account(what, body) {
    return http(ID + what + '?key=' + KEY, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }
  function keep(j, name) {
    session = { uid: j.localId, email: String(j.email || '').toLowerCase(), name: name || j.displayName || '', id: j.idToken, refresh: j.refreshToken, until: Date.now() + (+j.expiresIn || 3600) * 1000 };
    write(S_KEY, session);
  }
  function forget() { session = null; owner = false; people = []; waiting = 0; write(S_KEY, null); write(A_KEY, null); badge(); }
  async function token(force) {
    if (!session) throw Object.assign(fail('SIGNED_OUT', 'Sign in again.'), { auth: true, final: true });
    if (!force && session.until - Date.now() > 120000) return session.id;
    if (!refreshing) refreshing = (async function () {
      var s = session;
      try {
        var j = await http(TOK + '?key=' + KEY, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(s.refresh) });
        if (session !== s) throw fail('SIGNED_OUT');
        s.id = j.id_token; s.refresh = j.refresh_token || s.refresh; s.until = Date.now() + (+j.expires_in || 3600) * 1000; write(S_KEY, s);
        return s.id;
      } catch (e) {
        if (/TOKEN_EXPIRED|USER_DISABLED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN|SIGNED_OUT/.test(e.code)) {
          if (session === s) { forget(); set('signin', 'Please sign in again.'); }
          throw Object.assign(fail('SIGNED_OUT', 'Sign in again.'), { auth: true, final: true });
        }
        throw e;
      } finally { refreshing = null; }
    })();
    return refreshing;
  }
  async function store(path, opts, again) {
    var t = await token(again);
    try { return await http(FS + path, Object.assign({}, opts, { headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' } })); }
    catch (e) { if (e.status === 401 && !again) return store(path, opts, true); throw e; }   // e.g. the phone's clock is off
  }
  async function getDoc(path) {
    try { return plain(await store(ROOT + '/' + path)); }
    catch (e) { if (e.status === 404) return null; throw e; }
  }
  function plain(d) {
    var f = d.fields || {}, o = { id: String(d.name || '').split('/').pop() };
    Object.keys(f).forEach(function (k) {
      var v = f[k];
      o[k] = 'arrayValue' in v ? (v.arrayValue.values || []).map(function (x) { return x.stringValue; }) : 'booleanValue' in v ? v.booleanValue : (v.stringValue || v.timestampValue || '');
    });
    return o;
  }
  function wrap(o) {
    var f = {};
    Object.keys(o).forEach(function (k) {
      var v = o[k];
      f[k] = Array.isArray(v) ? { arrayValue: { values: v.map(function (x) { return { stringValue: x }; }) } } : typeof v === 'boolean' ? { booleanValue: v } : { stringValue: String(v) };
    });
    return f;
  }
  function commit(uid, data, isNew, timeField) {
    var w = { update: { name: ROOT + '/logins/' + uid, fields: wrap(data) }, currentDocument: { exists: !isNew } };
    if (!isNew) w.updateMask = { fieldPaths: Object.keys(data) };
    if (timeField) w.updateTransforms = [{ fieldPath: timeField, setToServerValue: 'REQUEST_TIME' }];
    return store(ROOT + ':commit', { method: 'POST', body: JSON.stringify({ writes: [w] }) });
  }
  // The Apps Script checks again that it is the administrator asking.
  async function script(body, again) {
    body.idToken = await token(again);
    var j = await http(SCRIPT, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
    if (j.ok) return j;
    if (j.auth && !again && /expired/i.test(j.error || '')) return script(body, true);
    throw fail('SCRIPT', j.error || 'The upload script didn’t answer.');
  }

  /* ---------- names ---------- */
  function toEmail(v) {
    v = String(v || '').trim().toLowerCase();
    if (v.indexOf('@') >= 0) return /^[^\s@\/]+@[^\s@\/]+\.[^\s@\/]+$/.test(v) ? v : '';
    return /^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$/.test(v) && v.indexOf('..') < 0 ? v + '@' + app + DOMAIN : '';
  }
  function appOf(email) { var m = /@([a-z]+)\.login\.uniquelyurs\.com$/.exec(String(email || '')); return m && APPS[m[1]] ? m[1] : ''; }
  function toUser(email) { email = String(email || ''); return appOf(email) ? email.split('@')[0] : email.replace(/@login\.uniquelyurs\.com$/, ''); }
  function words(e) {
    var c = e && e.code || '';
    if (/INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND/.test(c)) return 'Username or password is wrong.';
    if (c === 'EMAIL_EXISTS') return 'That username is taken. If it is yours, tap Sign in.';
    if (c === 'WEAK_PASSWORD') return 'Use a password with at least 6 characters.';
    if (c === 'INVALID_EMAIL') return 'That username doesn’t look right.';
    if (c === 'USER_DISABLED') return 'This login has been turned off.';
    if (c === 'TOO_MANY_ATTEMPTS_TRY_LATER') return 'Too many tries. Wait a few minutes and try again.';
    if (c === 'NETWORK') return 'No signal, or Google didn’t answer. Try again.';
    if (c === 'REFERRER') return 'This web address is not allowed to use the login yet. The administrator has to add it to the Firebase API key.';
    if (c === 'OPERATION_NOT_ALLOWED' || c === 'ADMIN_ONLY_OPERATION') return 'New logins are turned off in Firebase.';
    if (c === 'SCRIPT') return e.message;
    if (e && e.status === 403) return 'The login rules are not published in Firebase yet.';
    return 'Something went wrong (' + (c || e && e.message || 'unknown') + ').';
  }

  /* ---------- who may come in ---------- */
  function remembered() {
    var a = read(A_KEY);
    return !!(a && session && a.uid === session.uid && a.app === app && Date.now() - a.at < OFFLINE_DAYS * 86400000 && a.at <= Date.now() + 86400000) && a;
  }
  function letIn(isOwner) {
    owner = !!isOwner; write(A_KEY, { uid: session.uid, app: app, owner: owner, at: Date.now() });
    set('in'); if (owner) loadPeople().catch(function () {});
  }
  function check() {
    if (checking) return checking;
    checking = (async function () {
      var s = session; if (!s) { set('signin'); return; }
      try {
        var cfg = await getDoc('config/app');
        if (session !== s) return;
        if (cfg && cfg.ownerUid === s.uid) { lastCheck = Date.now(); letIn(true); return; }
        if (appOf(s.email) !== app) { write(A_KEY, null); owner = false; set('other'); return; }
        var me = await getDoc('logins/' + s.uid);
        if (session !== s) return;
        if (!me && fresh !== s.uid) { write(A_KEY, null); owner = false; set('removed'); return; }
        if (!me) {
          await commit(s.uid, { uid: s.uid, email: s.email, name: (s.name || toUser(s.email)).slice(0, 80), status: 'pending', spec: false, tooling: false, asked: [app] }, true, 'at');
          me = { status: 'pending' };
        }
        fresh = '';
        if (session !== s) return;
        lastCheck = Date.now();
        if (me.name && s.name !== me.name) { s.name = me.name; write(S_KEY, s); }
        if (Date.now() - lastSeen > 30 * 60000) { lastSeen = Date.now(); commit(s.uid, { uid: s.uid }, false, 'seen').catch(function () {}); }
        if (me.status === 'approved' && me[app] === true) { letIn(false); return; }
        write(A_KEY, null); owner = false;
        set(me.status === 'blocked' ? 'blocked' : 'pending');
      } catch (e) {
        if (session !== s) return;
        // No signal: someone already approved on this phone keeps working. Anything sent is still checked by Google.
        if (state === 'in' && e.code === 'NETWORK') return;
        if (state === 'pending' && e.code === 'NETWORK') return;
        set('error', words(e));
      }
    })().finally(function () { checking = null; });
    return checking;
  }
  function tick() {
    clearTimeout(timer);
    timer = setTimeout(function () {
      if (!document.hidden && session && (state === 'pending' || state === 'in' && Date.now() - lastCheck > RECHECK)) check().finally(tick); else tick();
    }, WAIT_POLL);
  }
  function set(s, n) {
    var changed = state !== s; state = s; note = n || '';
    if (s === 'in') { hide(); if (!opened) { opened = true; resolveStart(); } } else paint();
    if (changed) listeners.forEach(function (f) { try { f(); } catch (e) {} });
    badge();
  }

  /* ---------- administrator: approve, block, delete ---------- */
  async function loadPeople() {
    var all = [], page = '';
    do {
      var j = await store(ROOT + '/logins?pageSize=100' + (page ? '&pageToken=' + encodeURIComponent(page) : ''));
      all = all.concat((j.documents || []).map(plain)); page = j.nextPageToken || '';
    } while (page);
    people = all.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    waiting = people.filter(isWaiting).length; badge();
  }
  function mine(p) { return appOf(p.email) === app; }
  function isWaiting(p) { return mine(p) && p.status === 'pending'; }
  async function decide(p, status) {
    var d = { status: status, spec: false, tooling: false, asked: status === 'pending' ? [app] : [] };
    d[app] = status === 'approved';
    await commit(p.id, d, false, 'decidedAt'); await loadPeople();
  }
  async function removeLogin(p) {
    await store(ROOT + '/logins/' + p.id, { method: 'DELETE' });   // from this moment the login opens nothing
    var full = true;
    try { await script({ action: 'deleteLogin', uid: p.id }); } catch (e) { full = false; }
    await loadPeople();
    return full ? 'Deleted ' + (p.name || toUser(p.email)) + '.' : (p.name || toUser(p.email)) + ' can’t get in anymore. Google didn’t erase the username, so it can’t be used again for a new login.';
  }
  function badge() {
    document.querySelectorAll('.login-badge').forEach(function (b) { b.textContent = waiting || ''; b.hidden = !(owner && waiting); });
  }

  /* ---------- screens ---------- */
  var CSS = '.lg{position:fixed;inset:0;z-index:2147483000;background:#eef2f6;color:#1a2733;overflow:auto;font:16px/1.45 system-ui,sans-serif;display:flex;padding:max(16px,env(safe-area-inset-top)) 16px max(16px,env(safe-area-inset-bottom))}' +
    '.lg *{box-sizing:border-box}.lg[hidden],.lg [hidden]{display:none!important}.lg-box{margin:auto;width:100%;max-width:400px;background:#fff;border:1px solid #d5dde6;border-radius:16px;padding:24px}.lg-box.wide{max-width:560px;margin-top:0}' +
    '.lg h1{font-size:24px;line-height:1.2;margin:0 0 4px;color:#0d3f7a}.lg h2{font-size:16px;margin:22px 0 8px}.lg p{margin:0 0 14px;color:#4a5968}' +
    '.lg label.f{display:block;font-weight:600;margin:12px 0 4px}.lg input.t{width:100%;font:inherit;font-size:17px;padding:12px;border:1px solid #9aa8b6;border-radius:10px;background:#fff;color:#1a2733}' +
    '.lg button{font:inherit;font-weight:600;min-height:46px;padding:10px 16px;border-radius:10px;border:1px solid #9aa8b6;background:#fff;color:#1a2733;cursor:pointer}.lg button.p{background:#0d3f7a;border-color:#0d3f7a;color:#fff}.lg button.bad{color:#a3211b;border-color:#d9a5a2}' +
    '.lg button.w{width:100%;margin-top:14px}.lg button.l{border:0;background:none;color:#0d5cb0;padding:8px 0}.lg button:disabled{opacity:.55}.lg :focus-visible{outline:3px solid #6aa7e2;outline-offset:2px}' +
    '.lg .err{color:#a3211b;font-weight:600;margin:12px 0 0;min-height:1.4em}.lg .row{display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap}' +
    '.lg .one{border:1px solid #d5dde6;border-radius:12px;padding:12px 14px;margin-bottom:10px}.lg .one b,.lg .one small{display:block;overflow-wrap:anywhere}.lg .one small{color:#4a5968}.lg .one .row,.lg .one input{margin-top:10px}.lg .row.start{justify-content:flex-start}.lg .tabs{display:flex;gap:8px;margin:0 0 14px}.lg .ok{color:#1c6b33;font-weight:600}.lg .one ul{margin:6px 0 0;padding-left:18px;overflow-wrap:anywhere}.lg .one a{color:#0d5cb0;overflow-wrap:anywhere}' +
    '.login-badge{display:inline-block;min-width:20px;padding:0 5px;border-radius:10px;background:#c5221f;color:#fff;font:700 13px/20px system-ui,sans-serif;text-align:center}.login-badge[hidden]{display:none!important}.iconbtn .login-badge{position:absolute;top:-4px;right:-4px}';
  function el(tag, props, kids) {
    var n = document.createElement(tag); Object.keys(props || {}).forEach(function (k) { if (k in n) n[k] = props[k]; else n.setAttribute(k, props[k]); });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }); return n;
  }
  function layer() {
    if (!document.getElementById('lgCss')) document.head.appendChild(el('style', { id: 'lgCss', textContent: CSS }));
    var d = el('div', { className: 'lg', role: 'dialog' }); d.setAttribute('aria-modal', 'true'); document.body.appendChild(d); return d;
  }
  function cover() { Array.prototype.forEach.call(document.body.children, function (c) { if (c.tagName !== 'SCRIPT') c.inert = c !== root; }); }
  function hide() {
    if (!root) return; root.remove(); root = null;
    Array.prototype.forEach.call(document.body.children, function (c) { c.inert = false; });
  }
  function paint() {
    if (panel) closePanel();
    var kept = root && root.querySelector('#lgUser') ? root.querySelector('#lgUser').value : '';
    if (!root) root = layer(); cover(); root.textContent = '';
    var box = el('div', { className: 'lg-box' }); root.appendChild(box);
    box.appendChild(el('h1', { textContent: APPS[app] }));
    if (state === 'signin') return form(box, kept);
    var text = { start: 'Opening…', checking: 'Checking your login…', pending: 'Your login is waiting for the administrator to approve it. This page opens by itself once that’s done.', blocked: 'This login doesn’t have access. Ask the administrator if you think that’s a mistake.', removed: 'This login has no access. The administrator may have removed it.', other: 'This login is not for ' + APPS[app] + '. Each app has its own logins. Tap Use a different login, then First time? Create a login.', error: note }[state];
    box.appendChild(el('p', { textContent: text, role: 'status' }));
    if (session) box.appendChild(el('p', { textContent: 'Signed in as ' + toUser(session.email) }));
    if (state === 'removed') { var ask = el('button', { className: 'p w', textContent: 'Ask for access again' }); ask.onclick = function () { ask.disabled = true; fresh = session.uid; check(); }; box.appendChild(ask); }
    if (/^(pending|error|blocked|removed|other)$/.test(state)) {
      var again = el('button', { className: 'p w', textContent: 'Check again' }); again.onclick = function () { again.disabled = true; check().finally(function () { again.disabled = false; }); }; box.appendChild(again);
      var out = el('button', { className: 'w', textContent: 'Use a different login' }); out.onclick = signOut; box.appendChild(out);
    }
  }
  function form(box, kept) {
    box.appendChild(el('p', { textContent: signup ? 'Create your login for ' + APPS[app] + '. The administrator has to approve it before you can use the app.' : 'Sign in to continue.' }));
    var f = el('form'), name = el('input', { className: 't', id: 'lgName', autocomplete: 'name', maxLength: 80 });
    var user = el('input', { className: 't', id: 'lgUser', autocomplete: 'username', autocapitalize: 'none', spellcheck: false, value: kept || '' });
    var pass = el('input', { className: 't', id: 'lgPass', type: 'password', autocomplete: signup ? 'new-password' : 'current-password' });
    var err = el('p', { className: 'err', textContent: note, role: 'alert' }), go = el('button', { className: 'p w', type: 'submit', textContent: signup ? 'Create login' : 'Sign in' });
    function field(label, input, hint) { f.appendChild(el('label', { className: 'f', htmlFor: input.id, textContent: label })); f.appendChild(input); if (hint) f.appendChild(el('small', { textContent: hint })); }
    if (signup) field('Your name', name);
    field('Username', user, signup ? '3 to 30 letters and numbers. This login is only for ' + APPS[app] + '.' : '');
    field('Password', pass, signup ? 'At least 8 characters.' : '');
    f.appendChild(err); f.appendChild(go); box.appendChild(f);
    f.onsubmit = async function (e) {
      e.preventDefault(); if (go.disabled) return;
      var em = toEmail(user.value), pw = pass.value, nm = name.value.replace(/\s+/g, ' ').trim();
      if (signup && !nm) { err.textContent = 'Type your name so the administrator knows who you are.'; name.focus(); return; }
      if (!em || signup && !appOf(em)) { err.textContent = 'Use a username with 3 to 30 letters and numbers, not an email.'; user.focus(); return; }
      if (!pw || signup && pw.length < 8) { err.textContent = signup ? 'Use a password with at least 8 characters.' : 'Type your password.'; pass.focus(); return; }
      go.disabled = true; err.textContent = '';
      try {
        keep(await account(signup ? 'signUp' : 'signInWithPassword', Object.assign({ email: em, password: pw, returnSecureToken: true }, signup ? { displayName: nm } : {})), nm);
        if (signup) fresh = session.uid; signup = false; set('checking'); await check();
      } catch (x) { err.textContent = words(x); go.disabled = false; }
    };
    var swap = el('button', { className: 'l', type: 'button', textContent: signup ? 'I already have a login' : 'First time? Create a login' });
    swap.onclick = function () { signup = !signup; note = ''; paint(); };
    var lost = el('button', { className: 'l', type: 'button', textContent: 'Forgot password' });
    lost.onclick = async function () {
      var em = toEmail(user.value);
      if (!em) { err.textContent = 'Type your username first, then tap Forgot password.'; user.focus(); return; }
      if (toUser(em) !== em) { err.textContent = 'Ask the administrator to give you a new password.'; return; }
      lost.disabled = true;
      try { await account('sendOobCode', { requestType: 'PASSWORD_RESET', email: em }); err.textContent = 'If that email has a login, a reset link is on its way.'; }
      catch (x) { err.textContent = x.code === 'EMAIL_NOT_FOUND' ? 'If that email has a login, a reset link is on its way.' : words(x); }
      lost.disabled = false;
    };
    box.appendChild(el('div', { className: 'row' }, [swap, signup ? null : lost]));
    (signup ? name : user).focus();
  }
  function signOut() { if (panel) closePanel(); fresh = ''; lastSeen = 0; forget(); signup = false; set('signin'); }

  function closePanel() { if (panel) panel.remove(); panel = null; said = ''; }
  function openPanel(which) {
    if (panel || state !== 'in') return;
    tab = +which || 0; panel = layer(); paintPanel('');
    if (owner) loadPeople().then(function () { if (!tab) paintPanel(''); }, function (e) { if (!tab) paintPanel(words(e)); });
  }
  function paintPanel(err) {
    if (!panel) return; panel.textContent = '';
    var box = el('div', { className: 'lg-box wide' }), x = el('button', { textContent: 'Close' }); x.onclick = closePanel; panel.appendChild(box);
    box.appendChild(el('div', { className: 'row' }, [el('h1', { textContent: owner ? 'Administrator' : 'Your login' }), x]));
    box.appendChild(el('p', { textContent: APPS[app] + ' · signed in as ' + (owner ? toUser(session && session.email) : (session && session.name || '') + ' (' + toUser(session && session.email) + ')') }));
    if (owner && tabs.length) box.appendChild(el('div', { className: 'tabs' }, ['Logins'].concat(tabs.map(function (t) { return t.title; })).map(function (t, i) {
      var b = el('button', { textContent: t, className: i === tab ? 'p' : '' }); b.setAttribute('aria-pressed', i === tab); b.onclick = function () { tab = i; said = ''; paintPanel(''); }; return b;
    })));
    box.appendChild(el('p', { className: err ? 'err' : 'ok', textContent: err || said, role: 'status', hidden: !err && !said }));
    if (owner && tab && tabs[tab - 1]) {
      var body = el('div'); box.appendChild(body); tabs[tab - 1].draw(body, { el: el, ask: ask, words: words, script: script }); return;
    }
    if (owner) {
      var all = people.filter(mine), old = people.filter(function (p) { return !appOf(p.email); });
      group(box, 'Waiting for you', all.filter(isWaiting), 'Nobody is waiting.');
      group(box, 'Approved', all.filter(function (p) { return p.status === 'approved'; }), 'Nobody yet.');
      var b = all.filter(function (p) { return p.status === 'blocked'; }); if (b.length) group(box, 'Blocked', b);
      if (old.length) group(box, 'Old shared logins (no longer work)', old);
    }
    var out = el('button', { className: 'w', textContent: 'Sign out' }); out.onclick = signOut; box.appendChild(out);
  }
  // Second tap to confirm, on the button itself.
  function ask(btn, text, go) {
    var was = btn.textContent, t = 0;
    btn.onclick = function () {
      if (btn.textContent === text) { clearTimeout(t); go(); return; }
      btn.textContent = text; t = setTimeout(function () { btn.textContent = was; }, 5000);
    };
    return btn;
  }
  function when(v) { var d = new Date(v); return isNaN(d) ? '' : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }); }
  function group(box, title, list, none) {
    box.appendChild(el('h2', { textContent: title + (list.length ? ' (' + list.length + ')' : '') }));
    if (!list.length) box.appendChild(el('p', { textContent: none }));
    list.forEach(function (p) {
      var card = el('div', { className: 'one' }), row = el('div', { className: 'row start' }), who = p.name || toUser(p.email);
      card.appendChild(el('b', { textContent: who }));
      card.appendChild(el('small', { textContent: 'Username: ' + toUser(p.email) }));
      card.appendChild(el('small', { textContent: (when(p.at) ? 'Asked ' + when(p.at) : '') + (when(p.seen) ? ' · last here ' + when(p.seen) : '') }));
      function run(job, done) {
        card.querySelectorAll('button,input').forEach(function (n) { n.disabled = true; });
        job.then(function (m) { said = typeof m === 'string' ? m : done || ''; paintPanel(''); }, function (e) { paintPanel(words(e)); });
      }
      function button(text, cls, f) { var n = el('button', { className: cls || '', textContent: text }); n.onclick = f; row.appendChild(n); return n; }
      if (mine(p)) {
        if (p.status === 'pending') button('Approve', 'p', function () { run(decide(p, 'approved'), 'Approved ' + who + '.'); });
        if (p.status === 'blocked') button('Unblock', 'p', function () { run(decide(p, 'approved'), who + ' can come in again.'); });
        else button('Block', '', function () { run(decide(p, 'blocked'), 'Blocked ' + who + '.'); });
        if (p.status === 'approved') button('New password', '', function () {
          row.hidden = true;
          var i = el('input', { className: 't', type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: false, placeholder: 'At least 8 characters' }), ok = el('button', { className: 'p', textContent: 'Save password' }), no = el('button', { textContent: 'Cancel' });
          i.setAttribute('aria-label', 'New password for ' + who);
          ok.onclick = function () { if (i.value.length < 8) { i.focus(); return; } run(script({ action: 'setPassword', uid: p.id, password: i.value }), 'New password saved for ' + who + '. Tell them what it is.'); };
          no.onclick = function () { paintPanel(''); };
          card.appendChild(i); card.appendChild(el('div', { className: 'row start' }, [ok, no])); i.focus();
        });
      }
      ask(button('Delete', 'bad'), 'Tap again to delete', function () { run(removeLogin(p)); });
      card.appendChild(row); box.appendChild(card);
    });
  }

  document.addEventListener('visibilitychange', function () { if (app && !document.hidden && session && Date.now() - lastCheck > 60000) check(); });
  window.addEventListener('online', function () { if (app && session) check(); });
  window.addEventListener('storage', function (e) { if (app && e.key === S_KEY) { session = read(S_KEY); if (!session) { forget(); set('signin'); } else check(); } });

  window.Login = {
    // Resolves once this person may use the app. The login screen stays on top until then.
    start: function (which) {
      app = which;
      S_KEY += '.' + app; A_KEY += '.' + app;   // both apps can be on one web address (GitHub Pages)
      session = read(S_KEY) || read('login.session'); if (session) write(S_KEY, session); try { localStorage.removeItem('login.session'); localStorage.removeItem('login.access'); } catch (e) {}
      var p = new Promise(function (r) { resolveStart = r; }), a = remembered();
      if (!session) set('signin');
      else if (a) { owner = !!a.owner; set('in'); check(); }   // approved here before: open now, check behind it
      else { set('checking'); check(); }
      tick(); return p;
    },
    token: token, open: function () { openPanel(0); }, signOut: signOut, store: store, root: ROOT,
    me: function () { return session ? { uid: session.uid, name: owner ? 'Administrator' : session.name || toUser(session.email) } : null; },
    addTab: function (title, draw) { tabs.push({ title: title, draw: draw }); },
    allowed: function () { return state === 'in' && !!session; },
    isOwner: function () { return owner; },
    waiting: function () { return owner ? waiting : 0; },
    onChange: function (f) { listeners.push(f); }
  };
})();
