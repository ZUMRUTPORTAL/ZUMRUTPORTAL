/* Şablon çözücü: hiçbir satırı baştan sona sağlam olmayan barkod için (yırtık, silik, ıslak, buruşuk, parlak, çok bulanık, ters renkli).
   Barkod boyunca her yere rakam şablonları konur; art arda gelen en uygun 12 (ya da 8) rakamlık dizi aranır. Ölçek rakamdan rakama
   değişebilir (kavis, buruşukluk, yamukluk). Sonra her rakam her yükseklikte ayrı ayrı oylanır: bozuk parçalar oy veremez, sağlam
   parçalar toplanır. barkod-derin.js'ten sonra yüklenir; serit(), kodSec(), rakamPayi(), DIZI, KL ve KG oradan gelir. */
const ORN = 3, NOKTA = 7 * ORN + 1, SAB_TAVAN = 14;
/* Şablonlar: 0-9 L, 10-19 G (boşlukla başlar), 20-29 R (çizgiyle başlar), 30-39 ters duran L, 40 baş çubuk, 41 orta çubuk, 42 son çubuk.
   Bulanıklık (daire/kutu) ve mürekkep payı seçenekleriyle; ortalaması sıfırlanmış, boyu ayrıca saklı. */
const SABLONLAR = (() => {
  const A = 12, out = [], rk = i => i < 10 ? [0, KL[i]] : i < 20 ? [0, KG[i - 10]] : i < 30 ? [1, KL[i - 20]] : [1, KG[i - 30]];
  const KOD = []; for (let i = 0; i < 40; i++) { const [bas, k] = rk(i); let s = ""; k.forEach((g, q) => { s += String((q + bas) % 2).repeat(g); }); KOD.push((bas ? "0" : "1") + s + (bas ? "1" : "0")); }
  KOD.push("000010100", "010101010", "001010000");   // 7 modül + iki yanda birer modül
  const yap = (tur, r, pay) => {
    const R = Math.ceil(r * A), cek = []; let top = 0;
    for (let i = -R; i <= R; i++) { const x = i / A / r, v = tur === "k" ? (Math.abs(x) <= 1 ? 1 : 0) : Math.sqrt(Math.max(0, 1 - x * x)); cek.push(v); top += v; }
    const T = new Float32Array(43 * NOKTA), boy = new Float32Array(43), n = 13 * A;
    for (let c = 0; c < 43; c++) {
      const s = new Float32Array(n).fill(c < 40 ? 0.45 : c === 41 ? 0.45 : 0.2), b = KOD[c];
      for (let i = 0; i < 9; i++) for (let j = 0; j < A; j++) s[(i + 2) * A + j] = +b[i];
      if (pay) { const e = s.slice(), k = Math.round(Math.abs(pay) / 2 * A), hedef = pay > 0 ? 1 : 0; for (let i = 0; i < n; i++) if (e[i] !== hedef) for (let j = -k; j <= k; j++) if (e[i + j] === hedef) { s[i] = hedef; break; } }
      let t = 0; const o = c * NOKTA;
      for (let i = 0; i < NOKTA; i++) { const m = Math.round((3 + i / ORN) * A); let v = 0; for (let j = -R; j <= R; j++) v += cek[j + R] * s[Math.max(0, Math.min(n - 1, m + j))]; v = -v / top; T[o + i] = v; t += v; }
      t /= NOKTA; let e = 0; for (let i = 0; i < NOKTA; i++) { T[o + i] -= t; e += T[o + i] ** 2; }
      boy[c] = Math.sqrt(e); for (let i = 0; i < NOKTA; i++) T[o + i] /= boy[c];
    }
    out.push({ T, boy, ad: tur + r + "/" + pay });
  };
  for (const pay of [0, 0.35, -0.3, 0.65]) { for (const r of [0.4, 0.7, 1.0, 1.3, 1.6, 1.9]) yap("d", r, pay); for (const r of [0.9, 1.3, 1.7, 2.1]) if (!pay) yap("k", r, pay); }
  return out;
})();
const SAB_ILK = SABLONLAR.filter(s => /^d(0.7|1|1.3|1.6).(0|0.35)$|^k1.3/.test(s.ad));   // kaba ayar
const SAB_ARA = ["d0.7/0", "d1.3/0", "d0.7/0.35", "k1.7/0"].map(a => SABLONLAR.find(s => s.ad === a));   // yer ararken kullanılanlar

