/* YÖNETİCİ MESAJLARI ve REKLAM PANOSU. bolumler.js'ten sonra yüklenir.
   Firestore: mesajlar (personel yalnız kendine gelen okunmamışı görür), reklam/liste (herkes okur, yönetici yazar), reklamFoto. Kurallar: firestore.rules */

/* ---------- MESAJ: personel tarafı ---------- */
// Görev iki adımdır: "Okudum" görülme saatini yazar, "Görevi bitirdim" bekleyenlerden çıkarır. Ötekiler "Okudum" ile biter.
const MESAJ_TUR = {
  mesaj: { ad: "📣 Yöneticiden mesaj", kisa: "📣 Mesaj" },
  uyari: { ad: "⚠️ Uyarı", kisa: "⚠️ Uyarı" },
  ihtar: { ad: "🛑 İhtar", kisa: "🛑 İhtar" },
  gorev: { ad: "📌 Özel görev", kisa: "📌 Özel görev" }
};
const mesajTuru = x => MESAJ_TUR[x.tur] ? x.tur : "mesaj";
const okudumMu = x => !!(x.okuyan || {})[aktifKullanici.id];
const okunmayanlar = () => mesajlarim.filter(x => !okudumMu(x));
let mesajlarim = [];               // bana gelen, okumadığım mesajlar (eskiden yeniye)
let mesajKapatilan = new Set();    // bu oturumda "Kapat" denenler: ana ekranda bant olarak durur, sonraki girişte yeniden çıkar
let mesajAcik = "";                // ekrandaki mesajın kimliği
const anaMenudeyim = () => !!aktifKullanici && $("portalMenu").style.display !== "none" && $("anaUygulama").style.display !== "none";
const mesajZamani = x => zamanMs(x.createdAt) || Date.now();
function mesajDinle() {
  let ilk = true;
  return db.collection("mesajlar").where("bekleyen", "array-contains", aktifKullanici.id).onSnapshot(s => {
    const eski = new Set(mesajlarim.map(x => x.id));
    mesajlarim = s.docs.map(d => Object.assign({ id: d.id }, d.data())).sort((a, b) => mesajZamani(a) - mesajZamani(b));
    const yeni = !ilk && mesajlarim.some(x => !eski.has(x.id));
    ilk = false;
    if (yeni) { bip(); if (navigator.vibrate) navigator.vibrate([150, 80, 150]); if (!anaMenudeyim()) uyari(MESAJ_TUR[mesajTuru(mesajlarim.find(x => !eski.has(x.id)))].kisa + " geldi.\nAna menüye dönünce okuyabilirsiniz", false, 4000); }
    mesajCiz();
  }, () => { /* kural henüz yayınlanmadıysa bölüm sessiz kalır */ });
}
// Sayım, okutma gibi bir işin ortasında açılmaz: yalnız ana menüdeyken çıkar.
function mesajCiz() {
  const l = okunmayanlar(), x = anaMenudeyim() ? l.find(m => m.id === mesajAcik) || l.find(m => !mesajKapatilan.has(m.id)) : null;
  mesajAcik = x ? x.id : "";
  $("mesajModal").style.display = x ? "flex" : "none";
  if (x) {
    $("mesajModal").className = "tur-" + mesajTuru(x);
    $("mesajBaslik").innerText = MESAJ_TUR[mesajTuru(x)].ad;
    $("mesajYazi").innerText = x.metin;
    $("mesajKimden").innerText = (x.gonderen || "Yönetici") + " · " + kisaZaman(mesajZamani(x));
    $("mesajSira").innerText = l.length > 1 ? (l.indexOf(x) + 1) + " / " + l.length : "";
  }
  const b = $("mesajBant");
  b.style.display = l.length ? "" : "none";
  b.innerText = "📣 " + l.length + " okunmamış mesajınız var. Okumak için dokunun";
  // Okunmuş, bitmemiş görevler ana ekranda bitene kadar durur
  $("gorevlerim").innerHTML = mesajlarim.filter(m => mesajTuru(m) === "gorev" && okudumMu(m)).map(m => '<div class="gorev-kart"><b>📌 Özel görev</b><div class="mesaj-yazi">' + esc(m.metin) + '</div><small>' + esc(m.gonderen || "") + " · " + esc(kisaZaman(mesajZamani(m))) + '</small><button type="button" class="btn btn-success" data-id="' + esc(m.id) + '" onclick="gorevBitti(this.dataset.id)">✅ Görevi bitirdim</button></div>').join("");
}
function mesajlariAc() { mesajKapatilan.clear(); mesajCiz(); }
function mesajKapat() { mesajKapatilan.add(mesajAcik); mesajAcik = ""; mesajCiz(); }
async function mesajOkudum() {
  const id = mesajAcik, x = mesajlarim.find(m => m.id === id);
  if (!x) return;
  mesajKapatilan.add(id);   // yanıt gelene kadar yeniden açılmasın
  mesajAcik = "";
  const gorev = mesajTuru(x) === "gorev", eski = mesajlarim;
  mesajlarim = gorev ? mesajlarim.map(m => m === x ? Object.assign({}, x, { okuyan: Object.assign({}, x.okuyan, { [aktifKullanici.id]: true }) }) : m) : mesajlarim.filter(m => m !== x);
  mesajCiz();
  const o = { ["okuyan." + aktifKullanici.id]: sunucuSaati() };
  if (!gorev) o.bekleyen = firebase.firestore.FieldValue.arrayRemove(aktifKullanici.id);
  if (!await eksikYaz(db.collection("mesajlar").doc(id).update(o), gorev ? "✅ Okundu. Görev ana ekranda duracak" : "✅ Okundu")) { mesajlarim = eski; mesajCiz(); }
}
async function gorevBitti(id) {
  const x = mesajlarim.find(m => m.id === id);
  if (!x || !confirm("Görevi bitirdiniz mi?\n\n" + x.metin)) return;
  if (await eksikYaz(db.collection("mesajlar").doc(id).update({ bekleyen: firebase.firestore.FieldValue.arrayRemove(aktifKullanici.id), ["biten." + aktifKullanici.id]: sunucuSaati() }), "✅ Görev bitti, yöneticiye bildirildi")) { mesajlarim = mesajlarim.filter(m => m.id !== id); mesajCiz(); }
}

