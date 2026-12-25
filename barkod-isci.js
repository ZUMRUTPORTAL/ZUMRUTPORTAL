/* Barkod çözücü (Web Worker): ağır iş burada yapılır, ekran donmaz. ZBar motoru yerel dosyadan yüklenir. */
const TURLER = ["EAN13", "EAN8", "UPCA", "UPCE", "CODE128", "CODE39", "I25"];
importScripts("vendor/zbar-wasm-0.11.0/index.js");
try { importScripts("barkod-derin.js" + self.location.search); } catch (e) {}   // yüklenemezse normal okuma sürer
zbarWasm.setModuleArgs({ locateFile: ad => new URL("vendor/zbar-wasm-0.11.0/" + ad, self.location.href).href });
const hazir = zbarWasm.scanImageData(new ImageData(8, 8));   // motoru önceden yükler
hazir.then(() => postMessage({ hazir: true }), e => postMessage({ hata: String(e) }));

/* Karede birden çok barkod varsa nişanın ortasına en yakın olan alınır. */
onmessage = async ({ data }) => {
  let sonuc = null, enYakin = Infinity;
  try {
    const p = new Uint8ClampedArray(data.piksel);
    const { w, h } = data;
    if (data.derin) {   // bulanık, titrek, karanlık veya yandan görünen EAN-13
      if (typeof derinEan !== "function") return postMessage({ no: data.no, sonuc });
      const g = new Uint8Array(w * h);
      for (let i = 0; i < g.length; i++) g[i] = p[i * 4 + 1];
      const r = derinEan(g, w, h, { serit: 9, yari: 8, nsr: data.derin % 2 ? 0.003 : 0.012 }, performance.now());
      if (r) sonuc = { text: r.kod, format: "EAN13", net: true };
      return postMessage({ no: data.no, sonuc, doku: derinEan.doku });
    }
    const r = await zbarWasm.scanImageData(new ImageData(p, w, h));
    for (const s of r) {
      const format = s.typeName.replace("ZBAR_", "");
      if (!(data.qr ? format === "QRCODE" : TURLER.includes(format))) continue;
      const n = s.points.length || 1;
      const x = s.points.reduce((t, k) => t + k.x, 0) / n / w - 0.5, y = s.points.reduce((t, k) => t + k.y, 0) / n / h - 0.5;
      const uzaklik = Math.hypot(x, y);
      if (uzaklik < enYakin) { enYakin = uzaklik; sonuc = { text: s.decode(), format }; }
    }
  } catch (e) { /* bu kare çözülemedi */ }
  postMessage({ no: data.no, sonuc });
};