const KOM = 3, GAL2 = 0.7, GUS2 = 1.3, KAD = 0.18, KPEN = 0.25, SECS = 6;
let GAL = 0.45, GUS = 1.3;   // kontrast serbestliği
/* Örnekler h[o..] ile şablon c'nin hatası. C: beklenen siyah-beyaz farkı, s2: gürültü payı. Parlaklık ve kontrast serbesttir. */
function sabHata(h, o, E, C, s2, S, c, ters) {
  let r = 0; const t = c * NOKTA, T = S.T;
  if (ters) for (let q = 0; q < NOKTA; q++) r += h[o + NOKTA - 1 - q] * T[t + q]; else for (let q = 0; q < NOKTA; q++) r += h[o + q] * T[t + q];
  const B = S.boy[c] * C, g = r < GAL * B ? GAL * B : r > GUS * B ? GUS * B : r, e = (E - 2 * g * r + g * g) / s2;
  return SAB_TAVAN * e / (SAB_TAVAN + e);
}
function sabOrnek(p, n, a, w, h, o) {   // [a, a+w] aralığından örnekler; ortalaması sıfırlanır, enerjisi döner
  const st = w / (NOKTA - 1); let t = 0, E = 0;
  for (let q = 0; q < NOKTA; q++) { let y = a + st * q; y = y < 0 ? 0 : y > n - 1.001 ? n - 1.001 : y; const z = y | 0, v = p[z] + (p[z + 1] - p[z]) * (y - z); h[o + q] = v; t += v; }
  t /= NOKTA; for (let q = 0; q < NOKTA; q++) { const v = h[o + q] -= t; E += v * v; }
  return E;
}
/* Şeritte yerel siyah-beyaz farkı (±6 modül) ve gürültü. */
function sabOlcu(p, n, m) {
  const st = 4, k = Math.ceil(n / st), yr = Math.ceil(6 * m / st), lo = new Float32Array(k), hi = new Float32Array(k), C = new Float32Array(k); let gur = 0, gn = 0;
  for (let i = 0; i < k; i++) { let e = 1e9, y = -1e9; for (let j = i * st; j < Math.min(n, i * st + st); j++) { if (p[j] < e) e = p[j]; if (p[j] > y) y = p[j]; } lo[i] = e; hi[i] = y; }
  for (let i = 0; i < k; i++) { let e = 1e9, y = -1e9; for (let j = Math.max(0, i - yr); j <= Math.min(k - 1, i + yr); j++) { if (lo[j] < e) e = lo[j]; if (hi[j] > y) y = hi[j]; } C[i] = y - e; }
  const med = Float32Array.from(C).sort()[k >> 1]; for (let i = 0; i < k; i++) C[i] = Math.max(0.3 * med, Math.min(1.8 * med, C[i])) + 1;
  for (let j = 2; j < n - 2; j += 3) { gur += Math.abs(p[j] - (p[j - 2] + p[j + 2]) / 2); gn++; }
  return { C, gur: Math.min(gur / gn, 6) * 0.35 + 0.6, med };
}
const sabS2 = (gur, C) => (gur * gur + (0.085 * C) ** 2) * 2.4;

/* Bir şeridin yerel ışığı giderilmiş türevi. */
function sabTurev(p, n, m) {
  const h = Math.max(1, Math.round(0.45 * m)), d = new Float32Array(n), e = new Float32Array(n + 1), w = Math.round(9 * m), o = new Float32Array(n);
  for (let i = h; i < n - h; i++) d[i] = p[i + h] - p[i - h];
  for (let i = 0; i < n; i++) e[i + 1] = e[i] + d[i] * d[i];
  let en = 0; for (let i = 0; i < n; i++) { const a = Math.max(0, i - w), b = Math.min(n, i + w); o[i] = Math.sqrt((e[b] - e[a]) / (b - a)); if (o[i] > en) en = o[i]; }
  for (let i = 0; i < n; i++) d[i] = Math.max(-2.5, Math.min(2.5, d[i] / (o[i] + 0.12 * en + 0.3)));
  return d;
}
/* Yamuk görüntüde çizgiler satırdan satıra kayar (tau) ve açılır (kap); şeritleri en çok üst üste bindiren ikili aranır. */
function sabHizala(kalin, n, m) {
  const K = kalin.length, o = (K - 1) / 2, c = n / 2, st = Math.max(1, Math.round(m * 0.35)), t = new Float32Array(Math.ceil(n / st)); let en = null;
  const dene = (tau, kap) => {
    t.fill(0);
    for (let s = 0; s < K; s++) { const d = kalin[s].d, a = (s - o) * tau * m + c, b = 1 + (s - o) * kap; for (let i = 0, k = 0; i < n; i += st, k++) { const x = (a + (i - c) * b + 0.5) | 0; if (x >= 0 && x < n) t[k] += d[x]; } }
    let e = 0; for (let k = 0; k < t.length; k++) e += t[k] * t[k]; e *= 1 - 0.004 * Math.abs(tau) - 0.3 * Math.abs(kap); if (!en || e > en.e) en = { e, tau, kap };
  };
  for (let a = -10; a <= 10; a++) for (let b = -5; b <= 5; b++) dene(a * 0.45, b * 0.012);
  for (const [x, y] of [[0.22, 0.006], [0.11, 0.003]]) { const { tau, kap } = en; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (a || b) dene(tau + a * x, kap + b * y); }
  en.D = new Float32Array(n); en.yer = (x, s) => (s - o) * en.tau * m + c + (x - c) * (1 + (s - o) * en.kap);
  for (let s = 0; s < K; s++) for (let i = 0; i < n; i++) { const x = en.yer(i, s), z = x | 0; if (x >= 0 && z < n - 1) en.D[i] += (kalin[s].d[z] + (kalin[s].d[z + 1] - kalin[s].d[z]) * (x - z)) / K; }
  return en;
}