/* ---------- MESAJ: yönetici tarafı ---------- */
let gidenMesajlar = null, gidenDinleniyor = false, mesajGidiyor = false;
const kisiSubesi = k => k.subeId || (k.role === "admin" ? "tum" : "osmangazi");
const mesajKisileri = () => kullanicilar.filter(k => k.active === true && k.id !== aktifKullanici.id && (tumSube() || kisiSubesi(k) === aktifKullanici.subeId)).sort((a, b) => String(a.ad).localeCompare(String(b.ad), "tr"));
function mesajAlicilari(kime) {   // "herkes" ve şube seçimleri yalnız personeli kapsar; yöneticiler tek tek seçilir
  const l = mesajKisileri();
  if (kime === "sec") return l.filter(k => mesajSecilen.has(k.id));
  return l.filter(k => k.role !== "admin" && (kime === "herkes" || [kime, "tum"].includes(kisiSubesi(k))));
}
let mesajSecilen = new Set();
function mesajFormCiz() {
  const s = $("mesajKime"), onceki = s.value || "herkes", secenek = [["herkes", "Bütün personel"]].concat(tumSube() ? SUBE_IDLERI.map(id => [id, subeAdi(id) + " personeli"]) : [], [["sec", "Kişi seçeceğim"]]);
  s.innerHTML = secenek.map(([v, a]) => '<option value="' + v + '">' + esc(a) + (v === "sec" ? "" : " (" + mesajAlicilari(v).length + " kişi)") + '</option>').join("");
  s.value = secenek.some(x => x[0] === onceki) ? onceki : "herkes";
  const kisi = $("mesajKisiler");
  kisi.style.display = s.value === "sec" ? "" : "none";
  kisi.innerHTML = mesajKisileri().map(k => '<label class="hareket-tur"><input type="checkbox" data-id="' + esc(k.id) + '"' + (mesajSecilen.has(k.id) ? " checked" : "") + ' onchange="this.checked?mesajSecilen.add(this.dataset.id):mesajSecilen.delete(this.dataset.id)"> <span>' + esc(k.ad || "") + ' <small>' + esc(subeAdi(kisiSubesi(k))) + (k.role === "admin" ? " · yönetici" : "") + '</small></span></label>').join("") || '<div class="not">Başka etkin hesap yok.</div>';
}
async function mesajGonder() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin" || mesajGidiyor) return;
  const tur = MESAJ_TUR[$("mesajTuru").value] ? $("mesajTuru").value : "mesaj", metin = $("mesajMetin").value.trim().slice(0, 500), l = mesajAlicilari($("mesajKime").value);
  if (!metin) { uyari("Mesajı yazın", true); $("mesajMetin").focus(); return; }
  if (!l.length) { uyari("Mesajın gideceği kişi seçilmedi", true); return; }
  if (tur === "ihtar" && !confirm("İhtar gönderilecek: " + l.map(k => k.ad).join(", ") + "\n\n" + metin)) return;
  mesajGidiyor = $("btnMesajGonder").disabled = true;
  const kime = {}; l.slice(0, 100).forEach(k => { kime[k.id] = String(k.ad || "").slice(0, 80); });
  const oldu = await eksikYaz(db.collection("mesajlar").doc().set({ tur, metin, kime, bekleyen: Object.keys(kime), okuyan: {}, biten: {}, gonderenUid: aktifKullanici.id, gonderen: aktifKullanici.ad || "", createdAt: sunucuSaati() }), MESAJ_TUR[tur].kisa + " gönderildi: " + l.length + " kişi");
  mesajGidiyor = $("btnMesajGonder").disabled = false;
  if (oldu) { $("mesajMetin").value = ""; $("mesajTuru").value = "mesaj"; mesajSecilen.clear(); mesajFormCiz(); }
}
function gidenMesajlariDinle() {   // yalnız bölüm açılınca başlar
  if (gidenDinleniyor) return;
  gidenDinleniyor = true;
  const k = db.collection("mesajlar"), q = tumSube() ? k.orderBy("createdAt", "desc").limit(30) : k.where("gonderenUid", "==", aktifKullanici.id).limit(50);
  canliAbonelikler.push(q.onSnapshot(s => {
    gidenMesajlar = s.docs.map(d => Object.assign({ id: d.id }, d.data())).sort((a, b) => mesajZamani(b) - mesajZamani(a));
    gidenCiz();
  }, e => { gidenDinleniyor = false; $("mesajGiden").innerHTML = '<div class="bolum-hata" style="display:block">' + esc(bolumHatasi(e)) + '</div>'; }));
}
function gidenCiz() {
  $("mesajGiden").innerHTML = !gidenMesajlar ? "" : gidenMesajlar.length ? gidenMesajlar.map(x => {
    const tur = mesajTuru(x), kisi = Object.keys(x.kime || {}), okuyan = x.okuyan || {}, biten = x.biten || {}, okudu = kisi.filter(id => okuyan[id] && !biten[id]), bitirdi = kisi.filter(id => biten[id]), bekler = kisi.filter(id => !okuyan[id] && !biten[id]);
    const kimler = (l, z) => l.map(id => esc(x.kime[id]) + ' <small>' + esc(kisaZaman(zamanMs(z[id]))) + '</small>').join(", ");
    return '<div class="mesaj-giden"><span class="mesaj-etiket tur-' + tur + '">' + MESAJ_TUR[tur].kisa + '</span><div class="mesaj-yazi">' + esc(x.metin) + '</div><small>' + esc(kisaZaman(mesajZamani(x))) + (x.gonderenUid === aktifKullanici.id ? "" : " · " + esc(x.gonderen)) + ' · ' + (okudu.length + bitirdi.length) + ' / ' + kisi.length + ' okudu' + (tur === "gorev" ? ', ' + bitirdi.length + ' bitirdi' : "") + '</small>' +
      (bitirdi.length ? '<div class="mesaj-okuyan">✅ Bitirdi: ' + kimler(bitirdi, biten) + '</div>' : "") +
      (okudu.length ? '<div class="' + (tur === "gorev" ? "mesaj-bekler" : "mesaj-okuyan") + '">' + (tur === "gorev" ? "👀 Okudu, bitirmedi: " : "✅ Okudu: ") + kimler(okudu, okuyan) + '</div>' : "") +
      (bekler.length ? '<div class="mesaj-bekler">⏳ Okumadı: ' + bekler.map(id => esc(x.kime[id])).join(", ") + '</div>' : "") +
      '<button type="button" class="btn-inline btn-gray" data-id="' + esc(x.id) + '" onclick="mesajSil(this.dataset.id)">🗑️ Sil</button></div>';
  }).join("") : '<div class="not">Gönderilmiş mesaj yok.</div>';
}
async function mesajSil(id) {
  if (!confirm("Mesaj silinsin mi? Okumayanların ekranından da kalkar.")) return;
  await eksikYaz(db.collection("mesajlar").doc(id).delete(), "Mesaj silindi");
}

