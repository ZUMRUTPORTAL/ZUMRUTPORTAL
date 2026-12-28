/* Üç özel zor durum: çift görüntü (film yansıması, titreme), çok eğik çekim, buruşuk poşet. barkod-derin.js ve barkod-sablon.js'ten sonra yüklenir. */

/* ÇİFT GÖRÜNTÜ: barkod, d kadar kaymış soluk bir kopyasıyla üst üste düşmüştür. Kayma ve soluklık denenerek kopya çıkarılır, kalan çizgiler ölçülür. */
function yankiSil(n, d, a, r, on, nsr, cikti) {   // tayf() ile alınan şeritten; d: kayma (örnek), a: kopyanın payı, r: bulanıklık yarıçapı, on: önce uygulanan yumuşatma
  const o = suzgecTayf(r), y = on ? suzgecTayf(on) : null;
  for (let i = 0; i < FN; i++) {
    const w = 2 * Math.PI * (i < FN / 2 ? i : i - FN) / FN * d, hr = ((1 - a) + a * Math.cos(w)) * o[i], hi = -a * Math.sin(w) * o[i], e = (hr * hr + hi * hi + nsr) / (y ? y[i] : 1);
    cR[i] = (sR[i] * hr + sI[i] * hi) / e; cI[i] = -((sI[i] * hr - sR[i] * hi) / e);
  }
  fft(cR, cI); for (let i = 0; i < n; i++) cikti[i] = cR[i] / FN;
}
const odaklar = new Map();
function suzgecTayf(r) {
  const ad = r.toFixed(1); let f = odaklar.get(ad); if (f) return f;
  const re = new Float64Array(FN), im = new Float64Array(FN), R = Math.ceil(r) + 1; let t = 0;
  for (let i = -R; i <= R; i++) { let v = 0; for (let a = -0.375; a < 0.5; a += 0.25) { const x = (i + a) / r; v += Math.sqrt(Math.max(0, 1 - x * x)); } re[(i + FN) % FN] = v; t += v; }
  for (let i = 0; i < FN; i++) re[i] /= t;
  fft(re, im); f = Float32Array.from(re); if (odaklar.size > 60) odaklar.clear(); odaklar.set(ad, f); return f;
}
const ON = 0.35, R0 = 0.45;   // çizgi kalınlığı cinsinden: önce ON kadar yumuşatılır (çok net görüntüde ters süzgeç dalgalanmasın), sonra R0 bulanıklık geri alınır
function yankiEan(g, W, H, b0) {
  const b = { ...b0 }, st = satirlar(g, W, H, b, { serit: 7, yari: 8 }), t1 = new Float32Array(FN), c = new Uint8Array(FN), en = [];
  const coz = (s, d, a, r) => { const br = s.m / s.adim; yankiSil(s.n, d * br, a, r * br, ON * br, 0.006, t1); dengele(t1, s.n, Math.round(16 * br), c, 0); return satirCoz(c, 0, s.n); };
  // Kayma önce ortadaki üç şeritte aranır
  const orta = st.slice(0, 3), top = new Map();
  for (const s of orta) { tayf(s.prof, s.n); for (let d = 0.75; d <= 4.7; d += 0.13) for (const y of [1, -1]) for (const a of [0.3, 0.38, 0.45]) { const x = coz(s, d * y, a, R0), ad = (d * y).toFixed(2) + "/" + a; top.set(ad, (top.get(ad) || 0) + Math.min(x ? x.t : 60, 60)); } }
  const sec = [...top].sort((x, y) => x[1] - y[1]).slice(0, 4).map(([k]) => k.split("/").map(Number)), out = [];
  for (const [d0, a0] of sec) {
    const l = st.map(s => {
      tayf(s.prof, s.n); let iyi = null, id = d0, ia = a0; const bak = (d, a, r) => { const x = coz(s, d, a, r); if (x && (!iyi || x.t < iyi.t)) { iyi = x; id = d; ia = a; } };
      for (const e of [0, -0.1, 0.1]) bak(d0 + e, a0, R0);
      const d1 = id; for (const e of [-0.05, 0.05]) bak(d1 + e, ia, R0);
      const d2 = id, a2 = ia; for (const e of [-0.06, 0.06]) bak(d2, a2 + e, R0);
      const a3 = ia; for (const r of [R0 - 0.14, R0 + 0.18]) bak(id, a3, r);
      return { e: iyi, v: s.v, s };
    });
    const r = seritTopla(l, b, W, H, { d: d0, a: a0 }); if (r) out.push(r);
  }
  return out.sort((p, q) => (q.guven - 0.3 * q.ort) * Math.sqrt(q.serit) - (p.guven - 0.3 * p.ort) * Math.sqrt(p.serit))[0] || null;
}

