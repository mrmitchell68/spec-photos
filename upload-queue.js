/* The upload line. The same file runs in the page (index.html) and in the background helper (sw.js), so photos keep going when
   another app is open, the screen is off or the app was closed. A photo is in the line when its row has send:{part,at,i}. Rows
   are deleted only after the script says the photo is saved. The one-time id goes with every try, so nothing is saved twice.
   A lock makes sure only one of the two uploads at a time. If Android closes the page, the lock is freed and the helper goes on;
   if the page is only frozen, it goes quiet and the helper takes the lock over. */
(function (g) {
  'use strict';
  var API = 'https://script.google.com/macros/s/AKfycbzZhfG4_W7a8hduNiqqUc7HDSWd6AHH0cunM_culXl-u4lFacQjityzqfEdnEv21I_u8w/exec';
  var KEY = 'AIzaSyAlq2gpHBKFWHbS2axqpQiuv5SR0qf5-aI';   // public by design, the same as in login.js
  var LOCK = 'spec-upload', WAITS = [2000, 5000], LIMIT = 120000, BEAT = 10000, QUIET = g.__quietMs || 75000;   // a page in the background may only beat once a minute
  var channel = 'BroadcastChannel' in g ? new BroadcastChannel(LOCK) : null, dbP = null;

  function db() {
    return dbP || (dbP = new Promise(function (resolve, reject) {
      var r = indexedDB.open('specPhotosApp', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('q', { keyPath: 'id' }); };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { dbP = null; reject(r.error); };
      r.onblocked = function () { reject(new Error('Photo storage is busy')); };
    }));
  }
  function store(mode, work) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var t = d.transaction('q', mode), out = work(t.objectStore('q'));
        t.oncomplete = function () { resolve(out && out.result); };
        t.onerror = t.onabort = function () { reject(t.error); };
      });
    });
  }
  function get(id) { return store('readonly', function (s) { return s.get(id); }); }
  function put(row) { return store('readwrite', function (s) { return s.put(row); }); }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function stop(text, auth) { return Object.assign(new Error(text), { final: true, auth: !!auth }); }

  async function post(url, type, body) {
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, LIMIT);   // a dead connection must not hold up the line
    try { var r = await fetch(url, { method: 'POST', headers: { 'Content-Type': type }, body: body, signal: ctl.signal }), j = await r.json(); return { status: r.status, j: j }; }
    finally { clearTimeout(t); }
  }
  // Every request to the Spec Photos script. token(force) gives the login token.
  async function call(body, token, again) {
    body.idToken = await token(again);
    var j = (await post(API, 'text/plain;charset=utf-8', JSON.stringify(body))).j;
    if (j.ok) return j;
    if (j.auth && !again && /expired/i.test(j.error || '')) return call(body, token, true);   // fresh token, once
    throw stop(j.error || 'Upload failed', j.auth);
  }
  // The helper can't reach the login on the page, so the page leaves a copy next to the photos while someone is signed in.
  async function savedToken(force) {
    var s = await get('!session'); if (!s) throw stop('Sign in again.', true);
    if (!force && s.until - Date.now() > 120000) return s.token;
    var r = await post('https://securetoken.googleapis.com/v1/token?key=' + KEY, 'application/x-www-form-urlencoded', 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(s.refresh));
    if (!r.j.id_token) { if (r.status >= 500 || r.status === 429) throw new Error('Google didn’t answer'); throw stop('Sign in again.', true); }
    var now = await get('!session'); if (!now || now.uid !== s.uid) throw stop('Sign in again.', true);   // signed out meanwhile
    await put(Object.assign(now, { token: r.j.id_token, refresh: r.j.refresh_token || s.refresh, until: Date.now() + (+r.j.expires_in || 3600) * 1000 }));
    return r.j.id_token;
  }
  async function dataUrl(blob) {
    var b = new Uint8Array(await blob.arrayBuffer()), s = '';
    for (var i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
    return 'data:image/jpeg;base64,' + btoa(s);
  }
  function rows() {
    return store('readonly', function (s) { return s.getAll(); }).then(function (L) {
      return L.filter(function (r) { return r.send && r.blob; }).sort(function (a, b) { return a.send.at - b.send.at || a.send.i - b.send.i; });
    });
  }
  async function next() { return (await rows()).filter(function (r) { return !r.send.err; })[0]; }
  async function sendOne(row, token) {
    var url = await dataUrl(row.blob);
    for (var n = 0; ; n++) {
      try { return await call({ part: row.send.part, dataUrl: url, id: row.id }, token); }
      catch (e) { if (e.final || n >= WAITS.length) throw e; await wait(WAITS[n]); }
    }
  }
  // Uploads everything in the line, oldest first. on(event) hears about each step, and so does the other side.
  // takeOver: used by the helper, see above.
  function run(token, on, takeOver) {
    var lost = false, locks = g.navigator.locks;
    function tell(ev) { on && on(ev); if (channel) channel.postMessage(ev); }
    async function work() {
      var beat = setInterval(function () { if (channel) channel.postMessage({ t: 'beat' }); }, BEAT);
      try { await all(); } finally { clearInterval(beat); }
    }
    async function all() {
      for (var row; !lost && (row = await next());) {
        tell({ t: 'start', id: row.id });
        try {
          var r = await sendOne(row, token), k = '!sent-' + row.send.at;
          await store('readwrite', function (s) {   // gone from the line and counted, both or neither
            s.delete(row.id);
            var q = s.get(k); q.onsuccess = function () { var c = q.result || { id: k, at: row.send.at, n: 0, unlogged: 0 }; c.n++; if (r.logged === false) c.unlogged++; c.folder = r.folderName || row.send.part; c.url = r.folderUrl || ''; s.put(c); };
          });
          tell({ t: 'sent', id: row.id });
        } catch (e) {
          if (lost) return;
          if (!e.final || e.auth) { tell({ t: 'stop', auth: !!e.auth, text: e.auth ? e.message : '' }); throw e; }
          row.send.err = e.message; await put(row); tell({ t: 'refused', id: row.id, text: e.message });   // this one was turned down; the others go on
        }
      }
      if (!lost) tell({ t: 'end' });
    }
    if (!locks) return takeOver ? Promise.resolve() : work();
    function mine(e) { if (e.name === 'AbortError') lost = true; throw e; }   // taken over by the helper
    if (!takeOver || !channel) return locks.request(LOCK, work).catch(mine);
    return new Promise(function (resolve, reject) {
      var ctl = new AbortController(), quiet, began = false;
      function start() { began = true; clearTimeout(quiet); channel.removeEventListener('message', alive); return work(); }
      function alive() { clearTimeout(quiet); quiet = setTimeout(function () { if (began) return; ctl.abort(); locks.request(LOCK, { steal: true }, start).then(resolve, reject); }, QUIET); }
      channel.addEventListener('message', alive); alive();
      locks.request(LOCK, { signal: ctl.signal }, start).then(resolve, function (e) { if (!ctl.signal.aborted) reject(e); });
    });
  }
  g.SpecQueue = { TAG: LOCK, channel: channel, store: store, get: get, put: put, rows: rows, call: call, savedToken: savedToken, run: run };
})(self);
