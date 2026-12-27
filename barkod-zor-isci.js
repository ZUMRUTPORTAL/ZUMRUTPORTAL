/* Zor barkod işçisi (Web Worker): hızlı okuyucu bir saniye içinde okuyamazsa barkod-sablon.js aynı karelere burada, onunla aynı anda bakar.
   Yırtık, silik, ıslak, çizilmiş, parlak ve beyaz çizgili barkodlar içindir. Kamerayı ve hızlı okuyucuyu bekletmez. */
importScripts("barkod-derin.js" + self.location.search, "barkod-sablon.js" + self.location.search);
let sira = 0, liste = { 8: [], 13: [] };   // liste: ürün listesindeki barkodlar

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

/* Açıkça okunamayan kod yalnız ürün listesindeyse kullanılır; ama listedeki benzer bir barkod (aynı firmanın başka ürünü) da
   neredeyse o kadar uyuyorsa hangisi olduğu bilinemez, okunmaz. */
function listedenKesin(r) {
  const n = r.kod.length, bas = n === 13 ? 1 : 0, tutar = k => {
    let t = 0; const dz = n === 13 ? DIZI[+k[0]] : "";
    for (let i = 0; i < r.hane; i++) t += r.T[i * 20 + (dz[i] === "G" && i < 6 ? 10 : 0) + +k[i + bas]];
    return t / r.serit;
  };
  const en = tutar(r.kod); let var_ = false;
  for (const k of liste[n]) if (k === r.kod) var_ = true; else if (tutar(k) - en < 6) return false;
  return var_;
}

onmessage = ({ data }) => {
  if (data.liste) {
    liste = { 8: [], 13: [] };
    for (const k of data.liste) if (/^\d{6,13}$/.test(k)) { const n = k.length <= 8 ? 8 : 13; liste[n].push(k.padStart(n, "0")); }
    return;
  }
  let sonuc = null;
  try {
    const p = new Uint8Array(data.piksel), { w, h } = data, g = new Uint8Array(w * h);
    for (let i = 0; i < g.length; i++) g[i] = p[i * 4 + 1];
    const bolgeler = bolgeBul(g, w, h), { b, yer } = nisandaki(bolgeler, w, h);
    if (b) {
      const [x, y] = yer(b, (b.v0 + b.v1) / 2);
      if (Math.abs(x) < 0.38 && Math.abs(y) < 0.34) {
        const o = tersOlasiligi(g, w, h, b), ters = o === 2 ? sira % 3 !== 2 : o === 1 ? sira % 2 === 1 : sira % 4 === 3; sira++;
        const r = sablonEan(g, w, h, b, ters ? -1 : 1);
        if (r && (r.guclu || r.zayif && listedenKesin(r))) sonuc = { text: r.kod, format: r.kod.length === 8 ? "EAN8" : "EAN13", guclu: r.guclu, doku: dokuPuani(bolgeler, w, h) };
      }
    }
  } catch (e) { /* bu kare çözülemedi */ }
  postMessage({ no: data.no, sonuc });
};
