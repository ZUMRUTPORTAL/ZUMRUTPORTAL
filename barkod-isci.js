/* Barkod çözücü (Web Worker): ağır iş burada yapılır, ekran donmaz. ZBar motoru yerel dosyadan yüklenir. */
importScripts("vendor/zbar-wasm-0.11.0/index.js");
zbarWasm.setModuleArgs({ locateFile: ad => new URL("vendor/zbar-wasm-0.11.0/" + ad, self.location.href).href });
const TURLER = ["EAN13", "EAN8", "UPCA", "UPCE", "CODE128", "CODE39", "I25"];
const hazir = zbarWasm.scanImageData(new ImageData(8, 8));   // motoru önceden yükler
hazir.then(() => postMessage({ hazir: true }), e => postMessage({ hata: String(e) }));

onmessage = async ({ data }) => {
  let sonuc = null;
  try {
    const r = await zbarWasm.scanImageData(new ImageData(new Uint8ClampedArray(data.piksel), data.w, data.h));
    for (const s of r) {
      const format = s.typeName.replace("ZBAR_", "");
      if (TURLER.includes(format)) { sonuc = { text: s.decode(), format }; break; }
    }
  } catch (e) { /* bu kare çözülemedi */ }
  postMessage({ no: data.no, sonuc });
};
