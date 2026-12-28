/* Derin çözüm: barkodun yerini ve açısını bulur, çizgiler boyunca ortalama alıp bulanıklığı geri alır. Sonucu ZBar okur. */
function fftHazirla(n) {
  const ters = new Uint32Array(n), c = new Float64Array(n / 2), s = new Float64Array(n / 2);
  for (let i = 1, b = Math.log2(n); i < n; i++) ters[i] = (ters[i >> 1] >> 1) | ((i & 1) << (b - 1));
  for (let i = 0; i < n / 2; i++) { c[i] = Math.cos(2 * Math.PI * i / n); s[i] = Math.sin(2 * Math.PI * i / n); }
  return (re, im) => {
    for (let i = 0; i < n; i++) { const j = ters[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (let L = 2; L <= n; L <<= 1) for (let i = 0, h = L >> 1, d = n / L; i < n; i += L) for (let k = 0; k < h; k++) {
      const a = i + k, b = a + h, wr = c[k * d], wi = -s[k * d], xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  };
}
const FN = 2048, fft = fftHazirla(FN);

/* Yarı boy gri görüntüde yönlü çizgi dokusu taşıyan bölgeler. */
function bolgeBul(g, W, H) {
  const w = W >> 1, h = H >> 1, y = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const k = 2 * j * W + 2 * i; y[j * w + i] = (g[k] + g[k + 1] + g[k + W] + g[k + W + 1]) / 4; }
  const B = 8, cw = Math.floor((w - 2) / B), ch = Math.floor((h - 2) / B), n = cw * ch;
  const xx = new Float32Array(n), yy = new Float32Array(n), xy = new Float32Array(n);
  for (let j = 1; j <= ch * B; j++) for (let i = 1; i <= cw * B; i++) {
    const k = j * w + i, a = y[k - w - 1], b = y[k - w + 1], c = y[k + w - 1], d = y[k + w + 1];
    const gx = b + d - a - c + y[k + 1] - y[k - 1], gy = c + d - a - b + y[k + w] - y[k - w], q = ((j - 1) >> 3) * cw + ((i - 1) >> 3);
    xx[q] += gx * gx; yy[q] += gy * gy; xy[q] += gx * gy;
  }
  const top = (v, i, j) => { let t = 0; for (let b = Math.max(0, j - 1); b <= Math.min(ch - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(cw - 1, i + 1); a++) t += v[b * cw + a]; return t; };
  const guc = new Float32Array(n), aci = new Float32Array(n), iz = new Float32Array(n), uy = new Float32Array(n);
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) {
    const a = top(xx, i, j), b = top(yy, i, j), c = top(xy, i, j), q = j * cw + i;
    guc[q] = Math.hypot(a - b, 2 * c); iz[q] = a + b; aci[q] = Math.atan2(2 * c, a - b) / 2;
  }
  const taban = Float32Array.from(iz).sort()[n >> 3] * 0.9;
  for (let q = 0; q < n; q++) uy[q] = Math.min(1, guc[q] / (Math.max(iz[q] - taban, taban * 0.5) + 1));
  const kullanildi = new Uint8Array(n), out = [];
  for (let deneme = 0; deneme < 24; deneme++) {
    let en = -1, eb = 0;
    for (let q = 0; q < n; q++) if (!kullanildi[q] && uy[q] > 0.6) {
      const r = Math.hypot((q % cw) / cw - 0.5, Math.floor(q / cw) / ch - 0.5), p = Math.pow(guc[q], 0.2) * uy[q] * (1.2 - r);
      if (p > eb) { eb = p; en = q; }
    }
    if (en < 0) break;
    const esik = guc[en] * 0.12, yig = [en], uye = []; let c2 = Math.cos(2 * aci[en]), s2 = Math.sin(2 * aci[en]);
    const c0 = c2, s0 = s2; kullanildi[en] = 1;
    while (yig.length) {
      const q = yig.pop(), i = q % cw, j = (q - i) / cw; uye.push(q);
      for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) {
        if (a < 0 || b < 0 || a >= cw || b >= ch) continue;
        const k = b * cw + a; if (kullanildi[k]) continue;
        if (guc[k] > esik && uy[k] > 0.45 && Math.cos(2 * aci[k]) * c0 + Math.sin(2 * aci[k]) * s0 > 0.86) { kullanildi[k] = 1; yig.push(k); c2 += Math.cos(2 * aci[k]) * uy[k]; s2 += Math.sin(2 * aci[k]) * uy[k]; }
      }
    }
    if (uye.length < 8) continue;
    const t = Math.atan2(s2, c2) / 2, ca = Math.cos(t), sa = Math.sin(t), U = [], V = []; let mx = 0, my = 0, tw = 0;
    for (const q of uye) { const x = ((q % cw) + 0.5) * B * 2 + 2, yk = (Math.floor(q / cw) + 0.5) * B * 2 + 2; mx += x; my += yk; tw++; U.push(x * ca + yk * sa); V.push(-x * sa + yk * ca); }
    U.sort((a, b) => a - b); V.sort((a, b) => a - b);
    const p = (d, o) => d[Math.min(d.length - 1, Math.floor(d.length * o))];
    const b = { aci: t, u0: p(U, 0.01) - 8, u1: p(U, 0.99) + 8, v0: p(V, 0.03), v1: p(V, 0.97), n: uye.length };
    // Tek bir kutu kenarı değil, enine yayılan sık çizgi dokusu aranır.
    if (b.u1 - b.u0 < 100) continue;
    const mrk = Math.hypot(mx / tw / W - 0.5, my / tw / H - 0.5), dolu = Math.min(1, uye.length * 256 / ((b.u1 - b.u0) * (b.v1 - b.v0 + 16)));
    b.hucre = { uye, aci, uy, guc, cw, ch };   // barkod-egri.js çizgilerin açısına bakar
    b.puan = Math.sqrt(uye.length) * dolu * (1.15 - mrk) * Math.min(1, (b.u1 - b.u0) / 200); out.push(b);
  }
  out.sort((a, b) => b.puan - a.puan);
  const ham = out.map(b => ({ ...b }));
  // Ortasında geniş çizgi/boşluk olan barkod iki parça görünebilir: aynı açılı, yan yana parçalar birleştirilir.
  for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
    const a = out[i], b = out[j], u = Math.max(a.u1 - a.u0, b.u1 - b.u0);
    if (Math.abs(Math.sin(a.aci - b.aci)) > 0.1 || Math.cos(a.aci - b.aci) < 0) continue;
    const ara = Math.max(a.u0, b.u0) - Math.min(a.u1, b.u1), v = Math.min(a.v1, b.v1) - Math.max(a.v0, b.v0);
    if (ara > u * 0.25 || v < 0.6 * Math.max(a.v1 - a.v0, b.v1 - b.v0)) continue;
    a.u0 = Math.min(a.u0, b.u0); a.u1 = Math.max(a.u1, b.u1); a.v0 = Math.max(a.v0, b.v0); a.v1 = Math.min(a.v1, b.v1); a.puan += b.puan; out.splice(j, 1); j = i;
  }
  const son = out.sort((a, b) => b.puan - a.puan).slice(0, 2);
  for (const b of son) b.genis = genislet(b, ham);
  return son;
}
/* Çok bulanık barkodun soluk yerleri boş görünür, uzak kalan parçaları ayrı bölge olur: aynı doğrultudaki bütün parçaları kaplayan alan (barkod-egri.js dener); fark yoksa null. */
function genislet(b, ham) {
  const g = { ...b };
  for (let tur = 0; tur < 3; tur++) for (const q of ham) {
    if (Math.abs(Math.sin(q.aci - b.aci)) > 0.12 || Math.cos(q.aci - b.aci) < 0 || Math.max(g.u0, q.u0) - Math.min(g.u1, q.u1) > 0.45 * (g.u1 - g.u0)) continue;
    if (Math.min(b.v1, q.v1) - Math.max(b.v0, q.v0) < 0.6 * Math.min(b.v1 - b.v0, q.v1 - q.v0) || q.v1 - q.v0 < 0.4 * (b.v1 - b.v0)) continue;
    g.u0 = Math.min(g.u0, q.u0); g.u1 = Math.max(g.u1, q.u1);
  }
  return g.u1 - g.u0 > 1.06 * (b.u1 - b.u0) ? { u0: g.u0, u1: g.u1 } : null;
}

