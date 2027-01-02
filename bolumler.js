/* EKSİK ÜRÜN TAKİBİ, AŞAĞI KAT KONTROL ve SİGARA DEPOSU. firebase-cloud.js'ten sonra yüklenir; oturum, ürün listesi ve yardımcıları oradan kullanır.
   Firestore: eksikler, altKat, altFoto, eksikFoto (herkes okur/yazar), sigaraDepo + sigaraHareket (yalnız yönetici). Kurallar: firestore.rules */

const KURAL_YOK = "Bu bölüm henüz açılmadı: yeni güvenlik kuralları Firebase'e yapıştırılınca çalışacak.";
function bolumHatasi(e) { return e && e.code === "permission-denied" ? KURAL_YOK : hataMetni(e); }
function kisaZaman(ms) {
  if (!ms) return "şimdi";
  const t = new Date(ms), saat = t.toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  return tarihYmd(t) === tarihYmd(new Date()) ? "bugün " + saat : t.toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit" }) + " " + saat;
}

/* Bu bölümlerin kamerası. Telefonda iki kamera aynı anda açılamaz: önce Mal Alım kamerası kapanır. */
let bolumOkuyucu = null;
async function bolumKameraKapat() {
  const o = bolumOkuyucu;
  bolumOkuyucu = null;
  if (!o) return;
  try { await o.stop(); o.clear(); } catch (e) {}
  o.kutu.style.display = "none";
}
async function bolumKameraDegistir(kutuId, okundu, beklet) {
  if (bolumOkuyucu) { await bolumKameraKapat(); return; }
  const o = bolumOkuyucu = new BarkodOkuyucu(kutuId);   // beklemeden önce: hızlı çift dokunuş ikinci kamerayı açmasın
  await kameraKapat();
  if (bolumOkuyucu !== o) return;
  let son = "", sonZaman = 0;
  $(kutuId).style.display = "block";
  try {
    const acildi = await o.start(metin => {
      const b = barkodCoz(metin), n = Date.now();
      if (!b) return;
      // Kameranın önünde duran aynı ürün yeniden sorulmaz; ürün çekilince hemen okunur.
      if (b === son && n - sonZaman < 3000) { sonZaman = n; return; }
      son = b;
      sonZaman = n;
      bip();
      if (navigator.vibrate) navigator.vibrate(100);
      okundu(b);
    }, { listede: t => urunAdi(barkodCoz(t)) !== "", liste: () => Object.keys(urunler), beklet: beklet || (() => false), cekildi: () => { son = ""; } });
    if (!acildi || bolumOkuyucu !== o) return;
    surekliOdakDene("#" + kutuId);
    bolumKameraDugmeleri(o);
  } catch (e) {
    if (bolumOkuyucu === o) bolumOkuyucu = null;
    $(kutuId).style.display = "none";
    alert("Kamera açılamadı: " + e);
  }
}

/* Görüntünün üstünde fener ve kapat düğmeleri: depo ve aşağı kat karanlık olur. */
function bolumKameraDugmeleri(o) {
  const iz = o.akis.getVideoTracks()[0], var_ = iz.getCapabilities ? iz.getCapabilities() : null, kutu = document.createElement("div");
  const ekle = (yazi, ad, is) => { const d = document.createElement("button"); d.type = "button"; d.textContent = yazi; d.setAttribute("aria-label", ad); d.onclick = () => is(d); kutu.append(d); };
  kutu.className = "kamera-ust";
  if (!var_ || var_.torch) ekle("🔦 Fener", "Feneri aç ya da kapat", async d => {
    const ac = !d.classList.contains("acik");
    try { await iz.applyConstraints({ advanced: [{ torch: ac }] }); d.classList.toggle("acik", ac); } catch (e) { d.remove(); uyari("Bu telefonda fener kameradan açılamıyor", true); }
  });
  ekle("✕ Kapat", "Kamerayı kapat", () => bolumKameraKapat());
  o.kutu.append(kutu);
}

/* ---------- EKSİK ÜRÜN TAKİBİ ---------- */
let eksikler = [];            // açık, arabaya yüklenen ve yoldaki eksikler, canlı
let eksikBitenler = null;     // düğmeye basılınca bir kez yüklenir
let eksikFiltre = "";        // "yolda": ekran Transfer Süreci / Teslim Alma bölümüdür
let teslimGecmis = null, teslimSon = null;   // teslim alınanlar: düğmeye basılınca yüklenir; sonraki sayfanın başı
let teslimSube = "";         // o bölümde hangi şubeye gelenler
let eksikSecilen = null;      // öneriden ya da kameradan seçilen ürün {b, ad}
let eksikHata = "";

const eksikZaman = x => zamanMs(x.createdAt) || 9e15;   // sunucu saati gelene kadar en üstte
const eksikSonHareket = x => Math.max(zamanMs(x.createdAt), 0, zamanMs(x.gonderAt), zamanMs(x.anaAt), ...(x.cevaplar || []).map(c => +c.t || 0));
const otekiSube = id => SUBE_IDLERI.find(x => x !== id);
const eksikGorulenAnahtar = () => "zumrut_eksik_gorulen_" + aktifKullanici.id;
const eksikEkraniAcik = () => $("eksikEkrani").style.display === "block";

function eksikDinle() {
  let ilk = true;
  return db.collection("eksikler").where("durum", "in", ["acik", "yukleniyor", "yolda"]).onSnapshot(s => {
    const eski = new Map(eksikler.map(x => [x.id, x]));
    eksikHata = "";
    eksikler = s.docs.map(d => Object.assign({ id: d.id }, d.data())).sort((a, b) => eksikZaman(b) - eksikZaman(a));
    if (!ilk) eksikHaberVer(eski);
    ilk = false;
    eksikCiz();
  }, e => { eksikHata = bolumHatasi(e); eksikCiz(); });
}

// Uygulama açıkken başkasının yazdığı eksik ya da cevap, hangi ekranda olunursa olunsun üstte görünür.
function eksikHaberVer(eski) {
  if (!aktifKullanici) return;
  const yeni = eksikler.filter(x => !eski.has(x.id) && x.uid !== aktifKullanici.id && x.durum === "acik");
  const cevapli = eksikler.filter(x => {
    const e = eski.get(x.id), c = x.cevaplar || [];
    return e && c.length > (e.cevaplar || []).length && c[c.length - 1].uid !== aktifKullanici.id;
  });
  const giden = eksikler.find(x => x.durum === "yolda" && x.gonderenUid !== aktifKullanici.id && (eski.get(x.id) || {}).durum !== "yolda");
  if (giden) {
    const g = eksikler.filter(x => x.durum === "yolda" && arabaKimligi(x) === arabaKimligi(giden));
    bip(); uyari("🚚 Araba yola çıktı: " + arabaYonu(giden) + "\n" + kalemSayisi(g) + " kalem. Gelince Transfer Süreci'nden teslim alın", false, 5000); return;
  }
  if (!yeni.length && !cevapli.length) return;
  const c = cevapli.length && cevapli[0].cevaplar[cevapli[0].cevaplar.length - 1];
  bip();
  if (navigator.vibrate) navigator.vibrate(200);
  uyari(yeni.length > 1 ? "🛒 " + yeni.length + " yeni eksik yazıldı"
    : yeni.length ? "🛒 " + subeAdi(yeni[0].subeId) + " eksik yazdı:\n" + yeni[0].ad
    : "💬 " + c.ad + ": " + c.metin + "\n" + cevapli[0].ad, false, 5000);
}

function eksikRozetCiz() {
  if (!aktifKullanici) return;
  const son = eksikler.reduce((m, x) => Math.max(m, eksikSonHareket(x)), 0);
  if (eksikEkraniAcik() && son > Depo.oku(eksikGorulenAnahtar(), 0)) try { Depo.yaz(eksikGorulenAnahtar(), son); } catch (e) { /* gizli sekme */ }
  const gorulen = Depo.oku(eksikGorulenAnahtar(), 0);
  const say = durum => arabaGruplari(eksikler.filter(x => x.durum === durum)).length, yolda = say("yolda"), yuklenen = say("yukleniyor");
  const acik = eksikler.filter(x => x.durum === "acik").length;   // arabaya yüklenen ve gönderilen ürün eksik sayılmaz
  const yeni = eksikler.filter(x => {
    if (x.durum !== "acik") return false;
    const c = x.cevaplar || [], sahip = c.length ? c[c.length - 1].uid : x.uid;
    return eksikSonHareket(x) > gorulen && sahip !== aktifKullanici.id;
  }).length;
  const yazi = yeni ? yeni + " yeni" : acik + " eksik";
  $("tileEksikBadge").innerText = yazi;
  $("tileEksikBadge").style.display = acik ? "inline-block" : "none";
  $("tileTransferBadge").innerText = [yolda ? yolda + " araba yolda" : "", yuklenen ? yuklenen + " araba yükleniyor" : "", eksikFarklar.length ? "⚠️ " + farkGruplari().length + " eksik teslim" : "", kontrolBekleyen.length ? arabaGruplari(kontrolBekleyen).length + " kontrol bekliyor" : ""].filter(Boolean).join(" · ");
  $("tileTransferBadge").style.display = yolda || yuklenen || eksikFarklar.length || kontrolBekleyen.length ? "inline-block" : "none";
  $("navEksikBadge").innerText = yeni || acik;
  $("navEksikBadge").style.display = acik ? "inline-block" : "none";
}

function eksikAc(sekme) {
  if (eksikHata) canliAbonelikler.push(eksikDinle());   // kurallar sonradan yayınlandıysa sayfayı yenilemeden açılsın
  eksikFiltre = sekme || "";
  teslimSube = "";
  if (eksikFiltre === "yolda") sonTeslimlerimiYukle();
  eksikCiz();
}

function eksikFiltreSec(id) {
  const bolumDegisti = (id === "yolda") !== (eksikFiltre === "yolda");
  eksikFiltre = id;
  if (bolumDegisti) { teslimSube = ""; bolumKameraKapat(); window.scrollTo(0, 0); if (id === "yolda") sonTeslimlerimiYukle(); }
  eksikCiz();
}
function teslimSubeSec(id) { teslimSube = id; eksikCiz(); }

function eksikCiz() {
  eksikRozetCiz();
  if (!aktifKullanici || !eksikEkraniAcik()) return;
  $("eksikHata").innerText = eksikHata;
  $("eksikHata").style.display = eksikHata ? "block" : "none";
  // "yukleniyor": arabaya kondu, yola çıkmadı; "yolda": yola çıktı, teslim bekliyor. İkisi de Transfer Süreci'nde araba araba durur. "ana": öteki şubede de yok, dışarıdan alınacak. Şube sekmelerinden çıkar, Ana Eksik'te durur.
  const sekme = id => eksikler.filter(x => id === "yolda" ? x.durum === "yolda" : x.durum === "acik" && (id === "ana" ? x.ana : !x.ana && (!id || x.subeId === id)));
  const teslim = eksikFiltre === "yolda", yuklenen = eksikler.filter(x => x.durum === "yukleniyor");
  $("eksikBaslik").innerText = teslim ? "🚚 Transfer Süreci / Teslim Alma" : "🛒 Eksik Ürün Takibi";
  $("eksikFarkKutu").innerHTML = teslim ? farkKutusuHtml() : "";
  $("btnEkstra").style.display = teslim ? "" : "none";
  $("eksikYazKarti").style.display = teslim ? "none" : "";
  const anaYonet = aktifKullanici.rol === "admin";   // yönetici doğrudan Ana Eksik'e yazar; o sekmedeyken yalnız o düğme durur
  $("btnAnaEkle").style.display = anaYonet ? "" : "none";
  $("btnEksikEkle").style.display = anaYonet && eksikFiltre === "ana" ? "none" : "";
  if (typeof hareketBilgisiCiz === "function") hareketBilgisiCiz();
  $("btnEksikBitenler").innerText = teslim ? (aktifKullanici.rol === "admin" ? "📁 Kontrol ettiklerimi göster / gizle" : "✅ Teslim alınanları göster / gizle") : "✅ Tamamlananları göster / gizle";
  if (teslim) $("eksikSekmeler").innerHTML = ["", ...SUBE_IDLERI].map(id =>
    '<button type="button" class="' + (teslimSube === id ? "active" : "") + '" onclick="teslimSubeSec(\'' + id + '\')">' + esc(id ? subeAdi(otekiSube(id)) + " → " + subeAdi(id) : "Tümü") +
      " (" + arabaGruplari(sekme("yolda").concat(yuklenen).filter(x => !id || x.subeId === id)).length + ")</button>").join("");
  else $("eksikSekmeler").innerHTML = ["", ...SUBE_IDLERI, "yolda", "ana"].map(id =>
    '<button type="button" class="' + (SUBE_IDLERI.includes(id) ? "sube-" + id + " " : "") + (eksikFiltre === id ? "active" : "") + '" onclick="eksikFiltreSec(\'' + id + '\')">' +
      esc(!id ? "Tümü" : id === "yolda" ? "🚚 Transfer Süreci" : id === "ana" ? "📋 Ana Eksik" : subeler[id]) + " (" + (id === "ana" ? anaGruplari(sekme(id)).filter(g => !g.every(x => x.alindi)).length : id === "yolda" ? arabaGruplari(sekme(id).concat(yuklenen)).length : sekme(id).length) + ")</button>").join("");
  const buSube = l => l.filter(x => !teslimSube || x.subeId === teslimSube), goster = teslim ? buSube(sekme("yolda")) : sekme(eksikFiltre);
  $("arabaYukleme").innerHTML = teslim ? duzeltHtml() + yuklemeHtml(buSube(yuklenen)) + '<h3 class="kontrol-baslik">🚚 Yoldaki arabalar (' + arabaGruplari(goster).length + ')</h3>'
    : yuklenen.length ? '<button type="button" class="btn btn-warn" onclick="eksikFiltreSec(\'yolda\')">🅿️ Arabaya yüklenen ' + kalemSayisi(yuklenen) + ' kalem yola çıkmadı · Arabaya git</button>' : "";
  $("eksikListe").innerHTML = goster.length ? (teslim ? arabalarHtml(goster) : eksikFiltre === "ana" ? anaListeHtml(goster) : goster.map(eksikKartHtml).join(""))
    : '<div class="not">' + (eksikHata ? "" : eksikFiltre === "yolda" ? "Yolda araba yok." : "Yazılmış eksik yok.") + '</div>';
  // Gönderilip teslim alınanlar Teslim Alma'da, başka yoldan tamamlananlar Eksik bölümünde görünür
  $("teslimKontrol").innerHTML = teslim ? kontrolHtml() : "";
  const yonetici = aktifKullanici.rol === "admin";
  const biten = teslim ? (teslimGecmis || []).filter(x => (!teslimSube || x.subeId === teslimSube) && (!yonetici || x.kontrol === "tamam")) : (eksikBitenler || []).filter(x => !(x.gonderilen || []).length);
  $("eksikBitenListe").innerHTML = !(teslim ? teslimGecmis : eksikBitenler) ? "" :
    (biten.length ? teslim ? arabalarHtml(biten) : biten.map(eksikKartHtml).join("") : '<div class="not">' + (!teslim ? "Tamamlanan yok." : yonetici ? "Kontrol edilen yok." : "Teslim alınan yok.") + '</div>') +
    (teslim && teslimSon ? '<button type="button" class="btn btn-gray" onclick="teslimGecmisYukle(true)">Daha eskileri göster</button>' : "");
}

/* ARABA: ürünler önce arabaya yüklenir (durum "yukleniyor"); yola çıkana kadar düzenlenir. "Yola çık" denince hepsi birlikte "yolda" olur,
   karşı şube arabayı tek seferde sayıp teslim alır ("tamam"). Arabanın kimliği yüklenirken verilir ("a" + saat): eksikler.araba. Her eksik ve her ekstra yükleme ayrı
   belgedir, ekranda araba tek karttır. Eski kayıtlarda kimlik yoktur, her gönderi kendi arabasıdır. */
const arabaKimligi = x => x.araba || "tek-" + x.id;
const arabaZamani = x => zamanMs(x.gonderAt) || +((/^a(\d{13})/.exec(x.araba || "") || [])[1] || 0);   // yola çıkış; çıkmadıysa yüklemenin başı
const arabaYonu = x => subeAdi(otekiSube(x.subeId)) + " → " + subeAdi(x.subeId);
const uclu = n => Math.round(n * 1000) / 1000;
const kalemAnahtari = k => k.b || "ad:" + k.ad;
function kalemTopla(l, alan) {   // arabadaki bütün belgelerin ürünleri, aynı ürün tek satır
  const m = new Map();
  l.forEach(x => (x[alan] || []).forEach(k => {
    const a = kalemAnahtari(k), v = m.get(a);
    if (v) { v.adet = uclu(v.adet + k.adet); v.foto = v.foto || k.foto; v.yetmez = v.yetmez || k.yetmez; } else m.set(a, Object.assign({}, k));
  }));
  return [...m.values()];
}
const kalemSayisi = l => kalemTopla(l, "gonderilen").length;
const adetYaz = k => sayiYaz(k.adet) + (k.birim === "KG" ? " KG" : " adet");
const adlar = (l, alan) => [...new Set(l.map(x => x[alan]).filter(Boolean))].join(", ");
function arabaGruplari(l) {
  const m = new Map();
  l.forEach(x => { const k = arabaKimligi(x); m.has(k) ? m.get(k).push(x) : m.set(k, [x]); });
  return [...m.values()].sort((a, b) => arabaZamani(b[0]) - arabaZamani(a[0]));
}
const arabaDugme = (g, yazi, is, sinif) => '<button type="button" class="' + sinif + '" data-id="' + esc(arabaKimligi(g[0])) + '" onclick="' + is + '(this.dataset.id)">' + yazi + '</button>';
const kalemHtml = (k, sag, uyar) => '<li' + (uyar ? ' class="farkli"' : "") + '><span><b>' + esc(k.ad) + '</b><small>' + esc(k.b ? barkodGoster(k.b) : "Barkodsuz") + '</small>' + fotoDugmesi(k.foto) + '</span>' + (sag ? '<strong>' + sag + '</strong>' : "") + '</li>';