/* ÇOK EĞİK ÇEKİM: çizgiler yelpaze gibi açılır ve barkod yana yatar. Çizgilerin yerel açısından barkodun ekseni bulunur, düz bir görüntüye açılır.
   Belirgin eğrilik yoksa null döner. Dönüş: { g, W, H, b, egri } */
function duzlestir(g, W, H, b) {
  const { uye, aci, uy, guc, cw, ch } = b.hucre, icinde = new Uint8Array(cw * ch), l = uye.slice(), yig = uye.slice(), esik = uye.map(q => guc[q]).sort((x, y) => x - y)[uye.length >> 1] * 0.1;
  const fark = (p, q) => { let d = p - q; while (d > Math.PI / 2) d -= Math.PI; while (d < -Math.PI / 2) d += Math.PI; return d; };
  for (const q of uye) icinde[q] = 1;
  while (yig.length) {   // bölge, açısı yavaş yavaş dönen komşulara doğru büyür
    const q = yig.pop(), i = q % cw, j = (q - i) / cw;
    for (const [x, y] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
      if (x < 0 || y < 0 || x >= cw || y >= ch) continue; const k = y * cw + x;
      if (!icinde[k] && uy[k] > 0.5 && guc[k] > esik && Math.abs(fark(aci[k], aci[q])) < 0.16 && Math.abs(fark(aci[k], b.aci)) < 0.7) { icinde[k] = 1; yig.push(k); l.push(k); }
    }
  }
  const P = l.map(q => ({ x: ((q % cw) + 0.5) * 16 + 2, y: (Math.floor(q / cw) + 0.5) * 16 + 2, t: fark(aci[q], b.aci), w: uy[q] }));
  let cx = 0, cy = 0, tw = 0; for (const p of P) { cx += p.x * p.w; cy += p.y * p.w; tw += p.w; } cx /= tw; cy /= tw;
  let fi = b.aci, t0 = 0, t1 = 0, sL, sR, h0 = 0, h1 = 0;
  const uydur = (X, Y, Q) => { let a = 0, x = 0, y = 0, xx = 0, xy = 0; for (let i = 0; i < X.length; i++) { a += Q[i]; x += Q[i] * X[i]; y += Q[i] * Y[i]; xx += Q[i] * X[i] * X[i]; xy += Q[i] * X[i] * Y[i]; } const d = a * xx - x * x; if (d < 1e-6) return [y / (a || 1), 0]; const e = (a * xy - x * y) / d; return [(y - e * x) / a, e]; };
  let Q = P.map(p => p.w);
  for (let tur = 0; tur < 5; tur++) {
    const ex = Math.cos(fi), ey = Math.sin(fi);
    for (const p of P) {   // çizgisi boyunca eksene inilen yer s, eksenden uzaklık d
      p.s = (p.x - cx) * ex + (p.y - cy) * ey;
      for (let k = 0; k < 3; k++) { const a = b.aci + t0 + t1 * p.s, dx = -Math.sin(a), dy = Math.cos(a), n = dx * -ey + dy * ex; p.d = ((p.x - cx) * -ey + (p.y - cy) * ex) / n; p.s = (p.x - cx) * ex + (p.y - cy) * ey - p.d * (dx * ex + dy * ey); }
    }
    for (let k = 0; k < 3; k++) { [t0, t1] = uydur(P.map(p => p.s), P.map(p => p.t), Q); Q = P.map(p => p.w / (1 + ((p.t - t0 - t1 * p.s) / 0.06) ** 2)); }
    const G = P.filter((p, i) => Q[i] > 0.2 * p.w), S = G.map(p => p.s).sort((x, y) => x - y); if (G.length < 8) return null;
    sL = S[S.length * 0.01 | 0]; sR = S[Math.min(S.length - 1, S.length * 0.99 | 0)]; const N = Math.max(3, Math.min(12, Math.round((sR - sL) / 40))), X = [], C = [], Y = [], A = [];
    for (let i = 0; i < N; i++) { const D = G.filter(p => p.s >= sL + (sR - sL) * i / N && p.s < sL + (sR - sL) * (i + 1) / N + 1e-6).map(p => p.d).sort((x, y) => x - y); if (D.length < 2) continue; const lo = D[D.length * 0.04 | 0], hi = D[D.length * 0.96 | 0]; X.push(sL + (sR - sL) * (i + 0.5) / N); C.push((lo + hi) / 2); Y.push((hi - lo) / 2 + 8); A.push(D.length); }
    if (X.length < 2) return null;
    const [c0, c1] = uydur(X, C, A); [h0, h1] = uydur(X, Y, A);
    const nk = s => { const a = b.aci + t0 + t1 * s, c = c0 + c1 * s; return [cx + s * ex - c * Math.sin(a), cy + s * ey + c * Math.cos(a)]; }, [x0, y0] = nk(sL), [x1, y1] = nk(sR);
    cx = (x0 + x1) / 2; cy = (y0 + y1) / 2; fi = Math.atan2(y1 - y0, x1 - x0); if (tur === 4) { const L = Math.hypot(x1 - x0, y1 - y0); sL = -L / 2; sR = L / 2; }
  }
  const L = sR - sL + 16, yelpaze = Math.abs(t1) * L, yatik = Math.abs(fark(fi, b.aci + t0)), egri = Math.max(yelpaze, yatik); if (L < 100) return null;
  const olc = L < 420 ? 2 : 1, pay = 0.24 * L, w = Math.round((L + 2 * pay) * olc), hy = Math.max(8, h0), h = Math.max(24, Math.min(260, Math.round(2 * hy * olc))), g2 = new Uint8Array(w * h), ex = Math.cos(fi), ey = Math.sin(fi);
  for (let i = 0; i < w; i++) {
    const s = i / olc - pay - L / 2, sk = Math.max(-L / 2, Math.min(L / 2, s)), a = b.aci + t0 + t1 * sk, yh = Math.max(0.35 * hy, h0 + h1 * sk) * 0.94, dx = -Math.sin(a), dy = Math.cos(a);
    for (let j = 0; j < h; j++) {
      const v = (2 * (j + 0.5) / h - 1) * yh; let x = cx + s * ex + v * dx, y = cy + s * ey + v * dy; x = x < 0 ? 0 : x > W - 2 ? W - 2 : x; y = y < 0 ? 0 : y > H - 2 ? H - 2 : y;
      const p = x | 0, q = y | 0, fx = x - p, fy = y - q, k = q * W + p; g2[j * w + i] = (g[k] * (1 - fx) + g[k + 1] * fx) * (1 - fy) + (g[k + W] * (1 - fx) + g[k + W + 1] * fx) * fy;
    }
  }
  // Nişanın (kare ortası) düz görüntüdeki satırı
  let ns = (W / 2 - cx) * ex + (H / 2 - cy) * ey, nd = 0;
  for (let k = 0; k < 4; k++) { const a = b.aci + t0 + t1 * Math.max(-L / 2, Math.min(L / 2, ns)), dx = -Math.sin(a), dy = Math.cos(a); nd = ((W / 2 - cx) * -ey + (H / 2 - cy) * ex) / (dx * -ey + dy * ex); ns = (W / 2 - cx) * ex + (H / 2 - cy) * ey - nd * (dx * ex + dy * ey); }
  const nisan = (nd / (Math.max(0.35 * hy, h0 + h1 * Math.max(-L / 2, Math.min(L / 2, ns))) * 0.94) + 1) / 2 * h;
  return { g: g2, W: w, H: h, egri, yelpaze, yatik, b: { nisan, aci: 0, u0: pay * olc, u1: (pay + L) * olc, v0: 1, v1: h - 1, n: l.length, puan: b.puan } };
}
/* Şeritlerin puanlarını toplar (çelişen şeritler: seritSec). Nişana yakın şeritler okunamayıp yalnız bir yandakiler okunuyorsa okunan komşu barkod olabilir, bırakılır. l: [{ e: satirCoz sonucu, v, s: şerit }] */
function sikCizgili(s) { const c = new Uint8Array(s.n); dengele(s.prof, s.n, Math.round(16 * s.m / s.adim), c, 0); return kenarlar(c, 0, s.n, 34).length >= 24; }
function seritTopla(l, b, W, H, ek) {
  const nisan = b.nisan === undefined ? H / 2 * Math.cos(b.aci) - W / 2 * Math.sin(b.aci) : b.nisan, yuk = b.v1 - b.v0;
  let sr = l.filter(q => q.e && q.e.t <= 26).map(({ e, v }) => ({ y: e.Y.hane + (e.ters ? "t" : "d"), T: e.T, v, uzak: Math.abs(v - nisan), kod: kodSec(e.T, e.Y.hane) }));
  sr = seritSec(sr); if (!sr.length) return null;
  const enYakin = Math.max(0, b.v0 - nisan, nisan - b.v1), okunan = Math.min(...sr.map(q => Math.abs(q.v - nisan)));
  // Nişana daha yakın ama okunamayan şerit, sık çizgiliyse başka barkod olabilir; fiyat etiketi, yazı ya da yırtık değildir.
  const yanda = okunan >= enYakin + yuk * 0.25 && !(sr.some(q => q.v < nisan) && sr.some(q => q.v > nisan)) && l.some(q => Math.abs(q.v - nisan) < okunan && !(q.e && q.e.t <= 26) && sikCizgili(q.s));
  const T = {}, say = {}; for (const q of sr) { const t = T[q.y] = T[q.y] || new Float32Array(q.T.length); say[q.y] = (say[q.y] || 0) + 1; for (let i = 0; i < t.length; i++) t[i] += q.T[i]; }
  const y = Object.keys(say).sort((p, q) => say[q] - say[p])[0]; if (!y) return null;
  const Hn = parseInt(y, 10), r = kodSec(T[y], Hn), n = say[y]; [r.enaz, r.enc] = rakamPayi(r.kod, T[y], Hn).map(v => v / n);
  return { ...r, hane: Hn, serit: n, toplam: l.length, T: T[y], ort: r.t / n, guven: r.fark / n, yanda, ...ek };
}
/* Yeri bilinen barkodu şerit şerit çözer (barkod-derin.js'teki yöntem, bölge aramadan). */
const seritCizgi = (st, nsr) => st.map(s => ({ e: seritCoz(s, nsr), v: s.v, s }));
function seritEan(g, W, H, b0) { const b = { ...b0 }; return seritTopla(seritCizgi(satirlar(g, W, H, b, { serit: 9, yari: 8 }), 0.006), b, W, H); }