/* (u,v) çerçevesinde, verilen açıyla bir şeridin çizgi boyunca ortalaması. adim: örnek aralığı (piksel). */
function serit(g, W, H, ca, sa, uo, vo, n, adim, yari, vadim, cikti) {
  cikti.fill(0); let say = 0;
  for (let dv = -yari; dv <= yari + 1e-6; dv += vadim) {
    say++;
    let x = uo * ca - (vo + dv) * sa, y = uo * sa + (vo + dv) * ca; const dx = adim * ca, dy = adim * sa;
    for (let i = 0; i < n; i++, x += dx, y += dy) {
      const cx = x < 0 ? 0 : x > W - 2 ? W - 2 : x, cy = y < 0 ? 0 : y > H - 2 ? H - 2 : y, a = cx | 0, b = cy | 0, fx = cx - a, fy = cy - b, k = b * W + a;
      cikti[i] += (g[k] * (1 - fx) + g[k + 1] * fx) * (1 - fy) + (g[k + W] * (1 - fx) + g[k + W + 1] * fx) * fy;
    }
  }
  for (let i = 0; i < n; i++) cikti[i] /= say;
}

/* Bölgeye karışan etiket kenarı ve yazıları atar: kenarları birbirine en yakın, en uzun çizgi kümesi barkoddur.
   Üç ayrı yükseklikte bakılır; parlama birini bölse bile diğerleri barkodun tamamını gösterir. */
