/* Zor barkod işçisi (Web Worker): hızlı okuyucu yarım saniyede okuyamazsa aynı karelere burada, onunla aynı anda bakılır (barkod-sablon.js, barkod-egri.js).
   Yırtık, silik, ıslak, çizilmiş, parlak, buruşuk, çok eğik, çift görünen ve beyaz çizgili barkodlar içindir. Kamerayı ve hızlı okuyucuyu bekletmez. */
importScripts("barkod-derin.js" + self.location.search, "barkod-sablon.js" + self.location.search, "barkod-egri.js" + self.location.search);
let sira = 0, liste = { 8: listeHazirla([], 8), 13: listeHazirla([], 13) };   // ürün listesindeki barkodlar
function listeHazirla(l, n) {   // yer: her barkodun rakam puanı tablosundaki hücreleri
  const H = n === 8 ? 8 : 12, yer = new Uint8Array(l.length * H);
  l.forEach((k, q) => { const dz = n === 13 ? DIZI[+k[0]] : ""; for (let i = 0; i < H; i++) yer[q * H + i] = i * 20 + (i < 6 && dz[i] === "G" ? 10 : 0) + +k[i + (n === 13 ? 1 : 0)]; });
  return { l, yer, H };
}

/* Beyaz çizgili (ters renkli) barkod mu? Barkodun hemen dışı normalde beyaz, ters renklide çizgi araları kadar koyudur.
   0: pek değil (dört karede bir denenir), 1: olabilir (sırayla denenir), 2: büyük olasılıkla (önce ters denenir). */
function tersOlasiligi(g, W, H, b) {
  const en = b.u1 - b.u0, p = new Float32Array(Math.ceil(en * 1.3)), yer = z => (z + 0.15) * en | 0;
  serit(g, W, H, Math.cos(b.aci), Math.sin(b.aci), b.u0 - 0.15 * en, (b.v0 + b.v1) / 2, p.length, 1, Math.max(2, (b.v1 - b.v0) / 4), 2, p);
  const ic = p.slice(yer(0.05), yer(0.95)).sort(), koyu = ic[ic.length * 0.05 | 0], acik = ic[ic.length * 0.95 | 0];
  const ort = (a, z) => { const d = p.slice(yer(a), yer(z)); return (d.reduce((t, x) => t + x, 0) / d.length - koyu) / (acik - koyu + 1); };
  if (Math.max(ort(-0.05, -0.02), ort(1.02, 1.05)) >= 0.86) return 0;
  return Math.min(ort(-0.035, -0.01), ort(1.01, 1.035)) < 0.08 ? 2 : 1;
}

/* Açıkça okunamayan barkod yalnız ürün listesinden seçilir. Listedeki en uygun kod, listedeki ikinciden açık farkla iyi olmalı (fark) ve bütün kodlar arasındaki
   en iyiden neredeyse kötü olmamalı (geri). Ayrıca her rakamı görüntüde gerçekten desteklenmeli (kanıt: rakamın puanı, öteki rakamların ortancasından ne kadar iyi):
   etiketle kapanmış rakamlar listeden tahmin edilirse, listede olmayan ürün benzer barkodlu komşusu sanılır. Tek rakam kapalıysa onu sağlama hanesi belirler. */
function listedenSec(r) {
  if (r.yol !== "sablon" && r.serit < 2) return null;   // tek şerit bozuksa benzer barkodlu başka ürünü seçtirir
  const { l, yer, H } = liste[r.kod.length], n = r.serit, T = r.T; let a = 1e9, b = 1e9, en = -1;
  for (let q = 0, p = 0; q < l.length; q++, p += H) { let t = 0; for (let i = 0; i < H; i++) t += T[yer[p + i]]; if (t < a) { b = a; a = t; en = q; } else if (t < b) b = t; }
  if (en < 0) return null;
  if (H === 8 && l[en] !== r.kod) return null;   // kısa barkodda sağlama zayıf: bulanık uzun barkod kısa sanılıp listeden benzeri seçilebilir
  const kanit = []; for (let i = 0; i < H; i++) { const o = i * 20, d = Array.from(T.slice(o, o + (H === 12 && i < 6 ? 20 : 10))).sort((x, y) => x - y); kanit.push((d[d.length >> 1] - T[yer[en * H + i]]) / n); }
  kanit.sort((x, y) => x - y);
  const fark = (b - a) / n / (H === 8 ? 1.5 : 1), geri = (a - kodSec(T, H).t * H / 12) / n;
  if (r.yol === "sablon" && r.zayif && l[en] === r.kod && fark >= 6) return r.kod;
  return geri <= 1 && (fark >= 4 && kanit[0] >= 0.5 && kanit[2] >= 1.5 || fark >= 8 && kanit[0] >= -0.2 && kanit[1] >= 2.5) ? l[en] : null;
}
/* guclu: ürün listede olmasa da iki karede aynı çıkarsa kabul edilir. Güçlü sonuçlar birbirini tutmuyorsa hiçbiri kullanılmaz. */
function karar(adaylar) {
  const uygun = adaylar.filter(r => !r.yanda && !r.komsu), guclu = uygun.filter(r => r.yol === "sablon" ? r.guclu : seritKesin(r));
  if (guclu.length) return guclu.every(r => r.kod === guclu[0].kod) ? { kod: guclu[0].kod, guclu: true } : null;
  const l = uygun.map(listedenSec).filter(Boolean);
  return l.length && l.every(k => k === l[0]) ? { kod: l[0], guclu: false } : null;
}

onmessage = ({ data }) => {
  if (data.liste) {
    const l = { 8: [], 13: [] };
    for (const k of data.liste) if (/^\d{6,13}$/.test(k)) { const n = k.length <= 8 ? 8 : 13; l[n].push(k.padStart(n, "0")); }
    liste = { 8: listeHazirla(l[8], 8), 13: listeHazirla(l[13], 13) };
    return;
  }
  let sonuc = null, engel = false;
  try {
    const p = new Uint8Array(data.piksel), { w, h } = data, g = new Uint8Array(w * h);
    for (let i = 0; i < g.length; i++) g[i] = p[i * 4 + 1];
    const bolgeler = bolgeBul(g, w, h), { b, yer } = nisandaki(bolgeler, w, h);
    if (b) {
      const konum = nisanUzagi(b, w, h);
      const [x, y] = yer(b, (b.v0 + b.v1) / 2);
      if (Math.abs(x) < 0.38 && Math.abs(y) < 0.34) {
        const o = tersOlasiligi(g, w, h, b), ters = o === 2 ? sira % 3 !== 2 : o === 1 ? sira % 2 === 1 : sira % 4 === 3; sira++;
        const r = karar(zorCoz(g, w, h, b, ters));
        if (r) sonuc = { text: r.kod, format: r.kod.length === 8 ? "EAN8" : "EAN13", guclu: r.guclu, doku: dokuPuani(bolgeler, w, h), uzak: konum.uzak / (data.buyut || 1) };
      }
      engel = !sonuc && konum.belirgin && !konum.uzak;
    }
  } catch (e) { /* bu kare çözülemedi */ }
  postMessage({ no: data.no, sonuc, engel });
};