/* BURUŞUK POŞET: çizgiler nettir ama aralıkları dalgalanır. Her rakam tam 7 birimdir; rakam sınırlarından geçen yumuşak bir eğri, aradaki çizgilerin gerçek yerini verir. */
function dalgaDuzelt(w, Y) {
  const n = Y.cizgi, H = Y.hane, yarim = H / 2, X = new Float64Array(n + 1), kx = [], km = []; for (let i = 0; i < n; i++) X[i + 1] = X[i] + w[i];
  const ekle = (i, m) => { kx.push(X[i]); km.push(m); }; ekle(0, 0);
  for (let i = 0; i <= yarim; i++) ekle(3 + 4 * i, 3 + 7 * i); for (let i = 0; i <= yarim; i++) ekle(8 + 4 * yarim + 4 * i, 8 + 7 * yarim + 7 * i); ekle(n, Y.modul);
  const K = kx.length, M = X[n] / Y.modul, h = [], e = []; for (let i = 0; i + 1 < K; i++) { h.push(kx[i + 1] - kx[i]); e.push((km[i + 1] - km[i]) / h[i]); if (h[i] < 0.4 * M * (km[i + 1] - km[i]) || h[i] > 1.9 * M * (km[i + 1] - km[i])) return false; }
  // Doğal kübik eğri: ikinci türevler üçlü köşegen sistemden
  const c = new Float64Array(K), d = new Float64Array(K), z = new Float64Array(K);
  for (let i = 1; i < K - 1; i++) { const a = h[i - 1], b = 2 * (h[i - 1] + h[i]), y = 6 * (e[i] - e[i - 1]), p = b - a * c[i - 1]; c[i] = h[i] / p; d[i] = (y - a * d[i - 1]) / p; }
  for (let i = K - 2; i > 0; i--) z[i] = d[i] - c[i] * z[i + 1];
  let k = 0, once = 0;
  for (let i = 1; i <= n; i++) {
    while (k < K - 2 && X[i] > kx[k + 1] + 1e-6) k++;
    const a = kx[k + 1] - X[i], b = X[i] - kx[k], q = h[k], y = (z[k] * a * a * a + z[k + 1] * b * b * b) / (6 * q) + (km[k] / q - z[k] * q / 6) * a + (km[k + 1] / q - z[k + 1] * q / 6) * b;
    w[i - 1] = Math.max(0.05, y - once); once = y;
  }
  return true;
}
function dalgaEan(g, W, H, b) { cizgiDuzelt = dalgaDuzelt; try { return seritEan(g, W, H, b); } finally { cizgiDuzelt = null; } }

