/* Kamera ile barkod okuma: Full HD görüntü + hızlı işçi (barkod-isci.js) + varsa telefonun kendi okuyucusu + bozuk barkodlar için zor işçi (barkod-zor-isci.js). */
const BUYUT = { orta2: 2, orta3: 3 };   // karenin ortası kaç kat büyütülür
class BarkodOkuyucu {
  constructor(id) {
    this.kutu = document.getElementById(id);
    this.durdu = false;
    this.aday = "";
    this.adayZaman = 0;
  }

  /* okundu(metin): kabul edilen her okuma. secenek.listede(metin): ürün listesinde var mı. secenek.beklet(): true iken okuma durur.
     secenek.cekildi(): son okunan ürün kameranın önünden çekilince bir kez çağrılır (aynı ürün hemen yeniden okutulabilsin).
     secenek.liste(): ürün listesindeki barkodlar; bozuk barkod çözülürken benzerleriyle karıştırılmasın diye bakılır.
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
      await this._cozuculeriHazirla(secenek.liste ? secenek.liste() : []);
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

  /* Sayım sırasında ekran kararmasın. Sekme gizlenince tarayıcı kilidi bırakır; dönünce yeniden alınır. */
  _ekraniAcikTut() {
    if (this.uyanik || !navigator.wakeLock) return;
    this.uyanik = true;
    navigator.wakeLock.request("screen").then(k => {
      if (this.durdu) { k.release(); return; }
      this.ekranKilidi = k;
      k.addEventListener("release", () => { this.uyanik = false; });
    }).catch(() => {});
  }

  _ipucuYaz(m) { if (this.ipucu && this.ipucu.textContent !== m) this.ipucu.textContent = m; }

  /* Bozuk barkod işçisi. Yüklenemezse okuma onsuz sürer. */
  _zorHazirla(liste) {
    if (this.qr) return;
    try {
      const w = this.zor = new Worker("barkod-zor-isci.js?v=20261231-6");
      w.onerror = () => { w.terminate(); this.zor = null; };
      w.onmessage = ({ data }) => { this.zorBas = 0; if (data.engel) this._engelYaz(); this.zorSonuc = data.sonuc && { ...data.sonuc, zaman: data.no, ozet: this.zorOzet }; };
      w.postMessage({ liste });
    } catch (e) { this.zor = null; }
  }