function kirp(g, W, H, b) {
  const L = b.u1 - b.u0, n = Math.floor(L * 1.1), p = new Float32Array(n), ca = Math.cos(b.aci), sa = Math.sin(b.aci), u0 = b.u0 - L * 0.05, c = new Uint8Array(n), ara = L * 0.065;
  let en = null;
  for (const o of [0.5, 0.15, 0.85]) {
    serit(g, W, H, ca, sa, u0, b.v0 + (b.v1 - b.v0) * o, n, 1, Math.min(12, (b.v1 - b.v0) * 0.15 + 2), 1, p);
    for (let i = n - 2; i > 0; i--) p[i] = (p[i - 1] + 2 * p[i] + p[i + 1]) / 4;
    dengele(p, n, Math.round(L / 6), c, 0);
    const k = kenarlar(c, 0, n, 34); let bas = 0, eb = 0, es = 0;
    for (let i = 1; i <= k.length; i++) if (i === k.length || k[i][0] - k[i - 1][0] > ara) { if (k[i - 1][0] - k[bas][0] > es - eb) { eb = k[bas][0]; es = k[i - 1][0]; } bas = i; }
    if (!en || es - eb > en[1] - en[0]) en = [eb, es];
  }
  const [eb, es] = en;
  if (es - eb > L * 0.45 && es - eb < L * 0.93) { b.u1 = u0 + es + 2; b.u0 = u0 + eb - 2; }
}

/* Bölgeyi boyuna şeritlere ayırır; her şeridin çizgi boyunca ortalaması alınmış parlaklık eğrisini verir. */
function satirlar(g, W, H, b, ayar) {
  if (!ayar.kirpma) kirp(g, W, H, b);
  const L = b.u1 - b.u0, m = L / 95, pay = 9 * m, topl = L + 2 * pay;
  const adim = Math.max(0.35, topl / 1500), n = Math.min(1900, Math.floor(topl / adim)), prof = new Float32Array(n), gec = new Float32Array(n);
  const yuk = Math.max(4, b.v1 - b.v0), adet = Math.max(1, Math.min(ayar.serit, Math.floor(yuk / 10))), out = [];
  const N = FN;
  for (let s = 0; s < adet; s++) {
    // Ortadan başlayıp dışa doğru; her şerit kendi eğimini bulur (perspektif, kavis).
    const sira = (s % 2 ? 1 : -1) * Math.ceil(s / 2), dv = yuk / adet, vm = (b.v0 + b.v1) / 2, vo = Math.max(b.v0 + 2, Math.min(b.v1 - 2, vm + sira * dv + (adet % 2 ? 0 : dv / 2)));
    const yari = Math.min(ayar.yari, Math.max(3, dv * 0.45));
    let ei = 0, ep = -1;
    const um = (b.u0 + b.u1) / 2, xm = um * Math.cos(b.aci) - vo * Math.sin(b.aci), ym = um * Math.sin(b.aci) + vo * Math.cos(b.aci);
    const puan = (d, h) => {
      const t = b.aci + d, ca = Math.cos(t), sa = Math.sin(t), k = Math.max(2, h | 0), nn = Math.floor(L / 2);
      serit(g, W, H, ca, sa, xm * ca + ym * sa - L / 2, -xm * sa + ym * ca, nn, 2, yari * 1.5, 3, gec);
      let p = 0; for (let i = k; i < nn; i++) p += (gec[i] - gec[i - k]) ** 2; return p;
    };
    const h = Math.max(1, m * 0.75);
    for (let d = -0.10; d <= 0.101; d += 0.02) { const p = puan(d, h); if (p > ep) { ep = p; ei = d; } }
    for (const d of [ei - 0.01, ei + 0.01]) { const p = puan(d, h); if (p > ep) { ep = p; ei = d; } }
    const t = b.aci + ei, ca = Math.cos(t), sa = Math.sin(t);
    serit(g, W, H, ca, sa, xm * ca + ym * sa - topl / 2, -xm * sa + ym * ca, n, adim, yari, 1, prof);
    out.push({ prof: prof.slice(), n, adim, m, v: vo });
  }
  return out;
}