/* Bir karenin bütün denemeleri, hızlıdan ağıra. Dönüş: adaylar [{ yol, kod, guven, ... }]; biri açıkça okunduysa gerisine bakılmaz. */
const seritKesin = r => !r.yanda && r.ort <= UYUM && r.serit >= (r.hane === 8 ? 3 : 2) && r.fark >= (r.hane === 8 ? 20 : 14) && r.guven >= Math.max(4, 0.4 * r.ort) && r.enaz >= 1 && r.enc <= 4.2;
function zorCoz(g, W, H, b, ters, hepsi) {
  if (ters) { const t = new Uint8Array(g.length); for (let i = 0; i < g.length; i++) t[i] = 255 - g[i]; g = t; }
  const out = [], dene = (yol, f, ...a) => { const r = f(...a); if (r) out.push({ yol, ...r }); return !hepsi && r && yol !== "sablon" && seritKesin(r); };
  if (dene("net", netEan, g, W, H, b)) return out;
  const d = duzlestir(g, W, H, b);
  if (d && d.egri > 0.07) { if (dene("egik", seritEan, d.g, d.W, d.H, d.b) || dene("egikDalga", dalgaEan, d.g, d.W, d.H, d.b)) return out; }
  if (dene("dalga", dalgaEan, g, W, H, b)) return out;
  const [G, GW, GH, GB] = d && d.egri > 0.12 ? [d.g, d.W, d.H, d.b] : [g, W, H, b];
  if (dene("yanki", yankiEan, G, GW, GH, GB)) return out;
  dene("sablon", sablonEan, G, GW, GH, GB, 1);
  return out;
}