/* Rakam dizisini arar. Döner: en iyi yollar {hane, t (rakam başına hata), bas[], en[]}; konumlar ortak eksende. */
const SAB_ODUL = 3;   // rastgele yere konan şablonun hatası bundan büyük, gerçek rakamınki küçüktür
function sabAra(kalin, hiz, n, w1, w2, w0) {
  const K = kalin.length, NW = 1 + Math.ceil(Math.log(w2 / w1) / 0.042), W_ = Float32Array.from({ length: NW }, (_, i) => w1 * Math.exp(0.042 * i)), h = new Float32Array(NOKTA), TOP = K * SAB_TAVAN;
  // Hücre hataları: 0 sol rakam (L/G), 1 sağ rakam (R / ters L), 2 baş, 3 orta, 4 son çubuk
  const H = [0, 1, 2, 3, 4].map(() => new Float32Array(n * NW).fill(TOP)), D = hiz.D, esk = 0.06;
  const say = (x, w, l, enaz) => {
    let t = 0;
    for (let s = 0; s < K; s++) {
      const q = kalin[s], a = hiz.yer(x, s), b = hiz.yer(x + w, s), C = q.o.C[Math.max(0, Math.min(q.o.C.length - 1, ((a + b) / 8) | 0))], E = sabOrnek(q.p, n, a, b - a, h, 0), s2 = sabS2(q.o.gur, C); let en = SAB_TAVAN;
      for (const S of SAB_ARA) for (let c = l[0]; c < l[1]; c++) { const v = sabHata(h, 0, E, C, s2, S, c, false); if (v < en) en = v; }
      t += en; if (t > enaz) return TOP;
    }
    return t;
  };
  const kenar = new Int8Array(n);   // rakam sınırında çizgi geçişi olmalı: gereksiz yerlere bakılmaz
  for (let i = 1; i < n - 1; i++) { let e = 0; for (let j = -1; j <= 1; j++) if (Math.abs(D[i + j]) > Math.abs(e)) e = D[i + j]; kenar[i] = e > esk ? 1 : e < -esk ? -1 : 0; }
  for (let x = 1; x < n - w1; x++) for (let k = 0; k < NW; k++) {
    const w = W_[k], y = Math.round(x + w); if (y >= n - 1) break;
    if (kenar[x] > 0 && kenar[y] > 0) H[0][x * NW + k] = say(x, w, [0, 20], 0.8 * TOP);
    if (kenar[x] < 0 && kenar[y] < 0) H[1][x * NW + k] = say(x, w, [20, 40], 0.8 * TOP);
  }
  const cubuk = (tur, x, k) => { const i = Math.round(x); if (i < 0 || i >= n) return TOP; const j = i * NW + k; let v = H[tur][j]; if (v === TOP) { v = say(i, W_[k], [38 + tur, 39 + tur], TOP); H[tur][j] = Math.min(v, TOP - 0.001); } return v; };
  const ODUL = W_.map(w => K * SAB_ODUL * w / w0), PEN = Float32Array.from({ length: NW }, (_, i) => K * 70 * (0.042 * i) ** 2), out = [];
  for (const hane of [12, 8]) {
    const yarim = hane / 2, V = [], G = []; let V0 = null;
    for (let i = 0; i < hane; i++) {
      const tur = i < yarim ? 0 : 1, C = H[tur], V1 = new Float32Array(n * NW).fill(1e9), Z = new Int32Array(n * NW).fill(-1);
      for (let x = 0; x < n; x++) for (let k = 0; k < NW; k++) {
        const j = x * NW + k, c = C[j]; if (c >= TOP) { if (!i || i === yarim) continue; }
        if (!i) { V1[j] = c + cubuk(2, x - W_[k] * 6 / 7, k) - 2 * ODUL[k]; continue; }
        const orta = i === yarim, a = orta ? 12 / 7 : 1; let en = 1e9, z = -1;
        for (let q = Math.max(0, k - 5); q <= Math.min(NW - 1, k + 5); q++) {
          const o = Math.round(x - W_[q] * a); if (o < 0) continue; const j2 = o * NW + q; if (V0[j2] >= 1e8) continue;
          const v = V0[j2] + PEN[Math.abs(k - q)]; if (v < en) { en = v; z = j2; }
        }
        if (z < 0) continue; V1[j] = en + c - ODUL[k] + (orta ? cubuk(3, x - W_[k] * 6 / 7, k) - ODUL[k] : 0); Z[j] = z;
      }
      V.push(V1); G.push(Z); V0 = V1;
    }
    const son = []; for (let x = 0; x < n; x++) for (let k = 0; k < NW; k++) { const j = x * NW + k; if (V0[j] < 1e8) son.push([V0[j] + cubuk(4, x + W_[k] * 6 / 7, k) - ODUL[k], j]); }
    son.sort((a, b) => a[0] - b[0]); const sec = [];
    for (const [t, j0] of son) {
      if (sec.length >= (hane === 12 ? 3 : 1)) break; const x0 = (j0 / NW) | 0; if (sec.some(q => Math.abs(q.bas[hane - 1] - x0) < w1 * 0.25)) continue;
      const bas = [], en = []; let j = j0; for (let i = hane - 1; i >= 0; i--) { const x = (j / NW) | 0; bas.unshift(x); en.unshift(W_[j - x * NW]); j = G[i][j]; }
      sec.push({ hane, t: t / K, bas, en });
    }
    out.push(...sec);
  }
  return out.sort((a, b) => a.t - b.t);
}