/* ---------- REKLAM PANOSU ----------
   Sınıf ve kimlik adlarında "reklam" geçmez: bilgisayardaki reklam engelleyiciler (AdGuard Türkçe listesi) o adı taşıyan kutuları gizliyor. */
const REKLAM_SURE = 5000, REKLAM_SINIR = 15;
let reklamlar = [];                 // [{id, baslik, metin, foto, acik}]
const reklamFotolar = new Map();    // foto kimliği → data adresi (cihazda da saklanır, her girişte yeniden inmez)
let reklamSira = 0, reklamSayac = null, reklamDuzen = null, reklamFotoYeni = "", reklamHata = "";   // reklamDuzen: düzenlenen reklamın kimliği
function reklamDinle() {
  return db.collection("reklam").doc("liste").onSnapshot(d => {
    reklamHata = "";
    reklamlar = ((d.exists && d.data().ogeler) || []).filter(x => x && x.id);
    reklamCiz();
    reklamYonetCiz();
  }, e => { reklamHata = bolumHatasi(e); reklamYonetCiz(); });
}
async function reklamFotoOku(id) {
  if (reklamFotolar.has(id)) return reklamFotolar.get(id);
  let f = await idbOku("reklamFoto_" + id);
  if (typeof f !== "string" || !f.startsWith("data:image/")) {
    const d = await db.collection("reklamFoto").doc(id).get();
    f = d.exists ? d.data().foto : "";
    if (typeof f !== "string" || !f.startsWith("data:image/")) f = "";
    if (f) idbYaz("reklamFoto_" + id, f);
  }
  reklamFotolar.set(id, f);
  return f;
}
const gorunenReklamlar = () => reklamlar.filter(x => x.acik !== false);
function reklamCiz() {
  const l = gorunenReklamlar(), p = $("panoPano");
  p.style.display = l.length ? "" : "none";
  $("orbitHero").style.display = l.length ? "none" : "";
  if (reklamSira >= l.length) reklamSira = 0;
  $("panoSerit").innerHTML = l.map(x => '<div class="pano-kart' + (x.foto ? " fotolu" : "") + '" data-foto="' + esc(x.foto || "") + '" onclick="reklamDokun(this)">' +
    (x.foto ? '<img class="pano-zemin" alt="" aria-hidden="true"><img class="pano-foto" alt="' + esc(x.baslik || x.metin || "Duyuru") + '">' : "") +
    (x.baslik || x.metin ? '<div class="pano-yazi">' + (x.baslik ? '<b>' + esc(x.baslik) + '</b>' : "") + (x.metin ? '<span>' + esc(x.metin) + '</span>' : "") + '</div>' : "") + '</div>').join("");
  $("panoNoktalar").innerHTML = l.length > 1 ? l.map((x, i) => '<button type="button" aria-label="' + (i + 1) + '. reklam" onclick="reklamGit(' + i + ')"></button>').join("") : "";
  document.querySelectorAll("#panoSerit .pano-kart.fotolu").forEach(async e => {
    try { const f = await reklamFotoOku(e.dataset.foto); if (f) e.querySelectorAll("img").forEach(i => { i.src = f; }); } catch (h) { /* internet yok: yazısı görünür */ }
  });
  reklamGit(reklamSira);
}
function reklamGit(i) {
  const n = gorunenReklamlar().length;
  if (!n) { clearInterval(reklamSayac); reklamSayac = null; return; }
  reklamSira = (i + n) % n;
  $("panoSerit").style.transform = "translateX(-" + reklamSira * 100 + "%)";
  Array.from($("panoSerit").children).forEach((e, j) => e.classList.toggle("acik", j === reklamSira));
  $("panoSure").innerHTML = n > 1 ? '<i class="pano-sure"></i>' : "";   // yeniden konunca çubuk baştan dolar
  $("panoNoktalar").querySelectorAll("button").forEach((b, j) => b.classList.toggle("acik", j === reklamSira));
  clearInterval(reklamSayac);   // elle çevrilince süre baştan başlar
  reklamSayac = n > 1 ? setInterval(() => { if (!document.hidden && anaMenudeyim()) reklamGit(reklamSira + 1); }, REKLAM_SURE) : null;
}
let reklamDokunus = null, reklamKaydi = false;
function reklamBasla(e) { reklamDokunus = e.touches[0].clientX; reklamKaydi = false; }
function reklamBitir(e) {
  if (reklamDokunus === null) return;
  const f = e.changedTouches[0].clientX - reklamDokunus;
  reklamDokunus = null;
  if (Math.abs(f) > 40) { reklamKaydi = true; reklamGit(reklamSira + (f < 0 ? 1 : -1)); }
}
function reklamDokun(e) { if (reklamKaydi) { reklamKaydi = false; return; } const f = reklamFotolar.get(e.dataset.foto); if (f) resimOnizle(f); }

