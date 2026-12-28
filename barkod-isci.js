/* Barkod çözücü (Web Worker): ağır iş burada yapılır, ekran donmaz.
   EAN/UPC barkodda son sözü barkod-derin.js söyler; ZBar bulanık görüntüde aynı yanlış kodu tekrar tekrar verebildiği için
   (telefonun kendi okuyucusu gibi) yalnızca teyit sayılır. QR, Code 128, Code 39 ve koli barkodunu ZBar okur. */
const TURLER = ["CODE128", "CODE39", "I25"], EAN = ["EAN13", "EAN8", "UPCA"];
importScripts("vendor/zbar-wasm-0.11.0/index.js", "barkod-derin.js" + self.location.search);
zbarWasm.setModuleArgs({ locateFile: ad => new URL("vendor/zbar-wasm-0.11.0/" + ad, self.location.href).href });
const hazir = zbarWasm.scanImageData(new ImageData(8, 8));   // motoru önceden yükler
hazir.then(() => postMessage({ hazir: true }), e => postMessage({ hata: String(e) }));

/* Karede birden çok barkod varsa nişanın ortasına en yakın olan alınır.
   data.tur: karenin çizim türü, data.ipucu: telefonun kendi okuyucusunun bulduğu EAN. */
onmessage = async ({ data }) => {
  let sonuc = null, enYakin = Infinity, doku, engel = false, boy = null;
  try {
    const p = new Uint8ClampedArray(data.piksel), { w, h, tur, qr } = data, ipucu = data.ipucu ? [data.ipucu] : [];
    const eanYaz = r => { sonuc = { text: r.kod, format: r.kod.length === 8 ? "EAN8" : "EAN13" }; };
    const derin = !qr && tur !== "capraz";   // derin çözüm her açıyı kendisi bulur, döndürülmüş kareye gerek yok
    if (derin) {
      const g = new Uint8Array(w * h);
      for (let i = 0; i < g.length; i++) g[i] = p[i * 4 + 1];
      if (tur === "izle") return postMessage({ no: data.no, sonuc, doku: dokuPuani(bolgeBul(g, w, h), w, h) });
      self.sira = (self.sira || 0) + 1;
      const r = derinEan(g, w, h, { serit: 9, yari: 8, nsr: self.sira % 2 ? 0.003 : 0.012 }, performance.now());
      if (tur === "tam" || tur === "derin") doku = derinEan.doku;
      if (r) eanYaz(r);
    }
    if (!sonuc && tur !== "derin" && !data.ipucu) for (const s of await zbarWasm.scanImageData(new ImageData(p, w, h))) {
      const format = s.typeName.replace("ZBAR_", "");
      if (!qr && EAN.includes(format)) { ipucu.push(s.decode()); continue; }
      if (!(qr ? format === "QRCODE" : TURLER.includes(format))) continue;
      const n = s.points.length || 1;
      const uzaklik = Math.hypot(s.points.reduce((t, k) => t + k.x, 0) / n / w - 0.5, s.points.reduce((t, k) => t + k.y, 0) / n / h - 0.5);
      if (uzaklik < enYakin) { enYakin = uzaklik; sonuc = { text: s.decode(), format }; }
    }
    if (derin && !sonuc && ipucu.length) { const r = derinTeyit(ipucu); if (r) eanYaz(r); }
    // Okunan barkod nişanın dışında mı, ya da nişanın üstünde okunamayan bir barkod mu var? (barkod-okuyucu.js yandaki ürünü bununla ayırır)
    const konum = derin && derinEan.konum;
    if (konum && sonuc && /^EAN/.test(sonuc.format)) sonuc.uzak = konum.uzak / ({ orta2: 2, orta3: 3 }[tur] || 1);
    if (derin && derinEan.boy) boy = { ...derinEan.boy, w, h };
    engel = !!konum && !sonuc && konum.belirgin && !konum.uzak;
  } catch (e) { /* bu kare çözülemedi */ }
  postMessage({ no: data.no, sonuc, doku, engel, boy });
};