/* Yola çıkmamış arabalar. Adetleri yalnız yükleyenler ve yönetici görür: teslim alacak kişi saymadan önce bilmesin. */
const yuklemedeyim = g => aktifKullanici.rol === "admin" || g.some(x => x.yukleyenUid === aktifKullanici.id);
function yuklemeHtml(l) {
  return '<h3 class="kontrol-baslik">🅿️ Yüklenen arabalar (' + arabaGruplari(l).length + ')</h3>' + (l.length ? "" : '<div class="not">Yüklenen araba yok. Ürün yükleyince burada durur, "Yola çık" deyince gider.</div>') +
    arabaGruplari(l).map(g => {
      const gor = yuklemedeyim(g), benim = x => aktifKullanici.rol === "admin" || x.yukleyenUid === aktifKullanici.id;
      return '<div class="araba yuklenen"><div class="araba-bas"><span><b>🅿️ ' + esc(arabaYonu(g[0])) + '</b><small>Yükleniyor, yola çıkmadı · ' + kalemSayisi(g) + ' kalem · ' + esc(adlar(g, "yukleyen")) + '</small></span></div>' +
        (gor ? g.map(x => '<div class="yuk"><div class="yuk-bas"><span>' + (x.ekstra ? "➕ Ekstra" : "🛒 Eksik: <b>" + esc(x.ad) + "</b>" + fotoDugmesi(x.foto)) + '</span>' + (benim(x)
            ? '<button type="button" class="btn-inline btn-gray" data-id="' + esc(x.id) + '" onclick="yukDuzenleAc(this.dataset.id)">✏️ Düzenle</button><button type="button" class="btn-inline btn-gray" data-id="' + esc(x.id) + '" onclick="arabadanCikar(this.dataset.id)">✕ Çıkar</button>' : "") + '</div>' +
          '<ul class="araba-liste">' + x.gonderilen.map(k => kalemHtml(k, esc(adetYaz(k)) + (k.yetmez ? YETMEZ_ISARET : ""))).join("") + '</ul></div>').join("")
          : '<div class="not">Yola çıkınca teslim alınır.</div>') +
        '<button type="button" class="btn btn-gray" data-s="' + esc(g[0].subeId) + '" onclick="ekstraAc(this.dataset.s)">➕ Bu arabaya ürün ekle</button>' + (gor ? arabaDugme(g, "🚚 Yola çık", "yolaCik", "btn btn-success") : "") + '</div>';
    }).join("");
}
/* Yola çıkan araba tek karttır. Gönderilen adedi yalnız gönderen ve yönetici, sayılan adedi yalnız sayan ve yönetici görür. kontrol: yöneticinin henüz bakmadığı teslimler */
function arabaHtml(g, kontrol) {
  const yonetici = aktifKullanici.rol === "admin", ben = aktifKullanici.id, x0 = g[0], bitti = g.filter(x => x.durum === "tamam"), yolda = g.filter(x => x.durum === "yolda"), iptal = g.filter(x => x.durum === "iptal");
  const giden = kalemTopla(g, "gonderilen"), gelen = kalemTopla(bitti, "gelen"), gidenGor = yonetici || g.some(x => x.gonderenUid === ben), gelenGor = yonetici || bitti.some(x => x.tamamUid === ben), say = l => l.find(q => q);
  const satir = giden.map(k => {
    const n = say(gelen.filter(q => kalemAnahtari(q) === kalemAnahtari(k))), s = n ? n.adet : 0;
    if (!bitti.length) return kalemHtml(k, gidenGor ? esc(adetYaz(k)) : "");
    if (yonetici) return kalemHtml(k, s === k.adet ? "✅ " + esc(adetYaz(k)) : "⚠️ " + esc(sayiYaz(k.adet)) + " gitti, " + (s ? esc(sayiYaz(s)) + " geldi" : "gelmedi"), s !== k.adet);
    return kalemHtml(k, gelenGor ? esc(s ? adetYaz(n) : "gelmedi") : gidenGor ? esc(adetYaz(k)) : "");
  }).concat(gelenGor ? gelen.filter(q => q.adet && !giden.some(k => kalemAnahtari(k) === kalemAnahtari(q))).map(q => kalemHtml(q, esc(adetYaz(q)) + (yonetici ? " fazladan geldi" : ""), yonetici)) : []);
  const ilk = yonetici ? kalemTopla(bitti.map(x => ({ ilk: x.ilkGelen || x.gelen })), "ilk").filter(k => { const n = say(gelen.filter(q => kalemAnahtari(q) === kalemAnahtari(k))); return !n || n.adet !== k.adet; }) : [];
  const eksikten = g.filter(x => !x.ekstra);
  return '<div class="araba' + (bitti.length ? " bitti" : "") + '"><div class="araba-bas"><span><b>🚚 ' + esc(arabaYonu(x0)) + '</b><small>Yola çıkış: ' + esc(kisaZaman(arabaZamani(x0))) + " · " + giden.length + " kalem · " + esc(adlar(g, "gonderen")) + '</small></span>' +
      (yonetici ? arabaDugme(g, "📊 Excel", "arabaExcel", "btn-inline btn-success") : "") + '</div>' +
    (bitti.length ? '<div class="araba-durum">✅ Teslim alan: <b>' + esc(adlar(bitti, "tamamlayan")) + '</b> · ' + esc(kisaZaman(zamanMs(bitti[0].tamamAt))) + '</div>' : "") +
    (iptal.length ? '<div class="araba-durum">🚫 ' + esc(adlar(iptal, "iptalEden")) + (iptal[0].gelmedi ? ": hiç gelmedi" : ": göndermekten vazgeçti") + ' · ' + esc(kisaZaman(zamanMs(iptal[0].iptalAt))) + '</div>' : "") +
    '<ul class="araba-liste">' + satir.join("") + '</ul>' +
    (bitti.some(x => x.ilkGelen) && yonetici ? '<div class="araba-durum">✏️ Teslimden sonra düzeltildi.' + (ilk.length ? " İlk sayım: " + esc(ilk.map(k => k.ad + " " + (k.adet ? adetYaz(k) : "gelmedi")).join(", ")) : "") + '</div>' : "") +
    (eksikten.length ? '<details class="araba-eksik"><summary>Hangi eksikler için (' + eksikten.length + ')</summary>' + eksikten.map(x => '<div>🛒 ' + esc(x.ad) + ' <small>' + esc(x.personel || "") + '</small>' + (yonetici && x.durum === "tamam" ? ' <button type="button" class="btn-inline btn-gray" data-id="' + esc(x.id) + '" onclick="eksikGeriAc(this.dataset.id)">↩️ Listeye geri al</button>' : "") + '</div>').join("") + '</details>' : "") +
    (yolda.length ? (yolda[0].gonderenUid !== ben || yonetici ? arabaDugme(g, "📥 Arabayı teslim al", "arabaTeslimAc", "btn btn-success") + arabaDugme(g, "❗ Araba hiç gelmedi", "arabaGelmedi", "btn btn-gray") : '<div class="not">⏳ ' + esc(subeAdi(x0.subeId)) + ' sayıp teslim alınca buradan kalkacak.</div>') +
      (yolda[0].gonderenUid === ben || yonetici ? arabaDugme(g, "↩️ Geri çek, düzenle", "arabaGeriCek", "btn btn-gray") : "") + (yonetici ? arabaDugme(g, "🗑️ Arabayı sil", "arabaSil", "btn btn-gray") : "") : "") +
    (kontrol ? arabaDugme(g, "✔️ Kontrol ettim, sil", "kontrolEttim", "btn btn-success") : "") + '</div>';
}
const arabalarHtml = (l, kontrol) => arabaGruplari(l).map(g => arabaHtml(g, kontrol)).join("");

// Uzun listeyi göstererek son kez sorar
async function sonOnay(baslik, metin, evet) { return await eksikSecimSor(baslik, metin, [["evet", evet, true]]) === "evet"; }
const kalemListesi = l => l.map(k => "• " + k.ad + ": " + adetYaz(k)).join("\n");
const arabaBelgeleri = (id, durum) => eksikler.filter(x => x.durum === durum && arabaKimligi(x) === id);
const eksikBelge = id => db.collection("eksikler").doc(id);
const sunucuSaati = () => firebase.firestore.FieldValue.serverTimestamp(), alanSil = () => firebase.firestore.FieldValue.delete();

async function yolaCik(id) {
  const g = arabaBelgeleri(id, "yukleniyor"), ozet = l => JSON.stringify(l.map(x => [x.id, x.gonderilen]));
  if (!g.length || eksikGidiyor) return;
  const kalemler = kalemTopla(g, "gonderilen"), yetmeyen = kalemler.filter(k => k.yetmez);
  if (!await sonOnay("🚚 " + arabaYonu(g[0]) + " arabası yola çıkıyor mu?", kalemListesi(kalemler) + (yetmeyen.length ? "\n\n📋 Yetmez dendi, Ana Eksik'e yazılacak:\n" + yetmeyen.map(k => "• " + k.ad).join("\n") : "") + "\n\nYola çıkınca ürün eklenip çıkarılamaz.", "🚚 Evet, yola çıktı")) return;
  const son = arabaBelgeleri(id, "yukleniyor");
  if (ozet(son) !== ozet(g)) { alert("Bu sırada arabanın yükü değişti. Yeniden bakıp Yola çık'a basın."); return; }
  const w = db.batch(), ts = sunucuSaati();
  g.forEach(x => w.update(eksikBelge(x.id), { durum: "yolda", gonderenUid: aktifKullanici.id, gonderen: aktifKullanici.ad || "", gonderAt: ts }));
  yetmeyen.forEach(k => {   // o şube için zaten yazılıysa ikinci kez yazılmaz; şube listesindeyse Ana Eksik'e geçer
    const ana = { ana: true, anaUid: aktifKullanici.id, anaAd: aktifKullanici.ad || "", anaAt: ts }, var_ = eksikler.filter(y => y.durum === "acik" && y.subeId === g[0].subeId && eksikAyni(y, { ad: k.ad, barkod: k.b || "" }));
    if (var_.some(y => y.ana)) return;
    if (var_.length) { w.update(eksikBelge(var_[0].id), ana); return; }
    w.set(db.collection("eksikler").doc(), Object.assign({ ad: k.ad, barkod: k.b || "", not: "Arabayla " + adetYaz(k) + " gitti, yetmez", subeId: g[0].subeId, uid: aktifKullanici.id, personel: aktifKullanici.ad || "", durum: "acik", cevaplar: [], createdAt: ts }, ana));
  });
  await arabaYaz(w, "🚚 Araba yola çıktı. " + subeAdi(g[0].subeId) + " teslim alınca kalkacak");
}
async function arabaYaz(w, tamam) {   // çift dokunuşta iki kez yazılmasın
  if (eksikGidiyor) return false;
  eksikGidiyor = true;
  try { return await eksikYaz(w.commit(), tamam); } finally { eksikGidiyor = false; }
}
async function arabaGeriCek(id) {   // yoldaki araba, teslim alınmadan yeniden yüklemeye döner
  const g = arabaBelgeleri(id, "yolda");
  if (!g.length || !confirm(arabaYonu(g[0]) + " arabası geri çekilsin mi?\nYeniden düzenleyip Yola çık diyebilirsiniz.")) return;
  const w = db.batch(), araba = g[0].araba || yeniAraba();
  g.forEach(x => w.update(eksikBelge(x.id), { durum: "yukleniyor", araba, yukleyenUid: x.yukleyenUid || x.gonderenUid, yukleyen: x.yukleyen || x.gonderen || "", gonderenUid: alanSil(), gonderen: alanSil(), gonderAt: alanSil() }));
  await arabaYaz(w, "↩️ Araba geri çekildi, düzenleyebilirsiniz");
}
async function arabadanCikar(id) {
  const x = eksikler.find(e => e.id === id && e.durum === "yukleniyor");
  if (!x || !confirm((x.ekstra ? kalemListesi(x.gonderilen) : x.ad) + "\n\nArabadan çıkarılsın mı?" + (x.ekstra ? "" : " Eksik listesine döner."))) return;
  const o = { durum: "acik" };
  ["gonderilen", "araba", "yukleyenUid", "yukleyen", "yukleAt"].forEach(k => { o[k] = alanSil(); });
  await eksikYaz(x.ekstra ? eksikBelge(id).delete() : eksikBelge(id).update(o), "✕ Arabadan çıkarıldı");
}
async function arabaSil(id) {
  const g = arabaBelgeleri(id, "yolda");
  if (aktifKullanici.rol !== "admin" || !g.length || !confirm(arabaYonu(g[0]) + " arabası (" + kalemSayisi(g) + " kalem) tamamen silinsin mi? Geri getirilemez.")) return;
  const w = db.batch();
  g.forEach(x => w.delete(eksikBelge(x.id)));
  await arabaYaz(w, "Araba silindi");
}
// Hiç gelmeyen araba: eksikler listeye döner, ekstralar iptal olur; ikisi de yöneticiye raporlanır.
async function arabaGelmedi(id) {
  const g = arabaBelgeleri(id, "yolda");
  if (!g.length || !confirm(arabaYonu(g[0]) + " arabası hiç gelmedi mi?\nYöneticiye bildirilir.\n(Bir kısmı geldiyse İptal'e basıp Arabayı teslim al'dan gelenleri sayın.)")) return;
  const w = db.batch(), kim = aktifKullanici.ad || "";
  g.forEach(x => {
    const o = x.ekstra ? { durum: "iptal", kontrol: "bekliyor", iptalEden: kim, iptalAt: sunucuSaati() } : { durum: "acik" };
    if (!x.ekstra) ["gonderilen", "gonderenUid", "gonderen", "gonderAt", "araba", "yukleyenUid", "yukleyen", "yukleAt"].forEach(k => { o[k] = alanSil(); });
    w.update(eksikBelge(x.id), Object.assign(o, { farkDurum: "acik", gelmedi: { gonderilen: x.gonderilen, gonderen: x.gonderen || "", gonderT: zamanMs(x.gonderAt), araba: x.araba || "", bildiren: kim, t: Date.now() } }));
  });
  if (await arabaYaz(w, "❗ Yöneticiye bildirildi")) bitenleriYenile();
}