/* Yönetim: reklam ekle, düzenle, sırala, gizle, sil */
async function reklamFotoSecildi(input) {
  const f = input.files && input.files[0];
  input.value = "";
  if (!f) return;
  if (!f.type.startsWith("image/")) { alert("Lütfen fotoğraf seçin."); return; }
  const adres = URL.createObjectURL(f);
  try {
    let v = "";
    for (const [boy, kalite] of [[1280, 0.75], [1100, 0.65], [900, 0.55], [700, 0.5]]) { v = await fotoKucult(adres, boy, kalite); if (v.length < 330000) break; }
    reklamFotoYeni = v;
  } catch (e) { alert("Fotoğraf açılamadı. Başka bir fotoğraf deneyin."); }
  URL.revokeObjectURL(adres);
  reklamFormCiz();
}
function reklamFormCiz() {
  const x = reklamlar.find(r => r.id === reklamDuzen), f = reklamFotoYeni === "yok" ? "" : reklamFotoYeni || (x && x.foto ? reklamFotolar.get(x.foto) || "" : "");
  $("panoFormBaslik").innerText = x ? "✏️ Reklamı düzenle" : "Reklam ekle";
  $("panoFotoKutu").style.display = f ? "" : "none";
  if (f) $("panoFotoGoster").src = f; else $("panoFotoGoster").removeAttribute("src");
  $("btnReklamKaydet").innerText = x ? "✅ Değişikliği kaydet" : "➕ Panoya ekle";
  $("btnReklamVazgec").style.display = x ? "" : "none";
}
function reklamFormTemizle() { reklamDuzen = null; reklamFotoYeni = ""; $("panoBaslik").value = $("panoMetin").value = ""; reklamFormCiz(); }
function reklamFotoKaldir() { reklamFotoYeni = "yok"; reklamFormCiz(); }
let reklamYaziliyor = false;
async function reklamYaz(ogeler, w, tamam) {
  if (reklamYaziliyor) return false;
  reklamYaziliyor = true;
  w = w || db.batch();
  w.set(db.collection("reklam").doc("liste"), { ogeler, uid: aktifKullanici.id, updatedAt: sunucuSaati() });
  try { return await eksikYaz(w.commit(), tamam); } finally { reklamYaziliyor = false; }
}
async function reklamKaydet() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  const baslik = $("panoBaslik").value.trim().slice(0, 60), metin = $("panoMetin").value.trim().slice(0, 200), eski = reklamlar.find(r => r.id === reklamDuzen);
  const yeniFoto = reklamFotoYeni && reklamFotoYeni !== "yok" ? reklamFotoYeni : "", eskiFoto = eski ? eski.foto || "" : "";
  if (!baslik && !metin && !yeniFoto && !(eskiFoto && reklamFotoYeni !== "yok")) { uyari("Fotoğraf seçin ya da yazı yazın", true); return; }
  if (!eski && reklamlar.length >= REKLAM_SINIR) { alert("Panoda en çok " + REKLAM_SINIR + " reklam olabilir. Önce birini silin."); return; }
  const w = db.batch();
  let foto = reklamFotoYeni === "yok" ? "" : eskiFoto;
  if (yeniFoto) {
    const ref = db.collection("reklamFoto").doc();
    w.set(ref, { foto: yeniFoto, uid: aktifKullanici.id, createdAt: sunucuSaati() });
    foto = ref.id;
    reklamFotolar.set(foto, yeniFoto);
  }
  if (eskiFoto && eskiFoto !== foto) w.delete(db.collection("reklamFoto").doc(eskiFoto));
  const o = { id: eski ? eski.id : "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), baslik, metin, foto, acik: eski ? eski.acik !== false : true };
  if (await reklamYaz(eski ? reklamlar.map(r => r.id === o.id ? o : r) : reklamlar.concat([o]), w, eski ? "✅ Reklam güncellendi" : "✅ Panoya eklendi")) reklamFormTemizle();
}
function reklamDuzenle(id) {
  const x = reklamlar.find(r => r.id === id);
  if (!x) return;
  reklamDuzen = id; reklamFotoYeni = "";
  $("panoBaslik").value = x.baslik || ""; $("panoMetin").value = x.metin || "";
  reklamFormCiz();
  $("panoFormBaslik").scrollIntoView({ block: "center" });
}
function reklamTasi(id, yon) {
  const l = reklamlar.slice(), i = l.findIndex(r => r.id === id), j = i + yon;
  if (i < 0 || j < 0 || j >= l.length) return;
  [l[i], l[j]] = [l[j], l[i]];
  return reklamYaz(l, null, "↕️ Sıra değişti");
}
function reklamGizle(id) { const x = reklamlar.find(r => r.id === id); if (x) return reklamYaz(reklamlar.map(r => r === x ? Object.assign({}, r, { acik: r.acik === false }) : r), null, x.acik === false ? "👁️ Panoda gösteriliyor" : "🙈 Gizlendi"); }
async function reklamSil(id) {
  const x = reklamlar.find(r => r.id === id);
  if (!x || !confirm("Bu reklam panodan silinsin mi?")) return;
  const w = db.batch();
  if (x.foto) w.delete(db.collection("reklamFoto").doc(x.foto));
  if (await reklamYaz(reklamlar.filter(r => r !== x), w, "Reklam silindi") && reklamDuzen === id) reklamFormTemizle();
}
function reklamYonetCiz() {
  const k = $("panoListe");
  if (!aktifKullanici || aktifKullanici.rol !== "admin") { k.innerHTML = ""; return; }
  const d = (x, yazi, is, ad) => '<button type="button" class="btn-inline btn-gray" data-id="' + esc(x.id) + '" aria-label="' + ad + '" onclick="' + is + '">' + yazi + '</button>';
  k.innerHTML = (reklamHata ? '<div class="bolum-hata" style="display:block">' + esc(reklamHata) + '</div>' : "") + (reklamlar.map((x, i) => '<div class="pano-satir' + (x.acik === false ? " gizli" : "") + '">' + (x.foto ? '<img data-foto="' + esc(x.foto) + '" alt="">' : '<div class="pano-yazili">Aa</div>') +
    '<div><b>' + esc(x.baslik || x.metin || "Yalnız fotoğraf") + '</b>' + (x.baslik && x.metin ? '<span>' + esc(x.metin) + '</span>' : "") + (x.acik === false ? '<em>Gizli</em>' : "") + '<div class="action-group">' +
    (i ? d(x, "▲", "reklamTasi(this.dataset.id,-1)", "Yukarı al") : "") + (i < reklamlar.length - 1 ? d(x, "▼", "reklamTasi(this.dataset.id,1)", "Aşağı al") : "") + d(x, "✏️ Düzenle", "reklamDuzenle(this.dataset.id)", "Düzenle") + d(x, x.acik === false ? "👁️ Göster" : "🙈 Gizle", "reklamGizle(this.dataset.id)", "Göster ya da gizle") + d(x, "🗑️ Sil", "reklamSil(this.dataset.id)", "Sil") + '</div></div></div>').join("") || (reklamHata ? "" : '<div class="not">Panoda reklam yok. Ekleyince ana menünün üstünde dönmeye başlar.</div>'));
  k.querySelectorAll("img[data-foto]").forEach(async e => { try { const f = await reklamFotoOku(e.dataset.foto); if (f) e.src = f; } catch (h) { /* internet yok */ } });
}

/* ---------- ORTAK ---------- */
function duyuruAc() { mesajFormCiz(); gidenMesajlariDinle(); gidenCiz(); reklamFormCiz(); reklamYonetCiz(); }   // Yönetim → Mesaj ve Reklam
function duyuruSifirla() {
  clearInterval(reklamSayac);
  reklamSayac = null; mesajlarim = []; mesajKapatilan = new Set(); mesajAcik = ""; gidenMesajlar = null; gidenDinleniyor = false; mesajSecilen = new Set(); reklamlar = []; reklamSira = 0; reklamHata = "";
  $("mesajModal").style.display = $("mesajBant").style.display = $("panoPano").style.display = "none";
  $("orbitHero").style.display = "";
  $("mesajGiden").innerHTML = $("gorevlerim").innerHTML = "";
  reklamFormTemizle();
}
function duyuruBaslat() { canliAbonelikler.push(mesajDinle(), reklamDinle()); }