/* Wiener ters süzgeci. tur: "d" odak (daire), "k" hareket (kutu); r: yarıçap/yarı uzunluk, örnek cinsinden. */
const suzgecler = new Map();
function suzgec(tur, r, nsr) {
  const ad = tur + r.toFixed(1) + "|" + nsr; let f = suzgecler.get(ad); if (f) return f;
  const re = new Float64Array(FN), im = new Float64Array(FN), R = Math.ceil(r) + 1; let t = 0;
  for (let i = -R; i <= R; i++) { let v = 0; for (let a = -0.375; a < 0.5; a += 0.25) { const x = (i + a) / r; v += tur === "k" ? (Math.abs(x) <= 1 ? 1 : 0) : Math.sqrt(Math.max(0, 1 - x * x)); } re[(i + FN) % FN] = v; t += v; }
  for (let i = 0; i < FN; i++) re[i] /= t;
  fft(re, im); f = new Float32Array(FN);
  for (let i = 0; i < FN; i++) f[i] = re[i] / (re[i] * re[i] + nsr);
  if (suzgecler.size > 400) suzgecler.clear();
  suzgecler.set(ad, f); return f;
}
/* Bir şeridin tayfı bir kez alınır; iki süzgeç tek dönüşümde uygulanır (gerçek ve sanal kısım). */
const sR = new Float64Array(FN), sI = new Float64Array(FN), cR = new Float64Array(FN), cI = new Float64Array(FN);
function tayf(p, n) {
  for (let i = 0; i < FN; i++) { sR[i] = p[i < n + (FN - n >> 1) ? Math.min(i, n - 1) : 0]; sI[i] = 0; }
  fft(sR, sI);
}
function tersine(f1, f2, n, c1, c2) {
  for (let i = 0; i < FN; i++) { const a = f1[i], b = f2[i]; cR[i] = sR[i] * a - sI[i] * b; cI[i] = -(sI[i] * a + sR[i] * b); }
  fft(cR, cI); for (let i = 0; i < n; i++) { c1[i] = cR[i] / FN; c2[i] = -cI[i] / FN; }
}

/* Yerel beyaz/siyah düzeyine göre 0-255'e açar (parlama ve gölge dengelenir). */
function dengele(p, n, pencere, out, o) {
  const adim = Math.max(1, pencere >> 2), k = Math.ceil(n / adim) + 1, lo = new Float32Array(k), hi = new Float32Array(k);
  for (let a = 0; a < k; a++) { let e = 1e9, y = -1e9; for (let i = Math.max(0, a * adim - pencere); i < Math.min(n, a * adim + pencere); i++) { if (p[i] < e) e = p[i]; if (p[i] > y) y = p[i]; } lo[a] = e; hi[a] = y; }
  let gen = 0; for (let a = 0; a < k; a++) gen = Math.max(gen, hi[a] - lo[a]);
  for (let i = 0; i < n; i++) {
    const x = i / adim, a = x | 0, f = x - a, b = Math.min(k - 1, a + 1), e = lo[a] * (1 - f) + lo[b] * f, y = hi[a] * (1 - f) + hi[b] * f, ar = Math.max(y - e, gen * 0.3);
    out[o + i] = Math.max(0, Math.min(255, 255 - (y - p[i]) / ar * 245));
  }
}

const VARS = [["d", 0.55], ["d", 0.8], ["d", 1.0], ["d", 1.2], ["d", 1.4], ["d", 1.65], ["k", 0.7], ["k", 0.95], ["k", 1.2], ["k", 1.45], ["k", 1.75], ["k", 2.05], ["d", 1.95], ["d", 0.35]];

/* Tek şerit: önce ham hali ve kaba bulanıklık varsayımları, sonra en iyisinin çevresinde ince ayar. */
function seritCoz(st, nsr) {
  const n = st.n, br = st.m / st.adim, pen = Math.round(16 * br), t1 = new Float32Array(n), t2 = new Float32Array(n), c = new Uint8Array(n);
  let en = null;
  const bak = (t, v) => { dengele(t, n, pen, c, 0); const x = satirCoz(c, 0, n); if (x && (!en || x.t < en.t)) { en = x; en.v = v; } };
  bak(st.prof, null);
  if (en && en.t < 3) return en;   // zaten net
  tayf(st.prof, n);
  const dene = l => { for (let i = 0; i < l.length; i += 2) { const a = l[i], b = l[i + 1] || a; tersine(suzgec(a[0], a[1] * br, a[2]), suzgec(b[0], b[1] * br, b[2]), n, t1, t2); bak(t1, a); if (b !== a) bak(t2, b); } };
  dene(VARS.map(([a, b]) => [a, b, nsr]));
  if (en && en.v) for (const d of [0.08, 0.04]) { const [a, b] = en.v; dene([[a, b - d, nsr], [a, b + d, nsr], [a, b, nsr / 3], [a, b, nsr * 3]]); }
  return en;
}

/* EAN-13 (UPC-A dahil) ve EAN-8 çözücü: çizgi kalınlıklarını rakam rakam ölçer, şeritlerin puanlarını toplar,
   sağlama hanesine uyan en iyi kodu seçer. */
const KL = ["3211", "2221", "2122", "1411", "1132", "1231", "1114", "1312", "1213", "3112"].map(x => [...x].map(Number)), KG = KL.map(x => [...x].reverse());
const DIZI = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
const YAPI = [{ hane: 12, cizgi: 59, modul: 95 }, { hane: 8, cizgi: 43, modul: 67 }];
const KIRP = 6;