const sabYon = (g, W, H, b, vo, yari, L, m) => {   // şeridin kendi eğimi
  const um = (b.u0 + b.u1) / 2, xm = um * Math.cos(b.aci) - vo * Math.sin(b.aci), ym = um * Math.sin(b.aci) + vo * Math.cos(b.aci), nn = Math.floor(L / 2), gec = new Float32Array(nn), k = Math.max(1, Math.round(m * 0.4)); let ei = 0, ep = -1;
  const dene = d => { const t = b.aci + d, ca = Math.cos(t), sa = Math.sin(t); serit(g, W, H, ca, sa, xm * ca + ym * sa - L / 2, -xm * sa + ym * ca, nn, 2, yari, 2, gec); let p = 0; for (let i = k; i < nn; i++) p += (gec[i] - gec[i - k]) ** 2; if (p > ep) { ep = p; ei = d; } };
  for (let d = -0.16; d <= 0.161; d += 0.02) dene(d); const o = ei; for (const d of [-0.01, 0.01]) dene(o + d);
  return ei;
};

/* A[(rakam*20 + aday)*J + kayma]: komşu rakamların kayması yumuşak değişir. En iyi iki FARKLI kodu bulur; T: kaymaya göre en iyi rakam puanları. */
function kodKay(A, H, J, pen) {
  // her durumda (sağlama toplamı m, kayma j) en iyi iki farklı kod: t1<=t2, k1!=k2
  const N = 10 * J, enk = new Float64Array(H * 20), don = f => i => H === 12 && i < 6 && DIZI[f][i] === "G" ? 10 : 0; let s0 = 1e9, k0 = -1, s1 = 1e9, k1 = -1;
  for (let i = 0; i < H * 20; i++) { let e = 1e9; for (let j = 0; j < J; j++) if (A[i * J + j] < e) e = A[i * J + j]; enk[i] = e; }
  const sira = []; for (let f = 0; f < (H === 12 ? 10 : 1); f++) { const g = don(f), kalan = new Float64Array(H + 1); for (let i = H - 1; i >= 0; i--) { let e = 1e9; for (let c = 0; c < 10; c++) e = Math.min(e, enk[i * 20 + g(i) + c]); kalan[i] = kalan[i + 1] + e; } sira.push([kalan[0], f, kalan]); }
  sira.sort((x, y) => x[0] - y[0]);
  let T1 = new Float64Array(N), K1 = new Float64Array(N), T2 = new Float64Array(N), K2 = new Float64Array(N), Y1 = new Float64Array(N), L1 = new Float64Array(N), Y2 = new Float64Array(N), L2 = new Float64Array(N);
  for (const [alt, f, kalan] of sira) {
    if (alt >= s1) break; const g = don(f), m0 = H === 12 ? f : 0;
    for (let i = 0; i < H; i++) {
      const o = i * 20 + g(i), kat = i % 2 === 0 ? 3 : 1, sinir = s1 - kalan[i + 1]; Y1.fill(1e9); L1.fill(-1); Y2.fill(1e9); L2.fill(-1);
      for (let mo = 0; mo < 10; mo++) {
        if (!i && mo !== m0) continue; const v = mo * J;
        for (let j = 0; j < J; j++) {
          let a = 0, ka = m0, b2 = 1e9, kb = -1;
          if (i) {
            a = 1e9; ka = -1;
            for (let q = 0; q < J; q++) { const e = pen * (j - q) * (j - q); for (let z = 0; z < 2; z++) { const t = (z ? T2 : T1)[v + q] + e, k = (z ? K2 : K1)[v + q]; if (t >= b2) continue; if (k === ka) { if (t < a) a = t; } else if (t < a) { b2 = a; kb = ka; a = t; ka = k; } else { b2 = t; kb = k; } } }
          }
          if (a >= sinir) continue;
          for (let c = 0; c < 10; c++) {
            const w = A[(o + c) * J + j], d = ((mo + c * kat) % 10) * J + j; if (a + w >= sinir) continue;
            for (let z = 0; z < 2; z++) { const t = (z ? b2 : a) + w; if (t >= Y2[d] || t >= sinir) break; const k = (z ? kb : ka) * 10 + c; if (t < Y1[d]) { Y2[d] = Y1[d]; L2[d] = L1[d]; Y1[d] = t; L1[d] = k; } else { Y2[d] = t; L2[d] = k; } }
          }
        }
      }
      [T1, Y1] = [Y1, T1]; [K1, L1] = [L1, K1]; [T2, Y2] = [Y2, T2]; [K2, L2] = [L2, K2];
    }
    for (let j = 0; j < J; j++) for (let z = 0; z < 2; z++) { const t = (z ? T2 : T1)[j], k = (z ? K2 : K1)[j]; if (t >= s1 || k < 0) continue; if (k === k0) { if (t < s0) s0 = t; } else if (t < s0) { s1 = s0; k1 = k0; s0 = t; k0 = k; } else { s1 = t; k1 = k; } }
  }
  const son = [s0, k0, s1, k1];
  const kod = String(son[1]).padStart(H === 12 ? 13 : 8, "0"), k = H === 12 ? kod.slice(1) : kod, dz = H === 12 ? DIZI[+kod[0]] : "", yer = (i, c) => (i * 20 + (dz[i] === "G" && i < 6 ? 10 : 0) + c) * J;
  let v = null; const iz = []; for (let i = 0; i < H; i++) { const o = yer(i, +k[i]), y = new Float64Array(J), z = new Uint8Array(J); for (let j = 0; j < J; j++) { let e = v ? 1e9 : 0; if (v) for (let q = 0; q < J; q++) { const t = v[q] + pen * (j - q) ** 2; if (t < e) { e = t; z[j] = q; } } y[j] = e + A[o + j]; } iz.push(z); v = y; }
  let j = v.reduce((a, x, i) => x < v[a] ? i : a, 0); const yol = []; for (let i = H - 1; i >= 0; i--) { yol.unshift(j); j = iz[i][j]; }
  const T = new Float32Array(H * 20); for (let i = 0; i < H; i++) for (let c = 0; c < 20; c++) { let e = 1e9; for (let q = 0; q < J; q++) e = Math.min(e, A[(i * 20 + c) * J + q] + pen * (q - yol[i]) ** 2); T[i * 20 + c] = e; }
  return { kod, t: son[0], fark: son[2] - son[0], T, J: yol };
}
function sabUydur(X, Y, W, d) {   // ağırlıklı en küçük kareler, derece d
  const k = d + 1, M = Array.from({ length: k }, () => new Float64Array(k + 1));
  X.forEach((x, i) => { for (let a = 0; a < k; a++) { for (let b = 0; b < k; b++) M[a][b] += W[i] * x ** (a + b); M[a][k] += W[i] * Y[i] * x ** a; } });
  for (let a = 0; a < k; a++) { let p = a; for (let b = a + 1; b < k; b++) if (Math.abs(M[b][a]) > Math.abs(M[p][a])) p = b; [M[a], M[p]] = [M[p], M[a]]; for (let b = 0; b < k; b++) if (b !== a) { const c = M[b][a] / M[a][a]; for (let e = a; e <= k; e++) M[b][e] -= c * M[a][e]; } }
  return M.map((r, i) => r[k] / r[i]);
}
/* isaret -1: beyaz çizgili, koyu zeminli barkod. */
function sablonEan(g, W, H, b, isaret = 1) {
  const L0 = b.u1 - b.u0, yuk = Math.max(8, b.v1 - b.v0), pay = 0.16 * L0, topl = L0 + 2 * pay, m0 = L0 / 100, adim = Math.max(0.5, m0 / 3), n = Math.floor(topl / adim), ca0 = Math.cos(b.aci), sa0 = Math.sin(b.aci), um = (b.u0 + b.u1) / 2, m1 = m0 / adim, nisan = b.nisan === undefined ? H / 2 * ca0 - W / 2 * sa0 : b.nisan;
  const cek = (vo, yari, ei) => {
    const xm = um * ca0 - vo * sa0, ym = um * sa0 + vo * ca0, t = b.aci + ei, ca = Math.cos(t), sa = Math.sin(t), p = new Float32Array(n);
    serit(g, W, H, ca, sa, xm * ca + ym * sa - topl / 2, -xm * sa + ym * ca, n, adim, yari, 1, p); if (isaret < 0) for (let i = 0; i < n; i++) p[i] = 255 - p[i]; return p;
  };
  // Kalın şeritler: yer bulma. Eğim satırlar boyunca doğrusal değişir (ortanca tabanlı doğru).
  const K = 5, dv = yuk / K, kalin = [], eg = [];
  for (let s = 0; s < K; s++) { const vo = b.v0 + dv * (s + 0.5), yari = Math.max(3, Math.min(14, dv * 0.45)); kalin.push({ vo, yari, ei: sabYon(g, W, H, b, vo, yari, L0, m0) }); }
  for (let i = 0; i < K; i++) for (let j = i + 1; j < K; j++) eg.push((kalin[j].ei - kalin[i].ei) / (kalin[j].vo - kalin[i].vo));
  const egim = eg.sort((x, y) => x - y)[eg.length >> 1], vm = (b.v0 + b.v1) / 2, sb = kalin.map(q => q.ei - egim * (q.vo - vm)).sort((x, y) => x - y)[K >> 1], ei = v => sb + egim * (v - vm);
  for (const q of kalin) { q.p = cek(q.vo, q.yari, ei(q.vo)); q.d = sabTurev(q.p, n, m1); q.o = sabOlcu(q.p, n, m1); }
  const hiz = sabHizala(kalin, n, m1), yollar = sabAra(kalin, hiz, n, 7 * m1 * 0.55, 7 * m1 * 1.75, 7 * m1), son = [];
  const IN = Math.max(4, Math.min(18, Math.floor(yuk / 7))), ince = [];
  for (let i = 0; i < IN; i++) { const vo = b.v0 + yuk * (i + 0.5) / IN, p = cek(vo, Math.max(2, yuk / IN * 0.5), ei(vo)); ince.push({ p, vo, s: Math.max(-0.5, Math.min(K - 0.5, (vo - b.v0) / dv - 0.5)), o: sabOlcu(p, n, m1) }); }
  const tart = y => {
    const { hane } = y, yarim = hane / 2, h = new Float32Array(NOKTA), hh = ince.map(() => new Float32Array(hane * NOKTA)), EE = ince.map(() => new Float32Array(hane)), m = y.en.reduce((a, v) => a + v, 0) / hane / 7;
    const al = (q, i, ek) => { const a = hiz.yer(y.bas[i], q.s) + ek, w = hiz.yer(y.bas[i] + y.en[i], q.s) + ek - a; return [a, w, q.o.C[Math.max(0, Math.min(q.o.C.length - 1, ((2 * a + w) / 8) | 0))]]; };
    const puanla = (S, ters, T, at = 1) => {   // T verilirse oylar toplanır
      let top = 0;
      for (let s = at >> 1; s < IN; s += at) for (let i = 0; i < hane; i++) {
        const ki = ters ? hane - 1 - i : i, sol = i < yarim, a = sol ? 0 : 20, z = sol ? (hane === 12 ? 20 : 10) : 30, C = ince[s].kon[ki], s2 = sabS2(ince[s].o.gur, C), E = EE[s][ki]; let en = 1e9;
        for (let c = a; c < z; c++) { const v = sabHata(hh[s], ki * NOKTA, E, C, s2, S, c, ters); if (T) T[i * 20 + c - a] += v; if (v < en) en = v; }
        top += en;
      }
      return top / hane / IN;
    };
    const doldur = kay => { for (let s = 0; s < IN; s++) { ince[s].kon = ince[s].kon || new Float32Array(12); for (let i = 0; i < hane; i++) { const [a, w, C] = al(ince[s], i, kay ? kay[s][i] : 0); ince[s].kon[i] = C; EE[s][i] = sabOrnek(ince[s].p, n, a, w, hh[s], i * NOKTA); } } };
    doldur(null);
    let en = null; const bak = (yonler, SL, at) => { const l = []; for (const ters of yonler) for (const S of SL) l.push({ t: puanla(S, ters, null, at), S, ters }); l.sort((a, b) => a.t - b.t); en = l[0]; return l; };
    bak(y.ters === undefined ? [false, true] : [y.ters], SAB_ILK, 2);
    // Her ince şeritte rakamlar küçük kaymalarla yerine oturur; komşu rakamlar birlikte kayar
    const J = 9, ad = 0.2 * m, kay = ince.map(q => {
      const iz = []; let onceki = null;
      for (let i = 0; i < hane; i++) {
        const ki = en.ters ? hane - 1 - i : i, sol = ki < yarim, a0 = sol ? 0 : 20, z0 = sol ? (hane === 12 ? 20 : 10) : 30, c = new Float32Array(J);
        for (let j = 0; j < J; j++) { const [a, w, C] = al(q, i, (j - 4) * ad), E = sabOrnek(q.p, n, a, w, h, 0), s2 = sabS2(q.o.gur, C); let e = 1e9; for (let k = a0; k < z0; k++) { const v = sabHata(h, 0, E, C, s2, en.S, k, en.ters); if (v < e) e = v; } c[j] = e + 0.05 * (j - 4) ** 2; }
        if (onceki) { const yy = new Float32Array(J), z = new Uint8Array(J); for (let j = 0; j < J; j++) { let e = 1e9; for (let k = 0; k < J; k++) { const v = onceki[k] + 0.9 * (j - k) ** 2; if (v < e) { e = v; z[j] = k; } } yy[j] = e + c[j]; } iz.push(z); onceki = yy; } else onceki = c;
      }
      let j = onceki.reduce((a, v, i) => v < onceki[a] ? i : a, 0); const r = [j]; for (let a = iz.length - 1; a >= 0; a--) { j = iz[a][j]; r.unshift(j); }
      return r.map(v => (v - 4) * ad);
    });
    doldur(kay); let l = bak([en.ters], SAB_ILK, 1);
    { // Çizgilerin gerçek siyahlığı: ince çizgili yerde kontrast olduğundan az ölçülür, 7 ile 1, 8 ile 2 karışır. Tutan rakamların kazancından düzeltilir.
      const T = new Float32Array(hane * 20); puanla(en.S, en.ters, T); const kod = kodSec(T, hane).kod, kk = hane === 12 ? kod.slice(1) : kod, dz = hane === 12 ? DIZI[+kod[0]] : "", KZ = [];
      for (let s = 0; s < IN; s++) for (let i = 0; i < hane; i++) {
        const ki = en.ters ? hane - 1 - i : i, sol = i < yarim, c = (sol ? (dz[i] === "G" ? 10 : 0) : 20) + +kk[i], a = c * NOKTA; let r = 0;   // ters duran rakamda şablon ters okunur
        for (let q = 0; q < NOKTA; q++) r += hh[s][ki * NOKTA + (en.ters ? NOKTA - 1 - q : q)] * en.S.T[a + q];
        const E = EE[s][ki]; KZ.push([s, ki, r / en.S.boy[c], E > 0 ? r * r / E : 0]);
      }
      const ye = ince.map(() => new Float32Array(hane));
      for (let s = 0; s < IN; s++) for (let i = 0; i < hane; i++) { const v = KZ.filter(k => Math.abs(k[0] - s) <= 1 && Math.abs(k[1] - i) <= KOM && k[3] > 0.6).map(k => k[2]).sort((x, y) => x - y); ye[s][i] = v.length >= 5 ? v[v.length >> 1] : 0; }
      for (let s = 0; s < IN; s++) for (let i = 0; i < hane; i++) if (ye[s][i]) ince[s].kon[i] = Math.max(0.6 * ince[s].kon[i], Math.min(2.2 * ince[s].kon[i], ye[s][i]));
      GAL = GAL2; GUS = GUS2; l = bak([en.ters], SABLONLAR, 1);
    }
    // Son söz: rakamlar yarım modül kadar kayarak yarışır (7878 yarım modül kayınca 1212 gibi görünür), bütün bulanıklık seçenekleri birlikte tartılır.
    const JJ = 9, obek = new Map(), sec = []; for (const q of l) if (q.ters === en.ters) { const r_ = parseFloat(q.S.ad.slice(1)), ob = q.S.ad[0] + (r_ < 0.9 ? 0 : r_ < 1.5 ? 1 : 2); if ((obek.get(ob) || 0) < 2 && sec.length < SECS) { obek.set(ob, (obek.get(ob) || 0) + 1); sec.push(q); } }
    const AA = sec.map(() => new Float32Array(hane * 20 * JJ));
    for (let s = 0; s < IN; s++) for (let i = 0; i < hane; i++) {
      const ki = en.ters ? hane - 1 - i : i, sol = i < yarim, a = sol ? 0 : 20, z = sol ? (hane === 12 ? 20 : 10) : 30, C = ince[s].kon[ki], s2 = sabS2(ince[s].o.gur, C);
      for (let j = 0; j < JJ; j++) { const [x, w] = al(ince[s], ki, kay[s][ki] + (j - 4) * KAD * m), E = sabOrnek(ince[s].p, n, x, w, h, 0); for (let q = 0; q < sec.length; q++) for (let c = a; c < z; c++) AA[q][(i * 20 + c - a) * JJ + j] += sabHata(h, 0, E, C, s2, sec[q].S, c, en.ters); }
    }
    const rr = sec.map((_, no) => ({ ...kodKay(AA[no], hane, JJ, KPEN * IN), no })).sort((x, y) => x.t - y.t), r0 = rr[0]; let fark = 1e9;
    for (const r of rr) fark = Math.min(fark, (r.kod === r0.kod ? r.t + r.fark : r.t) - r0.t);
    // Şerit şerit uyum: bölgeye alttaki/üstteki ürünün barkodu da girmiş olabilir. Nişana en yakın çizgili şeritler bu kodu desteklemeli.
    const kk = hane === 12 ? r0.kod.slice(1) : r0.kod, dz = hane === 12 ? DIZI[+r0.kod[0]] : "", S0 = sec[r0.no].S, C0 = ince.map(q => { let e = 0; for (let i = 0; i < hane; i++) e += Math.sqrt(EE[ince.indexOf(q)][i]); return e / hane; }), Cs = C0.slice().sort((a, b) => a - b)[IN * 0.7 | 0];
    const uyum = ince.map((q, s) => { let e = 0; for (let i = 0; i < hane; i++) { const ki = en.ters ? hane - 1 - i : i, c = (i < yarim ? (dz[i] === "G" ? 10 : 0) : 20) + +kk[i], C = q.kon[ki], [x, w] = al(q, ki, kay[s][ki] + (r0.J[i] - 4) * KAD * m); e += sabHata(h, 0, sabOrnek(q.p, n, x, w, h, 0), C, sabS2(q.o.gur, C), S0, c, en.ters); } return e / hane; });
    const yakin = ince.map((q, s) => s).filter(s => C0[s] > 0.6 * Cs).sort((a, b) => Math.abs(ince[a].vo - nisan) - Math.abs(ince[b].vo - nisan)).slice(0, 3), ort0 = r0.t / hane / IN;
    // Uymayan şerit fiyat etiketi ya da yazı da olabilir; komşu barkod sayılması için onun da sık çizgili olması gerekir.
    const cz = new Uint8Array(n), sik = s => { dengele(ince[s].p, n, Math.round(16 * m), cz, 0); const a = Math.max(0, hiz.yer(y.bas[0], ince[s].s) | 0), z = Math.min(n, hiz.yer(y.bas[hane - 1] + y.en[hane - 1], ince[s].s) | 0); return z - a > 20 ? kenarlar(cz, a, z - a, 34).length : 0; };
    const komsu = yakin.filter(s => uyum[s] > ort0 + 3 && sik(s) >= (hane === 12 ? 26 : 19)).length >= 2;
    const iyi = { komsu, uyum, kod: r0.kod, fark: fark / IN, ort: r0.t / hane / IN, serit: IN, T: r0.T, hane, ters: en.ters, kn: [0, 0], J: r0.J, bas: y.bas, en: y.en };
    for (let s = 0; s < IN; s++) { const p = ince[s].p; for (const yn of [0, 1]) { const w = yn ? y.en[hane - 1] / 7 : y.en[0] / 7, x0 = yn ? y.bas[hane - 1] + y.en[hane - 1] + 3 * w : y.bas[0] - 3 * w; let lo = 1e9, hi = -1e9; for (let k = 1; k <= 5; k += 0.34) { let x = hiz.yer(x0 + (yn ? k : -k) * w, ince[s].s); x = Math.max(0, Math.min(n - 1, x)) | 0; if (p[x] < lo) lo = p[x]; if (p[x] > hi) hi = p[x]; } iyi.kn[yn] += (hi - lo) / ince[s].kon[yn ? hane - 1 : 0] / IN; } }
    GAL = 0.45; GUS = 1.3;
    return iyi;
  };
  /* Rakam yerlerine düzgün bir eğri (3. derece) oturtulur: kavis ve yamukluk buna uyar, yanlış yerleşim uymaz. */
  const duzelt = (y, r) => {
    const H = y.hane, U = i => (i - (H - 1) / 2) * 7 + (i >= H / 2 ? 2.5 : -2.5), N = 1 / (H * 3.5 + 2.5), kk = H === 12 ? r.kod.slice(1) : r.kod, dz = H === 12 ? DIZI[+r.kod[0]] : "";
    const X = [], Y = [], Q = []; for (let i = 0; i < H; i++) { const ki = r.ters ? H - 1 - i : i, m = y.en[ki] / 7; X.push(U(ki) * N); Y.push(y.bas[ki] + y.en[ki] / 2 + (r.J[i] - 4) * KAD * m); const c = r.T[i * 20 + (dz[i] === "G" && i < 6 ? 10 : 0) + +kk[i]] / r.serit; Q.push(1 / (1 + (c / 3) ** 2)); }
    let W = Q.slice(), a; for (let tur = 0; tur < 4; tur++) { a = sabUydur(X, Y, W, 3); W = X.map((x, i) => Q[i] / (1 + ((Y[i] - (a[0] + x * (a[1] + x * (a[2] + x * a[3])))) / (0.35 * m1)) ** 2)); }
    const f = u => { const x = u * N; return a[0] + x * (a[1] + x * (a[2] + x * a[3])); }, bas = [], en = []; for (let i = 0; i < H; i++) { bas.push(f(U(i) - 3.5)); en.push(f(U(i) + 3.5) - bas[i]); }
    return en.some(v => !(v > 7 * m1 * 0.45 && v < 7 * m1 * 1.9)) || bas[0] < 0 || bas[H - 1] + en[H - 1] >= n ? null : { hane: H, t: y.t, bas, en, duz: 1, ters: r.ters };
  };
  for (const y of yollar) {
    const r = tart(y), d = duzelt(y, r); son.push(r); if (d) son.push(tart(d));
    const k = sabKarar(son); if (k.kod.length === 13 && k.guven >= 8 && k.ort < 4 && k.enaz > 1) return k;   // açıkça okundu, öteki yerleşimlere bakmaya gerek yok
  }
  return son.length ? sabKarar(son) : null;
}
/* Yerleşimlerin en iyisi. guven: ikinci olası kodla aradaki fark; başka yerleşim neredeyse aynı derecede iyiyse düşer.
   guclu: iki karede aynı çıkarsa (ya da ürün listesindeyse) kabul edilir. zayif: yalnızca ürün listesindeyse kabul edilir. */