/* NETLENMEMİŞ GÖRÜNTÜ (çok yakın, çok uzak): bütün şeritler aynı kadar bulanıktır. Her şerit olabildiğince çok satırın ortalamasıdır, gürültü azalınca bulanıklık daha çok geri alınır.
   Bulanıklık ışıkta oluşur, kamera görüntüyü sonra gamma eğrisiyle kaydeder: geri almadan önce ışık düzeyine dönülür (us 2.2); 1: dönülmeden. */
const netUs = (p, us) => { if (us === 1) return p; const o = new Float32Array(p.length); for (let i = 0; i < o.length; i++) o[i] = 255 * Math.pow(Math.max(0, p[i]) / 255, us); return o; };
/* kirp() çok bulanık barkodun soluk çizgili ucunu yazı sanıp kesebilir: önce kesilmeden denenir. */
function netEan(g, W, H, b0) {
  let r = netCoz(g, W, H, { ...b0 }, 1); if (r && seritKesin(r)) return r;
  if (b0.genis) { const q = netCoz(g, W, H, { ...b0, ...b0.genis }, 1); if (q && seritKesin(q)) return q; if (!r || q && q.guven > r.guven) r = q; }
  const c = { ...b0 }; kirp(g, W, H, c); if (c.u1 - c.u0 > 0.96 * (b0.u1 - b0.u0)) return r;
  const q = netCoz(g, W, H, c, 1); return !r || q && q.guven > r.guven ? q : r;
}
function netCoz(g, W, H, b, kirpma) {
  const st = satirlar(g, W, H, b, { serit: 5, yari: 48, kirpma }), n = st[0].n, br = st[0].m / st[0].adim, pen = Math.round(16 * br), t1 = new Float32Array(n), t2 = new Float32Array(n), c = new Uint8Array(n), den = new Map(); let en = null;
  const P = {}, S = {};
  const hazir = (us, s) => { const k = us + "|" + s; if (S[k]) return S[k]; tayf(P[k] = netUs(st[s].prof, us), n); return S[k] = [Float64Array.from(sR), Float64Array.from(sI)]; };
  const bak = l => {   // l: iki süzgeç birden [[tur, r, nsr, us], ...]
    l = l.filter(a => !den.has(a.join()));
    for (let i = 0; i < l.length; i += 2) {
      const a = l[i], d = l[i + 1] && l[i + 1][3] === a[3] ? l[i + 1] : a, A = { v: a, e: [], t: 0 }, D = { v: d, e: [], t: 0 }; if (d === a && l[i + 1]) i--;
      const f1 = suzgec(a[0], a[1] * br, a[2]), f2 = d === a ? f1 : suzgec(d[0], d[1] * br, d[2]);
      for (let s = 0; s < st.length; s++) {
        const [x, y] = hazir(a[3], s); sR.set(x); sI.set(y); tersine(f1, f2, n, t1, t2);
        for (const [t, q] of d === a ? [[t1, A]] : [[t1, A], [t2, D]]) { dengele(t, n, pen, c, 0); const e = satirCoz(c, 0, n); q.e.push(e); q.t += e ? Math.min(30, e.t) : 30; }
      }
      for (const q of d === a ? [A] : [A, D]) { den.set(q.v.join(), q); if (!en || q.t < en.t) en = q; }
    }
  };
  for (const us of [1, 2.2]) for (const nsr of [1e-3, 1e-4]) { const l = []; for (let r = 0.4; r < 2.75; r += 0.16) l.push(["d", +r.toFixed(2), nsr, us]); for (let r = 0.8; r < 2.4; r += 0.22) l.push(["k", +r.toFixed(2), nsr, us]); bak(l); }
  for (const d of [0.08, 0.04]) { const [a, r, q, us] = en.v; bak([[a, +(r - d).toFixed(2), q, us], [a, +(r + d).toFixed(2), q, us], [a, r, q / 3, us], [a, r, q * 3, us]]); }
  return seritTopla(st.map((s, i) => ({ e: en.e[i], v: s.v, s })), b, W, H, { ayar: en.v });
}