/* Çizgi kenarları: komşu tepe ile çukurun orta düzeyinden geçiş noktası (ince çizgiler tam siyaha inmese de yakalanır). */
function kenarlar(p, o, n, esik) {
  const uc = []; let en = p[o], ei = 0, yon = 0;
  for (let i = 1; i < n; i++) {
    const v = p[o + i];
    if (yon >= 0 && v > en || yon <= 0 && v < en) { if (yon === 0 && Math.abs(v - p[o]) < esik) { if (i > 4 && Math.abs(v - en) === 0) continue; } if (yon !== 0) { en = v; ei = i; continue; } }
    if (yon === 0) { if (v - p[o] > esik) { uc.push([0, p[o]]); yon = 1; en = v; ei = i; } else if (p[o] - v > esik) { uc.push([0, p[o]]); yon = -1; en = v; ei = i; } }
    else if (yon > 0 ? en - v > esik : v - en > esik) { uc.push([ei, en]); yon = -yon; en = v; ei = i; }
  }
  uc.push([ei, en]);
  const k = [];   // [konum, yön]; yön -1: beyazdan siyaha
  for (let a = 1; a < uc.length; a++) {
    const [i0, v0] = uc[a - 1], [i1, v1] = uc[a], orta = (v0 + v1) / 2, d = v1 > v0 ? 1 : -1; let i = i0;
    while (i < i1 && (p[o + i + 1] - orta) * d < 0) i++;
    const f = (orta - p[o + i]) / ((p[o + i + 1] - p[o + i]) || 1); k.push([i + Math.max(0, Math.min(1, f)), d]);
  }
  return k;
}

/* Çizgi/boşluk dizisinden rakam puanları. ters: sağdan sola okunur. t: 12 haneye oranlanmış toplam hata. */
let cizgiDuzelt = null;   // barkod-egri.js: buruşuk zeminde çizgi kalınlıklarını düzeltir
function rakamPuanla(r, ters, Y) {
  let w = ters ? Float32Array.from(r).reverse() : r, H = Y.hane, yarim = H / 2; let top = 0;
  if (cizgiDuzelt && !cizgiDuzelt(w = ters ? w : w.slice(), Y)) return null; for (let i = 0; i < Y.cizgi; i++) top += w[i];
  const M = top / Y.modul; let en = null;
  const yer = i => i < yarim ? 3 + 4 * i : 8 + 4 * i, S = new Float32Array(H);
  for (let i = 0; i < H; i++) { const a = yer(i); S[i] = w[a] + w[a + 1] + w[a + 2] + w[a + 3]; if (S[i] < 3.5 * M || S[i] > 12 * M || i && (S[i] > S[i - 1] * 1.35 || S[i] < S[i - 1] / 1.35)) return null; }
  const kor = (a, k, s, b, siyah) => { let t = 0; for (let i = 0; i < k; i++) t += (w[a + i] / s - 1 - (i % 2 === 0 ? siyah : -siyah) * b) ** 2; return t; };
  for (let bi = -3; bi <= 3; bi++) {
    const b = bi * 0.15, T = new Float32Array(H * 20).fill(KIRP);
    let t = (kor(0, 3, S[0] / 7, b, 1) + kor(3 + 4 * yarim, 5, (S[yarim - 1] + S[yarim]) / 14, b, -1) + kor(Y.cizgi - 3, 3, S[H - 1] / 7, b, 1)) / 0.2;
    for (let i = 0; i < H; i++) {
      const a = yer(i), q = 7 / S[i], x0 = w[a] * q, x1 = w[a + 1] * q, x2 = w[a + 2] * q, x3 = w[a + 3] * q, bb = i < yarim ? -b : b; let e = KIRP;
      for (let c = 0; c < (i < yarim && H === 12 ? 20 : 10); c++) {
        const k = c < 10 ? KL[c] : KG[c - 10], v = Math.min(KIRP, ((x0 - k[0] - bb) ** 2 + (x1 - k[1] + bb) ** 2 + (x2 - k[2] - bb) ** 2 + (x3 - k[3] + bb) ** 2) / 0.2);
        T[i * 20 + c] = v; if (v < e) e = v;
      }
      t += e;
    }
    t *= 12 / H;
    if (!en || t < en.t) en = { t, T, ters, Y };
  }
  return en;
}

