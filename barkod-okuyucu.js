/* Kamera ile barkod okuma: Full HD görüntü + ZBar (Worker) + varsa telefonun kendi okuyucusu. */
class BarkodOkuyucu {
  constructor(id) {
    this.kutu = document.getElementById(id);
    this.durdu = false;
    this.aday = "";
    this.adayZaman = 0;
  }

  /* okundu(metin): kabul edilen her okuma. secenek.listede(metin): ürün listesinde var mı. secenek.beklet(): true iken okuma durur.
     secenek.cekildi(): son okunan ürün kameranın önünden çekilince bir kez çağrılır (aynı ürün hemen yeniden okutulabilsin).
     secenek.qr: yalnızca QR kod okur.
     Kamera açıldıysa true, açılırken durdurulduysa false döner; açılamazsa hata fırlatır. */
  async start(okundu, secenek = {}) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Bu tarayıcı kamerayı desteklemiyor (site https ile açılmalı).");
    // Çözünürlük istenmezse tarayıcı 640x480 verir; ince barkod çizgileri kaybolur.
    this.qr = !!secenek.qr;
    const kayitli = BarkodOkuyucu.kayitliKamera();
    this.akis = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        ...(kayitli ? { deviceId: { ideal: kayitli } } : { facingMode: { ideal: "environment" } }),
        width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 }
      }
    });
    if (this.durdu) { this._akisKapat(); return false; }
    const v = this.video = document.createElement("video");
    v.muted = true;
    v.playsInline = true;
    v.setAttribute("playsinline", "");
    v.srcObject = this.akis;
    const nisan = document.createElement("div");
    nisan.className = "barkod-nisan";
    this.ipucu = document.createElement("div");
    this.ipucu.className = "barkod-ipucu";
    this.kutu.replaceChildren(v, nisan, this.ipucu);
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

  static kayitliKamera() { try { return localStorage.getItem("zumrut_kamera") || ""; } catch (e) { return ""; } }

  /* Telefondaki arka kameralar. Bazı telefonlar yakına netlemeyen geniş açılı kamerayı açar; kullanıcı diğerine geçebilir. */
  async arkaKameralar() {
    const l = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === "videoinput" && d.deviceId);
    const arka = l.filter(d => !/front|ön |önde|user|selfie/i.test(d.label));
    // iPhone'da çoklu kamera yakına gelince kendiliğinden yakın odaklı merceğe geçer; "Diğer Kamera" önce onu dener.
    const coklu = d => /triple|üçlü|dual wide|çift geniş/i.test(d.label) ? 0 : 1;
    return arka.length ? arka.sort((a, b) => coklu(a) - coklu(b)) : l;
  }

  /* Sıradaki kamerayı seçip hatırlar; yeni kamera bir sonraki start() ile açılır. */
  async siradakiKamera() {
    const l = await this.arkaKameralar(), simdiki = this.akis?.getVideoTracks()[0]?.getSettings().deviceId;
    const yeni = l[(l.findIndex(d => d.deviceId === simdiki) + 1) % l.length];
    if (yeni) try { localStorage.setItem("zumrut_kamera", yeni.deviceId); } catch (e) {}
  }

  _ipucuYaz(m) { if (this.ipucu && this.ipucu.textContent !== m) this.ipucu.textContent = m; }

  async _cozuculeriHazirla() {
    if ("BarcodeDetector" in window) {
      try {
        const var_ = await BarcodeDetector.getSupportedFormats();
        const f = (this.qr ? ["qr_code"] : ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf"]).filter(x => var_.includes(x));
        if (f.includes(this.qr ? "qr_code" : "ean_13")) this.yerel = new BarcodeDetector({ formats: f });
      } catch (e) {}
    }
    try {
      await new Promise((tamam, hata) => {
        const w = this.isci = new Worker("barkod-isci.js?v=20261226-4");
        w.onerror = () => hata(new Error("Barkod okuyucu dosyaları yüklenemedi. İnterneti kontrol edip tekrar deneyin."));
        w.onmessage = ({ data }) => {
          if (data.hazir) tamam();
          else if (data.hata) hata(new Error(data.hata));
          else if (this.bekleyen?.no === data.no) { if (data.doku !== undefined) this.doku = data.doku; this.bekleyen.coz(data.sonuc); this.bekleyen = null; }
        };
        this.iptal = tamam;   // stop() yükleme sürerken çağrılırsa beklemede kalmasın
      });
    } catch (e) {
      this.isci?.terminate();
      this.isci = null;
      if (!this.yerel) throw e;
    }
  }

  _isciyeSor(tuval, g, tur) {
    if (!this.isci) return null;
    const d = g.getImageData(0, 0, tuval.width, tuval.height).data, p = d.buffer;
    if (tur === "tam") this._isikOlc(d);
    if (tur === "tam" || tur === "derin") this._kucult(d, tuval.width, tuval.height);
    const no = this.no = (this.no || 0) + 1;
    return new Promise(coz => {
      this.bekleyen = { no, coz };
      this.isci.postMessage({ no, piksel: p, w: tuval.width, h: tuval.height, derin: tur === "derin" ? this.derinNo = (this.derinNo || 0) + 1 : 0, qr: this.qr }, [p]);
    });
  }

  /* Görüntünün ortalama parlaklığı; karanlık uyarısı için. */
  _isikOlc(d) {
    let t = 0, n = 0;
    for (let i = 1; i < d.length; i += 4004) { t += d[i]; n++; }
    this.isik = t / n;
  }

  /* Görüntünün 16x12'lik özeti. Netlik bozulsa da değişmez, ürün çekilince değişir. */
  _kucult(d, w, h) {
    const z = new Float32Array(192), bw = w / 16, bh = h / 12; let t = 0, k = 0;
    for (let b = 0; b < 12; b++) for (let a = 0; a < 16; a++) {
      let s = 0;
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) s += d[(((b + (y + 0.5) / 8) * bh | 0) * w + ((a + (x + 0.5) / 8) * bw | 0)) * 4 + 1];
      t += z[b * 16 + a] = s / 64;
    }
    for (let i = 0; i < 192; i++) { z[i] -= t / 192; k += z[i] * z[i]; }
    k = Math.sqrt(k) || 1;
    for (let i = 0; i < 192; i++) z[i] /= k;
    this.ozet = z;
  }

  /* Okunan ürün kameranın önünden çekildi mi? Barkod görünmüyor VE görüntü değişmiş olmalı; art arda iki kare doğrular. */
  _cekildiMi(tur, s) {
    if (!this.okunanOzet) return false;
    if (s) { this.bosKare = 0; if (s.text === this.okunanMetin) this.okunanOzet = this.ozet; return false; }
    if (tur !== "derin") return false;
    let b = 0; for (let i = 0; i < 192; i++) b += this.ozet[i] * this.okunanOzet[i];
    this.bosKare = !this.doku && b < 0.75 ? (this.bosKare || 0) + 1 : 0;
    if (this.bosKare < 2) return false;
    this.okunanOzet = null; this.bosKare = 0;
    return true;
  }

  /* Ekranda görünen alanı tuvale çizer. tam: tüm alan, orta2/orta3: ortası büyütülmüş (küçük, uzak veya karanlıkta kalan barkod),
     capraz: 45° döndürülmüş, derin: tüm alan; işçi barkodun yerini bulup bulanıklığı giderir. */
  _kareCiz(tuval, g, tur) {
    const v = this.video;
    const oran = v.clientWidth && v.clientHeight ? v.clientWidth / v.clientHeight : 4 / 3;
    let sw = Math.min(v.videoWidth, v.videoHeight * oran), sh = sw / oran;
    const buyut = { orta2: 2, orta3: 3 }[tur] || 1;
    sw /= buyut;
    sh /= buyut;
    const olcek = Math.min(buyut, 1440 / sw);
    const w = Math.round(sw * olcek), h = Math.round(sh * olcek);
    const yan = Math.ceil(Math.hypot(w, h));
    const capraz = tur === "capraz";
    tuval.width = capraz ? yan : w;
    tuval.height = capraz ? yan : h;
    g.imageSmoothingQuality = "high";
    g.fillStyle = "#fff";
    g.fillRect(0, 0, tuval.width, tuval.height);
    g.translate(tuval.width / 2, tuval.height / 2);
    if (capraz) g.rotate(Math.PI / 4);
    g.drawImage(v, (v.videoWidth - sw) / 2, (v.videoHeight - sh) / 2, sw, sh, -w / 2, -h / 2, w, h);
  }

  async _dongu(okundu, { listede = () => false, beklet = () => false, cekildi = () => {} }) {
    const tuval = document.createElement("canvas");
    const g = tuval.getContext("2d", { willReadFrequently: true });
    const turlar = this.qr ? ["tam", "orta2"] : ["tam", "derin", "orta2", "derin", "capraz", "derin", "orta3", "derin"];
    let sonOkuma = Date.now();
    for (let i = 0; !this.durdu; i++) {
      await new Promise(r => setTimeout(r, 30));
      if (this.durdu) return;
      if (beklet() || !this.video.videoWidth || document.hidden) { sonOkuma = Date.now(); continue; }
      try {
        const tur = this.okunanOzet && !this.qr ? ["tam", "derin"][i % 2] : turlar[i % turlar.length];   // okumadan sonra ürünün çekilmesi izlenir
        this._kareCiz(tuval, g, tur);
        let s = null;
        if (this.yerel && tur !== "derin") {
          const r = await this.yerel.detect(tuval).catch(() => []);
          const uzaklik = ({ boundingBox: b }) => Math.hypot(b.x + b.width / 2 - tuval.width / 2, b.y + b.height / 2 - tuval.height / 2);
          if (r.length) {
            const k = r.reduce((a, b) => uzaklik(b) < uzaklik(a) ? b : a);
            s = { text: k.rawValue, format: k.format };
          }
        }
        if (!s) s = await this._isciyeSor(tuval, g, tur);
        if (this._cekildiMi(tur, s)) cekildi();
        const bos = Date.now() - sonOkuma;
        this._ipucuYaz(bos < 2500 ? "" : this.isik < 45 ? "🔦 Ortam karanlık, feneri açın"
          : bos < 6000 ? "" : bos < 12000 ? "Barkodu çerçeveye alın, 10-20 cm uzakta sabit tutun"
          : "Hâlâ okunmadıysa biraz uzaklaşın veya “Diğer Kamera”yı deneyin");
        if (s && !this.durdu && !beklet() && this._guvenilir(s, listede)) {
          sonOkuma = Date.now();
          this.okunanMetin = s.text;
          this.okunanOzet = this.ozet;
          okundu(s.text);
        }
      } catch (e) { console.warn("Barkod karesi işlenemedi:", e); }
    }
  }

  /* Sağlama haneli ve listede olan barkod hemen kabul edilir; diğerleri art arda iki kez aynı okunmalı (yanlış okumayı önler). */
  _guvenilir({ text, format, net }, listede) {
    const f = String(format).toLowerCase().replace(/[^a-z0-9]/g, "");
    if ((f === "itf" || f === "i25") && text.length !== 14) return false;   // yarım okunan koli barkodu
    if (f.startsWith("qr")) return true;   // QR kodun kendi hata denetimi var
    if (/^(ean|upc)/.test(f) && listede(text)) return true;
    if (net && !/^(ean13|upca)$/.test(f)) return false;   // netleştirilmiş görüntüde kısa kodlar yanlış çıkabilir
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
