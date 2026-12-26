/* Barkod çözücü (Web Worker): ağır iş burada yapılır, ekran donmaz. ZBar motoru yerel dosyadan yüklenir. */
const TURLER = ["EAN13", "EAN8", "UPCA", "UPCE", "CODE128", "CODE39", "I25"];
importScripts("vendor/zbar-wasm-0.11.0/index.js");
zbarWasm.setModuleArgs({ locateFile: ad => new URL("vendor/zbar-wasm-0.11.0/" + ad, self.location.href).href });
const hazir = zbarWasm.scanImageData(new ImageData(8, 8));   // motoru önceden yükler
hazir.then(() => postMessage({ hazir: true }), e => postMessage({ hata: String(e) }));

/* Bulanık çizgileri netleştirir: 8 komşu satırın ortalaması kumlanmayı siler, ardından çizgilere dik yönde keskinleştirilir.
   yon "x": yatay duran barkod, "y": dikey duran barkod (görüntü yan çevrilerek okunur). */
function netlestir(p, W, H, yon) {
  const SATIR = 8, R = 8, GUC = 6;   // R: 2 kat büyütülmüş satırda, gerçek görüntüde 4 piksel
  const en = yon === "y" ? H : W, boy = Math.floor((yon === "y" ? W : H) / SATIR), w = en * 2;
  const cikti = new Uint8Array(w * boy), ham = new Float32Array(en), s = new Float32Array(w);
  for (let j = 0; j < boy; j++) {
    ham.fill(0);
    for (let a = 0; a < SATIR; a++)
      for (let i = 0, n = j * SATIR + a; i < en; i++) ham[i] += p[(yon === "y" ? i * W + n : n * W + i) * 4 + 1];
    let enAz = Infinity, enCok = -Infinity, t = 0;
    for (let i = 0; i < w; i++) {
      const x = i >> 1;
      const v = s[i] = (i & 1 ? (ham[x] + ham[Math.min(en - 1, x + 1)]) / 2 : ham[x]) / SATIR;
      if (v < enAz) enAz = v;
      if (v > enCok) enCok = v;
    }
    const kat = enCok - enAz > 8 ? 230 / (enCok - enAz) : 1;
    for (let i = -R; i <= R; i++) t += s[Math.max(0, i)];
    for (let i = 0; i < w; i++) {
      cikti[j * w + i] = Math.max(0, Math.min(255, (s[i] + GUC * (s[i] - t / (2 * R + 1)) - enAz) * kat + 12));
      t += s[Math.min(w - 1, i + R + 1)] - s[Math.max(0, i - R)];
    }
  }
  return { cikti, w, h: boy };
}

/* Karede birden çok barkod varsa nişanın ortasına en yakın olan alınır. */
onmessage = async ({ data }) => {
  let sonuc = null, enYakin = Infinity;
  try {
    const p = new Uint8ClampedArray(data.piksel);
    let { w, h } = data, r;
    if (data.net) {
      const n = netlestir(p, w, h, data.net);
      w = n.w; h = n.h;
      r = await zbarWasm.scanGrayBuffer(n.cikti.buffer, w, h);
    } else r = await zbarWasm.scanImageData(new ImageData(p, w, h));
    for (const s of r) {
      const format = s.typeName.replace("ZBAR_", "");
      if (!(data.qr ? format === "QRCODE" : TURLER.includes(format))) continue;
      const n = s.points.length || 1;
      const x = s.points.reduce((t, k) => t + k.x, 0) / n / w - 0.5, y = s.points.reduce((t, k) => t + k.y, 0) / n / h - 0.5;
      const uzaklik = Math.hypot(x, y);
      if (uzaklik < enYakin) { enYakin = uzaklik; sonuc = { text: s.decode(), format, net: !!data.net }; }
    }
  } catch (e) { /* bu kare çözülemedi */ }
  postMessage({ no: data.no, sonuc });
};