/* Satırdaki olası EAN dizilerinin en iyisi. İki yanında boşluk olmayan (yarım görünen) barkod kabul edilmez. */
function satirCoz(p, o, n) {
  let en = null;
  for (const esik of [22, 45, 75]) {
    const k = kenarlar(p, o, n, esik);
    for (const Y of YAPI) for (let a = 0; a + Y.cizgi < k.length; a++) {
      if (k[a][1] > 0) continue;
      const son = a + Y.cizgi, M = (k[son][0] - k[a][0]) / Y.modul; if (M * Y.modul < n * 0.45) continue;
      const once = a ? k[a][0] - k[a - 1][0] : k[a][0], sonra = (son + 1 < k.length ? k[son + 1][0] : n) - k[son][0];
      if (once < 3.2 * M || sonra < 3.2 * M) continue;
      const r = new Float32Array(Y.cizgi); for (let i = 0; i < Y.cizgi; i++) r[i] = k[a + i + 1][0] - k[a + i][0];
      for (const ters of [false, true]) { const x = rakamPuanla(r, ters, Y); if (x && (!en || x.t < en.t)) en = x; }
    }
  }
  return en;
}

/* Toplam puan tablosundan sağlaması tutan en iyi iki kod. */
function kodSec(T, H) {
  const ad = [];
  for (let f = 0; f < (H === 12 ? 10 : 1); f++) {
    let d = new Map([[H === 12 ? f : 0, [{ t: 0, s: H === 12 ? "" + f : "" }]]]);
    for (let i = 0; i < H; i++) {
      const y = new Map(), g = H === 12 && i < 6 && DIZI[f][i] === "G" ? 10 : 0, kat = i % 2 === 0 ? 3 : 1;
      for (const [m, l] of d) for (const x of l) for (let c = 0; c < 10; c++) {
        const mm = (m + c * kat) % 10, q = y.get(mm) || (y.set(mm, []), y.get(mm)), t = x.t + T[i * 20 + g + c];
        if (q.length < 2) { q.push({ t, s: x.s + c }); if (q.length === 2 && q[1].t < q[0].t) q.reverse(); }
        else if (t < q[1].t) { if (t < q[0].t) { q[1] = q[0]; q[0] = { t, s: x.s + c }; } else q[1] = { t, s: x.s + c }; }
      }
      d = y;
    }
    ad.push(...(d.get(0) || []));
  }
  ad.sort((a, b) => a.t - b.t); return { kod: ad[0].s, t: ad[0].t * 12 / H, fark: ad[1].t - ad[0].t };
}

/* Kodun en zayıf rakamı: [o rakamın en yakın rakibine farkı, en kötü rakam hatası]. Farkın eksi olması, sağlama tutsun diye rakamın değiştirildiğini gösterir. */
function rakamPayi(kod, T, H) {
  const k = H === 12 ? kod.slice(1) : kod, dz = H === 12 ? DIZI[+kod[0]] : ""; let az = 1e9, cok = 0;
  for (let i = 0; i < H; i++) {
    const b = i * 20, y = b + (i < 6 && dz[i] === "G" ? 10 : 0) + +k[i]; let e = 1e9;
    for (let q = b; q < b + (H === 12 && i < 6 ? 20 : 10); q++) if (q !== y && T[q] < e) e = T[q];
    cok = Math.max(cok, T[y]); az = Math.min(az, e - T[y]);
  }
  return [az, cok];
}

let gecmis = [];
// Ortalama hata büyüdükçe ikinci adayla aranan fark da büyür; bulanıklığın bütün şeritlerde aynı yanlışı yapmasına karşı.
// Her rakam görüntüde desteklenmeli (enaz, enc): desteksiz rakamı sağlama hanesi doldurur, başka bir rakam da bozuksa geçerli ama yanlış kod çıkar.
// Uyum kötüyse (ort > 16) titremiş görüntüde bütün şeritler aynı yanlışı söyleyebiliyor: o kareye inanılmaz.
const UYUM = 16;
// En zayıf rakamın üstünlüğü en kötü rakamın hatasından belirgin küçükse çok bulanık barkodda kod kayarak tümden yanlış çıkabiliyor (dokuz şerit de aynısını söyler): zor okuyucuya bırakılır.
const guvenli = k => k.ort <= UYUM && k.serit >= (k.kod.length === 8 ? 3 : 2) && k.fark >= (k.kod.length === 8 ? 18 : 12) && k.fark / k.serit >= Math.max(2.5, 0.3 * k.ort) && k.enaz >= 1 && k.enc <= 4.2 && k.enaz >= 0.7 * k.enc;
// Başka bir okuyucu (ZBar / telefonun kendisi) bağımsız olarak aynı kodu bulduysa daha küçük fark yeter.
const teyitli = k => k.ort <= UYUM && k.serit >= 1 && k.fark >= 6 && k.fark / k.serit >= Math.max(1.5, 0.15 * k.ort) && k.enaz >= 0.5;

