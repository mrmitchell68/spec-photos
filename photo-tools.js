/* Photo tools for Spec Photos. Everything runs on the phone: no account, no cost, nothing sent anywhere.
   check()  – is the picture sharp, blurry or doubled by a moving hand?
   screen() – where is the amber press screen, and is all of it in the picture?
   auto() / render() – light, color, glare, noise and sharpness.  tilt() – how crooked is it?  stats() – the color of a picture, to match others to it. */
(function (g) {
  'use strict';
  function F(n) { return new Float32Array(n); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function gray(d, n) { var o = F(n); for (var i = 0, j = 0; i < n; i++, j += 4) o[i] = .299 * d[j] + .587 * d[j + 1] + .114 * d[j + 2]; return o; }
  // average over a (2r+1) square, edges repeated
  function box(a, w, h, r) {
    if (r < 1) return a.slice(); var t = F(w * h), o = F(w * h), k = 1 / (2 * r + 1), x, y, s, i;
    for (y = 0; y < h; y++) { var b = y * w, e = b + w - 1; s = a[b] * (r + 1); for (i = 0; i < r; i++) s += a[Math.min(e, b + i)]; for (x = 0; x < w; x++) { s += a[Math.min(e, b + x + r)] - (x ? a[Math.max(b, b + x - r - 1)] : a[b]); t[b + x] = s * k; } }
    var S = F(w); for (x = 0; x < w; x++) { s = t[x] * (r + 1); for (i = 0; i < r; i++) s += t[Math.min(h - 1, i) * w + x]; S[x] = s; }
    for (y = 0; y < h; y++) { var p = Math.min(h - 1, y + r) * w, q = y ? Math.max(0, y - r - 1) * w : 0, c = y * w; for (x = 0; x < w; x++) { S[x] += t[p + x] - t[q + x]; o[c + x] = S[x] * k; } }
    return o;
  }
  function soft(a, w, h, s) { var r = Math.max(1, Math.round(s * .9)); return s < .4 ? a.slice() : box(box(a, w, h, r), w, h, r); }
  function shrink(a, w, h, W) { // area average to about W wide
    var k = w / W; if (k <= 1) return { a: a, w: w, h: h, k: 1 }; var H = Math.max(1, Math.floor(h / k)), o = F(W * H);
    for (var y = 0; y < H; y++) { var y0 = Math.floor(y * k), y1 = Math.max(y0 + 1, Math.min(h, Math.floor((y + 1) * k))); for (var x = 0; x < W; x++) { var x0 = Math.floor(x * k), x1 = Math.max(x0 + 1, Math.min(w, Math.floor((x + 1) * k))), s = 0; for (var j = y0; j < y1; j++) for (var i = x0; i < x1; i++) s += a[j * w + i]; o[y * W + x] = s / ((y1 - y0) * (x1 - x0)); } }
    return { a: o, w: W, h: H, k: k };
  }
  function pct(a, p) { var H = new Uint32Array(256), i, c = 0; for (i = 0; i < a.length; i++) H[clamp(a[i] | 0, 0, 255)]++; for (i = 0; i < 256; i++) { c += H[i]; if (c >= p * a.length) return i; } return 255; }

  /* ---------- sharp or not ---------- */
  function fft(re, im, n, inv) {
    for (var i = 1, j = 0; i < n; i++) { var b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { var t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (var L = 2; L <= n; L <<= 1) { var a = (inv ? 2 : -2) * Math.PI / L, H = L >> 1; for (var k = 0; k < H; k++) { var c = Math.cos(a * k), s = Math.sin(a * k); for (var q = k; q < n; q += L) { var m = q + H, x = re[m] * c - im[m] * s, y = re[m] * s + im[m] * c; re[m] = re[q] - x; im[m] = im[q] - y; re[q] += x; im[q] += y; } } }
  }
  function fft2(re, im, n, inv) {
    var i, x, y, a = new Float64Array(n), b = new Float64Array(n);
    for (y = 0; y < n; y++) { i = y * n; for (x = 0; x < n; x++) { a[x] = re[i + x]; b[x] = im[i + x]; } fft(a, b, n, inv); for (x = 0; x < n; x++) { re[i + x] = a[x]; im[i + x] = b[x]; } }
    for (x = 0; x < n; x++) { for (y = 0; y < n; y++) { a[y] = re[y * n + x]; b[y] = im[y * n + x]; } fft(a, b, n, inv); for (y = 0; y < n; y++) { re[y * n + x] = a[y]; im[y * n + x] = b[y]; } }
  }
  // A hand that moves during the shot leaves every edge twice: an echo. The echo shows as one peak in the spectrum of the spectrum.
  function light3(a, w, h) { var o = a.slice(), t = a.slice(), i; for (i = 1; i < a.length - 1; i++) t[i] = a[i] * .66 + (a[i - 1] + a[i + 1]) * .17; for (i = w; i < a.length - w; i++) o[i] = t[i] * .66 + (t[i - w] + t[i + w]) * .17; return o; }
  function echo(G, w, h) {
    var n = 512; if (w < n || h < n) return 0; var T = [], x, y, i; G = light3(G, w, h);
    for (y = 0; y + n <= h; y += n >> 1) for (x = 0; x + n <= w; x += n >> 1) { var s = 0, c = 0; for (var b = 2; b < n - 2; b += 5) for (var a = 2; a < n - 2; a += 5) { i = (y + b) * w + x + a; var l = 4 * G[i] - G[i - 1] - G[i + 1] - G[i - w] - G[i + w]; s += l * l; c++; } T.push([s / c, x, y]); }
    T.sort(function (p, q) { return q[0] - p[0]; }); T = T.slice(0, 5); var S = new Float64Array(n * n), win = F(n); for (i = 0; i < n; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / n);
    T.forEach(function (t) { var re = new Float64Array(n * n), im = new Float64Array(n * n), m = 0; for (y = 0; y < n; y++) for (x = 0; x < n; x++) m += re[y * n + x] = G[(t[2] + y) * w + t[1] + x]; m /= n * n; for (y = 0; y < n; y++) for (x = 0; x < n; x++) re[y * n + x] = (re[y * n + x] - m) * win[x] * win[y]; fft2(re, im, n); for (i = 0; i < n * n; i++) S[i] += Math.log(re[i] * re[i] + im[i] * im[i] + 100) / T.length; });
    // flatten the broad shape of the spectrum, keep the ripples
    var C = F(n * n), Q = n >> 1; for (y = 0; y < n; y++) for (x = 0; x < n; x++) C[((y + Q) % n) * n + (x + Q) % n] = S[y * n + x]; var B = box(box(C, n, n, 17), n, n, 17), R = new Float64Array(n * n), I = new Float64Array(n * n);
    for (y = 0; y < n; y++) for (x = 0; x < n; x++) { var fy = (y - Q) / n, fx = (x - Q) / n; R[((y + Q) % n) * n + (x + Q) % n] = (C[y * n + x] - B[y * n + x]) * Math.exp(-(fx * fx + fy * fy) / (2 * .14 * .14)); }
    fft2(R, I, n, true); var best = 0; for (y = 3; y < 17; y++) for (x = -16; x < 17; x++) if (Math.abs(x) > 1 && x * x + y * y < 289) best = Math.max(best, R[y * n + (x + n) % n] / (n * n)); return best * 1000;
  }
  // how much a second blur changes the picture: a sharp one changes a lot, a blurry one hardly (0 = sharp, 1 = blurry)
  function haze(G, w, h) {
    function one(st, len, lim) { var d = 0, v = 0; for (var i = 5 * st; i < lim - 5 * st; i++) { var p = len === w ? i % w : 5; if (p < 5 || p >= w - 5) continue; var a = Math.abs(G[i] - G[i - st]), b = Math.abs(G[i + 4 * st] - G[i - 5 * st]) / 9; d += a; if (a > b) v += a - b; } return d ? 1 - v / d : 1; }
    return [one(1, w, w * h), one(w, h, w * h)];
  }
  function check(img) { // {data,width,height}
    var w = img.width, h = img.height, G = gray(img.data, w * h), s = shrink(G, w, h, Math.round(w * .6)), b = haze(s.a, s.w, s.h), e = echo(G, w, h), blur = Math.max(b[0], b[1]);
    return { blur: +blur.toFixed(3), echo: +e.toFixed(1), doubled: e > 14.5, blurry: blur > .53 || b[0] + b[1] > .97, ok: !(e > 14.5 || blur > .53 || b[0] + b[1] > .97) };
  }
  // same scene, several frames: the higher, the sharper
  function crisp(img) { var w = img.width, h = img.height, G = gray(img.data, w * h), s = 0; for (var y = 2; y < h - 2; y++) for (var x = 2; x < w - 2; x++) { var i = y * w + x, a = G[i + 1] - G[i - 1], b = G[i + w] - G[i - w]; s += a * a + b * b; } return s / (w * h); }

  /* ---------- the press screen ---------- */
  function amber(d, n) { var o = F(n); for (var i = 0, j = 0; i < n; i++, j += 4) o[i] = Math.max(0, (d[j] + d[j + 1]) / 2 - d[j + 2]); return o; }
  // works on a small picture (about 160 wide). Returns edges as fractions, or null when there is no amber screen.
  function screen(img) {
    var w = img.width, h = img.height, n = w * h, a = box(amber(img.data, n), w, h, 1), t = Math.max(14, pct(a, .99) * .3), m = new Uint8Array(n), i, x, y, big = null;
    for (i = 0; i < n; i++) m[i] = a[i] > t ? 1 : 0;
    var f = F(n); for (i = 0; i < n; i++) f[i] = m[i]; f = box(f, w, h, 3); for (i = 0; i < n; i++) m[i] = f[i] > .12 ? 1 : 0;
    var st = []; for (i = 0; i < n; i++) if (m[i]) { var b = { n: 0, x0: w, y0: h, x1: 0, y1: 0 }; m[i] = 0; st.push(i); while (st.length) { var p = st.pop(); x = p % w; y = (p - x) / w; b.n++; b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y); if (x && m[p - 1]) { m[p - 1] = 0; st.push(p - 1); } if (x < w - 1 && m[p + 1]) { m[p + 1] = 0; st.push(p + 1); } if (y && m[p - w]) { m[p - w] = 0; st.push(p - w); } if (y < h - 1 && m[p + w]) { m[p + w] = 0; st.push(p + w); } } if (!big || b.n > big.n) big = b; }
    if (!big) return null;
    function col(x) { var c = 0; for (var y = big.y0; y <= big.y1; y++) if (a[y * w + x] > t * 1.3) c++; return c; } function line(y) { var c = 0; for (var x = big.x0; x <= big.x1; x++) if (a[y * w + x] > t * 1.3) c++; return c; }   // the real edges, without the margin the search added
    while (big.x0 < big.x1 && col(big.x0) < 3) big.x0++; while (big.x1 > big.x0 && col(big.x1) < 3) big.x1--; while (big.y0 < big.y1 && line(big.y0) < 3) big.y0++; while (big.y1 > big.y0 && line(big.y1) < 3) big.y1--;
    var W = big.x1 - big.x0 + 1, H = big.y1 - big.y0 + 1; if (W < w * .3 || big.n < W * H * .45 || W < H * .9) return null;
    // lettering, not a plain orange thing: a screen is mostly dark with many small bright marks
    var lit = 0, edge = 0, c = 0, pure = 0, D = img.data; for (y = big.y0 + 2; y < big.y1 - 1; y++) for (x = big.x0 + 2; x < big.x1 - 1; x++) { i = y * w + x; c++; var j = i * 4, mx = Math.max(D[j], D[j + 1]); if (a[i] > t) { lit++; if (D[j + 2] < mx * .45) pure++; } if (Math.abs(a[i + 1] - a[i - 1]) + Math.abs(a[i + w] - a[i - w]) > t * .5) edge++; } if (!c || edge / c < .43 || pure < lit * .35) return null;
    return { x0: big.x0 / w, y0: big.y0 / h, x1: (big.x1 + 1) / w, y1: (big.y1 + 1) / h, cut: [big.x0 <= 1 && 'left', big.x1 >= w - 2 && 'right', big.y0 <= 1 && 'top', big.y1 >= h - 2 && 'bottom'].filter(Boolean), fill: Math.max(W / w, H / h) };
  }

  /* ---------- color and light ---------- */
  var ZERO = { light: 0, contrast: 0, shadows: 0, highlights: 0, warmth: 0, tint: 0, color: 0, sharp: 0, noise: 0, glare: 0, clear: 0, match: null };
  function toLab(r, g, b) { var l = Math.log10(Math.max(1, .3811 * r + .5783 * g + .0402 * b)), m = Math.log10(Math.max(1, .1967 * r + .7244 * g + .0782 * b)), s = Math.log10(Math.max(1, .0241 * r + .1288 * g + .8444 * b)); return [(l + m + s) / 1.7320508, (l + m - 2 * s) / 2.4494897, (l - m) / 1.4142136]; }
  function toRgb(L, a, b) { var x = L / 1.7320508, y = a / 2.4494897, z = b / 1.4142136, l = Math.pow(10, x + y + z), m = Math.pow(10, x + y - z), s = Math.pow(10, x - 2 * y); return [4.4679 * l - 3.5873 * m + .1193 * s, -1.2186 * l + 2.3809 * m - .1624 * s, .0497 * l - .2439 * m + 1.2045 * s]; }
  function stats(img) { var d = img.data, n = d.length / 4, st = Math.max(1, Math.floor(n / 20000)), m = [0, 0, 0], v = [0, 0, 0], c = 0; for (var i = 0; i < n; i += st) { var p = toLab(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]); c++; for (var k = 0; k < 3; k++) { m[k] += p[k]; v[k] += p[k] * p[k]; } } return { m: m.map(function (q) { return q / c; }), s: v.map(function (q, k) { return Math.sqrt(Math.max(1e-6, q / c - m[k] / c * m[k] / c)); }) }; }
  // Looks at the picture and picks the sliders. Small steps on purpose: a mold has to stay the color it is.
  function auto(img) {
    var d = img.data, n = img.width * img.height, Y = gray(d, n), o = Object.assign({}, ZERO), p1 = pct(Y, .01), p50 = pct(Y, .5), p99 = pct(Y, .99), p10 = pct(Y, .1), i, j, r = 0, g = 0, b = 0, c = 0;
    if (screen(small(img, 160))) return o;   // a press screen stays as shot: Tooling Job Log reads the untouched photo best (tested)
    for (i = 0, j = 0; i < n; i++, j += 4) { var mx = Math.max(d[j], d[j + 1], d[j + 2]), mn = Math.min(d[j], d[j + 1], d[j + 2]); if (mx > 60 && mx < 245 && (mx - mn) / mx < .13) { r += d[j]; g += d[j + 1]; b += d[j + 2]; c++; } }
    if (c > n * .2) { o.warmth = Math.round(clamp(Math.log(b / r) / Math.log(2) * 100 * .8, -14, 20)); o.tint = Math.round(clamp(Math.log(g / Math.sqrt(r * b)) / Math.log(2) * 100 * .8, -15, 15)); }   // things that should be gray
    o.light = Math.round(clamp((Math.log(118 / Math.max(20, p50)) / Math.log(2)) * 42, -25, 45)); if (o.light < 0 && p50 < 165) o.light = 0; if (p50 < 60 && p10 < 32 && p99 < 235) o.light = Math.min(o.light, 30); if (p99 > 250 && o.light > 0) o.light = Math.round(o.light * .6);   // a dark studio backdrop stays dark
    o.contrast = Math.round(clamp((215 - (p99 - p1)) * .35, 8, 35)); o.shadows = Math.round(clamp((46 - p10) * 1.1, 0, 38)); o.highlights = Math.round(clamp((p99 - 232) * 1.6, 0, 35)); o.color = 8; o.sharp = 30; o.noise = Math.round(clamp((grain(img, Y) - 2.2) * 12, 0, 40)); return o;
  }
  function grain(img, Y) { var w = img.width, h = img.height, v = []; for (var y = 1; y < h - 1; y += 2) for (var x = 1; x < w - 1; x += 2) { var i = y * w + x; v.push(Math.abs(Y[i - w - 1] - 2 * Y[i - w] + Y[i - w + 1] - 2 * Y[i - 1] + 4 * Y[i] - 2 * Y[i + 1] + Y[i + w - 1] - 2 * Y[i + w] + Y[i + w + 1]) / 6); } v.sort(function (a, b) { return a - b; }); return v.length ? v[v.length >> 1] / .6745 : 0; }
  // edge-keeping smoother (guided filter) – noise goes, edges stay
  function guided(a, w, h, r, e) { var m = box(a, w, h, r), q = F(a.length), i; for (i = 0; i < a.length; i++) q[i] = a[i] * a[i]; q = box(q, w, h, r); var A = F(a.length), B = F(a.length); for (i = 0; i < a.length; i++) { var v = Math.max(0, q[i] - m[i] * m[i]); A[i] = v / (v + e); B[i] = m[i] * (1 - A[i]); } A = box(A, w, h, r); B = box(B, w, h, r); for (i = 0; i < a.length; i++) A[i] = A[i] * a[i] + B[i]; return A; }
  // changes img.data in place. full = width of the full size picture (so a small preview looks like the saved one)
  function render(img, o, full) {
    o = Object.assign({}, ZERO, o); var d = img.data, w = img.width, h = img.height, n = w * h, k = w / (full || w), i, j, Y, u = Math.max(w, h) / 2400;
    if (o.glare > 0) { // reflections and glow lie like a veil over the picture: take away what even the darkest spot nearby has
      var s = shrink(minRgb(d, n), w, h, Math.min(w, 240)), v = soft(darkest(s.a, s.w, s.h, Math.max(2, Math.round(s.w / 60))), s.w, s.h, s.w / 50), q = o.glare / 100 * .9; for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) { var t = bil(v, s.w, s.h, x / s.k, y / s.k) * q; t = Math.min(t, 190); i = (y * w + x) * 4; var f = 255 / (255 - t * .55); d[i] = (d[i] - t) * f; d[i + 1] = (d[i + 1] - t) * f; d[i + 2] = (d[i + 2] - t) * f; } }
    var sb = o.clear > 0 ? screen(small(img, 160)) : null;
    if (sb) { // press screen: amber light stays, white light (reflections, the cover) goes
      var A = soft(amber(d, n), w, h, 1.2 * u), M = minRG(d, n), top = Math.max(40, pct(A, .97)), z = o.clear / 100; var lo = shrink(M, w, h, Math.min(w, 300)), L = soft(darkest(lo.a, lo.w, lo.h, 2), lo.w, lo.h, 3), hi = F(n); for (i = 0; i < n; i++) hi[i] = Math.max(0, M[i] - bil(L, lo.w, lo.h, (i % w) / lo.k, ((i / w) | 0) / lo.k)); var tp = Math.max(30, pct(hi, .97)), la = peak(A, w, h), lh = peak(hi, w, h);   // measured area by area: in a bright reflection the letters are fainter
      for (i = 0, j = 0; i < n; i++, j += 4) { var px = (i % w) / w, py = ((i / w) | 0) / h; if (px < sb.x0 - .012 || px > sb.x1 + .012 || py < sb.y0 - .012 || py > sb.y1 + .012) continue; var gx = (i % w) / la.k, gy = ((i / w) | 0) / la.k, on = clamp((A[i] / Math.max(top * .45, Math.min(top, bil(la.a, la.w, la.h, gx, gy))) - .2) / .35, 0, 1), V = Math.min(1, hi[i] / Math.max(tp * .45, Math.min(tp, bil(lh.a, lh.w, lh.h, gx, gy) * .9))) * on; d[j] += (18 + 237 * V - d[j]) * z; d[j + 1] += (14 + 180 * V - d[j + 1]) * z; d[j + 2] += (8 + 22 * V - d[j + 2]) * z; } }
    if (o.noise > 0) { Y = gray(d, n); var G = guided(Y, w, h, Math.max(1, Math.round(2.5 * u)), Math.pow(o.noise * .22, 2) + 1), cr = F(n), cb = F(n); for (i = 0, j = 0; i < n; i++, j += 4) { cr[i] = d[j] - Y[i]; cb[i] = d[j + 2] - Y[i]; } var R = Math.max(1, Math.round(4 * u * o.noise / 50)); cr = box(cr, w, h, R); cb = box(cb, w, h, R); var mix = Math.min(1, o.noise / 40); for (i = 0, j = 0; i < n; i++, j += 4) { var c1 = d[j] - Y[i], c3 = d[j + 2] - Y[i], a1 = c1 + (cr[i] - c1) * mix, a3 = c3 + (cb[i] - c3) * mix; d[j] = G[i] + a1; d[j + 2] = G[i] + a3; d[j + 1] = G[i] - (.299 * a1 + .114 * a3) / .587; } }
    if (o.match) { var me = stats(img), to = o.match, a = .85, rt = [0, 1, 2].map(function (c) { return 1 + (clamp(to.s[c] / me.s[c], .6, 1.7) - 1) * a; }); for (j = 0; j < n * 4; j += 4) { var p = toLab(d[j], d[j + 1], d[j + 2]); for (var c = 0; c < 3; c++) p[c] = (p[c] - me.m[c]) * rt[c] + me.m[c] + (to.m[c] - me.m[c]) * a; p = toRgb(p[0], p[1], p[2]); d[j] = p[0]; d[j + 1] = p[1]; d[j + 2] = p[2]; } }
    if (o.light || o.contrast || o.warmth || o.tint) { var ga = [Math.pow(2, o.warmth / 100), Math.pow(2, -o.tint / 100), Math.pow(2, -o.warmth / 100)], ev = Math.pow(2, o.light / 42), ct = 1 + o.contrast / 100 * .9; var T = [0, 1, 2].map(function (c) { var L = new Uint8ClampedArray(256); for (var i = 0; i < 256; i++) { var x = i / 255 * Math.sqrt(ga[c]); x = 1 - Math.pow(1 - Math.min(1, x), ev > 1 ? ev : 1); if (ev < 1) x *= .25 + .75 * ev; x = ct > 1 ? x + (ct - 1) * (x - .5) * 4 * x * (1 - x) * 1.2 : .5 + (x - .5) * ct; L[i] = x * 255; } return L; }); for (j = 0; j < n * 4; j += 4) { d[j] = T[0][d[j]]; d[j + 1] = T[1][d[j + 1]]; d[j + 2] = T[2][d[j + 2]]; } }
    if (o.shadows || o.highlights) { Y = gray(d, n); var sm = shrink(Y, w, h, Math.min(w, 400)), B = guided(sm.a, sm.w, sm.h, Math.max(3, Math.round(sm.w / 28)), 500); for (i = 0, j = 0; i < n; i++, j += 4) { var e = bil(B, sm.w, sm.h, (i % w) / sm.k, ((i / w) | 0) / sm.k) / 255, up = 1 + o.shadows / 100 * 1.5 * Math.pow(1 - clamp(e, 0, 1), 3), dn = o.highlights / 100 * .55 * Math.pow(clamp((e - .45) / .55, 0, 1), 1.5), m2 = up * (1 - dn); d[j] = d[j] * m2; d[j + 1] = d[j + 1] * m2; d[j + 2] = d[j + 2] * m2; } }
    if (o.color) { var sc = o.color / 100; for (j = 0; j < n * 4; j += 4) { var l = .299 * d[j] + .587 * d[j + 1] + .114 * d[j + 2], hi2 = Math.max(d[j], d[j + 1], d[j + 2]), st = hi2 ? (hi2 - Math.min(d[j], d[j + 1], d[j + 2])) / hi2 : 0, q2 = 1 + sc * (sc > 0 ? 1.2 * (1 - st * .7) : 1); d[j] = l + (d[j] - l) * q2; d[j + 1] = l + (d[j + 1] - l) * q2; d[j + 2] = l + (d[j + 2] - l) * q2; } }
    if (o.sharp > 0) { Y = gray(d, n); var b1 = soft(Y, w, h, Math.max(.5, 1.3 * u)), b2 = soft(Y, w, h, 5 * u), am = o.sharp / 100; for (i = 0, j = 0; i < n; i++, j += 4) { var f1 = Y[i] - b1[i], f2 = b1[i] - b2[i], ad = Math.abs(f1); f1 = ad < 1.5 ? f1 * .3 : f1; var add = clamp(f1 * 1.7 * am + f2 * .45 * am, -42, 42); d[j] += add; d[j + 1] += add; d[j + 2] += add; } }
    return img;
  }
  function minRgb(d, n) { var o = F(n); for (var i = 0, j = 0; i < n; i++, j += 4) o[i] = Math.min(d[j], d[j + 1], d[j + 2]); return o; }
  function minRG(d, n) { var o = F(n); for (var i = 0, j = 0; i < n; i++, j += 4) o[i] = Math.min(d[j], d[j + 1]); return o; }
  function darkest(a, w, h, r) { var t = F(a.length), o = F(a.length), x, y, i, m; for (y = 0; y < h; y++) for (x = 0; x < w; x++) { m = 1e9; for (i = Math.max(0, x - r); i <= Math.min(w - 1, x + r); i++) m = Math.min(m, a[y * w + i]); t[y * w + x] = m; } for (y = 0; y < h; y++) for (x = 0; x < w; x++) { m = 1e9; for (i = Math.max(0, y - r); i <= Math.min(h - 1, y + r); i++) m = Math.min(m, t[i * w + x]); o[y * w + x] = m; } return o; }
  function small(img, W) { var w = img.width, h = img.height, H = Math.max(1, Math.round(h * W / w)), k = w / W, o = new Uint8ClampedArray(W * H * 4); if (k <= 1) return img; for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) { var r = [0, 0, 0], c = 0, st = Math.max(1, k / 4); for (var b = 0; b < k; b += st) for (var a = 0; a < k; a += st) { var i = (Math.min(h - 1, (y * k + b) | 0) * w + Math.min(w - 1, (x * k + a) | 0)) * 4; r[0] += img.data[i]; r[1] += img.data[i + 1]; r[2] += img.data[i + 2]; c++; } var j = (y * W + x) * 4; o[j] = r[0] / c; o[j + 1] = r[1] / c; o[j + 2] = r[2] / c; o[j + 3] = 255; } return { data: o, width: W, height: H }; }
  function peak(a, w, h) { var s = shrink(a, w, h, Math.min(w, 300)), q = s.a.map(function (v) { return -v; }); q = darkest(q, s.w, s.h, 5).map(function (v) { return -v; }); s.a = soft(q, s.w, s.h, 4); return s; }
  function bil(a, w, h, x, y) { x = clamp(x - .5, 0, w - 1.001); y = clamp(y - .5, 0, h - 1.001); if (w < 2 || h < 2) return a[0]; var i = x | 0, j = y | 0, u = x - i, v = y - j, p = j * w + i; return (a[p] * (1 - u) + a[p + 1] * u) * (1 - v) + (a[p + w] * (1 - u) + a[p + w + 1] * u) * v; }

  // degrees to turn so the long edges stand level; 0 when nothing in the picture says so clearly
  function tilt(img) {
    var w = img.width, h = img.height, Y = soft(gray(img.data, w * h), w, h, 1.2), H = F(241), all = 0, x, y;
    for (y = 2; y < h - 2; y++) for (x = 2; x < w - 2; x++) { var i = y * w + x, a = (Y[i + 1] - Y[i - 1]) * 2 + Y[i - w + 1] - Y[i - w - 1] + Y[i + w + 1] - Y[i + w - 1], b = (Y[i + w] - Y[i - w]) * 2 + Y[i + w - 1] - Y[i - w - 1] + Y[i + w + 1] - Y[i - w + 1], m = Math.hypot(a, b); if (m < 60) continue; var t = Math.atan2(b, a) * 180 / Math.PI; t = ((t + 45) % 90 + 90) % 90 - 45; all += m; if (Math.abs(t) < 12) H[Math.round((t + 12) * 10)] += m; }
    if (!all) return 0; var S = F(241), best = 0, at = 0, sum = 0; for (i = 0; i < 241; i++) { for (var k = -4; k <= 4; k++) S[i] += (H[clamp(i + k, 0, 240)]) * (5 - Math.abs(k)); sum += S[i]; if (S[i] > best) { best = S[i]; at = i; } }
    var deg = at / 10 - 12; return best > 3 * sum / 241 && Math.abs(deg) >= .3 && Math.abs(deg) <= 6.5 ? +(-deg).toFixed(1) : 0;
  }
  g.PhotoTools = { check: check, crisp: crisp, screen: screen, auto: auto, render: render, stats: stats, tilt: tilt, ZERO: ZERO };
})(typeof self !== 'undefined' ? self : globalThis);
