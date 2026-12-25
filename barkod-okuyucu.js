/* Kamera ile barkod okuma: Full HD görüntü + ZBar (Worker) + varsa telefonun kendi okuyucusu. */
class BarkodOkuyucu {
  constructor(id) {
    this.kutu = document.getElementById(id);
    this.durdu = false;
    this.aday = "";
    this.adayZaman = 0;
  }

  /* okundu(metin): kabul edilen her okuma. secenek.listede(metin): ürün listesinde var mı. secenek.beklet(): true iken okuma durur.
     Kamera açıldıysa true, açılırken durdurulduysa false döner; açılamazsa hata fırlatır. */
  async start(okundu, secenek = {}) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Bu tarayıcı kamerayı desteklemiyor (site https ile açılmalı).");
    // Çözünürlük istenmezse tarayıcı 640x480 verir; ince barkod çizgileri kaybolur.
    this.akis = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }
    });
    if (this.durdu) { this._akisKapat(); return false; }
    const v = this.video = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.setAttribute("playsinline", "");
    v.srcObject = this.akis;
    const nisan = document.createElement("div");
    nisan.className = "barkod-nisan";
    this.kutu.replaceChildren(v, nisan);
    try {
      await v.play();
      if (this.durdu) return false;
      await this._cozuculeriHazirla();
    } catch (e) {
      if (this.durdu) return false;
      await this.stop();
      this.clear();
      throw e;
    }
    if (this.durdu) return false;
    this._dongu(okundu, secenek);
    return true;
  }

  async _cozuculeriHazirla() {
    if ("BarcodeDetector" in window) {
      try {
        const var_ = await BarcodeDetector.getSupportedFormats();
        const f = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf"].filter(x => var_.includes(x));
        if (f.includes("ean_13")) this.yerel = new BarcodeDetector({ formats: f });
      } catch (e) {}
    }
    try {
      await new Promise((tamam, hata) => {
        const w = this.isci = new Worker("barkod-isci.js");
        w.onerror = () => hata(new Error("Barkod okuyucu dosyaları yüklenemedi. İnterneti kontrol edip tekrar deneyin."));
        w.onmessage = ({ data }) => {
          if (data.hazir) tamam();
          else if (data.hata) hata(new Error(data.hata));
          else if (this.bekleyen?.no === data.no) { this.bekleyen.coz(data.sonuc); this.bekleyen = null; }
        };
        this.iptal = tamam;   // stop() yükleme sürerken çağrılırsa beklemede kalmasın
      });
    } catch (e) {
      this.isci?.terminate();
      this.isci = null;
      if (!this.yerel) throw e;
    }
  }

  _isciyeSor(tuval, g) {
    if (!this.isci) return null;
    const p = g.getImageData(0, 0, tuval.width, tuval.height).data.buffer;
    const no = this.no = (this.no || 0) + 1;
    return new Promise(coz => {
      this.bekleyen = { no, coz };
      this.isci.postMessage({ no, piksel: p, w: tuval.width, h: tuval.height }, [p]);
    });
  }

  /* Ekranda görünen alanı tuvale çizer. tur 0: tam alan, 1: ortası 2 kat büyük (küçük/uzak barkod), 2: 45° döndürülmüş (çapraz barkod). */
  _kareCiz(tuval, g, tur) {
    const v = this.video;
    const oran = v.clientWidth && v.clientHeight ? v.clientWidth / v.clientHeight : 4 / 3;
    let sw = Math.min(v.videoWidth, v.videoHeight * oran), sh = sw / oran;
    if (tur === 1) { sw /= 2; sh /= 2; }
    const olcek = tur === 1 ? Math.min(2, 1440 / sw) : Math.min(1, 1440 / sw);
    const w = Math.round(sw * olcek), h = Math.round(sh * olcek);
    const yan = Math.ceil(Math.hypot(w, h));
    tuval.width = tur === 2 ? yan : w;
    tuval.height = tur === 2 ? yan : h;
    g.imageSmoothingQuality = "high";
    g.fillStyle = "#fff";
    g.fillRect(0, 0, tuval.width, tuval.height);
    g.translate(tuval.width / 2, tuval.height / 2);
    if (tur === 2) g.rotate(Math.PI / 4);
    g.drawImage(v, (v.videoWidth - sw) / 2, (v.videoHeight - sh) / 2, sw, sh, -w / 2, -h / 2, w, h);
  }

  async _dongu(okundu, { listede = () => false, beklet = () => false }) {
    const tuval = document.createElement("canvas");
    const g = tuval.getContext("2d", { willReadFrequently: true });
    for (let i = 0; !this.durdu; i++) {
      await new Promise(r => setTimeout(r, 30));
      if (this.durdu) return;
      if (beklet() || !this.video.videoWidth || document.hidden) continue;
      try {
        this._kareCiz(tuval, g, i % 3);
        let s = null;
        if (this.yerel) {
          const r = await this.yerel.detect(tuval).catch(() => []);
          if (r.length) s = { text: r[0].rawValue, format: r[0].format };
        }
        if (!s) s = await this._isciyeSor(tuval, g);
        if (s && !this.durdu && !beklet() && this._guvenilir(s, listede)) okundu(s.text);
      } catch (e) { console.warn("Barkod karesi işlenemedi:", e); }
    }
  }

  /* Sağlama haneli ve listede olan barkod hemen kabul edilir; diğerleri art arda iki kez aynı okunmalı (yanlış okumayı önler). */
  _guvenilir({ text, format }, listede) {
    const f = String(format).toLowerCase().replace(/[^a-z0-9]/g, "");
    if ((f === "itf" || f === "i25") && text.length !== 14) return false;   // yarım okunan koli barkodu
    if (/^(ean|upc)/.test(f) && listede(text)) return true;
    const n = Date.now(), ayni = text === this.aday && n - this.adayZaman < 1500;
    this.aday = text;
    this.adayZaman = n;
    return ayni;
  }

  _akisKapat() { this.akis?.getTracks().forEach(t => t.stop()); }

  async stop() {
    this.durdu = true;
    this.iptal?.();
    this.bekleyen?.coz(null);
    this.bekleyen = null;
    this.isci?.terminate();
    this.isci = null;
    this._akisKapat();
  }

  clear() { this.kutu.replaceChildren(); }
}