function sabKarar(son) {
  for (const r of son) {
    const n = r.hane, L = r.en.map(Math.log), X = L.map((_, i) => (i - (n - 1) / 2) / n), a = sabUydur(X, L, X.map(() => 1), 2);
    const dal = Math.sqrt(X.reduce((t, x, i) => t + (L[i] - a[0] - x * (a[1] + x * a[2])) ** 2, 0) / n);   // rakam genişlikleri düzgün değişmeli
    r.kenar = Math.max(...r.kn); r.puan = r.ort + 20 * dal + (n === 8 ? 0.8 + 3 * Math.max(0, r.kenar - 0.35) : 0); [r.enaz, r.enc] = rakamPayi(r.kod, r.T, n).map(v => v / r.serit);
  }
  const b = son.reduce((x, y) => y.puan < x.puan ? y : x); let ara = 1e9; for (const r of son) if (r.kod !== b.kod) ara = Math.min(ara, r.puan - b.puan);
  const g = b.guven = b.fark + Math.min(0, (ara - 0.6) * 4), uzun = b.hane === 12;
  b.guclu = uzun ? g >= 6 && b.enaz >= -0.2 && b.enc <= 11.5 : g >= 7.5 && b.enaz >= 0.3 && b.enc <= 9 && b.kenar < 0.35;
  if (b.komsu) b.guclu = false;
  b.zayif = b.guclu || !b.komsu && ( (uzun ? g >= 3.5 && b.enaz >= -1.5 : g >= 6 && b.kenar < 0.5));
  return b;
}
if (typeof module !== "undefined") module.exports = { sablonEan };