/* Nişan çevresindeki en belirgin barkod dokusunun puanı (okunamasa bile). Ürünün çekildiğini anlamak için kullanılır. */
function dokuPuani(bolgeler, W, H) {
  return bolgeler.reduce((en, b) => {
    const u = (b.u0 + b.u1) / 2, v = (b.v0 + b.v1) / 2, c = Math.cos(b.aci), d = Math.sin(b.aci);
    return Math.abs((u * c - v * d) / W - 0.5) < 0.42 && Math.abs((u * d + v * c) / H - 0.5) < 0.42 ? Math.max(en, b.puan) : en;
  }, 0);
}

// Nişana en yakın barkod okunur. O okunamıyorsa yanındaki okunmaz: başka ürünün barkodu olabilir.
function nisandaki(bolgeler, W, H) {
  const yer = (b, v) => { const u = (b.u0 + b.u1) / 2, c = Math.cos(b.aci), d = Math.sin(b.aci); return [(u * c - v * d) / W - 0.5, (u * d + v * c) / H - 0.5]; };
  const kenaraUzak = b => Math.min(...[0, 0.25, 0.5, 0.75, 1].map(o => Math.hypot(...yer(b, b.v0 + (b.v1 - b.v0) * o))));
  return { yer, b: bolgeler.filter(b => b.puan > 1).sort((a, b) => kenaraUzak(a) - kenaraUzak(b))[0] };
}

/* Şeritler farklı kodlarda ısrarlıysa hangisine inanılır? sr: [{ kod: kodSec sonucu, uzak: nişana uzaklık }]
   Alt alta iki ayrı barkod tek bölge görünebilir: nişana en yakın olanın şeritleri kalır, en az ikisi aynı kodu söylemelidir.
   Kodlar birbirine benziyorsa aynı barkodun bir yeri çizilmiştir (çubuğun üstünden geçen çizgi rakamı değiştirir): açık çoğunluk yoksa hiçbirine inanılmaz. */
function seritSec(sr) {
  const net = sr.filter(q => q.kod.fark >= 6).sort((a, b) => a.uzak - b.uzak); if (!net.length) return sr;
  const kod = net[0].kod.kod, baska = net.filter(q => q.kod.kod !== kod); if (!baska.length) return sr;
  const benzer = baska.filter(q => q.kod.kod.length === kod.length && [...q.kod.kod].filter((c, i) => c !== kod[i]).length <= 5), n = net.length - baska.length;
  return n < 2 || n <= 2 * benzer.length ? [] : sr.filter(q => q.kod.kod === kod);
}

/* Nişan (kare ortası) barkodun dışında ne kadar uzakta kalıyor (kare boyuna oranla; 0: üstünde) ve orada belirgin çizgi dokusu var mı. */
function nisanUzagi(b, W, H) {
  const c = Math.cos(b.aci), s = Math.sin(b.aci), u = W / 2 * c + H / 2 * s, v = H / 2 * c - W / 2 * s;
  return { uzak: Math.max(0, b.v0 - 8 - v, v - b.v1 - 8, b.u0 - u, u - b.u1) / H, belirgin: b.puan > 2 };
}

/* Nişandaki barkodun boyu (en: çizgiler boyunca piksel), yeri, kenarının görüntüden taşıp taşmadığı ve üstünde parlama olup olmadığı. Kullanıcıya ne yapacağını söylemek içindir. */
function barkodBoyu(g, b, W, H) {
  if (!(b.puan > 2)) return null;
  const cizgi = cizgiSay(g, b, W, H);
  if (cizgi < 16 && b.puan < 12) return null;   // düz zemin, gölge: çizgisi az, dokusu zayıf
  const c = Math.cos(b.aci), s = Math.sin(b.aci), v = (b.v0 + b.v1) / 2, uc = [b.u0, b.u1].map(u => [(u * c - v * s) / W, (u * s + v * c) / H]);
  return { en: b.u1 - b.u0 - 16, yuk: b.v1 - b.v0, x: (uc[0][0] + uc[1][0]) / 2 - 0.5, y: (uc[0][1] + uc[1][1]) / 2 - 0.5, tasan: uc.some(([x, y]) => x < 0.015 || x > 0.985 || y < 0.015 || y > 0.985), parlak: parlakPay(g, b, W, H) > 0.07, sik: cizgi >= 20 };
}
// Bölgedeki çizgi kenarları: küçük ama tam barkodda 20'den çok, yakındaki barkodun bir parçasında azdır.
function cizgiSay(g, b, W, H) {
  const n = Math.floor(b.u1 - b.u0), p = new Float32Array(n), c = new Uint8Array(n);
  serit(g, W, H, Math.cos(b.aci), Math.sin(b.aci), b.u0, (b.v0 + b.v1) / 2, n, 1, Math.min(6, (b.v1 - b.v0) / 4), 2, p);
  dengele(p, n, Math.round(n / 6), c, 0);
  return kenarlar(c, 0, n, 34).length;
}
// Barkodda en geniş boşluk 4 birimdir; daha uzun ve tam beyaz parça parlamadır.
function parlakPay(g, b, W, H) {
  const L = b.u1 - b.u0 - 24, n = Math.min(400, L | 0), c = Math.cos(b.aci), s = Math.sin(b.aci), uzun = n * 0.09; let t = 0;
  for (let r = 1; r <= 8; r++) {
    const v = b.v0 + (b.v1 - b.v0) * r / 9; let k = 0;
    for (let i = 0; i <= n; i++) {
      const u = b.u0 + 12 + L * i / n, x = Math.round(u * c - v * s), y = Math.round(u * s + v * c);
      if (i < n && x >= 0 && y >= 0 && x < W && y < H && g[y * W + x] > 250) k++; else { if (k > uzun) t += k; k = 0; }
    }
  }
  return t / n / 8;
}