  async _cozuculeriHazirla(liste) {
    this._zorHazirla(liste);
    if ("BarcodeDetector" in window) {
      try {
        const var_ = await BarcodeDetector.getSupportedFormats();
        const f = (this.qr ? ["qr_code"] : ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf"]).filter(x => var_.includes(x));
        if (f.includes(this.qr ? "qr_code" : "ean_13")) this.yerel = new BarcodeDetector({ formats: f });
      } catch (e) {}
    }
    try {
      await new Promise((tamam, hata) => {
        const w = this.isci = new Worker("barkod-isci.js?v=20261231-6");
        w.onerror = () => hata(new Error("Barkod okuyucu dosyaları yüklenemedi. İnterneti kontrol edip tekrar deneyin."));
        w.onmessage = ({ data }) => {
          if (data.hazir) tamam();
          else if (data.hata) hata(new Error(data.hata));
          else if (this.bekleyen?.no === data.no) { this.doku = data.doku; if (data.engel) this._engelYaz(); this._boyYaz(data.boy, this.bekleyen.tur); this.bekleyen.coz(data.sonuc); this.bekleyen = null; }
        };
        this.iptal = tamam;   // stop() yükleme sürerken çağrılırsa beklemede kalmasın
      });
    } catch (e) {
      this.isci?.terminate();
      this.isci = null;
      if (!this.yerel) throw e;
    }
  }

  _isciyeSor(tuval, g, tur, ipucu) {
    if (!this.isci) return null;
    const d = g.getImageData(0, 0, tuval.width, tuval.height).data, p = d.buffer;
    if (tur === "tam") this._isikOlc(d);
    if (tur === "tam" || tur === "derin" || tur === "izle") this._kucult(d, tuval.width, tuval.height);
    this._zoraVer(p, tuval.width, tuval.height, tur);
    const no = this.no = (this.no || 0) + 1;
    return new Promise(coz => {
      this.bekleyen = { no, coz, tur };
      this.isci.postMessage({ no, piksel: p, w: tuval.width, h: tuval.height, tur, ipucu, qr: this.qr }, [p]);
    });
  }

  /* Bir süredir okunamayan kare zor işçiye de gider; o çalışırken hızlı okuyucu sürer. */
  _zoraVer(p, w, h, tur) {
    if (!this.zor || this.zorBas || this.qr || !(this._uzakta() ? ["orta2", "orta3"] : ["tam", "derin", "orta2"]).includes(tur)) return;
    if (Date.now() - this.sonOkuma < (this.okunanOzet ? 2000 : 600)) return;
    this.zorBas = Date.now();
    this.zorOzet = this.ozet;
    const k = p.slice(0);
    this.zor.postMessage({ no: this.zorBas, piksel: k, w, h, buyut: BUYUT[tur] || 1 }, [k]);
  }

  /* Yandaki ürün okunmasın: nişan (ekranın ortası) okunan barkodun üstünde ya da hemen dibinde olmalı. Az önce nişanın üstünde okunamayan
     başka bir barkod görüldüyse (engel) tam üstünde olması istenir. uzak: nişanın barkoda uzaklığı, görüntü boyuna oranla. */
  _engelYaz() { const n = Date.now(); this.engeller = (this.engeller || []).filter(t => n - t < 1500).concat(n); }
  _yandaMi(s) {
    if (!(s.uzak > 0.015)) return false;
    const n = Date.now();
    return s.uzak > 0.04 || (this.engeller || []).filter(t => n - t < 1500).length > 1;
  }

  /* Nişandaki barkodun ekrandaki boyu (işçiden). modul: en ince çizginin kamera pikseli cinsinden kalınlığı; 1,9'un altı uzaktır, 6'nın üstünde telefonların çoğu netleyemez. */
  _boyYaz(b, tur) {
    if (!b) return;
    const buyut = BUYUT[tur] || 1, en = b.en / b.w / buyut, once = this._boy() || {};
    this.boy = { zaman: Date.now(), en, modul: en * this.gorunenEn / 95, x: b.x / buyut, y: b.y / buyut, tasan: b.tasan && buyut === 1, parlak: b.parlak, sik: b.sik };
    // Yakındaki barkodun bir parçası da küçük görünebilir: uzaktakinin yüksekliği azdır ve çizgileri sıktır
    this.boy.uzak = (buyut === 1 || b.sik) && this.boy.modul < 1.9 && b.yuk / b.w / buyut * this.gorunenEn < 150 && !b.tasan ? (once.uzak || 0) + 1 : 0;
    this.boy.sigmaz = this.boy.tasan ? (once.sigmaz || 0) + 1 : buyut > 1 ? once.sigmaz : 0;
  }
  _boy() { return this.boy && Date.now() - this.boy.zaman < 900 ? this.boy : null; }
  _uzakta() { return !this.qr && !!this._boy()?.uzak; }

  /* Uzaktaki barkod için kamera kendiliğinden yakınlaşır (destekleyen telefonda), barkod kaybolunca ya da ekrana sığmayınca eski haline döner.
     Okunan ürün hâlâ kameranın önündeyken kıpırdamaz: görüntü değişince ürün çekildi sanılır, aynı ürün ikinci kez sayılırdı. */
  _yakinlas() {
    const n = Date.now(), b = this._boy(), t = this.akis?.getVideoTracks()[0];
    if (b?.sik || this.okunanOzet) this.barkodVardi = n;
    if (this.qr || this.zoomYok || this.zoomSuruyor || this.okunanOzet || !t || n - (this.zoomZaman || 0) < 900) return;
    const c = t.getCapabilities?.().zoom, z = t.getSettings?.().zoom || 1;
    if (!(c?.max > z * 1.2) && !this.zoomIlk) { this.zoomYok = !c; return; }
    // Yakınlaşınca 6 saniyede bir şey okunmadıysa da döner: ambalajdaki yazı ya da desen barkod sanılmış olabilir
    const bosuna = this.zoomIlk && n - Math.max(this.zoomZaman, this.sonOkuma) > 6000;
    if (this.zoomIlk && (n - this.barkodVardi > 1500 || b?.sigmaz || bosuna)) { const ilk = this.zoomIlk; this.zoomIlk = 0; this.zoomBekle = bosuna ? n + 4000 : 0; this._zoomYap(t, ilk); return; }
    if (!b || b.uzak < 2 || n - this.sonOkuma < 500 || n < (this.zoomBekle || 0)) return;
    // Barkod ekranın yarısını kaplasın ama kenardan taşmasın; ilk halinin en çok 4 katı
    const ilk = this.zoomIlk || z, hedef = Math.min(c.max, ilk * 4, z * Math.min(0.5 / b.en, 0.46 / (Math.max(Math.abs(b.x), Math.abs(b.y)) + b.en / 2)));
    if (hedef < z * 1.2) return;
    this.zoomIlk = ilk;
    this._zoomYap(t, hedef);
  }
  async _zoomYap(t, zoom) {
    const s = t.getSettings?.() || {};
    this.zoomSuruyor = true;
    try { await t.applyConstraints({ advanced: [{ zoom, ...(s.torch ? { torch: true } : {}), ...(s.focusMode ? { focusMode: s.focusMode } : {}) }] }); } catch (e) { this.zoomYok = true; }
    this.zoomZaman = Date.now();
    this.zoomSuruyor = false;
    this.boy = null;   // eski görüntünün boyu
  }

  /* Barkodun boyuna göre hemen söylenecek söz; yoksa "". */
  _boySozu(bos) {
    const b = this._boy();
    if (!b || this.okunanOzet || bos < 800) return "";
    if (b.sigmaz > 1) return "↔️ Biraz uzaklaştırın, barkod ekrana sığmıyor";
    if (b.parlak) return "✨ Parlama var, hafif yana eğin";
    if (b.modul > 6 && bos > 1500) return "↔️ Biraz uzaklaştırın, kamera bu kadar yakını netleyemiyor";
    if (b.uzak > 2 && bos > 1500 && !this.zoomSuruyor && Date.now() - (this.zoomZaman || 0) > 1500) return "🔎 Biraz yaklaştırın, barkod küçük görünüyor";
    return "";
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

  /* Okunan ürün kameranın önünden çekildi mi? Barkod dokusu kaybolmuş VE görüntü değişmiş olmalı; art arda iki kare doğrular.
     Zor okunan (silik, yırtık) barkodun dokusu zayıftır: önündeki ürün ikinci kez sayılmasın diye daha kesin kanıt istenir. */
  _cekildiMi(tur, s) {
    if (!this.okunanOzet) return false;
    if (s && s.text === this.okunanMetin) {
      this.bosKare = 0;
      this.okunanOzet = this.ozet;
      if (this.doku) this.okunanDoku = Math.max(this.okunanDoku, this.doku);
      return false;
    }
    if (this.doku === undefined) return false;
    let b = 0; for (let i = 0; i < 192; i++) b += this.ozet[i] * this.okunanOzet[i];
    const esik = Math.max(2, Math.min(6, 0.4 * (this.okunanDoku || 12))) * (tur === "izle" ? 0.5 : 1);   // küçük karede doku puanı yarıya iner
    this.bosKare = !s && this.doku < esik && b < (this.okunanZor ? 0.7 : 0.8) ? (this.bosKare || 0) + 1 : 0;
    if (this.bosKare < (this.okunanZor ? 4 : 2)) return false;
    this.okunanOzet = null;
    return true;
  }

  /* Ekranda görünen alanı tuvale çizer. tam: tüm alan, orta2/orta3: ortası büyütülmüş (küçük, uzak veya karanlıkta kalan barkod),
     capraz: 45° döndürülmüş, derin: tüm alan; işçi barkodun yerini bulup bulanıklığı giderir,
     izle: tüm alan, küçük; okunmaz, yalnızca barkodun hâlâ orada olup olmadığına bakılır. */
  _kareCiz(tuval, g, tur) {
    const v = this.video;
    const oran = v.clientWidth && v.clientHeight ? v.clientWidth / v.clientHeight : 4 / 3;
    let sw = Math.min(v.videoWidth, v.videoHeight * oran), sh = sw / oran;
    const buyut = BUYUT[tur] || 1;
    this.gorunenEn = sw;
    sw /= buyut;
    sh /= buyut;
    const olcek = Math.min(buyut, (tur === "izle" ? 720 : tur === "derin" && this.yavas ? 1080 : 1440) / sw);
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
    const turlar = this.qr ? ["tam", "orta2"] : ["tam", "derin", "orta2", "derin", "capraz", "orta3"], uzakTurlar = ["orta2", "orta3", "tam", "orta2", "orta3", "capraz"];
    this.sonOkuma = Date.now();
    for (let i = 0; !this.durdu; i++) {
      await new Promise(r => setTimeout(r, 30));
      if (this.durdu) return;
      if (beklet() || !this.video.videoWidth || document.hidden) { this.sonOkuma = Date.now(); this.zorSonuc = this.zorAday = null; continue; }
      this._ekraniAcikTut();
      if (this.akis?.getVideoTracks()[0]?.readyState === "ended") { this._ipucuYaz("Kamera bağlantısı kesildi. Kamerayı durdurup yeniden başlatın"); continue; }
      if (this.video.paused) { this.video.play().catch(() => {}); continue; }   // arama ya da başka uygulamadan dönünce görüntü donuk kalmasın
      try {
        const tur = this.okunanOzet && !this.qr ? ["izle", "izle", "derin", "izle", "izle", "tam"][i % 6] : (this._uzakta() ? uzakTurlar : turlar)[i % turlar.length];   // okumadan sonra ürünün çekilmesi izlenir
        const bas = performance.now();
        this._kareCiz(tuval, g, tur);
        this.doku = undefined;
        let s = null, ipucu;
        if (this.yerel && tur !== "derin" && tur !== "izle") {
          const r = await this.yerel.detect(tuval).catch(() => []);
          const uzaklik = ({ boundingBox: b }) => Math.hypot(b.x + b.width / 2 - tuval.width / 2, b.y + b.height / 2 - tuval.height / 2);
          if (r.length) {
            const k = r.reduce((a, b) => uzaklik(b) < uzaklik(a) ? b : a);
            // Telefonun okuduğu EAN/UPC işçide doğrulanır; diğer türler doğrudan alınır.
            if (this.isci && /^(ean_13|ean_8|upc_a)$/.test(k.format)) ipucu = k.rawValue;
            else s = { text: k.rawValue, format: k.format };
          }
        }
        if (!s) s = await this._isciyeSor(tuval, g, tur, ipucu);
        if (tur === "derin") {   // yavaş telefonda ağır kareler küçültülür
          this.sure = (this.sure || 0) * 0.7 + (performance.now() - bas) * 0.3;
          this.yavas = this.sure > (this.yavas ? 90 : 160);
        }
        if (this._cekildiMi(tur, s)) { this.sonCekilme = Date.now(); cekildi(); }
        // Zor işçinin sonucu eski bir kareye aittir: o kareden sonra okuma olmuşsa, ürün çekilmişse ya da ürün hâlâ aynıysa kullanılmaz.
        const zor = this.zorSonuc;
        this.zorSonuc = null;
        if (!s && zor && zor.zaman > this.sonOkuma && zor.zaman > (this.sonCekilme || 0) && !(this.okunanOzet && zor.text === this.okunanMetin)) s = zor;
        if (s && this._yandaMi(s)) { s = null; this.yandaZaman = Date.now(); }
        this._yakinlas();
        const bos = Date.now() - this.sonOkuma, soz = this._boySozu(bos);
        this._ipucuYaz(Date.now() - this.yandaZaman < 1500 ? "🎯 Barkodu ekranın tam ortasına getirin" : soz ? soz : bos < 2500 ? "" : this.isik < 45 ? "🔦 Ortam karanlık, feneri açın"
          : bos < 6000 ? "" : bos < 12000 ? "Barkodu çerçeveye alın, 10-20 cm uzakta sabit tutun"
          : bos < 20000 ? "Hâlâ okunmadıysa biraz uzaklaşın, parlamasın diye hafif yana eğin"
          : "Okunmuyorsa barkodun altındaki rakamları elle yazın");
        if (s && !this.durdu && !beklet() && this._guvenilir(s, listede)) {
          this.sonOkuma = Date.now();
          this.zorAday = null;
          if (s.text !== this.okunanMetin || !this.okunanOzet) { this.okunanDoku = s.doku || 0; this.bosKare = 0; }
          this.okunanMetin = s.text;
          this.okunanZor = s.guclu !== undefined;
          this.okunanOzet = s.ozet || this.ozet;
          okundu(s.text);
        }
      } catch (e) { console.warn("Barkod karesi işlenemedi:", e); }
    }
  }

  /* İşçinin doğruladığı EAN listedeyse hemen, değilse art arda iki kez aynı okununca kabul edilir. Diğer türlerde hep iki kez gerekir. */
  _guvenilir({ text, format, guclu, zaman }, listede) {
    const f = String(format).toLowerCase().replace(/[^a-z0-9]/g, "");
    if (f.startsWith("qr")) return true;   // QR kodun kendi hata denetimi var
    if (f === "upce") return false;        // kısa kod, yarım görünen barkoddan yanlış üretilebiliyor
    if (f === "itf" || f === "i25") {      // koli barkodu: 14 hane ve sağlaması tutmalı
      if (!/^\d{14}$/.test(text) || [...text].reduce((t, c, i) => t + c * (i % 2 ? 1 : 3), 0) % 10) return false;
    }
    if (f === "code39" && !listede(text)) return false;   // sağlama hanesi yok
    if (guclu !== undefined) {             // zor işçi: listede yoksa iki ayrı karede, ikisinde de açık farkla aynı kod gerekir
      if (listede(text)) return true;
      if (!guclu) return false;
      const once = this.zorAday;
      this.zorAday = { text, zaman };
      return !!once && once.text === text && zaman - once.zaman < 6000;
    }
    if (/^ean/.test(f) && this.isci && listede(text)) return true;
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
    this.zor?.terminate();
    this.zor = null;
    this.ekranKilidi?.release().catch(() => {});
    this._akisKapat();
  }

  clear() { this.kutu.replaceChildren(); }
}