/* TESLİM: araba tek seferde sayılır. Sayılan adetler arabadaki belgelere sırayla dağıtılır (aynı ürün iki eksik için gitmiş olabilir). */
function teslimDagit(g, l) {   // → Map(belge → gelen)
  const m = new Map(g.map(x => [x.id, []]));
  l.forEach(k => {
    const s = g.filter(x => x.gonderilen.some(q => kalemAnahtari(q) === kalemAnahtari(k)));
    if (!s.length) { const x = g.find(y => m.get(y.id).length < 50) || g[0]; m.get(x.id).push(Object.assign({}, k)); return; }   // gönderilenlerde olmayan ürün
    let n = k.adet;
    s.forEach((x, i) => {
      const v = i === s.length - 1 ? n : Math.min(n, x.gonderilen.find(q => kalemAnahtari(q) === kalemAnahtari(k)).adet);
      if (v > 0) m.get(x.id).push(Object.assign({}, k, { adet: uclu(v) }));
      n = uclu(n - v);
    });
  });
  g.forEach(x => { if (!m.get(x.id).length) m.set(x.id, x.gonderilen.map(({ yetmez, ...k }) => Object.assign(k, { adet: 0 }))); });   // hiç gelmedi
  return m;
}
const hicGelmedi = l => l.every(k => !k.adet);
function arabaTeslimAc(id) {
  const g = arabaBelgeleri(id, "yolda");
  if (!g.length) return;
  eksikKoliAc("araba", "📥 " + arabaYonu(g[0]) + " arabası: gelen ürünleri okutup sayın", [], "✅ Saydım, teslim al", kalemTopla(g, "gonderilen"));
  eksikKoli.araba = id;
  koliOner();
}
/* Teslim alan, onayladıktan sonra 5 dakika içinde sayımını düzeltebilir. Süreyi kural da denetler; ilk sayım kayıtta kalır, yönetici görür. */
const DUZELT_SURE = 5 * 60000;
let duzeltilebilir = [], duzeltSayac = null;   // son teslimlerim: belge + _t (teslim anı)
const duzeltilir = () => duzeltilebilir.filter(x => Date.now() - x._t < DUZELT_SURE);
async function sonTeslimlerimiYukle() {   // sayfa yenilendiyse süresi dolmamış teslimler geri gelsin
  try {
    const s = await db.collection("eksikler").where("tamamAt", ">", firebase.firestore.Timestamp.fromMillis(Date.now() - DUZELT_SURE)).get();
    const l = s.docs.map(d => Object.assign({ id: d.id }, d.data())).filter(x => x.tamamUid === aktifKullanici.id && (x.gonderilen || []).length);
    duzeltilebilir = duzeltilir().filter(x => !l.some(y => y.id === x.id)).concat(l.map(x => Object.assign(x, { _t: zamanMs(x.tamamAt) })));
    eksikCiz();
  } catch (e) { /* internet yok: düzeltme kutusu çıkmaz, teslim etkilenmez */ }
}
const kalanSure = g => { const n = Math.max(0, Math.ceil((g[0]._t + DUZELT_SURE - Date.now()) / 1000)); return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0"); };
function duzeltHtml() {
  const l = arabaGruplari(duzeltilir());
  if (l.length && !duzeltSayac) duzeltSayac = setInterval(() => {
    const k = arabaGruplari(duzeltilir());
    document.querySelectorAll("[data-kalan]").forEach(e => { const g = k.find(q => arabaKimligi(q[0]) === e.dataset.kalan); if (g) e.innerText = kalanSure(g); });
    if (k.length < document.querySelectorAll("[data-kalan]").length) eksikCiz();
    if (!k.length) { clearInterval(duzeltSayac); duzeltSayac = null; }
  }, 1000);
  return l.map(g => '<div class="araba duzelt"><div class="araba-bas"><span><b>✅ ' + esc(arabaYonu(g[0])) + ' arabasını teslim aldınız</b><small>Yanlış saydıysanız düzeltin. Kalan süre: <b class="sure" data-kalan="' + esc(arabaKimligi(g[0])) + '">' + kalanSure(g) + '</b></small></span></div>' +
    '<ul class="araba-liste">' + kalemTopla(g, "gelen").map(k => kalemHtml(k, esc(k.adet ? adetYaz(k) : "gelmedi"))).join("") + '</ul>' + arabaDugme(g, "✏️ Sayımı düzelt", "teslimDuzeltAc", "btn btn-warn") + '</div>').join("");
}
function teslimDuzeltAc(id) {
  const g = duzeltilir().filter(x => arabaKimligi(x) === id);
  if (!g.length) { alert("5 dakikalık düzeltme süresi doldu."); eksikCiz(); return; }
  eksikKoliAc("araba", "✏️ " + arabaYonu(g[0]) + " arabası: sayımı düzeltin", kalemTopla(g, "gelen").filter(k => k.adet), "✅ Düzeltmeyi kaydet", kalemTopla(g, "gonderilen"));
  eksikKoli.araba = id;
  eksikKoli.duzelt = true;
  koliOner();
}
async function arabaTeslimYaz() {   // hem ilk teslim hem düzeltme
  const koli = eksikKoli, { araba, l, beklenen, duzelt } = koli, belgeler = () => duzelt ? duzeltilebilir.filter(x => arabaKimligi(x) === araba && Date.now() - x._t < DUZELT_SURE + 45000) : arabaBelgeleri(araba, "yolda");
  const bitti = () => { alert(duzelt ? "5 dakikalık düzeltme süresi doldu." : "Bu araba artık yolda görünmüyor: başkası teslim almış ya da gönderen geri çekmiş."); koliKapat(); eksikCiz(); };
  if (!belgeler().length) return bitti();
  // Teslim alana sayının tutmadığı söylenmez, fark yöneticiye raporlanır. Yalnız hiç okutulmamış ürün hatırlatılır.
  const kalan = beklenen.filter(g => !l.some(k => koliAyni(k, g.b, g.ad)));
  if (!await sonOnay(duzelt ? "Düzeltme kaydedilsin mi?" : "Son onay: arabayı teslim alıyor musunuz?", kalemListesi(l) + (kalan.length ? "\n\n⚠️ Sayılmadı, GELMEDİ yazılacak:\n" + kalan.map(k => "• " + k.ad).join("\n") : "") +
    (duzelt ? "" : "\n\nOnayladıktan sonra 5 dakika içinde düzeltebilirsiniz."), duzelt ? "✅ Evet, kaydet" : "✅ Evet, teslim aldım") || eksikKoli !== koli) return;
  const g = belgeler();
  if (!g.length) return bitti();
  eksikGidiyor = $("btnKoliTamam").disabled = true;
  const w = db.batch(), ts = sunucuSaati(), kim = aktifKullanici.id, kimAd = aktifKullanici.ad || "", dagit = teslimDagit(g, koliFotolar(w, l, g[0].id, ts)), son = [];
  // Fark arabanın toplamından bulunur; o ürünü taşıyan bütün belgeler işaretlenir ki raporda araba toplamı görünsün
  const farkli = new Set(koliFarkListe(beklenen, l).map(kalemAnahtari));
  g.forEach(x => {
    const gelen = dagit.get(x.id), fark = x.gonderilen.concat(gelen).some(k => farkli.has(kalemAnahtari(k))), o = { gelen, kontrol: "bekliyor" };
    if (duzelt && fark === (x.farkDurum === "acik") && JSON.stringify(gelen) === JSON.stringify(x.gelen)) return;
    if (duzelt) Object.assign(o, { duzeltAt: ts, ilkGelen: x.ilkGelen || x.gelen });
    else Object.assign(o, { durum: "tamam", tamamlayan: kimAd, tamamUid: kim, tamamAt: ts });
    if (fark) o.farkDurum = "acik"; else if (duzelt && x.farkDurum) o.farkDurum = alanSil();
    // Hiç gelmeyen eksik, eksik listesine yeniden yazılır; düzeltmede geldiği anlaşılırsa silinir.
    if (!x.ekstra && hicGelmedi(gelen) && !x.yeniden) {
      const y = db.collection("eksikler").doc();
      w.set(y, { ad: x.ad, barkod: x.barkod || "", not: ("Arabadan çıkmadı" + (x.not ? " · " + x.not : "")).slice(0, 200), subeId: x.subeId, ...((x.istenen || []).length ? { istenen: x.istenen } : {}), ...(x.foto ? { foto: x.foto } : {}), uid: kim, personel: kimAd, durum: "acik", cevaplar: [], createdAt: ts });
      o.yeniden = y.id;
    } else if (x.yeniden && !hicGelmedi(gelen)) {
      if (eksikler.some(y => y.id === x.yeniden && y.durum === "acik" && y.uid === kim)) w.delete(eksikBelge(x.yeniden));
      o.yeniden = alanSil();
    }
    w.update(eksikBelge(x.id), o);
    son.push(Object.assign({}, x, { gelen, tamamUid: kim, tamamlayan: kimAd, farkDurum: fark ? "acik" : "", ilkGelen: o.ilkGelen || x.ilkGelen, yeniden: typeof o.yeniden === "string" ? o.yeniden : o.yeniden ? "" : x.yeniden, _t: duzelt ? x._t : Date.now() }));
  });
  const oldu = !son.length || await eksikYaz(w.commit(), duzelt ? "✅ Düzeltme kaydedildi" : "✅ Araba teslim alındı. 5 dakika içinde düzeltebilirsiniz");
  eksikGidiyor = $("btnKoliTamam").disabled = false;
  if (!oldu) return;
  duzeltilebilir = duzeltilir().filter(x => !son.some(y => y.id === x.id)).concat(son);
  koliKapat();
  bitenleriYenile();
  eksikCiz();
}

/* YÖNETİCİ KONTROLÜ: teslim alınan her transfer "kontrol: bekliyor" ile yöneticinin listesine düşer; bakınca "tamam" olur ve listeden kalkar.
   Kayıt yok edilmez: Kontrol ettiklerim'de, araba Excel'inde ve eksik teslim raporunda durur. */
let kontrolBekleyen = [];
function kontrolDinle() {
  let ilk = true;
  return db.collection("eksikler").where("kontrol", "==", "bekliyor").onSnapshot(s => {
    const eski = new Set(kontrolBekleyen.map(x => x.id));
    kontrolBekleyen = s.docs.map(d => Object.assign({ id: d.id }, d.data())).filter(x => (x.durum === "tamam" || x.durum === "iptal") && (tumSube() || x.subeId === aktifKullanici.subeId));
    const yeni = !ilk && kontrolBekleyen.find(x => !eski.has(x.id) && x.tamamUid !== aktifKullanici.id && x.farkDurum !== "acik");   // farklı olanı eksik teslim uyarısı söyler
    ilk = false;
    if (yeni) { bip(); uyari((yeni.durum === "iptal" ? "🚫 Transferden vazgeçildi: " : "📥 Araba teslim alındı: ") + arabaYonu(yeni) + "\n" + kalemSayisi(kontrolBekleyen.filter(x => arabaKimligi(x) === arabaKimligi(yeni))) + " kalem", false, 4000); }
    eksikCiz();
  }, () => { /* liste zaten kendi hatasını gösterir */ });
}
// Bu bölümden önce (ya da sayfasını yenilememiş telefondan) teslim alınanlar da listeye girsin: günde bir kez son 60 gönderiye bakılır.
async function eskiTeslimleriEkle() {
  const anahtar = "zumrut_kontrol_tarama_" + aktifKullanici.id, bugun = tarihYmd(new Date());
  if (Depo.oku(anahtar, "") === bugun) return;
  try {
    const s = await db.collection("eksikler").orderBy("gonderAt", "desc").limit(60).get(), w = db.batch();
    const l = s.docs.filter(d => { const x = d.data(); return x.durum === "tamam" && !x.kontrol && (tumSube() || x.subeId === aktifKullanici.subeId); });
    l.forEach(d => w.update(d.ref, { kontrol: "bekliyor" }));
    if (l.length) await w.commit();
    Depo.yaz(anahtar, bugun);
  } catch (e) { /* kural henüz yayınlanmadıysa ya da internet yoksa sonraki açılışta yeniden denenir */ }
}
function kontrolHtml() {
  if (aktifKullanici.rol !== "admin") return "";
  const l = kontrolBekleyen.filter(x => !teslimSube || x.subeId === teslimSube);
  return '<h3 class="kontrol-baslik">📋 Kontrolünüzü bekleyen teslimler (' + arabaGruplari(l).length + ' araba)</h3>' + (l.length ? arabalarHtml(l, true) : '<div class="not">Hepsi kontrol edildi.</div>');
}
async function kontrolEttim(id) {
  const l = kontrolBekleyen.filter(x => arabaKimligi(x) === id), fark = l.filter(x => x.farkDurum === "acik");
  if (!l.length || !confirm(arabaYonu(l[0]) + " arabası (" + kalemSayisi(l) + " kalem) listeden silinsin mi?" + (fark.length ? "\n\n⚠️ Eksik teslim var:\n" + farkSatirlari(fark).map(farkYazi).join("\n") : "") + "\n\nKaydı Kontrol ettiklerim'de durur.")) return;
  const w = db.batch(), ts = firebase.firestore.FieldValue.serverTimestamp(), kim = aktifKullanici.ad || "";
  l.forEach(x => w.update(db.collection("eksikler").doc(x.id), Object.assign({ kontrol: "tamam", kontrolEden: kim, kontrolAt: ts }, x.farkDurum === "acik" ? { farkDurum: "goruldu", farkGoren: kim, farkAt: ts } : {})));
  if (await eksikYaz(w.commit(), "✔️ Kontrol edildi, listeden kalktı")) bitenleriYenile();
}
const yeniAraba = () => "a" + Date.now() + Math.random().toString(36).slice(2, 6);
// O yöne yüklenen (yola çıkmamış) araba varsa ürün ona biner, yoksa yeni araba açılır.
function yuklenenAraba(subeId) {
  const g = arabaGruplari(eksikler.filter(x => x.durum === "yukleniyor" && x.subeId === subeId))[0];
  return g ? arabaKimligi(g[0]) : yeniAraba();
}
/* Arabanın Excel'i: ilk 18 sütun fatura Excel'iyle aynı sırada (etiket programı okur), teslim bilgisi sonda. Arabanın bütün ürünleri sunucudan okunur: bir kısmı teslim alınmış olabilir. */
async function arabaExcel(id) {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  if (!window.XLSX) { alert("Excel kütüphanesi yüklenemedi. İnterneti kontrol edip sayfayı yenileyin."); return; }
  try {
    const l = id.startsWith("tek-") ? eksikler.concat(kontrolBekleyen, teslimGecmis || []).filter(x => x.id === id.slice(4)).slice(0, 1)
      : (await db.collection("eksikler").where("araba", "==", id).get()).docs.map(d => Object.assign({ id: d.id }, d.data()));
    const giden = l.filter(x => (x.gonderilen || []).length).sort((a, b) => zamanMs(a.gonderAt) - zamanMs(b.gonderAt));
    if (!giden.length) { alert("Bu arabada ürün kalmamış: hepsi eksik listesine geri dönmüş."); return; }
    const t = new Date(arabaZamani(giden[0])), satir = [];
    [...new Set(giden.map(x => x.durum))].forEach(durum => {   // araba genelde tek durumdadır; eskiden tek tek teslim alınanlarda karışık olabilir
      const g = giden.filter(x => x.durum === durum), bitti = durum === "tamam", bul = (l, k) => l.find(q => kalemAnahtari(q) === kalemAnahtari(k)), gelen = bitti ? kalemTopla(g, "gelen") : [], ilk = g.some(x => x.ilkGelen) ? kalemTopla(g.map(x => ({ ilk: x.ilkGelen || x.gelen })), "ilk") : null;
      const icin = kalemTopla(g, "gonderilen"), ekle = (k, n) => {
        const l = g.filter(x => bul(x.gonderilen, k)), v = bul(gelen, k), i = ilk && (bul(ilk, k) || { adet: 0 }).adet, son = v ? v.adet : 0;
        satir.push({ x: l[0] || g[0], k, eksik: l.map(x => x.ad).join(", "), giden: n, gelen: bitti ? son : null, ilk: ilk && i !== son ? i : "", foto: k.foto || (v && v.foto) });
      };
      icin.forEach(k => ekle(k, k.adet));
      gelen.filter(k => k.adet && !bul(icin, k)).forEach(k => ekle(k, 0));
    });
    const f = { baslik: arabaYonu(giden[0]) + " " + t.toLocaleString("tr-TR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }), tarih: t.toLocaleString("tr-TR"), personel: "", subeId: giden[0].subeId,
      kalemler: satir.map((s, i) => ({ sira: i + 1, barkod: s.k.b || "", urun: s.k.ad, adet: s.giden, birim: s.k.birim, saat: new Date(zamanMs(s.x.gonderAt)).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) })) };
    const rows = satirlariHazirla(f, await faturaFiyatlari([f])).map((r, i) => {
      const s = satir[i];
      const ozelkod = r.splice(18).slice(0, 2);   // Özelkod-1, Özelkod-2 bu Excel'de de en sonda durur
      r[9] = s.x.gonderen || "";
      if (!s.k.b) r[17] = "BARKODSUZ";
      return r.concat([s.gelen === null ? "" : s.gelen, s.gelen === null ? "" : uclu(s.gelen - s.giden), s.x.durum === "iptal" ? (s.x.gelmedi ? "HIC GELMEDI" : "VAZGECILDI") : s.gelen === null ? (s.x.durum === "yukleniyor" ? "YUKLENIYOR" : "YOLDA") : s.gelen === s.giden ? "TAMAM" : s.gelen ? "FARKLI" : "GELMEDI", buyukAd(s.eksik), s.gelen === null ? "" : s.x.tamamlayan || "", s.gelen === null ? "" : new Date(zamanMs(s.x.tamamAt)).toLocaleString("tr-TR"), s.foto ? "VAR" : "", s.ilk], ozelkod);
    });
    const ws = XLSX.utils.aoa_to_sheet([BASLIKLAR.slice(0, 18).concat(["Teslim Alınan", "Fark", "Teslim Durumu", "Yazılan Eksik", "Teslim Alan", "Teslim Tarihi", "Fotoğraf", "Düzeltmeden Önceki Sayım"], BASLIKLAR.slice(18, 20))].concat(rows));
    ws["!cols"] = [8, 18, 34, 8, 14, 14, 10, 10, 12, 18, 30, 20, 12, 12, 8, 18, 30, 12, 14, 8, 14, 30, 18, 20, 10, 16, 12, 14].map(wch => ({ wch }));
    const wb = XLSX.utils.book_new(), iki = n => String(n).padStart(2, "0");
    XLSX.utils.book_append_sheet(wb, ws, "Araba");
    XLSX.writeFile(wb, "Araba_" + buyukAd(subeAdi(otekiSube(f.subeId))) + "_" + buyukAd(subeAdi(f.subeId)) + "_" + tarihYmd(t) + "_" + iki(t.getHours()) + iki(t.getMinutes()) + ".xlsx");
  } catch (e) { alert("Excel hazırlanamadı: " + bolumHatasi(e)); }
}
// Fotoğraflar ayrı belgede durur (eksikFoto), dokununca okunur.
const eksikFotolar = new Map();
async function eksikFotoAc(id) {
  try {
    if (!eksikFotolar.has(id)) { const d = await db.collection("eksikFoto").doc(id).get(); eksikFotolar.set(id, d.exists ? d.data().foto : ""); }
    const f = eksikFotolar.get(id);
    if (typeof f === "string" && f.startsWith("data:image/")) resimOnizle(f); else uyari("Fotoğraf bulunamadı", true);
  } catch (e) { uyari("Fotoğraf açılamadı: " + bolumHatasi(e), true); }
}
const fotoDugmesi = id => id ? ' <button type="button" class="foto-ac" data-id="' + esc(id) + '" onclick="eksikFotoAc(this.dataset.id)">📷 Fotoğraf</button>' : "";

/* Ana Eksik: alışveriş listesi. Aynı ürünü iki şube de istiyorsa tek satırda yanında 2 yazar.
   Yazan ya da yönetici dokununca ürün listeden kalkar; başkası silemez, dokununca üstü çizilir (alındı). */
const barkodlari = x => (x.barkodlar || []).map(k => k.b).concat(x.barkod || []);   // yönetici bir satıra birden çok ürün seçmiş olabilir (anaDuzelt)
const eksikAyni = (x, y) => barkodlari(x).length && barkodlari(y).length ? barkodlari(x).some(b => barkodlari(y).includes(b)) : aramaSade(x.ad).trim() === aramaSade(y.ad).trim();
function anaGruplari(l) {
  const g = [];
  l.forEach(x => { const v = g.find(q => q.some(y => eksikAyni(x, y))); v ? v.push(x) : g.push([x]); });
  return g;
}
let anaAcik = new Set();   // ayrıntısı açık satırlar; liste canlı yenilenince kapanmasın
const subeEtiketi = id => '<span class="sube-etiket sube-' + esc(id) + '">' + esc(subeAdi(id)) + '</span>';
function anaListeHtml(l) {
  const cizili = g => g.every(x => x.alindi);
  return '<div class="not">' + (l.every(anaSilebilir) ? "Alınan ürüne dokunun, listeden kalkar." : "Alınan ürüne dokunun. Sizin yazdığınız listeden kalkar, başkasının yazdığının üstü çizilir.") + '</div>' + anaGruplari(l).sort((a, b) => cizili(a) - cizili(b)).map(g => {
    const n = new Set(g.map(x => x.subeId)).size, c = cizili(g), alan = c && g.find(x => x.alan), sil = g.every(anaSilebilir), ids = esc(g.map(x => x.id).join(","));
    return '<div class="ana-satir' + (c ? " cizili" : "") + '"><button type="button" class="ana-ciz" ' + (sil ? 'aria-label="' + esc(g[0].ad) + ' listeden kaldır"' : 'aria-pressed="' + c + '"') + ' data-ids="' + ids + '" onclick="' + (sil ? "anaKaldir(this.dataset.ids)" : "anaCiz(this.dataset.ids," + !c + ")") + '"><i>' + (c ? "✓" : "") + '</i><span><b>' + esc(g[0].ad) + '</b>' + (n > 1 ? '<em>' + n + '</em>' : "") +
      '<small>' + [...new Set(g.map(x => x.subeId))].map(subeEtiketi).join(" ") + esc(g.map(x => x.not).filter(Boolean).map(x => " · " + x).join("")) + esc(g.filter(varYazi).map(x => " · " + subeAdi(otekiSube(x.subeId)) + ": " + varYazi(x).toLocaleLowerCase("tr-TR")).join("")) + (alan ? " · alan: " + esc(alan.alan) : "") + '</small></span></button>' + g.filter(x => x.foto).map(x => fotoDugmesi(x.foto)).join("") +
      (g.some(anaDuzeltir) && !c ? '<button type="button" class="ana-duzelt" data-ids="' + ids + '" onclick="anaDuzeltAc(this.dataset.ids)">✏️ Ürünü seç / düzelt' + ((n => n > 1 ? " · " + n + " ürün seçili" : n ? "" : " · barkodu yok")(new Set(g.flatMap(barkodlari)).size)) + '</button>' : "") +
      (g.some(x => x.barkodlar) ? '<div class="ana-cesit">' + (l => l.slice(0, 12).map(a => "• " + esc(a)).join("<br>") + (l.length > 12 ? "<br>+" + (l.length - 12) + " çeşit daha (Ayrıntı)" : ""))([...new Map(g.flatMap(x => x.barkodlar || []).map(k => [k.b, k.ad || k.b])).values()]) + '</div>' : "") +
      '<details data-id="' + esc(g[0].id) + '"' + (anaAcik.has(g[0].id) ? " open" : "") + ' ontoggle="this.open?anaAcik.add(this.dataset.id):anaAcik.delete(this.dataset.id)"><summary>Ayrıntı</summary>' + g.map(eksikKartHtml).join("") + '</details></div>';
  }).join("");
}
const anaSilebilir = x => x.uid === aktifKullanici.id || (aktifKullanici.rol === "admin" && (tumSube() || x.subeId === aktifKullanici.subeId));   // firestore.rules eksikSahibi ile aynı
/* YÖNETİCİ: Ana Eksik'teki ürünün adını ve barkodunu düzeltir. Ürün listeden seçilince satış adedi ve son alış o üründen gelir.
   Birden çok ürün seçilirse barkod boş kalır, seçilenler barkodlar alanına yazılır: PDF'te satışları toplanır.
   Aynı ürünü yazan bütün kayıtlar (iki şube) birlikte düzelir; not, şube ve yazan değişmez. (firestore.rules eksikUrunDuzelt) */
const anaDuzeltir = x => aktifKullanici.rol === "admin" && x.durum === "acik" && (tumSube() || x.subeId === aktifKullanici.subeId);
let anaDuzeltIds = [], anaDuzeltSecili = [], anaDuzeltIlkAd = "";   // anaDuzeltSecili: [{b, ad}]
const ANA_BARKOD_COK = 60;   // firestore.rules eksikUrunDuzelt ile aynı
function anaDuzeltAc(ids) {
  const l = eksikler.filter(x => ids.split(",").includes(x.id) && anaDuzeltir(x));
  if (!l.length) return;
  anaDuzeltIds = l.map(x => x.id);
  anaDuzeltSecili = []; anaDuzeltCesit = []; anaDuzeltHafiza = {};
  l.forEach(x => (x.barkodlar || []).concat(x.barkod ? [{ b: x.barkod, ad: listedekiAd(x.barkod) || x.ad }] : []).forEach(k => { if (!anaDuzeltSecili.some(q => q.b === k.b)) anaDuzeltSecili.push({ b: k.b, ad: k.ad }); }));
  anaDuzeltIlkAd = l[0].ad;
  $("anaDuzeltEski").innerText = "Şimdi: " + l[0].ad + (anaDuzeltSecili.length > 1 ? " · " + anaDuzeltSecili.length + " ürün" : anaDuzeltSecili.length ? " · " + barkodGoster(anaDuzeltSecili[0].b) : " · barkodu yok");
  $("anaDuzeltAra").value = l[0].ad; $("anaDuzeltAd").value = l[0].ad; $("anaDuzeltAd").dataset.elle = ""; $("anaDuzeltBarkod").value = "";
  $("anaDuzeltModal").style.display = "flex";
  anaDuzeltAraCiz(); anaDuzeltSeciliCiz();
  Promise.all([digerListeleriYukle(), satisOku()].map(p => p.catch(() => {}))).then(() => { if ($("anaDuzeltModal").style.display !== "none") { anaDuzeltHafiza = {}; anaDuzeltAraCiz(); } });   // iki şubenin listesinde de aranır, satışlar yanında yazar
}
function anaDuzeltKapat() { $("anaDuzeltModal").style.display = "none"; anaDuzeltIds = []; anaDuzeltSecili = []; }
function anaUrunBul(q, sinir) {   // her sözcük adda ya da barkodda geçmeli; bulunmazsa sondaki sözcükler bırakılarak yeniden aranır
  const soz = aramaSade(q).split(/\s+/).filter(Boolean), listeler = tumUrunListeleri();
  for (let n = soz.length; n > 0; n--) {
    const kel = soz.slice(0, n), m = new Map();
    for (const l of listeler) for (const b in l) { if (m.size >= sinir) break; const ad = aramaSade(l[b]); if (!m.has(b) && kel.every(k => ad.includes(k) || b.includes(k))) m.set(b, l[b]); }
    if (m.size) return [...m];
  }
  return [];
}
let anaDuzeltHafiza = {}, anaDuzeltBulunan = [], anaDuzeltCesit = [];   // aramada bulunanlar; aynı ürünün öteki çeşitleri: [[barkod, ad]]
function anaDuzeltAraCiz() {
  const q = $("anaDuzeltAra").value.trim(), acik = b => anaDuzeltSecili.some(k => k.b === b), subeler_ = [...new Set(eksikler.filter(x => anaDuzeltIds.includes(x.id)).map(x => x.subeId))];
  // Bütün ürün listesi taranır; arama ve seçilenlerin markası değişmedikçe yeniden taranmaz
  const h = anaDuzeltHafiza, markalar = new Set(), marka = ad => adParcala(ad).s[0] || "";
  const adlar = [anaDuzeltIlkAd].concat(anaDuzeltSecili.map(k => k.ad).filter(ad => ad && !markalar.has(marka(ad)) && markalar.add(marka(ad)))).slice(0, 6);   // seçilenlerden marka başına ilki yeter
  if (h.q !== q) { h.q = q; h.bulunan = q.length < 2 ? [] : anaUrunBul(q, 30); }
  if (h.adlar !== adlar.join("|")) { h.adlar = adlar.join("|"); h.cesit = cesitleriBul(adlar, 60); }
  anaDuzeltBulunan = h.bulunan;
  const var_ = new Set(anaDuzeltBulunan.map(([b]) => b));
  const sira = new Map(anaDuzeltCesit.map(([b], i) => [b, i])), yeri = b => sira.has(b) ? sira.get(b) : 1e6;   // işaretlerken satırlar yer değiştirmesin
  anaDuzeltCesit = h.cesit.filter(([b]) => !var_.has(b)).sort((x, y) => yeri(x[0]) - yeri(y[0])).slice(0, 40);
  // Satışı stok kodunun toplamıdır; ekrandaki başka bir çeşit aynı koddaysa yalnız o barkodunki yazılır
  const ozet = satisOzetiSec(subeler_).map(o => [o, new Map()]), kodu = (o, b) => [].concat(barkodKodu(o, b)).join();
  anaDuzeltBulunan.concat(anaDuzeltCesit).forEach(([b]) => ozet.forEach(([o, say]) => { const k = kodu(o, b); if (k) say.set(k, (say.get(k) || 0) + 1); }));
  const satir = ([b, a]) => { const v = barkodSatisi(b, subeler_, ozet.some(([o, say]) => say.get(kodu(o, b)) > 1)); return '<button type="button" class="oneri" aria-pressed="' + acik(b) + '" data-b="' + esc(b) + '" data-ad="' + esc(a) + '" onclick="anaDuzeltSec(this.dataset.b,this.dataset.ad)"><b>' + (acik(b) ? "✅ " : "⬜ ") + esc(a) + '</b><span>' + esc(barkodGoster(b)) + (!v ? "" : v[0] || v[1] ? " · <em>satış 1 ay " + sayiYaz(v[0]) + " · 3 ay " + sayiYaz(v[1]) + "</em>" : " · satışı yok") + '</span></button>'; };
  const hepsi = (l, sec, kaldir, hangi) => { const kalan = l.filter(([b]) => !acik(b)).length; return l.length > 1 ? '<button type="button" class="oneri-hepsi" onclick="anaDuzeltHepsi(' + hangi + "," + (kalan > 0) + ')">' + (kalan ? "☑️ " + sec : "✖️ " + kaldir) + '</button>' : ""; };
  $("anaDuzeltOneri").innerHTML = hepsi(anaDuzeltBulunan, "Bulunan " + anaDuzeltBulunan.length + " ürünün hepsini seç", "Bulunanların seçimini kaldır", "anaDuzeltBulunan") + anaDuzeltBulunan.map(satir).join("") || (q.length < 2 ? "" : '<div class="oneri-bos">Eşleşen ürün yok. Barkodu aşağıdan elle ekleyebilirsiniz.</div>');
  $("anaDuzeltCesitAlani").style.display = anaDuzeltCesit.length ? "block" : "none";
  $("anaDuzeltCesitBas").innerText = "🎨 Aynı ürünün çeşitleri (" + anaDuzeltCesit.length + ")";
  $("anaDuzeltCesit").innerHTML = hepsi(anaDuzeltCesit, "Bütün çeşitleri seç (" + anaDuzeltCesit.length + ")", "Çeşitlerin seçimini kaldır", "anaDuzeltCesit") + anaDuzeltCesit.map(satir).join("");
}
function anaDuzeltAraYaz() { clearTimeout(anaDuzeltAraYaz.t); anaDuzeltAraYaz.t = setTimeout(anaDuzeltAraCiz, 200); }
function anaDuzeltSeciliCiz() {
  const l = anaDuzeltSecili;
  $("btnAnaDuzelt").innerText = "✅ Kaydet" + (l.length > 1 ? " · " + l.length + " ürün" : "");
  $("anaDuzeltSecili").innerHTML = !l.length ? "" : "<b>✅ Seçilen " + (l.length > 1 ? l.length + " ürün" : "ürün") + '</b>' + l.map(k => '<div class="secili-urun"><span>' + esc(k.ad || "Listede yok") + '<small>' + esc(barkodGoster(k.b)) + '</small></span><button type="button" data-b="' + esc(k.b) + '" aria-label="' + esc(k.ad || k.b) + ' seçimini kaldır" onclick="anaDuzeltSec(this.dataset.b)">✕</button></div>').join("");
}
function anaDuzeltYenile() {   // tek ürün seçiliyse listede onun adı yazar, birden çoksa yazılan genel ad kalır; elle yazılan ada dokunulmaz
  if (!$("anaDuzeltAd").dataset.elle) $("anaDuzeltAd").value = anaDuzeltSecili.length === 1 && anaDuzeltSecili[0].ad || anaDuzeltIlkAd;
  const kay = ["anaDuzeltOneri", "anaDuzeltCesit"].map(k => $(k).scrollTop);
  anaDuzeltAraCiz(); anaDuzeltSeciliCiz();
  ["anaDuzeltOneri", "anaDuzeltCesit"].forEach((k, i) => { $(k).scrollTop = kay[i]; });
}
function anaDuzeltSec(b, ad) {   // seçiliyse kaldırır, değilse ekler
  const i = anaDuzeltSecili.findIndex(k => k.b === b);
  if (i >= 0) anaDuzeltSecili.splice(i, 1);
  else if (anaDuzeltSecili.length >= ANA_BARKOD_COK) { uyari("En fazla " + ANA_BARKOD_COK + " ürün seçilir", true); return; }
  else anaDuzeltSecili.push({ b, ad: String(ad || "").slice(0, 120) });
  anaDuzeltYenile();
}
function anaDuzeltHepsi(liste, sec) {
  const bulunan = new Set(liste.map(([b]) => b));
  if (sec) liste.forEach(([b, a]) => { if (anaDuzeltSecili.length < ANA_BARKOD_COK && !anaDuzeltSecili.some(k => k.b === b)) anaDuzeltSecili.push({ b, ad: a.slice(0, 120) }); });
  else anaDuzeltSecili = anaDuzeltSecili.filter(k => !bulunan.has(k.b));
  anaDuzeltYenile();
}
function anaDuzeltBarkodEkle() {   // → eklendi mi (kutu boşsa evet)
  const g = $("anaDuzeltBarkod"), v = barkodTemizle(g.value);
  if (!v) return true;
  const b = listedekiAd(v) ? v : barkodCoz(v);
  if (!gecerliBarkod(b)) { alert("Geçerli bir barkod girin (boşluk veya / içeremez, en fazla 64 karakter)."); return false; }
  g.value = "";
  if (!anaDuzeltSecili.some(k => k.b === b)) anaDuzeltSec(b, listedekiAd(b));
  return true;
}
async function anaDuzeltKaydet() {
  if (!anaDuzeltBarkodEkle()) return;
  const ad = urunAdiSade($("anaDuzeltAd").value), s = anaDuzeltSecili.slice(), cok = s.length > 1, b = s.length === 1 ? s[0].b : "", l = eksikler.filter(x => anaDuzeltIds.includes(x.id) && anaDuzeltir(x));
  if (ad.length < 2) { alert("Ürünün adını yazın ya da listeden seçin."); return; }
  if (!l.length) { alert("Bu ürün artık listede yok."); anaDuzeltKapat(); return; }
  const w = db.batch(), eski = l[0].ad;
  l.forEach(x => w.update(db.collection("eksikler").doc(x.id), Object.assign({ ad, barkod: b }, cok ? { barkodlar: s } : x.barkodlar ? { barkodlar: alanSil() } : {})));
  $("btnAnaDuzelt").disabled = true;
  if (await eksikYaz(w.commit(), "✅ Düzeltildi: " + ad + (cok ? " (" + s.length + " ürün)" : ""))) { islemKaydet("eksik_duzelt", eski + " → " + ad + (cok ? " (" + s.length + " ürün)" : b ? " (" + b + ")" : ""), l[0].id, l[0].subeId); anaDuzeltKapat(); }
  $("btnAnaDuzelt").disabled = false;
}
async function anaKaldir(ids) {
  const kim = ids.split(","), l = eksikler.filter(x => kim.includes(x.id) && x.durum === "acik" && x.ana && anaSilebilir(x));
  if (!l.length || !confirm(l[0].ad + " Ana Eksik listesinden kaldırılsın mı?")) return;
  await eksikYaz(eksikSilYaz(l).commit(), "✓ Listeden kalktı: " + l[0].ad);
}
async function anaCiz(ids, alindi) {
  const w = db.batch(), ts = firebase.firestore.FieldValue.serverTimestamp(), l = ids.split(",").filter(id => eksikler.some(x => x.id === id && x.durum === "acik" && x.ana && !!x.alindi !== alindi));
  if (!l.length) return;
  l.forEach(id => w.update(db.collection("eksikler").doc(id), { alindi, alanUid: aktifKullanici.id, alan: aktifKullanici.ad || "", alinAt: ts }));
  await eksikYaz(w.commit(), alindi ? "✓ Alındı, üstü çizildi" : "Çizgi kaldırıldı");
}

const eksikUrunleri = l => '<ul class="eksik-urunler">' + l.map(k => '<li><b>' + esc(miktarYaz({ barkod: k.b, urun: k.ad, adet: k.adet, birim: k.birim })) + (k.birim === "KG" ? "" : " adet") + '</b> ' + esc(k.ad) + (k.b ? ' <small>' + esc(barkodGoster(k.b)) + '</small>' : "") + fotoDugmesi(k.foto) + '</li>').join("") + '</ul>';
const eksikSahibi = x => x.uid === aktifKullanici.id || aktifKullanici.rol === "admin";   // silme ve tamamlandı yalnız yazan ya da yönetici (firestore.rules)

function eksikKartHtml(x) {
  const bitti = x.durum === "tamam", id = esc(x.id), otekiAd = esc(subeAdi(otekiSube(x.subeId))), yonetici = aktifKullanici.rol === "admin";
  const dugme = (yazi, is, sinif) => '<button type="button" class="btn-inline ' + (sinif || "btn-gray") + '" data-id="' + id + '" onclick="' + is + '">' + yazi + '</button>';
  let dugmeler;
  if (bitti) dugmeler = '<span class="not">✅ ' + esc(x.tamamlayan || "") + " · " + esc(kisaZaman(zamanMs(x.tamamAt))) + '</span>' +
    (eksikSahibi(x) || x.tamamUid === aktifKullanici.id ? dugme("↩️ Listeye geri al", "eksikGeriAc(this.dataset.id)") : "");
  else dugmeler = dugme("🚚 " + otekiAd + " arabasına yükle", "eksikGonderAc(this.dataset.id)", "btn-primary") +
    (x.ana ? (eksikSahibi(x) ? dugme("↩️ Ana listeden çıkar", "eksikAnaYaz(this.dataset.id,false)") : "")
      : dugme("✔️ " + otekiAd + ": var", "eksikVarAc(this.dataset.id)") + dugme("❌ " + otekiAd + ": yok", "eksikAnaYaz(this.dataset.id,true)")) +
    dugme("💬 Yaz", "eksikCevapla(this.dataset.id)") +
    (eksikSahibi(x) ? dugme("✅ Tamamlandı", "eksikBitirAc(this.dataset.id)", "btn-success") + (yonetici || x.farkDurum !== "acik" ? dugme("Sil", "eksikSil(this.dataset.id)") : "") : "");
  return '<div class="eksik-kart sube-' + esc(x.subeId) + (bitti ? " bitti" : "") + '">' +
    '<div class="eksik-sube">' + '🏬 ' + esc(subeAdi(x.subeId)) + ' şubesinde eksik' + '</div>' +
    (x.ana && !bitti ? '<div class="eksik-ana">📋 ' + (varYazi(x) ? otekiAd + ': ' + esc(varYazi(x).toLocaleLowerCase("tr-TR")) : 'İki şubede de yok') + ', alınacak' + (x.anaAd ? " · " + esc(x.anaAd) : "") + '</div>' : "") +
    '<b class="eksik-ad">' + esc(x.ad) + '</b>' +
    (x.not ? '<div class="eksik-not">' + esc(x.not) + '</div>' : "") + (x.foto ? '<div>' + fotoDugmesi(x.foto) + '</div>' : "") +
    ((x.istenen || []).length ? '<div class="not">İstenen:</div>' + eksikUrunleri(x.istenen) : "") +
    ((x.barkodlar || []).length ? '<div class="not">Ürünler:</div><ul class="eksik-urunler">' + x.barkodlar.map(k => '<li>' + esc(k.ad || "Listede yok") + ' <small>' + esc(barkodGoster(k.b)) + '</small></li>').join("") + '</ul>' : "") +
    '<div class="not">' + esc(x.personel || "") + " · " + esc(kisaZaman(zamanMs(x.createdAt))) + (x.barkod ? " · " + esc(x.barkod) : "") + '</div>' +
    ((x.gelen || []).length ? '<div class="eksik-yolda"><b>📥 Gelen</b> · ' + esc(x.tamamlayan || "") + eksikUrunleri(x.gelen) + '</div>' : "") +
    (x.cevaplar || []).map(c => '<div class="eksik-cevap"><b>' + esc(c.ad) + (c.sube === "tum" ? "" : " (" + esc(subeAdi(c.sube)) + ")") + ':</b> ' + esc(c.metin) + ' <small>' + esc(kisaZaman(+c.t)) + '</small></div>').join("") +
    '<div class="action-group">' + dugmeler + '</div></div>';
}

let eksikAraZamanlayici = null;
function eksikAraYaz() {
  eksikSecilen = null;
  clearTimeout(eksikAraZamanlayici);
  eksikAraZamanlayici = setTimeout(() => {
    const q = $("eksikUrun").value.trim(), r = q.length < 2 ? [] : urunBulListe(q, 6);
    $("eksikOneriler").innerHTML = r.map(([b, a]) =>
      '<button type="button" class="oneri" data-b="' + esc(b) + '" onclick="eksikUrunSec(this.dataset.b)"><b>' + esc(a) + '</b><span>' + esc(barkodGoster(b)) + '</span></button>').join("");
  }, 150);
}
function eksikUrunSec(b) {   // listeden, kameradan ya da yazılan barkoddan
  let ad = urunAdi(b) || altAd(b);
  if (!ad) {
    ad = kayitsizAdSor(b);
    if (ad === null) return false;
    if (!ad) { uyari("Ürünün adını yazın", true); return false; }
  }
  clearTimeout(eksikAraZamanlayici);
  eksikSecilen = { b, ad };
  $("eksikUrun").value = ad;
  $("eksikOneriler").innerHTML = "";
  $("eksikNot").focus();
  return true;
}
function eksikKamera() {
  bolumKameraDegistir("eksikReader", async b => {
    await bolumKameraKapat();
    eksikUrunSec(b);
  });
}

// Yazma sunucuya ulaşmadan ekran kilitlenmesin; internet gelince Firestore kendisi gönderir.
async function eksikYaz(is, tamam) {
  try {
    const s = await sureliBekle(is, 8000);
    uyari(s === "tamam" ? tamam : "📴 İnternet yavaş. Bağlantı gelince gönderilecek.", s !== "tamam");
    return true;
  } catch (e) { alert("Yapılamadı: " + (eksikHata || hataMetni(e))); return false; }
}

let eksikSubeCevap = null;
const eksikSubeSor = ad => eksikSecimSor("Hangi şubenin eksiği?", ad, SUBE_IDLERI.map(id => [id, "🏬 " + subeler[id]]));
function eksikSecimSor(baslik, ad, secenekler, zorunlu) {   // [[kimlik, yazı, yeşil mi]] → seçilen kimlik; vazgeçilirse "". zorunlu: Vazgeç düğmesi olmaz
  $("eksikSubeVazgec").style.display = zorunlu ? "none" : "";
  $("eksikSubeBaslik").innerText = baslik;
  $("eksikSubeAd").innerText = ad;
  $("eksikSubeDugmeler").innerHTML = secenekler.map(([id, yazi, yesil]) => '<button type="button" class="btn ' + (SUBE_IDLERI.includes(id) ? "sube-" + id : yesil ? "btn-success" : "btn-primary") + '" data-id="' + esc(id) + '" onclick="eksikSubeSec(this.dataset.id)">' + esc(yazi) + '</button>').join("");
  $("eksikSubeModal").style.display = "flex";
  if (eksikSubeCevap) eksikSubeCevap("");
  return new Promise(tamam => { eksikSubeCevap = tamam; });
}
function eksikSubeSec(id) { $("eksikSubeModal").style.display = "none"; const f = eksikSubeCevap; eksikSubeCevap = null; if (f) f(id); }

/* ÇOKLU ÜRÜN PENCERESİ: barkod okut → kaç adet → listeye. İki yerde kullanılır: eksik yazarken istenen çeşitler, gönderirken giden ürünler. */
let eksikIstenen = [];       // yazılan eksiğin çeşitleri [{b, ad, adet, birim}]
let eksikKoli = null;        // açık pencere: {id: eksik ("" = istenenler, "ekstra", "araba" = teslim alma), l: [...], b, ad}
let eksikGidiyor = false;
function eksikIstenenAc() { eksikKoliAc("", "Hangi ürünler, kaç tane?", eksikIstenen.slice(), "✔️ Tamam"); }
function eksikGonderAc(id) {
  const x = eksikler.find(e => e.id === id);
  if (x) eksikKoliAc(id, "🚚 " + arabaYonu(x) + " arabasına yükle: " + x.ad, [], "🚚 Arabaya yükle");
}
function yukDuzenleAc(id) {   // yola çıkmamış arabadaki yük
  const x = eksikler.find(e => e.id === id && e.durum === "yukleniyor");
  if (!x) return;
  eksikKoliAc(id, "✏️ Arabadaki yükü düzenle" + (x.ekstra ? "" : ": " + x.ad), x.gonderilen.map(k => Object.assign({}, k)), "✅ Kaydet");
  eksikKoli.yuk = true;
}
// Tamamlandı: ürün başka yoldan geldi. Yine okutulup sayılmadan listeden kalkmaz.
function eksikBitirAc(id) {
  const x = eksikler.find(e => e.id === id);
  if (x) eksikKoliAc(id, "✅ Tamamlandı: " + x.ad, [], "✅ Saydım, listeden kaldır", (x.istenen || []).length ? x.istenen : [{ b: x.barkod || "", ad: x.ad }], true);
}
const koliAyni = (k, b, ad) => b ? k.b === b : !k.b && k.ad === ad;
// Gönderilen ile sayılan arasındaki farklar, okunacak cümleler halinde
function koliFarkListe(giden, gelen) {   // [{b, ad, birim, giden, gelen}]
  const f = [];
  giden.forEach(g => { const n = (gelen.find(k => koliAyni(k, g.b, g.ad)) || {}).adet || 0; if (n !== g.adet) f.push({ b: g.b || "", ad: g.ad, birim: g.birim, giden: g.adet, gelen: n }); });
  gelen.forEach(k => { if (!giden.some(g => koliAyni(g, k.b, k.ad))) f.push({ b: k.b || "", ad: k.ad, birim: k.birim, giden: 0, gelen: k.adet }); });
  return f;
}
function eksikKoliAc(id, baslik, l, yazi, beklenen, bitir) {   // beklenen: okutulup sayılacak ürünler; bitir: gönderilmeden tamamlanan eksik
  bolumKameraKapat();
  eksikKoli = { id, l, yazi, beklenen, bitir, b: "", ad: "", foto: "", kg: false, degisen: null };
  // Mal giderken, gelirken ve tamamlanırken ad seçilmez: ürün okutulur, barkodu yoksa fotoğrafı çekilir. Yalnız eksik yazarken genel ad yazılabilir.
  $("koliUrun").placeholder = id ? "Barkodu okutun" : "Barkod ya da ürün adı";
  $("btnKoliFoto").style.display = id ? "" : "none";
  $("koliBaslik").innerText = baslik;
  $("koliUrun").value = "";
  $("koliAdetAlani").style.display = "none";
  $("eksikKoliModal").style.display = "flex";
  koliCiz();
  koliOner();
}
function koliKapat() { bolumKameraKapat(); eksikKoli = null; $("eksikKoliModal").style.display = "none"; }
function koliKamera() { bolumKameraDegistir("koliReader", koliSec, () => !eksikKoli || $("koliAdetAlani").style.display !== "none" || $("eksikSubeModal").style.display === "flex"); }
function koliOner() {
  const bekler = (yazi, ek) => '<div class="koli-bekler">' + yazi + (ek || "") + '</div>';
  if (eksikKoli.araba) {   // teslim alma: barkodlu ürün okutulur, barkodsuza dokunup fotoğrafı çekilir; gönderilen adet gösterilmez
    $("koliOneriler").innerHTML = eksikKoli.beklenen.filter(g => !eksikKoli.l.some(k => koliAyni(k, g.b, g.ad))).map(g => g.b
      ? bekler('📷 <b>' + esc(g.ad) + '</b> okutulacak')
      : bekler('📸 <b>' + esc(g.ad) + '</b> barkodsuz' + fotoDugmesi(g.foto), '<button type="button" class="btn btn-warn" data-a="' + esc(g.ad) + '" onclick="koliFotoAc(this.dataset.a)">Fotoğrafını çek ve say</button>')).join("");
    return;
  }
  if (eksikKoli.ekstra || eksikKoli.yuk) { $("koliOneriler").innerHTML = eksikKoli.l.length ? "" : bekler("📷 Giden ürünlerin barkodunu sırayla okutun, barkodu yoksa fotoğrafını çekin."); return; }
  const x = eksikKoli.id && eksikler.find(e => e.id === eksikKoli.id);
  if (x) {   // gönderme / tamamlama: yazılan istek yalnız hatırlatmadır, seçilemez
    const istek = (x.istenen || []).length ? x.istenen : [{ b: x.barkod || "", ad: x.ad }];
    $("koliOneriler").innerHTML = istek.filter(g => !g.b || !eksikKoli.l.some(k => k.b === g.b)).map(g => g.b ? bekler('📷 <b>' + esc(g.ad) + '</b> okutulacak') : eksikKoli.l.length ? "" : bekler('📝 İstenen: <b>' + esc(g.ad) + '</b><br>Barkodunu okutun, barkodu yoksa fotoğrafını çekin.')).join("");
    return;
  }
  const q = $("koliUrun").value.trim(), l = q.length >= 2 ? urunBulListe(q, 6) : [];
  $("koliOneriler").innerHTML = l.map(([b, a]) =>
    '<button type="button" class="oneri" data-b="' + esc(b) + '" data-a="' + esc(a) + '" onclick="koliSec(this.dataset.b,this.dataset.a)"><b>' + esc(a) + '</b><span>' + esc(barkodGoster(b)) + '</span></button>').join("");
}
let koliFotoHedef = "";   // teslim alırken fotoğrafı çekilen barkodsuz ürünün adı
function koliFotoAc(ad) {
  if (eksikKoli.l.filter(k => k.foto).length >= 20) { alert("Bir seferde en fazla 20 fotoğraflı ürün eklenir. Kalanı ayrı gönderin."); return; }
  koliFotoHedef = ad || "";
  bolumKameraKapat();
  $("koliFotoDosya").click();
}
async function koliFotoSecildi(input) {
  const f = input.files && input.files[0], koli = eksikKoli;
  input.value = "";
  if (!f || !koli) return;
  if (!f.type.startsWith("image/")) { alert("Lütfen fotoğraf seçin."); return; }
  const adres = URL.createObjectURL(f);
  let foto = "";
  try { foto = await fotoKucult(adres, 700, 0.5); } catch (e) { alert("Fotoğraf açılamadı. Yeniden çekin."); }
  URL.revokeObjectURL(adres);
  if (foto && eksikKoli === koli) koliSec("", koliFotoHedef, foto);
}
function koliYazildi() {   // barkod ya da genel ürün adı
  const v = urunAdiSade($("koliUrun").value);
  if (!v) { uyari(eksikKoli.id ? "Barkodu okutun" : "Barkod okutun ya da ürün adını yazın", true); return; }
  if (/^\d{6,14}$/.test(v) || urunAdi(v)) koliSec(barkodCoz(v));
  else if (eksikKoli.id) uyari("Ad yazılmaz: barkodu okutun, barkodu yoksa fotoğrafını çekin", true, 3500);
  else koliSec("", v);
}
function koliSec(b, ad, foto) {   // foto: barkodsuz ürünün fotoğrafı (gönderme, teslim alma ve tamamlamada zorunlu)
  if (!eksikKoli || (b && !gecerliBarkod(b)) || (eksikKoli.id && !b && !foto)) return;
  const beklenen = (eksikKoli.beklenen || []).find(g => koliAyni(g, b, ad)) || {};
  eksikKoli.degisen = null;
  eksikKoli.b = b;
  eksikKoli.foto = foto || "";
  eksikKoli.ad = (b && (beklenen.ad || urunAdi(b) || altAd(b))) || ad || "";
  const once = eksikKoli.l.find(k => b ? k.b === b : !foto && !k.b && k.ad === eksikKoli.ad);
  $("koliSecilen").innerText = eksikKoli.ad || (foto ? "Barkodsuz ürün: adını yazın" : "Bu ürün listede yok, adını yazın");
  $("koliSecilenBarkod").innerText = (b ? barkodGoster(b) : "") + (once ? " · Listede " + sayiYaz(once.adet) + " var, üzerine eklenir" : "");
  const resim = /^data:/.test(foto || "") ? foto : eksikFotolar.get(foto) || "";   // kayıtlı fotoğrafın yalnız kimliği gelir
  $("koliFotoGoster").style.display = resim ? "block" : "none";
  if (resim) $("koliFotoGoster").src = resim;
  $("koliAd").value = "";
  $("koliAd").style.display = eksikKoli.ad ? "none" : "block";
  $("koliBirim").style.display = b ? "none" : "";   // barkodlu üründe birim listeden bellidir
  $("koliAdet").value = eksikKoli.id ? "" : 1;      // mal sayan sayıyı kendi yazar
  $("koliAdetAlani").style.display = "block";
  koliBirimSec(!b && beklenen.birim ? beklenen.birim === "KG" : kgMi(b, eksikKoli.ad));
  if (eksikKoli.kg) $("koliAdet").value = "";
  $("koliAdetAlani").scrollIntoView({ block: "center" });
  const g = $(eksikKoli.ad ? "koliAdet" : "koliAd");
  g.focus();
  g.select();
}
function koliDuzelt(i) {   // listedeki satırın sayısını değiştir
  const k = eksikKoli && eksikKoli.l[i];
  if (!k) return;
  koliSec(k.b || "", k.ad, k.foto || (k.b ? "" : "-"));
  eksikKoli.ad = k.ad;
  eksikKoli.degisen = k;
  $("koliSecilen").innerText = k.ad;
  $("koliSecilenBarkod").innerText = (k.b ? barkodGoster(k.b) + " · " : "") + "Şimdi " + adetYaz(k) + ", yenisini yazın";
  $("koliAd").style.display = "none";
  koliBirimSec(k.birim === "KG");
  $("koliAdet").value = String(k.adet).replace(".", ",");
  $("koliAdet").focus();
  $("koliAdet").select();
}
function koliBirimSec(kg) {
  eksikKoli.kg = kg;
  $("koliBirimAdet").className = kg ? "" : "active";
  $("koliBirimKg").className = kg ? "active" : "";
  $("koliAdetYazi").innerText = kg ? "Kaç KG?" : "Kaç adet?";
}
function koliAdetIptal() { $("koliAdetAlani").style.display = "none"; }
function koliAdetTamam() {
  if (!eksikKoli) return;
  const { b, foto, id, degisen } = eksikKoli;
  let ad = eksikKoli.ad || urunAdiSade($("koliAd").value);
  const kg = b ? kgMi(b, ad) : eksikKoli.kg, adet = miktarCoz($("koliAdet").value, kg);
  if (ad.length < 2) { uyari("Ürünün adını yazın", true); $("koliAd").focus(); return; }
  if (adet === null) { uyari(miktarUyari(kg), true, 3000); $("koliAdet").focus(); return; }
  if (id && !b && !foto) return;
  if (degisen) {
    Object.assign(degisen, { adet, birim: kg ? "KG" : "Adet" });
    koliEklendi();
    yeterMi(degisen);
    return;
  }
  if (foto && !eksikKoli.ad) for (let n = 2, kok = ad.slice(0, 115); eksikKoli.l.some(k => !k.b && k.ad === ad); n++) ad = kok + " " + n;   // aynı adla iki ayrı barkodsuz ürün karışmasın
  const once = eksikKoli.l.find(k => koliAyni(k, b, ad));
  if (once) once.adet = uclu(once.adet + adet);
  else if (eksikKoli.l.length >= (eksikKoli.araba ? 300 : 60)) { alert(eksikKoli.araba ? "En fazla 300 çeşit sayılır." : "Bir seferde en fazla 60 çeşit eklenir. Kalanı ayrı ekleyin."); return; }
  else eksikKoli.l.push({ b, ad, adet, birim: kg ? "KG" : "Adet", ...(foto ? { foto } : {}) });
  koliEklendi();
  yeterMi(eksikKoli.l.find(k => koliAyni(k, b, ad)));
}
/* Arabaya 10 ya da daha az konan her üründe sorulur: yeter mi, yoksa dışarıdan da alınsın mı? "Yetmez" denen ürün araba yola çıkınca Ana Eksik'e yazılır. */
const YETER_SINIR = 10;
async function yeterMi(k) {
  const koli = eksikKoli;
  if (!k || !koli.id || koli.araba || koli.bitir) return;   // yalnız arabaya yüklerken
  delete k.yetmez;
  if (k.adet <= YETER_SINIR && await eksikSecimSor("Bu kadarı yeter mi?", k.ad + "\n" + adetYaz(k) + " gidiyor", [["yeter", "✅ Yeter", true], ["yetmez", "📋 Yetmez, Ana Eksik'e yaz"]], true) === "yetmez") k.yetmez = true;
  if (eksikKoli === koli) koliCiz();
}
function koliEklendi() {
  eksikKoli.degisen = null;
  $("koliUrun").value = "";
  koliAdetIptal();
  if (document.activeElement) document.activeElement.blur();
  bip();
  koliCiz();
  koliOner();
}
function koliCikar(i) { eksikKoli.l.splice(i, 1); koliCiz(); koliOner(); }
const YETMEZ_ISARET = '<em class="yetmez">📋 Ana Eksik\'e yazılacak</em>';
function koliCiz() {
  const l = eksikKoli.l;
  $("koliListe").innerHTML = l.map((k, i) => '<div class="koli-satir"><span><b>' + esc(k.ad) + '</b><small>' + esc(k.b ? barkodGoster(k.b) : k.foto ? "📷 Barkodsuz, fotoğraflı" : "Barkodsuz") + '</small>' + (k.yetmez ? YETMEZ_ISARET : "") + '</span><strong>' + esc(sayiYaz(k.adet) + (k.birim === "KG" ? " KG" : "")) + '</strong><button type="button" class="koli-kalem" onclick="koliDuzelt(' + i + ')" aria-label="Sayıyı değiştir">✏️</button><button type="button" class="btn-del" onclick="koliCikar(' + i + ')" aria-label="Satırı çıkar">✕</button></div>').join("") ||
    '<div class="not">Henüz ürün yok. Barkodları sırayla okutun.</div>';
  $("btnKoliTamam").innerText = eksikKoli.yazi + (l.length ? " (" + l.length + " çeşit)" : "");
}
function eksikIstenenCiz() {
  $("eksikIstenenListe").innerHTML = eksikIstenen.length ? eksikUrunleri(eksikIstenen) : "";
}
// Yeni çekilen fotoğraflar ayrı belgeye yazılır, satırda yalnız kimliği kalır
function koliFotolar(w, l, eksikId, ts) {
  return l.map(k => {
    if (!/^data:/.test(k.foto || "")) return k;
    const ref = db.collection("eksikFoto").doc();
    w.set(ref, { foto: k.foto, uid: aktifKullanici.id, eksikId, createdAt: ts });
    eksikFotolar.set(ref.id, k.foto);
    return Object.assign({}, k, { foto: ref.id });
  });
}
async function koliTamam() {
  if (!eksikKoli || eksikGidiyor) return;
  if ($("koliAdetAlani").style.display !== "none") { uyari("Önce adedi yazıp Ekle'ye basın", true); return; }
  const { id, l, araba, bitir, ekstra, yuk } = eksikKoli;
  if (!id) { eksikIstenen = l; koliKapat(); eksikIstenenCiz(); return; }
  if (!l.length) { uyari(araba || bitir ? "Gelen ürünleri okutup sayın" : yuk ? "Yük boş kalamaz. Tamamını indirmek için arabada Çıkar'a basın" : "Yüklediğiniz ürünleri okutun", true, 3500); return; }
  if (araba) return arabaTeslimYaz();
  const x = ekstra ? { subeId: ekstra } : eksikler.find(e => e.id === id && e.durum === (yuk ? "yukleniyor" : "acik"));
  if (!x) { alert(yuk ? "Bu yük artık düzenlenemez: araba yola çıkmış ya da yük indirilmiş." : "Bu eksik artık açık değil: başkası arabaya yüklemiş ya da kapatmış."); koliKapat(); return; }
  eksikGidiyor = $("btnKoliTamam").disabled = true;
  const w = db.batch(), belge = ekstra ? db.collection("eksikler").doc() : eksikBelge(id), ts = sunucuSaati(), kim = aktifKullanici.id, kimAd = aktifKullanici.ad || "", urunlerL = koliFotolar(w, l, belge.id, ts);
  const yukleme = { durum: "yukleniyor", gonderilen: urunlerL, araba: ekstra || !yuk ? yuklenenAraba(x.subeId) : "", yukleyenUid: kim, yukleyen: kimAd, yukleAt: ts };
  if (ekstra) w.set(belge, Object.assign({ ad: ekstraAdi(l), barkod: "", not: "", subeId: ekstra, ekstra: true, uid: kim, personel: kimAd, cevaplar: [], createdAt: ts }, yukleme));
  else w.update(belge, bitir ? { durum: "tamam", gelen: urunlerL, tamamlayan: kimAd, tamamUid: kim, tamamAt: ts } : yuk ? Object.assign({ gonderilen: urunlerL, yukleAt: ts }, x.ekstra ? { ad: ekstraAdi(l) } : {}) : yukleme);
  const oldu = await eksikYaz(w.commit(), bitir ? "✅ Tamamlandı, listeden kalktı" : yuk ? "✅ Yük güncellendi" : "🚚 Arabaya yüklendi. Araba dolunca Transfer Süreci'nde Yola çık'a basın");
  eksikGidiyor = $("btnKoliTamam").disabled = false;
  if (oldu) koliKapat();
  if (oldu && bitir) bitenleriYenile();
}

let eksikYaziliyor = false;
/* Eksiğin fotoğrafı (isteğe bağlı): küçültülür, ayrı belgeye yazılır (eksikFoto), eksikte yalnız kimliği durur. */
let eksikFotoYeni = "";
const FOTOLU_AD = "Fotoğraftaki ürün";   // adı yazılmadan fotoğrafla bildirilen
function eksikFotoCiz() {
  $("eksikFotoKutu").style.display = eksikFotoYeni ? "" : "none";
  if (eksikFotoYeni) $("eksikFotoGoster").src = eksikFotoYeni; else $("eksikFotoGoster").removeAttribute("src");
  $("btnEksikFoto").textContent = eksikFotoYeni ? "📸 Yeniden çek" : "📸 Fotoğraf çek (isteğe bağlı)";
}
async function eksikFotoSecildi(input) {
  const f = input.files && input.files[0];
  input.value = "";
  if (!f || !aktifKullanici) return;
  if (!f.type.startsWith("image/")) { alert("Lütfen fotoğraf seçin."); return; }
  const adres = URL.createObjectURL(f);
  try { eksikFotoYeni = await fotoKucult(adres, 700, 0.5); } catch (e) { alert("Fotoğraf açılamadı. Yeniden çekin."); }
  URL.revokeObjectURL(adres);
  eksikFotoCiz();
}
function eksikFotoKaldir() { eksikFotoYeni = ""; eksikFotoCiz(); }

async function eksikEkle(ana) {   // ana: yönetici, şube listesine uğramadan Ana Eksik'e yazar
  if (!aktifKullanici || eksikYaziliyor) return;
  const foto = eksikFotoYeni, yazilan = urunAdiSade($("eksikUrun").value) || (eksikIstenen[0] || {}).ad || (foto ? FOTOLU_AD : "");
  if (!yazilan) { uyari("Eksik ürünün adını yazın, barkodunu okutun ya da fotoğrafını çekin", true); $("eksikUrun").focus(); return; }
  // Kutuya barkod yazıldıysa listedeki adı bulunur; listede yoksa adı sorulur.
  if (!eksikSecilen && (/^\d{6,14}$/.test(yazilan) || urunAdi(yazilan)) && !eksikUrunSec(barkodCoz(yazilan))) return;
  const ad = eksikSecilen ? eksikSecilen.ad : yazilan, barkod = eksikSecilen && !eksikSecilen.b.startsWith("BZ-") ? eksikSecilen.b : "";
  ana = (ana === true || eksikFiltre === "ana") && aktifKullanici.rol === "admin";   // o sekmede Enter de Ana Eksik'e yazar
  // personel iki şubede de çalışır: her seferinde sorulur
  const secim = await (ana ? eksikSecimSor("Hangi şube için alınacak?", ad, SUBE_IDLERI.map(id => [id, "🏬 " + subeler[id]]).concat([["ikisi", "🏬🏬 İkisi de"]])) : eksikSubeSor(ad));
  if (!secim || !aktifKullanici) return;
  const secilen = secim === "ikisi" ? SUBE_IDLERI : [secim], ayni = x => barkod ? barkodlari(x).includes(barkod) : kucukHarf(x.ad) === kucukHarf(ad);
  if (ad !== FOTOLU_AD && eksikler.some(x => secilen.includes(x.subeId) && ayni(x) && (!ana || (x.durum === "acik" && x.ana))) &&
    !confirm(ad + (ana ? " Ana Eksik listesinde" : " bu şubenin listesinde") + " zaten var. Yine de yazılsın mı?")) return;
  eksikYaziliyor = true;
  const w = db.batch(), ts = sunucuSaati(), not = $("eksikNot").value.trim().slice(0, 200), anaAlan = ana ? { ana: true, anaUid: aktifKullanici.id, anaAd: aktifKullanici.ad || "", anaAt: ts } : {};
  secilen.forEach(subeId => {
    // Şubenin kendi listesinde bekleyen aynı ürün ikinci kez yazılmaz, Ana Eksik'e geçer
    const bekleyen = ana && ad !== FOTOLU_AD && !not && !foto && !eksikIstenen.length && eksikler.find(x => x.subeId === subeId && x.durum === "acik" && !x.ana && ayni(x));
    if (bekleyen) { w.update(eksikBelge(bekleyen.id), anaAlan); return; }
    const belge = db.collection("eksikler").doc(), [f] = koliFotolar(w, [{ foto }], belge.id, ts);
    w.set(belge, {
      ad, barkod, not, subeId, ...(eksikIstenen.length ? { istenen: eksikIstenen } : {}), ...(f.foto ? { foto: f.foto } : {}), ...anaAlan,
      uid: aktifKullanici.id, personel: aktifKullanici.ad || "", durum: "acik", cevaplar: [], createdAt: ts
    });
  });
  const oldu = await eksikYaz(w.commit(), (ana ? "📋 Ana Eksik'e yazıldı: " : "🛒 Listeye yazıldı: ") + ad);
  eksikYaziliyor = false;
  if (!oldu) return;
  eksikSecilen = null;
  $("eksikUrun").value = $("eksikNot").value = "";
  eksikIstenen = [];
  eksikIstenenCiz();
  eksikFotoKaldir();
  $("eksikOneriler").innerHTML = "";
  $("eksikUrun").focus();
}

async function eksikCevapla(id, hazir) {
  const x = eksikler.find(e => e.id === id);
  if (!x) return;
  const metin = String(hazir || prompt(x.ad + " için cevabınız:") || "").trim().slice(0, 200);
  if (!metin) return;
  if ((x.cevaplar || []).length >= 30) { alert("Bu ürüne çok fazla cevap yazıldı. Tamamlayıp yeniden yazın."); return; }
  await eksikYaz(db.collection("eksikler").doc(id).update({
    cevaplar: firebase.firestore.FieldValue.arrayUnion({ uid: aktifKullanici.id, ad: aktifKullanici.ad || "", sube: hazir ? otekiSube(x.subeId) : aktifKullanici.subeId, metin, t: Date.now() })
  }), "💬 Cevap gönderildi");
}

async function eksikGeriAc(id) {   // yanlış kapatılan eksik yeniden listeye
  const x = kontrolBekleyen.concat(teslimGecmis || [], eksikBitenler || []).find(e => e.id === id);
  if (!x || !confirm(x.ad + " yeniden eksik listesine dönsün mü?")) return;
  const o = { durum: "acik" };
  ["tamamlayan", "tamamUid", "tamamAt", "gelen", "ilkGelen", "duzeltAt", "yeniden", "gonderilen", "gonderenUid", "gonderen", "gonderAt", "araba", "yukleyenUid", "yukleyen", "yukleAt", "kontrol", "kontrolEden", "kontrolAt"].forEach(k => { o[k] = alanSil(); });
  if (x.farkDurum === "acik") o.farkDurum = "goruldu";   // raporu yönetici açtı
  if (await eksikYaz(eksikBelge(id).update(o), "↩️ Listeye döndü")) bitenleriYenile();
}

/* EKSTRA: eksik yazılmadan arabaya yüklenen mal. Yükleme, yola çıkma, teslim alma ve rapor eksiklerle aynıdır.
   Araba hiç gelmezse eksik listesine dönmez: "iptal" olur ve yöneticinin kontrol listesine düşer. */
const ekstraAdi = l => ("EKSTRA: " + l[0].ad).slice(0, 105) + (l.length > 1 ? " +" + (l.length - 1) + " CESIT" : "");
async function ekstraAc(subeId) {
  const hedef = subeId || await eksikSecimSor("Araba nereden nereye gidiyor?", "", SUBE_IDLERI.map(id => [id, "🚚 " + subeAdi(otekiSube(id)) + " → " + subeAdi(id)]));
  if (!hedef || !aktifKullanici) return;
  eksikKoliAc("ekstra", "🚚 " + subeAdi(otekiSube(hedef)) + " → " + subeAdi(hedef) + " arabasına yükle", [], "🚚 Arabaya yükle");
  eksikKoli.ekstra = hedef;
  koliOner();
}

/* EKSİK TESLİM RAPORU (yalnız yönetici): gönderilenle sayılan tutmazsa ya da mal hiç gelmezse. farkDurum: "acik" → yönetici bakınca "goruldu". */
let eksikFarklar = [];
function eksikFarkDinle() {
  let ilk = true;
  return db.collection("eksikler").where("farkDurum", "==", "acik").onSnapshot(s => {
    const eski = new Set(eksikFarklar.map(x => x.id));
    eksikFarklar = s.docs.map(d => Object.assign({ id: d.id }, d.data())).filter(x => tumSube() || x.subeId === aktifKullanici.subeId).sort((a, b) => farkZamani(b) - farkZamani(a));
    const yeni = !ilk && eksikFarklar.find(x => !eski.has(x.id));
    ilk = false;
    if (yeni) { bip(); if (navigator.vibrate) navigator.vibrate(300); uyari("⚠️ Eksik teslim: " + arabaYonu(yeni) + "\n" + farkSatirlari(farkGruplari().find(g => g.includes(yeni))).slice(0, 4).map(farkYazi).join("\n"), true, 7000); }
    eksikCiz();
  }, () => { /* liste zaten kendi hatasını gösterir */ });
}
const farkAraba = x => x.araba || (x.gelmedi || {}).araba || "tek-" + x.id;
function farkGruplari(l) {   // aynı arabanın farkları tek kutuda
  const m = new Map();
  (l || eksikFarklar).forEach(x => { const k = farkAraba(x); m.has(k) ? m.get(k).push(x) : m.set(k, [x]); });
  return [...m.values()];
}
const farkZamani = x => Math.max(x.durum === "tamam" ? zamanMs(x.tamamAt) : 0, (x.gelmedi || {}).t || 0);
function farkSatirlari(g) {   // aynı arabanın belgeleri → [{b, ad, birim, giden, gelen, gonderen, alan, t, gonderT, hic}]; aynı ürün tek satır
  const gelmeyen = g.filter(x => x.gelmedi), alinan = g.filter(x => x.durum === "tamam" && (x.gonderilen || []).length), q = (gelmeyen[0] || {}).gelmedi, y = alinan[0];
  return kalemTopla(gelmeyen.map(x => x.gelmedi), "gonderilen").map(k => ({ b: k.b || "", ad: k.ad, birim: k.birim, giden: k.adet, gelen: 0, gonderen: q.gonderen, alan: q.bildiren, t: +q.t, gonderT: +q.gonderT, hic: true }))
    .concat(y ? koliFarkListe(kalemTopla(alinan, "gonderilen"), kalemTopla(alinan, "gelen")).map(f => Object.assign(f, { gonderen: y.gonderen, alan: y.tamamlayan, t: zamanMs(y.tamamAt), gonderT: zamanMs(y.gonderAt) })) : []);
}
const farkBirim = f => f.birim === "KG" ? " KG" : " adet";
const farkYazi = f => f.ad + ": " + sayiYaz(f.giden) + farkBirim(f) + " gönderildi, " + (f.gelen ? sayiYaz(f.gelen) + farkBirim(f) + " geldi" : "gelmedi");
function farkKutusuHtml() {
  if (aktifKullanici.rol !== "admin") return "";
  const excel = '<button type="button" class="btn-inline btn-gray" onclick="farkExcel()">📊 Eksik teslim raporu (Excel)</button>';
  if (!eksikFarklar.length) return excel;
  return '<div class="fark-kutu"><b>⚠️ Eksik teslim: ' + farkGruplari().length + ' araba</b>' + farkGruplari().map(g => {
    const x = g[0], l = farkSatirlari(g), s = l[l.length - 1] || {};
    return '<div class="fark-satir"><b>' + esc(arabaYonu(x)) + '</b>' + l.map(f => '<div class="koli-fark">' + esc(farkYazi(f)) + '</div>').join("") +
      '<small>Gönderen: ' + esc(s.gonderen || "-") + ' · Teslim alan: ' + esc(s.alan || "-") + ' · ' + esc(kisaZaman(s.t)) + '</small>' +
      '<button type="button" class="btn-inline btn-success" data-id="' + esc(farkAraba(x)) + '" onclick="farkGordum(this.dataset.id)">✔️ Gördüm</button></div>';
  }).join("") + excel + '</div>';
}
function farkGordum(id) {
  const w = db.batch();
  eksikFarklar.filter(x => farkAraba(x) === id).forEach(x => w.update(eksikBelge(x.id), { farkDurum: "goruldu", farkGoren: aktifKullanici.ad || "", farkAt: sunucuSaati() }));
  return eksikYaz(w.commit(), "✔️ Görüldü. Excel raporunda durur.");
}
async function farkExcel() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  if (!window.XLSX) { alert("Excel kütüphanesi yüklenemedi. İnterneti kontrol edip sayfayı yenileyin."); return; }
  try {
    const l = (await db.collection("eksikler").where("farkDurum", "in", ["acik", "goruldu"]).get()).docs.map(d => Object.assign({ id: d.id }, d.data())).filter(x => tumSube() || x.subeId === aktifKullanici.subeId);
    const tarih = t => t ? new Date(t).toLocaleString("tr-TR") : "";
    const rows = farkGruplari(l).flatMap(g => farkSatirlari(g).map(f => { const x = g[0]; return [f.t, [tarih(f.t), subeAdi(otekiSube(x.subeId)), subeAdi(x.subeId), f.b, buyukAd(f.ad), f.giden, f.gelen, Math.round((f.gelen - f.giden) * 1000) / 1000, f.birim === "KG" ? "KG" : "Adet",
      f.hic ? "HIC GELMEDI" : f.gelen < f.giden ? "EKSIK" : "FAZLA", f.gonderen || "", tarih(f.gonderT), f.alan || "", g.some(y => y.farkDurum === "acik") ? "YENI" : "GORULDU"]]; })).sort((a, b) => b[0] - a[0]).map(r => r[1]);
    if (!rows.length) { alert("Şimdiye kadar eksik teslim yok."); return; }
    const ws = XLSX.utils.aoa_to_sheet([["Teslim Tarihi", "Çıkan Şube", "Alan Şube", "Barkod", "Ürün Adı", "Gönderilen", "Teslim Alınan", "Fark", "Birim", "Durum", "Gönderen", "Gönderme Tarihi", "Teslim Alan", "Rapor"]].concat(rows));
    ws["!cols"] = [20, 12, 12, 18, 34, 12, 14, 8, 8, 14, 18, 20, 18, 10].map(wch => ({ wch }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Eksik Teslim");
    XLSX.writeFile(wb, "Eksik_Teslim_Raporu_" + tarihYmd(new Date()) + ".xlsx");
  } catch (e) { alert("Rapor hazırlanamadı: " + bolumHatasi(e)); }
}
/* "Var": öteki şubede kaç tane olduğu sorulur, cevap olarak yazılır; 10'dan azsa ürün aynı anda Ana Eksik listesine geçer. */
const VAR_SINIR = 10;
let varIs = null;   // {id, kg}
function varYazi(x) { const c = (x.cevaplar || []).filter(c => /^Var: /.test(c.metin)).pop(); return c ? c.metin : ""; }
function eksikVarAc(id) {
  const x = eksikler.find(e => e.id === id);
  if (!x) return;
  if ((x.cevaplar || []).length >= 30) { alert("Bu ürüne çok fazla cevap yazıldı. Tamamlayıp yeniden yazın."); return; }
  varIs = { id, kg: false };
  $("varBaslik").innerText = subeAdi(otekiSube(x.subeId)) + " şubesinde ne kadar var?";
  $("varUrun").innerText = x.ad;
  $("varMiktar").value = "";
  $("eksikVarModal").style.display = "flex";
  varBirimSec(kgMi(x.barkod, x.ad));
}
function varBirimSec(kg) {
  varIs.kg = kg;
  $("varBirimAdet").className = kg ? "" : "active";
  $("varBirimKg").className = kg ? "active" : "";
  $("varMiktarYazi").innerText = kg ? "Kaç KG?" : "Kaç adet?";
  $("varMiktar").focus();
}
function varKapat() { varIs = null; $("eksikVarModal").style.display = "none"; }
async function varKaydet() {
  if (!varIs) return;
  const { id, kg } = varIs, n = miktarCoz($("varMiktar").value, kg);
  if (n === null) { uyari(kg ? "Ağırlığı yazın (örnek: 1,5)" : "Adedi tam sayı yazın", true); $("varMiktar").focus(); return; }
  const x = eksikler.find(e => e.id === id && e.durum === "acik"), metin = "Var: " + sayiYaz(n) + (kg ? " KG" : " adet");
  varKapat();
  if (!x) { alert("Bu eksik artık açık değil: başkası göndermiş ya da kapatmış."); return; }
  if (n < VAR_SINIR) await eksikAnaYaz(id, true, metin); else await eksikCevapla(id, metin);
}
function eksikAnaYaz(id, ana, cevap) {   // cevap: "Var: 4 adet"; aynı yazmada eklenir
  const x = eksikler.find(e => e.id === id);
  if (!x || (ana && !cevap && !confirm(x.ad + ", " + subeAdi(otekiSube(x.subeId)) + " şubesinde de yok mu?\nAna Eksik listesine geçecek."))) return;
  // Aynı ürünü öteki şube de yazdıysa ikisi birlikte geçer
  const w = db.batch(), ts = firebase.firestore.FieldValue.serverTimestamp();
  (ana ? eksikler.filter(y => y.durum === "acik" && !y.ana && (y.id === id || eksikAyni(x, y))) : [x])
    .forEach(y => w.update(db.collection("eksikler").doc(y.id), { ana, anaUid: aktifKullanici.id, anaAd: aktifKullanici.ad || "", anaAt: ts,
      ...(cevap && y.id === id ? { cevaplar: firebase.firestore.FieldValue.arrayUnion({ uid: aktifKullanici.id, ad: aktifKullanici.ad || "", sube: otekiSube(x.subeId), metin: cevap, t: Date.now() }) } : {}) }));
  return eksikYaz(w.commit(), ana ? "📋 " + (cevap ? cevap + "\n" : "") + "Ana Eksik listesine geçti" : "↩️ Şube listesine döndü");
}

async function eksikSil(id) {
  const x = eksikler.find(e => e.id === id);
  if (!x || !confirm(x.ad + " eksik listesinden silinsin mi?")) return;
  await eksikYaz(eksikSilYaz([x]).commit(), "Silindi: " + x.ad);
}
function eksikSilYaz(l) {
  const w = db.batch();
  l.forEach(x => {
    w.delete(db.collection("eksikler").doc(x.id));
    if (x.foto && aktifKullanici.rol === "admin") w.delete(db.collection("eksikFoto").doc(x.foto));   // kural fotoğrafı yalnız yöneticiye sildirir
  });
  return w;
}

async function eksikBitenleriYukle() {
  try {
    const s = await db.collection("eksikler").orderBy("tamamAt", "desc").limit(30).get();
    eksikBitenler = s.docs.map(d => Object.assign({ id: d.id }, d.data()));
    eksikCiz();
  } catch (e) { alert("Yüklenemedi: " + bolumHatasi(e)); }
}
const GECMIS_SAYFA = 60;
async function teslimGecmisYukle(devam) {   // gönderilenler yeniden eskiye; hâlâ yolda olanlar yukarıda zaten görünür
  try {
    let q = db.collection("eksikler").orderBy("gonderAt", "desc");
    if (devam && teslimSon) q = q.startAfter(teslimSon);
    const l = (await q.limit(GECMIS_SAYFA).get()).docs.map(d => Object.assign({ id: d.id }, d.data()));
    teslimSon = l.length === GECMIS_SAYFA ? l[l.length - 1].gonderAt : null;
    teslimGecmis = (devam && teslimGecmis || []).concat(l.filter(x => x.durum === "tamam" || (x.durum === "iptal" && aktifKullanici.rol === "admin")));
    eksikCiz();
  } catch (e) { alert("Yüklenemedi: " + bolumHatasi(e)); }
}
function bitenleriYenile() { if (eksikBitenler) eksikBitenleriYukle(); if (teslimGecmis) teslimGecmisYukle(); }
function eksikBitenlerDegistir() {
  if (eksikFiltre === "yolda") {
    if (!teslimGecmis) { teslimGecmisYukle(); return; }
    teslimGecmis = teslimSon = null;
  } else {
    if (!eksikBitenler) { eksikBitenleriYukle(); return; }
    eksikBitenler = null;
  }
  eksikCiz();
}

/* ---------- AŞAĞI KAT KONTROL ----------
   1. adım: barkodu okut → barkod doğru mu → (listede yoksa) adı → diğer renk ve modellerin barkodu aynı mı → ayrıysa hangisi olduğu, sıradaki okutulur.
   2. adım: hiç etiketi olmayan ürünün önlü arkalı fotoğrafı çekilir, "Barkodsuz Ürünler" sekmesine düşer (altFoto).
   Barkod kayıtları cihazda saklanır; açılışta yalnız son görülenden sonra değişenler okunur (Firebase okuma kotası için). */
const ALT_DEPO = "zumrut_altkat";
const RENKLER = [["SIYAH", "#111827"], ["BEYAZ", "#ffffff"], ["GRI", "#9ca3af"], ["KIRMIZI", "#dc2626"], ["BORDO", "#7f1d1d"], ["PEMBE", "#f472b6"], ["MOR", "#7c3aed"], ["LACIVERT", "#1e3a8a"],
  ["MAVI", "#2563eb"], ["TURKUAZ", "#14b8a6"], ["YESIL", "#16a34a"], ["SARI", "#facc15"], ["TURUNCU", "#f97316"], ["KAHVERENGI", "#78350f"], ["BEJ", "#e7d3b1"], ["KREM", "#fff4d6"]];
let altHata = "";
let altIs = null;             // süren kayıt: {b, ad, renk, eski, duzelt}
let altDevam = "";            // "başka rengi var" denen ürün: sıradaki okutmada adı sorulmaz
let altSuruyor = false;

function altDinle() {
  const o = Depo.oku(ALT_DEPO, null);
  let son = (o && o.son) || 0;
  altKat = (o && o.k) || {};
  return db.collection("altKat").where("updatedAt", ">", firebase.firestore.Timestamp.fromDate(new Date(son))).onSnapshot(s => {
    altHata = "";
    s.docs.forEach(d => {
      const x = d.data();
      if (x.silindi) delete altKat[d.id];
      else altKat[d.id] = { ad: x.ad, renk: x.renk || "", ortak: !!x.ortak, tamam: !!x.tamam, eskiBarkod: x.eskiBarkod || "", yeniBarkod: x.yeniBarkod || "", personel: x.personel || "", uid: x.uid || "", ekleyenUid: x.ekleyenUid || x.uid || "", subeId: x.subeId || "", t: zamanMs(x.updatedAt) };
      son = Math.max(son, zamanMs(x.updatedAt));
    });
    try { Depo.yaz(ALT_DEPO, { son, k: altKat }); } catch (e) { Depo.sil(ALT_DEPO); }   // hafıza doluysa her açılışta baştan okunur
    altCiz();
    if (aktifKalemler.length) tabloCiz();
  }, e => { altHata = bolumHatasi(e); altCiz(); });
}

function altAc() {
  if (altHata) canliAbonelikler.push(altDinle());
  altDevam = "";
  altSekme("okut");
}
function altSekme(t) {
  if (t !== "okut") bolumKameraKapat();
  $("altSekmeOkut").style.display = t === "okut" ? "block" : "none";
  $("altSekmeFoto").style.display = t === "foto" ? "block" : "none";
  $("btnAltOkut").className = t === "okut" ? "active" : "";
  $("btnAltFoto").className = t === "foto" ? "active" : "";
  altCiz();
  if (t === "foto" && !altFotolar) altFotoYukle();
}
const renkNokta = r => '<i class="renk-nokta" style="background:' + ((RENKLER.find(x => x[0] === r) || [])[1] || "repeating-linear-gradient(45deg,#cbd5e1 0 4px,#fff 4px 8px)") + '"></i>';

function altUrunler() {   // ad → barkodlar
  const m = new Map();
  for (const b in altKat) { const a = altKat[b].ad; m.has(a) ? m.get(a).push(b) : m.set(a, [b]); }
  return m;
}
// "Hepsi okutuldu" denmeden bırakılan ürün: atlanan renk ya da model olabilir.
const altEksikMi = l => l.some(b => altKat[b].renk) && !l.some(b => altKat[b].tamam);

function altCiz() {
  if (!aktifKullanici || $("altEkrani").style.display !== "block") return;
  $("altHata").innerText = altHata;
  $("altHata").style.display = altHata ? "block" : "none";
  $("altDevamBilgi").style.display = altDevam ? "flex" : "none";
  $("altDevamAd").innerText = altDevam;
  $("btnAltExcel").style.display = aktifKullanici.rol === "admin" ? "" : "none";
  const q = aramaSade($("altAra").value).trim(), hepsi = [...altUrunler()];
  const uyan = hepsi.filter(([a, l]) => !q || kucukHarf(a).includes(q) || l.some(b => b.includes(q) || kucukHarf(altKat[b].renk).includes(q)))
    .sort((x, y) => altEksikMi(y[1]) - altEksikMi(x[1]) || Math.max(...y[1].map(b => altKat[b].t || 9e15)) - Math.max(...x[1].map(b => altKat[b].t || 9e15)));
  $("altSayac").innerText = hepsi.length + " ürün / " + Object.keys(altKat).length + " barkod";
  $("altListe").innerHTML = uyan.slice(0, 100).map(([a, l]) =>
    '<div class="alt-kart"><b>' + esc(a) + '</b>' +
      (altEksikMi(l) ? '<button type="button" class="alt-eksik" data-a="' + esc(a) + '" onclick="altRenkEkle(this.dataset.a)">⚠️ Renk / modelleri bitmedi. Devam et ➜</button>' : "") +
      l.sort((x, y) => altKat[x].renk.localeCompare(altKat[y].renk, "tr")).map(b => {
        const x = altKat[b];
        return '<button type="button" class="alt-satir' + (x.yeniBarkod ? " eski" : "") + '" data-b="' + esc(b) + '" onclick="altOkundu(this.dataset.b)">' + (x.renk ? renkNokta(x.renk) : "") +
          '<span>' + esc(x.renk || (x.ortak ? "Bütün renk ve modeller" : "Tek çeşit")) + '</span><small>' + esc(barkodGoster(b)) + (x.yeniBarkod ? " → " + esc(x.yeniBarkod) : "") + '</small></button>';
      }).join("") + '</div>').join("") + (uyan.length > 100 ? '<div class="not">İlk 100 ürün gösteriliyor. Aramayı daraltın.</div>' : "") ||
    '<div class="not">' + (altHata ? "" : q ? "Eşleşen ürün yok." : "Henüz kayıt yok. İlk ürünü okutun.") + '</div>';
}

function altRenkEkle(ad) { altDevam = ad; altCiz(); window.scrollTo(0, 0); uyari("🎨 " + ad + "\nSıradaki renk / modeli okutun", false, 3000); }
function altDevamBirak() { altDevam = ""; altCiz(); }
function altKamera() { bolumKameraDegistir("altReader", altOkundu, () => $("altModal").style.display === "flex"); }
function altYazildi() {
  const b = barkodCoz($("altBarkod").value);
  if (!/^\d{4,}$/.test(b) && !altKat[b] && !urunAdi(b)) { uyari("Barkodu okutun ya da rakamlarını yazın", true); return; }
  $("altBarkod").value = "";
  altOkundu(b);
}

// "TENCERE 24 CM KIRMIZI" → ad: TENCERE 24 CM, renk: KIRMIZI. İlk sözcük renkse (BEYAZ PEYNIR) ürünün kendi adıdır, ayrılmaz.
function renkAyir(ad) {
  const k = urunAdiSade(ad).split(" "), i = k.findIndex((x, j) => j > 0 && RENKLER.some(r => r[0] === x));
  return i < 0 ? { ad: k.join(" "), renk: "" } : { ad: k.filter((x, j) => j !== i).join(" "), renk: k[i] };
}

function altOkundu(b) {
  if (altHata) { bolumKameraKapat(); alert(altHata); return; }
  if (!gecerliBarkod(b)) return;
  const x = altKat[b], liste = renkAyir(x ? "" : urunAdi(b));
  altIs = { b, ad: x ? x.ad : altDevam || liste.ad, renk: x ? x.renk : liste.renk, eski: "" };
  $("altModal").style.display = "flex";
  if (document.activeElement) document.activeElement.blur();
  altAdim(x ? "kayitli" : "barkod");
}
// Renkleri ayrı barkodlu olduğu bilinen üründe "aynı mı" yeniden sorulmaz.
const altAyriMi = ad => altDevam === ad || Object.keys(altKat).some(k => altKat[k].ad === ad && altKat[k].renk);
function altSonraki() { altAdim(!altIs.ad ? "ad" : altAyriMi(altIs.ad) ? "renk" : "ayni"); }
function altKapat() { $("altModal").style.display = "none"; altIs = null; }

function altAdim(a) {
  const is = altIs, x = altKat[is.b], dugme = (yazi, is_, sinif) => '<button type="button" class="btn ' + (sinif || "btn-gray") + '" onclick="' + is_ + '">' + yazi + '</button>';
  const SORU = { kayitli: "Bu barkod kayıtlı", barkod: "Barkod doğru mu?", ad: "Ürünün adı ne?", ayni: "Diğer renk ve modellerin barkodu aynı mı?", renk: "Bu hangi renk / model?", cakisma: "Bu renk / model zaten kayıtlı!", baska: "Başka renk / modeli var mı?" };
  $("altSoru").innerText = a === "cakisma" && !is.renk ? "Bu ürün zaten kayıtlı!" : SORU[a];
  $("altUrunAd").innerText = a === "ad" ? "" : is.ad;
  $("altBarkodYazi").innerText = barkodGoster(is.b);
  $("altAdAlani").style.display = a === "ad" ? "block" : "none";
  let h = "";
  if (a === "kayitli") {
    h = renkUyarisi(is.b) + '<div class="not">Kaydeden: ' + esc(x.personel || "-") + '</div>' +
      dugme("✔️ Doğru, sıradaki", "altKapat()", "btn-success") + (x.renk ? dugme("🎨 Başka renk / modelini ekle", "altBaskaVar()") : "") + dugme("✏️ Düzelt", "altAdim('ad')") +
      (aktifKullanici.rol === "admin" || x.ekleyenUid === aktifKullanici.id ? dugme("🗑️ Kaydı sil", "altSil()") : "");
  } else if (a === "barkod") {
    h = dugme("✔️ Evet, doğru", "altSonraki()", "btn-success") + dugme("🔄 Hayır, tekrar okut", "altKapat()");
  } else if (a === "ad") {
    $("altAd").value = is.ad;
    altAdOnerCiz();
    h = dugme("Devam ➜", "altAdOnayla()", "btn-success") + dugme("✖️ Vazgeç", "altKapat()");
  } else if (a === "ayni") {
    h = '<div class="not">Rafta aynı ürünün diğer renk ve modellerine bakın.</div>' +
      dugme("✔️ Evet, hepsi aynı barkod", "altAyni(true)", "btn-success") + dugme("🎨 Hayır, barkodları ayrı", "altAdim('renk')", "btn-primary") + dugme("Başka renk / modeli yok", "altAyni(false)");
  } else if (a === "renk") {
    const olan = new Set(Object.keys(altKat).filter(k => k !== is.b && altKat[k].ad === is.ad && !altKat[k].yeniBarkod).map(k => altKat[k].renk));
    const ek = [...olan, is.renk].filter(r => r && !RENKLER.some(q => q[0] === r));
    h = (olan.size && [...olan].some(Boolean) ? '<div class="renk-uyari">Kayıtlı olanlar: ' + esc([...olan].filter(Boolean).join(", ")) + '</div>' : "") +
      '<div class="renk-sec">' + RENKLER.map(r => r[0]).concat([...new Set(ek)]).map(r =>
        '<button type="button" class="' + (olan.has(r) ? "var" : "") + (r === is.renk ? " secili" : "") + '" data-r="' + esc(r) + '" onclick="altRenkSec(this.dataset.r)">' + renkNokta(r) + esc(r) + (olan.has(r) ? " ✓" : "") + '</button>').join("") + '</div>' +
      dugme("✏️ Başka renk / model yaz", "altRenkYaz()") + dugme("⬅️ Geri", altAyriMi(is.ad) ? "altAdim('ad')" : "altAdim('ayni')");
  } else if (a === "cakisma") {
    h = '<div class="renk-uyari"><b>' + esc(is.ad + (is.renk ? " " + is.renk : "")) + '</b> şu barkodla kayıtlı: <b>' + esc(barkodGoster(is.eski)) + '</b><br>Elinizdeki barkod farklı. Hangisi?</div>' +
      dugme("🔁 Barkodu değişmiş, yenisi bu", "altKaydet('degisti')", "btn-success") + dugme("İki barkod da geçerli", "altKaydet('ikisi')") + (is.renk ? dugme("🎨 Renk / modeli yanlış seçtim", "altAdim('renk')") : "") + dugme("⬅️ Bu başka ürün, adını düzelt", "altAdim('ad')");
  } else if (a === "baska") {
    const l = Object.keys(altKat).filter(k => altKat[k].ad === is.ad && altKat[k].renk && !altKat[k].yeniBarkod);
    h = '<div class="renk-uyari">✅ Kaydedildi. Bu ürünün kayıtlı renk / modelleri:</div><div class="renk-sec">' + l.map(k => '<span>' + renkNokta(altKat[k].renk) + esc(altKat[k].renk) + '</span>').join("") + '</div>' +
      '<div class="not">Rafa bir daha bakın: okutulmayan renk ya da model kaldı mı?</div>' +
      dugme("Evet var, sıradakini okut", "altBaskaVar()", "btn-primary") + dugme("Hayır, hepsi okutuldu", "altBitti()", "btn-success");
  }
  $("altIcerik").innerHTML = h;
  if (a === "ad") { $("altAd").focus(); $("altAd").select(); }
}

function altAdOnerCiz() {   // aynı ürün farklı yazılmasın: önce kayıtlı adlar önerilir
  const kel = aramaSade($("altAd").value).split(/\s+/).filter(Boolean);
  const l = kel.length ? [...altUrunler().keys()].filter(a => kel.every(k => kucukHarf(a).includes(k))).slice(0, 5) : [];
  $("altAdOneri").innerHTML = l.map(a => '<button type="button" class="oneri" data-a="' + esc(a) + '" onclick="$(\'altAd\').value=this.dataset.a;altAdOnayla()"><b>' + esc(a) + '</b><span>' + esc(altUrunler().get(a).map(b => altKat[b].renk).filter(Boolean).join(", ") || "Tek çeşit") + '</span></button>').join("");
}
function altAdOnayla() {
  const v = urunAdiSade($("altAd").value);
  if (v.length < 2) { uyari("Ürünün adını yazın", true); $("altAd").focus(); return; }
  const a = renkAyir(v);
  altIs.ad = a.ad;
  if (a.renk) altIs.renk = a.renk;
  altSonraki();
}
function altRenkYaz() {
  const v = prompt("Rengi ya da modeli yazın (örnek: AÇIK MAVİ, BÜYÜK BOY, 3 GÖZLÜ):", altIs.renk);
  if (v !== null && v.trim()) altRenkSec(urunAdiSade(v).slice(0, 40));
}
function altAyni(ortak) { altRenkSec("", ortak); }
function altRenkSec(r, ortak) {
  const is = altIs;
  is.renk = r;
  is.ortak = !!ortak;
  is.eski = Object.keys(altKat).find(k => k !== is.b && altKat[k].ad === is.ad && altKat[k].renk === r && !altKat[k].yeniBarkod) || "";
  if (is.eski) altAdim("cakisma"); else altKaydet();
}

async function altKaydet(cakisma) {
  const is = altIs;
  if (!is || altSuruyor) return;
  const b = is.b, once = altKat[b], degisti = cakisma === "degisti";
  const ts = firebase.firestore.FieldValue.serverTimestamp(), kim = { uid: aktifKullanici.id, personel: aktifKullanici.ad || "", updatedAt: ts };
  const kayit = Object.assign({ ad: is.ad, renk: is.renk, ortak: !!is.ortak, tamam: false, eskiBarkod: degisti ? is.eski : (once && once.eskiBarkod) || "", yeniBarkod: "", silindi: false, subeId: kullaniciSubesi(), ekleyenUid: (once && once.ekleyenUid) || aktifKullanici.id }, kim);
  const w = db.batch();
  w.set(db.collection("altKat").doc(b), kayit);
  if (degisti) w.update(db.collection("altKat").doc(is.eski), Object.assign({ yeniBarkod: b }, kim));
  // Adı düzeltilen ürünün öteki renkleri eski adda kalıp ikiye bölünmesin.
  const kardes = once && once.ad !== is.ad ? Object.keys(altKat).filter(k => k !== b && k !== is.eski && altKat[k].ad === once.ad).slice(0, 400) : [];
  const hepsi = kardes.length > 0 && confirm(once.ad + " ürününün diğer " + kardes.length + " barkodunun adı da " + is.ad + " olsun mu?");
  if (hepsi) kardes.forEach(k => w.update(db.collection("altKat").doc(k), Object.assign({ ad: is.ad }, kim)));
  altSuruyor = true;
  try {
    const s = await sureliBekle(w.commit(), 8000);
    if (s !== "tamam") uyari("📴 İnternet yavaş. Bağlantı gelince gönderilecek.", true, 3000);
    // Canlı dinleyici birazdan aynısını getirir; soru ekranı beklemesin.
    altKat[b] = Object.assign({ t: Date.now() }, kayit);
    if (degisti && altKat[is.eski]) altKat[is.eski].yeniBarkod = b;
    if (hepsi) kardes.forEach(k => { if (altKat[k]) altKat[k].ad = is.ad; });
    bip();
    altCiz();
    if (is.renk) altAdim("baska"); else { altKapat(); altDevam = ""; altCiz(); uyari("✅ Kaydedildi: " + kayit.ad + "\nSıradaki ürünü okutun", false, 2500); }
  } catch (e) {
    if (once) altKat[b] = once; else delete altKat[b];
    Depo.sil(ALT_DEPO);   // reddedilen kayıt cihazda kalmasın: sonraki açılışta sunucudan okunur
    alert("Kaydedilemedi: " + (altHata || hataMetni(e)));
  } finally { altSuruyor = false; }
}
function altBaskaVar() { altDevam = altIs.ad; altKapat(); altCiz(); uyari("🎨 " + altDevam + "\nSıradaki renk / modeli okutun", false, 3000); }
async function altBitti() {
  const is = altIs;
  altKapat();
  altDevam = "";
  try {
    await sureliBekle(db.collection("altKat").doc(is.b).update({ tamam: true, uid: aktifKullanici.id, personel: aktifKullanici.ad || "", updatedAt: firebase.firestore.FieldValue.serverTimestamp() }), 8000);
    if (altKat[is.b]) altKat[is.b].tamam = true;
    uyari("✅ " + is.ad + " tamam\nSıradaki ürünü okutun", false, 2500);
  } catch (e) { alert("Kaydedilemedi: " + hataMetni(e)); }
  altCiz();
}
async function altSil() {
  const is = altIs;
  if (!confirm(is.ad + (is.renk ? " " + is.renk : "") + " kaydı silinsin mi?")) return;
  try {
    await db.collection("altKat").doc(is.b).update({ silindi: true, uid: aktifKullanici.id, personel: aktifKullanici.ad || "", updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
    delete altKat[is.b];
    altKapat();
    altCiz();
    uyari("Silindi: " + is.ad);
  } catch (e) { alert("Silinemedi: " + hataMetni(e)); }
}

function altExcel() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  const l = Object.keys(altKat).sort((a, b) => altKat[a].ad.localeCompare(altKat[b].ad, "tr") || altKat[a].renk.localeCompare(altKat[b].renk, "tr"));
  if (!l.length) { alert("Henüz kayıt yok."); return; }
  if (!window.XLSX) { alert("Excel kütüphanesi yüklenemedi. İnterneti kontrol edip sayfayı yenileyin."); return; }
  const ws = XLSX.utils.aoa_to_sheet([["Barkod", "Ürün Adı", "Ürün", "Renk / Model", "Ürün Listesinde", "Barkod Durumu", "Eski Barkod", "Kaydeden", "Şube", "Tarih"]].concat(l.map(b => {
    const x = altKat[b];
    return [barkodGoster(b), altAd(b), x.ad, x.renk || (x.ortak ? "HEPSI AYNI BARKOD" : ""), urunAdi(b) ? "VAR" : "KAYITSIZ", x.yeniBarkod ? "DEGISTI, YENISI: " + x.yeniBarkod : "", x.eskiBarkod ? barkodGoster(x.eskiBarkod) : "", x.personel, subeAdi(x.subeId), x.t ? new Date(x.t).toLocaleString("tr-TR") : ""];
  })));
  ws["!cols"] = [18, 36, 30, 14, 16, 30, 18, 18, 12, 18].map(wch => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Aşağı Kat Kontrol");
  XLSX.writeFile(wb, "Zumrut_Asagi_Kat_Kontrol_" + tarihYmd(new Date()) + ".xlsx");
}

/* 2. adım: hiç etiketi olmayan ürünler. Fotoğraflar büyük olduğundan canlı dinlenmez; sekme açılınca 20'şer yüklenir. */
const FOTO_SAYFA = 20;
let altFotolar = null;        // null: sekme henüz açılmadı
let altFotoSon = null;        // sonraki sayfanın başlangıcı
let altFotoYeni = { on: "", arka: "" };
let altFotoSuruyor = false;

async function altFotoYukle(devam) {
  try {
    let q = db.collection("altFoto").orderBy("createdAt", "desc");
    if (devam && altFotoSon) q = q.startAfter(altFotoSon);
    const s = await q.limit(FOTO_SAYFA).get(), l = s.docs.map(d => Object.assign({ id: d.id }, d.data()));
    altFotoSon = l.length === FOTO_SAYFA ? l[l.length - 1].createdAt : null;
    altFotolar = devam ? altFotolar.concat(l) : l;
    altFotoCiz();
  } catch (e) { $("altFotoListe").innerHTML = '<div class="not">Yüklenemedi: ' + esc(bolumHatasi(e)) + '</div>'; }
}
function altFotoCiz() {
  if (!altFotolar) { $("altFotoListe").innerHTML = '<div class="not">Yükleniyor…</div>'; return; }
  const foto = (v, ad) => typeof v === "string" && v.startsWith("data:image/") ? '<img src="' + esc(v) + '" alt="' + ad + '" title="Büyütmek için dokunun" onclick="resimOnizle(this.src)">' : "";
  $("altFotoListe").innerHTML = (altFotolar.map(x =>
    '<div class="alt-kart"><div class="foto-ikili">' + foto(x.on, "Ön yüz") + foto(x.arka, "Arka yüz") + '</div>' +
      '<b>' + esc(x.ad || "Adı yazılmamış") + '</b><div class="not">' + esc(x.personel || "") + " · " + esc(subeAdi(x.subeId)) + " · " + esc(kisaZaman(zamanMs(x.createdAt))) + '</div>' +
      (x.uid === aktifKullanici.id || aktifKullanici.rol === "admin" ? '<button type="button" class="btn-inline btn-gray" data-id="' + esc(x.id) + '" onclick="altFotoSil(this.dataset.id)">🗑️ Sil</button>' : "") + '</div>').join("") ||
    '<div class="not">Barkodsuz ürün yok.</div>') + (altFotoSon ? '<button type="button" class="btn btn-gray" onclick="altFotoYukle(true)">Daha eskileri göster</button>' : "");
}
function altFotoAc() {
  if (altHata) { alert(altHata); return; }
  bolumKameraKapat();   // telefonun kendi kamerası açılacak
  altFotoYeni = { on: "", arka: "" };
  $("altFotoAd").value = "";
  altFotoYuzCiz();
  $("altFotoModal").style.display = "flex";
}
function altFotoKapat() { $("altFotoModal").style.display = "none"; altFotoYeni = { on: "", arka: "" }; }
function altFotoYuzCiz() {
  [["on", "Ön yüz"], ["arka", "Arka yüz"]].forEach(([y, ad]) => {
    $("altFoto_" + y).innerHTML = altFotoYeni[y] ? '<img src="' + altFotoYeni[y] + '" alt="' + ad + '"><span>✅ ' + ad + ' (yeniden çek)</span>' : '<i>📸</i><span>' + ad + '</span>';
  });
  $("btnAltFotoKaydet").disabled = !(altFotoYeni.on && altFotoYeni.arka);
}
async function altFotoSecildi(yuz, input) {
  const f = input.files && input.files[0];
  input.value = "";   // aynı fotoğraf yeniden seçilebilsin
  if (!f) return;
  if (!f.type.startsWith("image/")) { alert("Lütfen fotoğraf seçin."); return; }
  const adres = URL.createObjectURL(f);
  try { altFotoYeni[yuz] = await fotoKucult(adres, 900, 0.6); }
  catch (e) { alert("Fotoğraf açılamadı. Yeniden çekin."); }
  URL.revokeObjectURL(adres);
  altFotoYuzCiz();
}
async function altFotoKaydet() {
  if (altFotoSuruyor || !aktifKullanici) return;
  if (!altFotoYeni.on || !altFotoYeni.arka) { uyari("Önünün ve arkasının fotoğrafını çekin", true); return; }
  altFotoSuruyor = $("btnAltFotoKaydet").disabled = true;
  const x = { ad: urunAdiSade($("altFotoAd").value), on: altFotoYeni.on, arka: altFotoYeni.arka, subeId: kullaniciSubesi(), uid: aktifKullanici.id, personel: aktifKullanici.ad || "" };
  try {
    const ref = db.collection("altFoto").doc();
    const s = await sureliBekle(ref.set(Object.assign({ createdAt: firebase.firestore.FieldValue.serverTimestamp() }, x)), 15000);
    if (altFotolar) altFotolar.unshift(Object.assign({ id: ref.id }, x));
    altFotoKapat();
    altSekme("foto");
    altFotoCiz();
    bip();
    uyari(s === "tamam" ? "✅ Barkodsuz ürünlere eklendi" : "📴 İnternet yavaş. Bağlantı gelince gönderilecek.", s !== "tamam", 2500);
  } catch (e) { alert("Kaydedilemedi: " + (altHata || hataMetni(e))); }
  finally { altFotoSuruyor = false; if ($("altFotoModal").style.display === "flex") altFotoYuzCiz(); }
}
async function altFotoSil(id) {
  if (!confirm("Bu barkodsuz ürün ve fotoğrafları silinsin mi?")) return;
  try {
    await db.collection("altFoto").doc(id).delete();
    altFotolar = altFotolar.filter(x => x.id !== id);
    altFotoCiz();
  } catch (e) { alert("Silinemedi: " + hataMetni(e)); }
}

/* ---------- SİGARA DEPOSU (yalnız yönetici) ----------
   Miktar her yerde PAKET olarak saklanır, ekranda karton + paket yazılır. */
const KARTON = 10;
let sigaraDepo = [];
let sigaraHareketler = [];
let sigaraDinleniyor = false;
let sigaraHata = "";
let sigara = null;            // süren işlem: {tur: "giris"|"cikis", subeId, barkod, ad, tek, marka}
let sigaraStok = { kaynak: [], l: [] };   // stok listelerindeki (iki şubenin) sigaralar: [{b, ad, marka}]
let sigaraKayitta = false;

function paketYaz(n) {
  n = Math.max(0, +n || 0);
  const k = Math.floor(n / KARTON), p = n % KARTON;
  return !n ? "0" : [k ? sayiYaz(k) + " karton" : "", p ? p + " paket" : ""].filter(Boolean).join(" ");
}
const sigaraMevcut = b => (sigaraDepo.find(x => x.id === b) || {}).adet || 0;

/* Stok listesindeki sigaralar. Önce barkoda bakılır (sigaralar 8 haneli ya da bu firmaların numarasıyla başlar), sonra ürün cinsine:
   böylece 22 bin ürünün hepsi incelenmez, "Parliament" parfümü ya da "LM" seti sigara sayılmaz. */
const SIGARA_BARKOD = /^(\d{8}|(4030600|8690101|8692055|8684184|8697530|8698562)\d+)$/;
const sigaraMarkasi = (ad, b) => { const m = typeof urunCozumle === "function" ? urunCozumle(ad, b).marka : ""; return !m || m === "MARKASIZ" ? "DİĞER" : m; };
function sigaraStokListesi() {
  const kaynak = [urunler].concat(Object.keys(listeBellek).filter(id => id !== urunListeId && SUBE_IDLERI.some(x => subeListeId(x) === id)).map(id => listeBellek[id].urunler));
  if (sigaraStok.kaynak.length !== kaynak.length || kaynak.some((k, i) => k !== sigaraStok.kaynak[i])) {
    const l = [], olan = new Set();
    if (typeof urunCozumle === "function") for (const liste of kaynak) for (const b in liste) {
      if (!SIGARA_BARKOD.test(b) || olan.has(b)) continue;
      olan.add(b);
      const u = urunCozumle(liste[b], b);
      if (u.ana === "SIGARA TUTUN") l.push({ b, ad: urunAdiSade(liste[b]), marka: u.marka === "MARKASIZ" ? "DİĞER" : u.marka });
    }
    sigaraStok = { kaynak, l };
  }
  return sigaraStok.l;
}
// Stok listesi + depoda olup listede olmayanlar, her biri eldeki miktarıyla, ada göre sıralı.
function sigaraHepsi() {
  const depo = new Map(sigaraDepo.map(x => [x.id, x]));
  const l = sigaraStokListesi().map(x => { const v = depo.get(x.b); depo.delete(x.b); return { b: x.b, ad: x.ad, marka: x.marka, adet: (v && +v.adet) || 0 }; });
  depo.forEach(x => l.push({ b: x.id, ad: x.ad, marka: sigaraMarkasi(x.ad, x.id), adet: +x.adet || 0 }));
  return l.sort((a, b) => (b.adet > 0) - (a.adet > 0) || a.ad.localeCompare(b.ad, "tr"));   // elde olanlar üstte
}
function sigaraMarkalar(l) {   // marka → ürünler; DİĞER en sonda
  const m = new Map();
  l.forEach(x => m.has(x.marka) ? m.get(x.marka).push(x) : m.set(x.marka, [x]));
  return [...m].sort((a, b) => (a[0] === "DİĞER") - (b[0] === "DİĞER") || a[0].localeCompare(b[0], "tr"));
}
function sigaraUyan(l, q) { const kel = q.split(/\s+/).filter(Boolean); return l.filter(x => kel.every(k => kucukHarf(x.ad).includes(k) || kucukHarf(x.marka).includes(k) || x.b.includes(k))); }

function sigaraAc() {
  if (!sigaraDinleniyor) {
    sigaraDinleniyor = true;
    const hata = e => { sigaraDinleniyor = false; sigaraHata = bolumHatasi(e); sigaraCiz(); };
    canliAbonelikler.push(
      db.collection("sigaraDepo").onSnapshot(s => {
        sigaraHata = "";
        sigaraDepo = s.docs.map(d => Object.assign({ id: d.id }, d.data())).sort((a, b) => String(a.ad).localeCompare(String(b.ad), "tr"));
        sigaraCiz();
      }, hata),
      db.collection("sigaraHareket").orderBy("createdAt", "desc").limit(50).onSnapshot(s => {
        sigaraHareketler = s.docs.map(d => Object.assign({ id: d.id }, d.data()));
        sigaraCiz();
      }, hata));
  }
  sigaraCiz();
}

function sigaraCiz() {
  $("sigaraHata").innerText = sigaraHata;
  $("sigaraHata").style.display = sigaraHata ? "block" : "none";
  $("sigaraToplam").innerText = paketYaz(sigaraDepo.reduce((t, x) => t + (+x.adet || 0), 0));
  if ($("sigaraEkrani").style.display !== "block") return;
  const q = aramaSade($("sigaraAra").value).trim(), hepsi = sigaraHepsi().filter(x => x.adet > 0);   // yalnız elde olanlar görünür
  const satir = x => '<div class="sigara-satir"><div><b>' + esc(x.ad) + '</b><span>' + esc(barkodGoster(x.b)) + '</span></div><strong>' + esc(paketYaz(x.adet)) + '</strong>' +
    '<button type="button" class="qty-btn" data-b="' + esc(x.b) + '" onclick="sigaraBaslat(\'cikis\',this.dataset.b)" aria-label="Çıkar">−</button>' +
    '<button type="button" class="qty-btn" data-b="' + esc(x.b) + '" onclick="sigaraBaslat(\'giris\',this.dataset.b)" aria-label="Ekle">+</button></div>';
  const l = q ? sigaraUyan(hepsi, q) : hepsi;
  $("sigaraListe").innerHTML = l.map(satir).join("") ||
    '<div class="not">' + (sigaraHata ? "" : q ? "Depoda böyle bir sigara yok." : "Depo şu an boş. Sigara gelince Stok Ekle'ye basın.") + '</div>';
  $("sigaraHareketListe").innerHTML = sigaraHareketler.map(h =>
    '<div class="sigara-hareket' + (h.iptal ? " iptal" : "") + '"><div><b>' + (h.tur === "giris" ? "📥 Eklendi" : "📤 " + esc(subeAdi(h.subeId))) + " · " + esc(paketYaz(h.adet)) + '</b><span>' + esc(h.ad) + '</span>' +
      '<small>' + esc(kisaZaman(zamanMs(h.createdAt))) + " · " + esc(h.personel || "") + (h.iptal ? " · geri alındı" : "") + '</small></div>' +
      (h.iptal ? "" : '<button type="button" class="btn-inline btn-gray" onclick="sigaraGeriAl(\'' + esc(h.id) + '\')">Geri al</button>') + '</div>').join("") || '<div class="not">Henüz hareket yok.</div>';
}

// Çıkışta ilk soru her zaman şubedir. barkod verilirse ürün sorulmaz, kaydedince listeye dönülür.
function sigaraBaslat(tur, barkod) {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  if (sigaraHata) { alert(sigaraHata); return; }
  sigara = { tur, subeId: "", barkod: barkod || "", ad: "", tek: !!barkod, marka: "" };
  $("sigaraUrun").value = "";
  $("sigaraModal").style.display = "flex";
  if (tur === "cikis") {
    $("sigaraSoru").innerText = "Hangi şubeye?";
    $("sigaraAdimSube").innerHTML = SUBE_IDLERI.map(id => '<button type="button" class="btn btn-primary" onclick="sigaraSubeSec(\'' + id + '\')">' + esc(subeler[id]) + '</button>').join("");
    $("sigaraAdimSube").style.display = "block";
    $("sigaraAdimUrun").style.display = "none";
  } else sigaraUrunAdimi();
}
function sigaraSubeSec(id) { sigara.subeId = id; sigaraUrunAdimi(); }
function sigaraUrunAdimi() {
  $("sigaraAdimSube").style.display = "none";
  $("sigaraAdimUrun").style.display = "block";
  $("sigaraSoru").innerText = sigara.tur === "giris" ? "➕ Depoya ekleniyor" : "➖ " + subeAdi(sigara.subeId) + " şubesine çıkıyor";
  sigaraOneriCiz();
  if (sigara.barkod) sigaraUrunSec(sigara.barkod);
}
function sigaraModalKapat() {
  bolumKameraKapat();
  sigara = null;
  $("sigaraModal").style.display = $("sigaraAdetModal").style.display = "none";
}
function sigaraKamera() {
  bolumKameraDegistir("sigaraReader", sigaraUrunSec, () => $("sigaraAdetModal").style.display === "flex");
}

// Çıkışta yalnız elde olanlar; eklemede stok listesindeki sigaralar marka marka, aramada diğer ürünler de önerilir.
function sigaraOneriCiz() {
  const q = aramaSade($("sigaraUrun").value).trim(), giris = sigara.tur === "giris", hepsi = sigaraHepsi().filter(x => giris || x.adet > 0);
  const oneri = (b, a, alt) => '<button type="button" class="oneri" data-b="' + esc(b) + '" onclick="sigaraUrunSec(this.dataset.b)"><b>' + esc(a) + '</b><span>' + esc(alt) + '</span></button>';
  const urun = x => oneri(x.b, x.ad, "Elde: " + (x.adet > 0 ? paketYaz(x.adet) : "yok") + " · " + barkodGoster(x.b));
  let h;
  if (giris && !q && !sigara.marka) {
    h = '<div class="renk-sec">' + sigaraMarkalar(hepsi).map(([m, l]) => '<button type="button" data-m="' + esc(m) + '" onclick="sigaraMarkaSec(this.dataset.m)">' + esc(m) + ' (' + l.length + ')</button>').join("") + '</div>';
  } else if (giris && !q) {
    h = '<button type="button" class="btn-inline btn-gray" onclick="sigaraMarkaSec(\'\')">⬅️ Bütün markalar</button>' + hepsi.filter(x => x.marka === sigara.marka).map(urun).join("");
  } else {
    const l = sigaraUyan(hepsi, q).slice(0, 60), olan = new Set(l.map(x => x.b));
    h = l.map(urun).join("") + (giris && q.length >= 2 ? urunBulListe(q, 12).filter(([b]) => !olan.has(b)).map(([b, a]) => oneri(b, a, barkodGoster(b))).join("") : "") ||
      '<div class="oneri-bos">' + (giris ? "Eşleşen yok. Barkodunu yazıp Devam'a basın." : q ? "Depoda böyle bir ürün yok" : "Depoda ürün yok") + '</div>';
  }
  $("sigaraOneriler").innerHTML = h;
}
function sigaraMarkaSec(m) { sigara.marka = m; sigaraOneriCiz(); $("sigaraOneriler").scrollTop = 0; }
function sigaraUrunYazildi() {   // Enter / Devam: barkod yazıldıysa seçilir, tek öneri varsa o seçilir
  const v = barkodTemizle($("sigaraUrun").value), oneri = $("sigaraOneriler").querySelectorAll(".oneri");
  if (/^\d{6,14}$/.test(v)) sigaraUrunSec(barkodCoz(v));
  else if (oneri.length === 1) sigaraUrunSec(oneri[0].dataset.b);
  else uyari("Ürünü listeden seçin ya da barkodunu okutun", true);
}

function sigaraUrunSec(b) {
  if (!sigara || !gecerliBarkod(b)) return;
  const depoda = sigaraDepo.find(x => x.id === b);
  if (sigara.tur === "cikis" && !(depoda && depoda.adet > 0)) { bip(true); uyari("Bu ürün depoda yok:\n" + (urunAdi(b) || b), true, 3000); return; }
  sigara.barkod = b;
  sigara.ad = (depoda && depoda.ad) || urunAdiSade(urunAdi(b)) || altAd(b);
  const adVar = !!sigara.ad;
  $("sigaraAdetSoru").innerText = sigara.tur === "giris" ? "Kaç tane eklenecek?" : subeAdi(sigara.subeId) + " şubesine kaç tane?";
  $("sigaraAdetUrun").innerText = sigara.ad || "Bu ürün listede yok, adını yazın";
  $("sigaraAdetBarkod").innerText = barkodGoster(b);
  $("sigaraAdetMevcut").innerText = "Elde: " + paketYaz(sigaraMevcut(b));
  $("sigaraAd").style.display = adVar ? "none" : "block";
  $("sigaraAd").value = "";
  $("sigaraAdet").value = 1;
  $("sigaraAdetModal").style.display = "flex";
  const g = $(adVar ? "sigaraAdet" : "sigaraAd");
  g.focus();
  g.select();
}
function sigaraAdetIptal() {
  if (!sigara || sigara.tek) { sigaraModalKapat(); return; }   // listeden + / − ile açıldıysa listeye dönülür
  $("sigaraAdetModal").style.display = "none";
  sigara.barkod = "";
}

async function sigaraKaydet() {
  if (!sigara || sigaraKayitta) return;
  const v = $("sigaraAdet").value.trim(), ad = sigara.ad || urunAdiSade($("sigaraAd").value);
  const uyar = (m, g) => { $("sigaraAdetMevcut").innerText = "⚠️ " + m; $(g).focus(); };
  if (ad.length < 2) { uyar("Ürünün adını yazın.", "sigaraAd"); return; }
  if (!/^[1-9]\d{0,4}$/.test(v)) { uyar("Kaç tane olduğunu yazın (1, 2, 3...).", "sigaraAdet"); return; }
  const paket = +v * ($("sigaraKarton").checked ? KARTON : 1), is = Object.assign({}, sigara), eksi = is.tur === "cikis";
  sigaraKayitta = $("btnSigaraKaydet").disabled = true;
  try {
    const kalan = await sigaraIsle({ tur: is.tur, barkod: is.barkod, ad, adet: paket, subeId: is.subeId });
    bip();
    uyari((eksi ? "📤 " + subeAdi(is.subeId) + ": " : "📥 Eklendi: ") + paketYaz(paket) + "\n" + ad + "\nElde kalan: " + paketYaz(kalan), false, 3500);
    sigaraAdetIptal();
    if (sigara) { $("sigaraUrun").value = ""; sigaraOneriCiz(); }
  } catch (e) {
    uyar(e.yetersiz === undefined ? sigaraHataMetni(e) : "Depoda yalnız " + paketYaz(e.yetersiz) + " var.", "sigaraAdet");
  } finally { sigaraKayitta = $("btnSigaraKaydet").disabled = false; }
}
function sigaraHataMetni(e) {
  return (typeof navigator !== "undefined" && navigator.onLine === false) || (e && e.code === "unavailable") ? "İnternet yok. Stok değişmedi, bağlantı gelince yeniden deneyin." : sigaraHata || hataMetni(e);
}

// Stok ve hareket tek işlemde yazılır: iki telefon aynı anda çıkış yapsa da sayı şaşmaz, eksiye düşmez.
function sigaraIsle(h) {
  const depoRef = db.collection("sigaraDepo").doc(h.barkod), hRef = db.collection("sigaraHareket").doc(), ts = firebase.firestore.FieldValue.serverTimestamp();
  return db.runTransaction(async t => {
    const s = await t.get(depoRef), var_ = (s.exists && +s.data().adet) || 0, yeni = var_ + (h.tur === "giris" ? h.adet : -h.adet);
    if (yeni < 0) throw Object.assign(new Error("yetersiz"), { yetersiz: var_ });
    t.set(depoRef, { ad: h.ad, adet: yeni, updatedAt: ts });
    const kayit = { tur: h.tur, barkod: h.barkod, ad: h.ad, adet: h.adet, uid: aktifKullanici.id, personel: aktifKullanici.ad || "", createdAt: ts };
    if (h.tur === "cikis") kayit.subeId = h.subeId;
    t.set(hRef, kayit);
    return yeni;
  });
}

async function sigaraGeriAl(id) {
  const h = sigaraHareketler.find(x => x.id === id);
  if (!h || sigaraKayitta || !confirm((h.tur === "giris" ? "Eklenen " : subeAdi(h.subeId) + " şubesine çıkan ") + paketYaz(h.adet) + " " + h.ad + " geri alınsın mı?")) return;
  const hRef = db.collection("sigaraHareket").doc(id), depoRef = db.collection("sigaraDepo").doc(h.barkod), ts = firebase.firestore.FieldValue.serverTimestamp();
  sigaraKayitta = true;
  try {
    const kalan = await db.runTransaction(async t => {
      const x = await t.get(hRef), s = await t.get(depoRef);
      if (!x.exists || x.data().iptal) throw new Error("Bu hareket zaten geri alınmış.");
      const var_ = (s.exists && +s.data().adet) || 0, yeni = var_ + (h.tur === "giris" ? -h.adet : h.adet);
      if (yeni < 0) throw new Error("Eklenen maldan çıkış yapılmış; depoda yalnız " + paketYaz(var_) + " var. Önce çıkışı geri alın.");
      t.set(depoRef, { ad: h.ad, adet: yeni, updatedAt: ts });
      t.update(hRef, { iptal: true, iptalEden: aktifKullanici.ad || "", iptalAt: ts });
      return yeni;
    });
    uyari("↩️ Geri alındı. Depoda: " + paketYaz(kalan), false, 3000);
  } catch (e) { alert("Geri alınamadı: " + sigaraHataMetni(e)); }
  finally { sigaraKayitta = false; }
}

/* ---------- AÇILIŞ / KAPANIŞ ---------- */
function bolumleriSifirla() {
  bolumKameraKapat();
  if (typeof duyuruSifirla === "function") duyuruSifirla();
  if (typeof tahsilatSifirla === "function") tahsilatSifirla();
  if (typeof yedekSifirla === "function") yedekSifirla();
  if (typeof zamSifirla === "function") zamSifirla();
  if (typeof fiyatSifirla === "function") fiyatSifirla();
  if ($("urunYukleModal")) urunYukleSec("");
  if (eksikSubeCevap) eksikSubeSec("");
  if ($("anaDuzeltModal")) anaDuzeltKapat();
  eksikKoli = null; eksikIstenen = []; eksikIstenenCiz(); eksikFotoKaldir();
  eksikler = []; eksikFarklar = []; if (typeof satisSifirla === "function") satisSifirla(); kontrolBekleyen = []; eksikBitenler = teslimGecmis = teslimSon = null; eksikFotolar.clear(); eksikSecilen = null; eksikHata = "";
  altKat = {}; altHata = ""; altDevam = ""; altIs = null; altFotolar = null; altFotoSon = null;
  sigaraDepo = []; sigaraHareketler = []; sigaraDinleniyor = false; sigaraHata = ""; sigara = null; sigaraStok = { kaynak: [], l: [] };
  $("eksikSubeModal").style.display = $("eksikKoliModal").style.display = $("sigaraModal").style.display = $("sigaraAdetModal").style.display = $("altModal").style.display = $("altFotoModal").style.display = "none";
}
function bolumleriBaslat() {   // firebaseKaydet: girişte ve canlı bağlantı yenilenince
  bolumleriSifirla();
  canliAbonelikler.push(eksikDinle(), altDinle());
  if (typeof duyuruBaslat === "function") duyuruBaslat();   // duyuru.js: yönetici mesajları, reklam panosu
  if (typeof tahsilatBaslat === "function") tahsilatBaslat();
  if (typeof yedekBaslat === "function") yedekBaslat();
  if (aktifKullanici && aktifKullanici.rol === "admin") { canliAbonelikler.push(eksikFarkDinle(), kontrolDinle()); eskiTeslimleriEkle(); }
}