/* Görüntüden EAN. Tek kare yetmezse son karelerin puanları birleştirilir.
   Emin olunamazsa null döner: yanlış okumaktansa okumamak yeğdir. */
function derinEan(g, W, H, ayar, zaman) {
  const kareler = [], bolgeler = bolgeBul(g, W, H);
  derinEan.doku = dokuPuani(bolgeler, W, H);
  derinEan.son = derinEan.konum = derinEan.boy = null;
  const { b, yer } = nisandaki(bolgeler, W, H);
  if (b) {
    derinEan.konum = nisanUzagi(b, W, H);
    derinEan.boy = barkodBoyu(g, b, W, H);
    const [x, y] = yer(b, (b.v0 + b.v1) / 2);
    if (Math.abs(x) < 0.38 && Math.abs(y) < 0.34) {
      let sr = [];
      for (const st of satirlar(g, W, H, b, ayar)) {
        const en = seritCoz(st, ayar.nsr);
        if (en && en.t <= 26) sr.push({ y: en.Y.hane + (en.ters ? "t" : "d"), T: en.T, v: st.v, uzak: Math.hypot(...yer(b, st.v)), kod: kodSec(en.T, en.Y.hane) });
      }
      sr = seritSec(sr);
      // Ortaya yakın şeritler okunamayıp yalnız bir yandaki uzak şeritler okunuyorsa, okunan komşu barkod olabilir: bırak.
      const orta = H / 2 * Math.cos(b.aci) - W / 2 * Math.sin(b.aci), yuk = b.v1 - b.v0, enYakin = Math.max(0, b.v0 - orta, orta - b.v1);
      if (!sr.some(q => Math.abs(q.v - orta) < enYakin + yuk * 0.25) && !(sr.some(q => q.v < orta) && sr.some(q => q.v > orta))) sr = [];
      const T = {}, say = {};
      for (const q of sr) { const t = T[q.y] = T[q.y] || new Float32Array(q.T.length); say[q.y] = (say[q.y] || 0) + 1; for (let i = 0; i < t.length; i++) t[i] += q.T[i]; }
      if (sr.length) kareler.push({ T, say, zaman, yer: sr.map(q => (q.v - b.v0) / yuk) });
    }
  }
  if (!kareler.length) return null;
  const k = kareler[0];
  const coz = l => {
    const say = {}; for (const q of l) for (const y in q.say) say[y] = (say[y] || 0) + q.say[y];
    const y = Object.keys(say).reduce((a, b) => say[b] > say[a] ? b : a), H = parseInt(y, 10), T = new Float32Array(H * 20);
    for (const q of l) if (q.T[y]) for (let i = 0; i < T.length; i++) T[i] += q.T[y][i];
    const r = kodSec(T, H); r.serit = say[y]; r.ort = r.t / say[y]; [r.enaz, r.enc] = rakamPayi(r.kod, T, H).map(v => v / say[y]); return r;
  };
  gecmis = gecmis.filter(q => zaman - q.zaman < 1600).slice(-3); gecmis.push(k);
  derinEan.son = coz([k]);   // emin olunmasa da en iyi aday; başka okuyucu teyit ederse kullanılır
  if (guvenli(derinEan.son)) return derinEan.son;
  // Kareler birleştirilirken barkodun en az iki ayrı yerinden okunmuş olmalı: aynı bozuk şerit her karede aynı yanlışı söyler.
  const yerler = gecmis.flatMap(q => q.yer);
  if (gecmis.length > 1 && Math.max(...yerler) - Math.min(...yerler) > 0.15) { const r = coz(gecmis); if (guvenli(r)) return r; }
  return ayar.hepsi ? derinEan.son : null;
}

/* Diğer okuyucuların bulduğu kodlardan biri son karenin en iyi adayıyla aynıysa onu döndürür. */
function derinTeyit(kodlar) {
  const r = derinEan.son;
  return r && kodlar.some(i => i.padStart(13, "0") === r.kod.padStart(13, "0")) && teyitli(r) ? r : null;
}
if (typeof module !== "undefined") module.exports = { bolgeBul, nisandaki, satirlar, VARS, derinEan, guvenli, teyitli };
