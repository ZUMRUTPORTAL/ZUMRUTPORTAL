/* Zümrüt Portal: Firebase Authentication + Cloud Firestore */
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const $ = id => document.getElementById(id);

const firebaseConfig = {
  apiKey: "AIzaSyBfJxNuc23OYYQcRffkDyxcXRO0VxD_BxA",
  authDomain: "zpor-b2549.firebaseapp.com",
  projectId: "zpor-b2549",
  storageBucket: "zpor-b2549.firebasestorage.app",
  messagingSenderId: "649673985347",
  appId: "1:649673985347:web:dfc259c1fd2265907833f6"
};

// Bilgisayarda/yerel ağda açılan kopya ASLA canlı veriye bağlanmaz: yalnızca yerel test veritabanını (Firebase Emulator) kullanır.
function yerelAdresMi(konum) {
  const h = konum.hostname.replace(/^\[|\]$/g, "");
  return konum.protocol === "file:" || h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h === "::1" ||
    /^(127|10)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(h);
}
const TEST_ORTAMI = yerelAdresMi(location);
if (TEST_ORTAMI) {
  firebaseConfig.projectId = "demo-zumrut";   // "demo-" önekli proje hiçbir gerçek Firebase projesine ulaşamaz
  firebaseConfig.apiKey = "demo";
}
firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();
if (TEST_ORTAMI) {
  auth.useEmulator("http://127.0.0.1:9099");
  db.useEmulator("127.0.0.1", 8080);
  const serit = document.createElement("div");
  serit.id = "testSeridi";
  serit.textContent = "🧪 TEST ORTAMI — canlı veriye bağlı değil";
  document.body.prepend(serit);
}
// Yerel önbellek: sayfa yenilemede ve yeniden girişte yalnızca değişen belgeler okunur (kota tasarrufu).
db.enablePersistence({ synchronizeTabs: true }).catch(() => {});
// İlk kurulum için yalnızca proje sahibinin Firebase Auth UID'si yönetici profili açabilir.
const ADMIN_BOOTSTRAP_UID = "g5Xh05fD0zcsWoa04nrrcKCH5me2";
// Personel eklerken adminin ana oturumunu kapatmamak için ayrı Auth nesnesi.
const personelAuth = firebase.initializeApp(firebaseConfig, "personelHesaplari").auth();
if (TEST_ORTAMI) personelAuth.useEmulator("http://127.0.0.1:9099");
auth.languageCode = "tr";
personelAuth.languageCode = "tr";

const Depo = {
  oku(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  yaz(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
  sil(k) { localStorage.removeItem(k); }
};

let kullanicilar = [];
let aktifKullanici = null;
let aktifKalemler = [];
let tumFaturalar = {};
let urunler = {};
let sesAcik = Depo.oku("zumrut_ses", true);
let hizliTarama = Depo.oku("zumrut_hizli_tarama", false);
let kameraOkuyucu = null;
let kameraAcik = false;
let fenerAcik = false;
let kilit = false;
let sonOkunan = "";
let sonOkunanZaman = 0;
let yuklenenUid = "";
let duzenlenenFaturaId = "";
let duzenlenenSurum = 0;      // düzenlemeye açıldığında faturanın son kayıt zamanı; arada başkası değiştirdiyse uyarılır
let duzenlemeNo = "";         // bu düzenlemenin kimliği; cevap gecikirse aynı kaydı ikinci kez saymamak için
let duzenlenenFaturaOwnerUid = "";
let duzenlenenFaturaPersonel = "";
let canliAbonelikler = [];
let kayitsizlar = [];
let kayitsizQr = null;
let kayitsizFotoData = "";
let bekleyenBarkod = "";
let bekleyenAd = null;        // okutulan kayıtsız ürünün yazılan adı (null: henüz sorulmadı)

/* SÜRÜM, ŞUBE VE YETKİ ALTYAPISI */
// Sürüm numarası, bu dosyayı yükleyen <script src="firebase-cloud.js?v=..."> etiketinden okunur; tek kaynak index.html'dir.
const SURUM = (() => { try { return new URL(document.currentScript.src).searchParams.get("v") || ""; } catch (e) { return ""; } })();
const SUBE_IDLERI = ["osmangazi", "hatip"];
let subeler = { osmangazi: "Osmangazi", hatip: "Hatıp" };   // meta/subeler belgesiyle yönetici tarafından değiştirilebilir
let subeFiltre = "";                                          // yalnızca "Tüm Şubeler" yetkilisi için: "" = tümü
const VARSAYILAN_IZIN = { raporGor: true, faturaDuzenle: true, faturaSil: false, urunDuzenle: false, tahsilat: false };
const IZIN_ETIKETLERI = {
  raporGor: "PDF rapor alma",
  faturaDuzenle: "Geçmiş faturayı düzenleme",
  faturaSil: "Fatura silme (çöp kutusuna)",
  urunDuzenle: "Ürün listesi düzenleme",
  tahsilat: "Tahsilat dosyası ekleme"
};
let copFaturalar = {};
let urunSurum = 0;           // cihazdaki ürün listesinin sürümü
let urunIzli = 0;            // cihazdaki "izli" sayacı: her değiştirdiği kovanın updatedAt alanını güncelleyen yazımlar
let kovaZamani = null;       // indirilen kovaların en yeni değişiklik zamanı {s, n}; null: liste tamamen indirilir
let sonMetaSurum = -1;       // sunucudaki en son görülen sürüm
let urunKovalarOturumdaCekildi = false;

function tumSube() { return !!aktifKullanici && aktifKullanici.subeId === "tum"; }
function subeAdi(id) { return id === "tum" ? "Tüm Şubeler" : (subeler[id] || id || "Belirtilmemiş"); }
// subeId'si olmayan eski faturada: sahibinin profilindeki şube (biliniyorsa), yoksa Osmangazi sayılır.
function faturaSubeId(f) {
  if (!f) return "osmangazi";
  if (f.subeId) return f.subeId;
  const p = f.ownerUid && kullanicilar.find(u => u.id === f.ownerUid);
  const s = p ? profilSubeId(p) : "";
  return SUBE_IDLERI.includes(s) ? s : "osmangazi";
}
// "20261219-2" biçimli sürümleri karşılaştırır (a > b ise 1, a < b ise -1; çözümlenemezse 0).
function surumKarsilastir(a, b) {
  const p = s => { const m = /^(\d+)-(\d+)$/.exec(String(s || "")); return m ? [+m[1], +m[2]] : null; };
  const x = p(a), y = p(b);
  if (!x || !y) return 0;
  return x[0] !== y[0] ? Math.sign(x[0] - y[0]) : Math.sign(x[1] - y[1]);
}
function subeUygun(f) { return !subeFiltre || faturaSubeId(f) === subeFiltre; }
function izinVar(k) {
  if (!aktifKullanici) return false;
  if (aktifKullanici.rol === "admin") return true;
  const i = aktifKullanici.izinler || {};
  return i[k] === undefined ? !!VARSAYILAN_IZIN[k] : !!i[k];
}
function urunYetkisi() { return izinVar("urunDuzenle"); }
// Mal Alım'da şubeyi kim seçer: "Tüm Şubeler" yetkilisi ve bütün personel (personel iki şubede de mal alır). Şubeye bağlı yönetici seçemez.
// firestore.rules subeSecimiUygun ile aynı. Kurallar henüz yayınlanmadıysa personele sorulmaz: öteki şubeye yazılan fatura reddedilirdi.
let subeSecimiAcik = false;
function subeSecebilir() { return !!aktifKullanici && (tumSube() || (subeSecimiAcik && aktifKullanici.rol !== "admin")); }
// Yeni kurallar yayında mı: kuralIsareti/subeSecimi yalnız yeni kurallarda okunabilir (belge yoktur, izin denenir). Sonuç cihazda saklanır.
async function subeSecimiDene() {
  subeSecimiAcik = Depo.oku("zumrut_sube_secimi", false) === true;
  if (tumSube() || aktifKullanici.rol === "admin") return;
  const uid = aktifKullanici.id;
  const acik = await db.collection("kuralIsareti").doc("subeSecimi").get({ source: "server" }).then(() => true, e => e && e.code === "permission-denied" ? false : null);
  if (acik === null || !aktifKullanici || aktifKullanici.id !== uid) return;   // internet yoksa cihazdaki bilgi geçerli
  subeSecimiAcik = acik;
  try { Depo.yaz("zumrut_sube_secimi", acik); } catch (e) { /* hafıza dolu: her girişte yeniden denenir */ }
  if ($("sayimSubeAlani")) $("sayimSubeAlani").style.display = subeSecebilir() ? "block" : "none";
}
// Mal Alım'daki yeni kayıtların şubesi: şube seçebilende ekrandaki seçim, şubeye bağlı yöneticide kendi şubesi.
function aktifSayimSubesi() {
  if (!aktifKullanici) return "osmangazi";
  if (!subeSecebilir()) return aktifKullanici.subeId;
  const s = $("sayimSube") && $("sayimSube").value;
  if (SUBE_IDLERI.includes(s)) return s;
  return tumSube() ? Depo.oku("zumrut_sayim_sube", "osmangazi") : aktifKullanici.subeId;
}
// Mal Alım dışındaki kayıtların şubesi: şubeye bağlı kullanıcıda her zaman kendi şubesi, Mal Alım'daki seçim buraya karışmaz.
function kullaniciSubesi() { return aktifKullanici && !tumSube() ? aktifKullanici.subeId : aktifSayimSubesi(); }
// Mal Alım'a her girişte şube sorulur. Kayıtlı fatura düzenlenirken sorulmaz: faturanın kendi şubesi korunur.
let subeSorulacak = false;   // Mal Alım'a "Kayıtlı Faturalarım" sekmesinden girildi: Aktif Sayım'a ilk geçişte sorulur
function subeSor() {
  subeSorulacak = false;
  if (!subeSecebilir() || duzenlenenFaturaId) return;
  $("subeSorDugmeler").innerHTML = SUBE_IDLERI.map(id =>
    '<button type="button" class="btn btn-primary" onclick="subeSecildi(\'' + id + '\')">' + esc(subeler[id]) + '</button>').join("");
  $("subeSorNot").innerText = aktifKalemler.length ? "Listedeki " + aktifKalemler.length + " kalem seçtiğiniz şubeye kaydedilecek." : "";
  $("subeSorModal").style.display = "flex";
}
function subeSorKapat() { $("subeSorModal").style.display = "none"; }
function subeSecildi(id) {
  $("sayimSube").value = id;
  Depo.yaz("zumrut_sayim_sube", id);
  taslakKaydet();
  subeSorKapat();
  sayimListesiniAc();
  uyari("🏬 " + subeAdi(id) + " şubesi seçildi");
}

function faturaSorgusu() {
  // Personel yalnızca kendi kayıtlarını okur (tek koşul, indeks gerekmez; eski şubesiz faturalar da gelir).
  // Şubeye bağlı yönetici yalnızca kendi şubesini, "Tüm Şubeler" yöneticisi hepsini okur.
  const q = db.collection("invoices");
  if (aktifKullanici.rol !== "admin") return q.where("ownerUid", "==", aktifKullanici.id);
  return tumSube() ? q : q.where("subeId", "==", aktifKullanici.subeId);
}
function faturalariAyir(snap) {
  tumFaturalar = {};
  copFaturalar = {};
  snap.forEach(d => {
    const o = Object.assign({ id: d.id }, d.data());
    if (o.silindi === true) copFaturalar[d.id] = o; else tumFaturalar[d.id] = o;
  });
}
function gorunenFaturalar() { return Object.values(tumFaturalar).filter(subeUygun); }

// İşlem geçmişi (audit log): kritik işlemlerde bir belge yazar; hata işlemi engellemez.
function islemKaydet(islem, ozet, hedef, subeId) {
  if (!aktifKullanici) return;
  db.collection("auditLog").add({
    ts: firebase.firestore.FieldValue.serverTimestamp(),
    uid: aktifKullanici.id,
    ad: aktifKullanici.ad || "",
    // Fatura işlemlerinde faturanın şubesi verilir. Ortak/genel işlemlerde (ürün listesi, personel, şube ayarları) kullanıcının
    // kendi şubesi yazılır; "Tüm Şubeler" yetkilisi için bu "tum" olur.
    subeId: subeId || aktifKullanici.subeId,
    islem,
    ozet: String(ozet || "").slice(0, 300),
    hedef: String(hedef || "").slice(0, 120)
  }).catch(e => console.error("İşlem geçmişi yazılamadı", e));
}

function hataMetni(e) {
  const m = {
    "auth/invalid-credential": "E-posta veya şifre hatalı.",
    "auth/user-not-found": "Bu e-posta için hesap bulunamadı.",
    "auth/wrong-password": "E-posta veya şifre hatalı.",
    "auth/invalid-email": "E-posta adresini kontrol edin.",
    "auth/email-already-in-use": "Bu e-posta zaten kayıtlı.",
    "auth/weak-password": "Şifre en az 8 karakter olmalı.",
    "auth/requires-recent-login": "Güvenlik için çıkış yapıp yeniden girin, sonra tekrar deneyin.",
    "auth/user-token-expired": "Oturumunuz yenilendi. Yeniden giriş yapın.",
    "auth/too-many-requests": "Çok fazla deneme yapıldı. Biraz bekleyip tekrar deneyin.",
    "auth/network-request-failed": "İnternet bağlantısını kontrol edin.",
    "permission-denied": "Firestore güvenlik kuralları veya kullanıcı yetkileri eksik.",
    "unavailable": "İnternet bağlantısı yok ya da sunucuya ulaşılamıyor.",
    "resource-exhausted": "Firebase günlük ücretsiz kotası doldu. Kota her gün gece yarısı (Pasifik saati, Türkiye'de yaklaşık 11:00) sıfırlanır; sonra tekrar deneyin."
  };
  return m[e && e.code] || (e && e.message) || "İşlem tamamlanamadı.";
}

function girisHatasi(s) {
  $("loginHata").innerText = s;
  $("loginHata").style.display = "block";
}

async function girisYap() {
  const email = $("loginEmail").value.trim().toLowerCase();
  const sifre = $("loginSifre").value;
  if (!email || !sifre) { girisHatasi("E-posta ve şifre girin."); return; }
  try {
    $("loginHata").style.display = "none";
    await auth.signInWithEmailAndPassword(email, sifre);
  } catch (e) {
    girisHatasi(hataMetni(e));
  }
}

async function sifreSifirlamaIste() {
  const email = $("loginEmail").value.trim().toLowerCase();
  if (!email) { girisHatasi("Önce e-posta adresinizi yazın."); return; }
  try {
    await auth.sendPasswordResetEmail(email);
    alert("Şifre sıfırlama bağlantısı e-postanıza gönderildi.");
  } catch (e) {
    girisHatasi(hataMetni(e));
  }
}

/* E-POSTA DOĞRULAMA: şifre sıfırlama yalnız gerçek e-postaya ulaşır; uydurma adres başkasının olabilir, o kişi şifreyi sıfırlayıp girebilir.
   Adres, gelen bağlantıya basılınca değişir: yanlış yazılan adres hesabı kilitlemez. Doğrulanan adres profile yazılır, yönetici panelde görür. */
async function epostaDurumuYaz(p) {
  const u = auth.currentUser;
  if (!u || !u.emailVerified || (p.emailDogru === true && p.email === u.email)) return;
  try {
    await u.getIdToken(true);   // kural, oturum belirtecindeki doğrulanmış adrese bakar
    await db.collection("profiles").doc(u.uid).update({ email: u.email, emailDogru: true });
  } catch (e) { console.warn("E-posta durumu yazılamadı:", e); }
}
// Doğrulanana kadar günde bir kez sorulur.
function epostaSor() {
  const u = auth.currentUser, gun = new Date().toDateString();
  $("btnEposta").textContent = u && !u.emailVerified ? "⚠️ E-postam" : "E-postam";
  if (!u || u.emailVerified || !aktifKullanici || Depo.oku("zumrut_eposta_soruldu_" + u.uid, "") === gun) return;
  Depo.yaz("zumrut_eposta_soruldu_" + u.uid, gun);
  epostaModalAc();
}
let epostaYeni = "";   // bağlantı bekleyen yeni adres
function epostaModalAc() {
  const u = auth.currentUser;
  if (!u) return;
  $("epostaSimdiki").textContent = u.email + (u.emailVerified ? " ✅ doğrulandı" : " ⚠️ doğrulanmadı");
  $("epostaAciklama").textContent = u.emailVerified ? "Şifrenizi unutursanız sıfırlama bağlantısı bu adrese gelir."
    : "Kendi gerçek e-postanız olmalı. Şifrenizi unutursanız sıfırlama bağlantısı buraya gelir. Adres başkasınınsa hesabınıza o kişi girebilir.";
  $("btnEpostaDogrula").style.display = u.emailVerified ? "none" : "";
  $("btnEpostaBaska").style.display = "";
  $("epostaForm").style.display = $("btnEpostaKontrol").style.display = "none";
  $("yeniEposta").value = $("epostaSifre").value = $("epostaMesaj").textContent = "";
  $("btnEpostaSonra").textContent = u.emailVerified ? "Kapat" : "Sonra";
  epostaYeni = "";
  $("epostaModal").style.display = "flex";
}
function epostaModalKapat() { $("epostaModal").style.display = "none"; $("epostaSifre").value = ""; }
function epostaFormAc() { $("epostaForm").style.display = ""; $("btnEpostaBaska").style.display = "none"; $("yeniEposta").focus(); }
function epostaGitti(adres) {
  $("epostaMesaj").textContent = "📨 " + adres + " adresine bağlantı gönderildi. E-postanızı açıp bağlantıya basın, sonra buraya dönün. Gelmediyse Spam / Gereksiz klasörüne bakın.";
  $("btnEpostaDogrula").style.display = $("btnEpostaBaska").style.display = $("epostaForm").style.display = "none";
  $("btnEpostaKontrol").style.display = "";
}
async function epostaIslem(dugme, is) {
  const d = $(dugme);
  d.disabled = true;
  try { await is(); } catch (e) { $("epostaMesaj").textContent = "❌ " + (e && e.code ? hataMetni(e) : e.message); } finally { d.disabled = false; }
}
function epostaDogrulaGonder() {
  return epostaIslem("btnEpostaDogrula", async () => { const u = auth.currentUser; await u.sendEmailVerification(); epostaYeni = ""; epostaGitti(u.email); });
}
function epostaDegistir() {
  return epostaIslem("btnEpostaDegistir", async () => {
    const u = auth.currentUser, yeni = $("yeniEposta").value.trim().toLowerCase(), sifre = $("epostaSifre").value;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(yeni)) throw new Error("E-posta adresini kontrol edin.");
    if (yeni === String(u.email).toLowerCase()) throw new Error("Bu zaten kayıtlı adresiniz. Yukarıdaki düğmeyle doğrulayın.");
    if (!sifre) throw new Error("Portal şifrenizi yazın.");
    await u.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(u.email, sifre));
    await u.verifyBeforeUpdateEmail(yeni);
    $("epostaSifre").value = "";
    epostaYeni = yeni;
    epostaGitti(yeni);
  });
}
function epostaKontrol() {
  return epostaIslem("btnEpostaKontrol", async () => {
    const u = auth.currentUser, yeni = epostaYeni;
    // Adres değişince Firebase eski oturumu kapatır: yeni adresle bir kez girilir.
    const yenidenGir = async () => { epostaModalKapat(); await cikisYap(); $("loginEmail").value = yeni; alert("✅ E-postanız değişti. Bundan sonra " + yeni + " adresiyle ve aynı şifreyle girin."); };
    try { await u.reload(); } catch (e) { if (yeni && /user-token-expired|user-not-found|invalid-user-token/.test(e.code)) return yenidenGir(); throw e; }
    const s = auth.currentUser;
    if (yeni && String(s.email).toLowerCase() === yeni) return yenidenGir();
    if (yeni || !s.emailVerified) throw new Error("Bağlantıya henüz basılmamış görünüyor. E-postanızdaki bağlantıya basıp yeniden deneyin.");
    await epostaDurumuYaz({});
    epostaSor();
    epostaModalKapat();
    uyari("✅ E-postanız doğrulandı");
  });
}

async function bulutFaturalariYukle() {
  faturalariAyir(await faturaSorgusu().get());
}

async function subeAdlariniYukle() {
  try {
    const s = await db.collection("meta").doc("subeler").get();
    if (s.exists) {
      const d = s.data() || {};
      SUBE_IDLERI.forEach(id => { if (typeof d[id] === "string" && d[id].trim()) subeler[id] = d[id].trim(); });
    }
  } catch (e) { /* belge yoksa ya da okunamazsa varsayılan adlar kullanılır */ }
}

async function bulutVerisiniYukle() {
  if (aktifKullanici.rol === "admin") {
    const p = await db.collection("profiles").get();
    kullanicilar = p.docs.map(d => Object.assign({ id: d.id }, d.data()));
  } else {
    const p = await db.collection("profiles").doc(aktifKullanici.id).get();
    kullanicilar = p.exists ? [Object.assign({ id: p.id }, p.data())] : [];
  }
  // Ürünler ve faturalar burada tekrar okunmaz: firebaseKaydet() içindeki canlı dinleyiciler aynı verileri
  // zaten getirir. İkisini birden yapmak her girişte okuma sayısını ikiye katlıyordu.
}

async function profileYukle(user) {
  if (yuklenenUid === user.uid && aktifKullanici) return;
  yuklenenUid = user.uid;
  try {
    const profileRef = db.collection("profiles").doc(user.uid);
    let snap = await profileRef.get();
    if (!snap.exists && user.uid === ADMIN_BOOTSTRAP_UID) {
      await profileRef.set({ ad: "İbrahim Etem Korhan", email: user.email || "", role: "admin", active: true });
      snap = await profileRef.get();
    }
    if (!snap.exists || snap.data().active !== true) {
      throw new Error("Bu hesapta etkin portal profili yok. Yönetici ile iletişime geçin.");
    }
    const p = snap.data();
    aktifKullanici = {
      id: user.uid,
      email: user.email || p.email || "",
      ad: p.ad || user.email || "Kullanıcı",
      rol: p.role || "personel",
      // Şubesi atanmamış yönetici tüm şubeleri, şubesi atanmamış personel Osmangazi'yi görür (eski hesaplar bozulmasın).
      subeId: (p.subeId === "tum" || SUBE_IDLERI.includes(p.subeId)) ? p.subeId : (p.role === "admin" ? "tum" : "osmangazi"),
      izinler: p.izinler || {}
    };
    await subeAdlariniYukle();
    await bulutVerisiniYukle();
    $("loginOverlay").style.display = "none";
    $("anaUygulama").style.display = "block";
    $("aktifKullaniciTag").innerText = "👤 " + aktifKullanici.ad;
    $("personelAd").value = aktifKullanici.ad;
    portalYetkiAyarla(aktifKullanici.rol);
    await sureliBekle(subeSecimiDene(), 2500);   // yavaş internette giriş beklemesin
    arayuzuSubeVeYetkiyeGoreKur();
    if (!tumSube() && $("sayimSube")) $("sayimSube").value = aktifKullanici.subeId;   // önceki kullanıcının seçimi kalmasın
    $("loginSifre").value = "";
    $("loginHata").style.display = "none";
    sesButonuGuncelle();
    if ($("hizliTaramaModu")) $("hizliTaramaModu").checked = !!hizliTarama;
    await taslakYukle();
    personelGecmisFaturalariGuncelle();
    if (aktifKullanici.rol === "admin") {
      $("adminPaneli").style.display = "none";
      faturaPersonelFiltreDoldur();
      faturaListesiGuncelle();
      await adminKullaniciTablosuCiz();
      urunMetniniDoldur();
    } else {
      $("adminPaneli").style.display = "none";
    }
    portalOzetCiz();
    firebaseKaydet();
    epostaDurumuYaz(p).then(epostaSor);
  } catch (e) {
    yuklenenUid = "";
    aktifKullanici = null;
    girisHatasi(hataMetni(e));
    await auth.signOut();
  }
}

auth.onAuthStateChanged(user => {
  if (user) {
    profileYukle(user);
  } else {
    canliDinleyicileriKapat();
    yuklenenUid = "";
    aktifKullanici = null;
    kullanicilar = [];
    tumFaturalar = {};
    copFaturalar = {};
    urunler = {};
    urunSurum = urunIzli = 0;
    kovaZamani = null;
    sonMetaSurum = -1;
    urunKovalarOturumdaCekildi = false;
    urunListeId = listeSubesi = "";
    subeSorulacak = false;
    subeSorKapat();
    urunMeta = null;
    listeBellek = {};
    subeFiltre = "";
    aktifKalemler = [];
    kayitsizlar = [];
    if (typeof bolumleriSifirla === "function") bolumleriSifirla();
    duzenlemeDurumTemizle();
    kayitKilidi(false);
    kayitSonucuGizle();
    if (typeof alisSifirla === "function") alisSifirla();
    bildirilenler.clear();
    $("anaUygulama").style.display = "none";
    $("loginOverlay").style.display = "flex";
  }
});

async function cikisYap() {
  await kameraKapat();
  await auth.signOut();
}

function canliDinleyicileriKapat() {
  canliAbonelikler.forEach(unsub => { try { unsub(); } catch (e) {} });
  canliAbonelikler = [];
}

function firebaseKaydet() {
  if (!aktifKullanici) return;
  canliDinleyicileriKapat();
  $("bulutDurum").innerText = "Firestore canlı eşitlemesi bağlı. Değişiklikler diğer cihazlara anlık aktarılıyor.";

  // Ürün listesi: yalnızca 1 küçük metadata belgesi dinlenir; 64 kova ancak sürüm değişince yeniden indirilir.
  const p = urunListesiBaslat();

  const i = faturaSorgusu().onSnapshot(s => {
    faturalariAyir(s);
    personelGecmisFaturalariGuncelle();
    if (aktifKullanici && aktifKullanici.rol === "admin") {
      faturaPersonelFiltreDoldur();
      faturaListesiGuncelle();
      copKutusuCiz();
      if ($("adminSekmeKarsilastir").style.display === "block") karsFaturaListesiDoldur();   // açık sekmeye yeni fatura düşer
      eskiFaturalaraSubeAta();
    }
    portalOzetCiz();
  }, e => { $("bulutDurum").innerText = "Fatura eşitleme hatası: " + hataMetni(e); });

  // Yeni sürüm uyarısı: meta/uygulama.guncelSurum bu cihazdaki sürümden yeniyse üstte uyarı çubuğu gösterilir.
  const g = db.collection("meta").doc("uygulama").onSnapshot(uygulamaSurumunuKontrolEt, () => { /* kurallar henüz yayınlanmadıysa sessizce geç */ });

  canliAbonelikler.push(p, i, g);
  bekleyenCiz();
  bekleyenleriGonder();
  if (typeof bolumleriBaslat === "function") bolumleriBaslat();   // bolumler.js: eksik listesi, sigara deposu

  if (aktifKullanici.rol === "admin") {
    const u = db.collection("profiles").onSnapshot(s => {
      kullanicilar = s.docs.map(d => Object.assign({ id: d.id }, d.data()));
      const me = kullanicilar.find(x => x.id === aktifKullanici.id);
      if (!me || me.active !== true) { auth.signOut(); return; }
      if (me.ad && me.ad !== aktifKullanici.ad) {
        aktifKullanici.ad = me.ad;
        $("aktifKullaniciTag").innerText = "👤 " + me.ad + " · " + subeAdi(aktifKullanici.subeId);
        $("personelAd").value = me.ad;
      }
      adminKullaniciTablosuCiz();
      faturaPersonelFiltreDoldur();
    }, e => { $("bulutDurum").innerText = "Kullanıcı eşitleme hatası: " + hataMetni(e); });

    // Şubeye bağlı yönetici yalnızca kendi şubesinin bildirimlerini okuyabilir (sıralama tarayıcıda yapılır, bileşik indeks gerekmesin).
    const kq = tumSube()
      ? db.collection("unlisted").orderBy("createdAt", "desc")
      : db.collection("unlisted").where("subeId", "==", aktifKullanici.subeId);
    const k = kq.onSnapshot(s => {
      kayitsizlar = s.docs.map(d => Object.assign({ id: d.id }, d.data()));
      if (!tumSube()) kayitsizlar.sort((a, b) => ((b.createdAt && b.createdAt.seconds) || 0) - ((a.createdAt && a.createdAt.seconds) || 0));
      kayitsizlariCiz();
      faturaDetayGoster();   // faturadaki kayıtsız satırlarda ad ve fotoğraf görünsün
      portalOzetCiz();
    }, e => { $("bulutDurum").innerText = "Bildirim eşitleme hatası: " + hataMetni(e); });

    canliAbonelikler.push(u, k);
  }
}

/* TARİH VE SIRALAMA YARDIMCILARI */
function faturaTarihi(f) {
  if (!f) return new Date(0);
  if (f.updatedAt && typeof f.updatedAt.toDate === "function") return f.updatedAt.toDate();
  if (f.createdAt && typeof f.createdAt.toDate === "function") return f.createdAt.toDate();
  if (f.updatedAt && typeof f.updatedAt.seconds === "number") return new Date(f.updatedAt.seconds * 1000);
  if (f.createdAt && typeof f.createdAt.seconds === "number") return new Date(f.createdAt.seconds * 1000);
  if (typeof f.tarih === "string") {
    const m = f.tarih.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (m) {
      return new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    }
  }
  return new Date(0);
}

function tarihYmd(date) {
  if (!date || date.getTime() <= 0) return "";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return y + "-" + m + "-" + d;
}

/* ANA MENÜ CANLI ÖZET KARTLARI */
function portalOzetCiz() {
  const wrap = $("portalOzetKartlar");
  if (!wrap || !aktifKullanici) return;

  const isAdmin = aktifKullanici.rol === "admin";
  const faturaList = gorunenFaturalar();
  const bugunYmd = tarihYmd(new Date());
  const bugunFaturaSayisi = faturaList.filter(f => tarihYmd(faturaTarihi(f)) === bugunYmd).length;
  const toplam = miktarTopla(tumKalemler(faturaList));
  const urunSayisi = Object.keys(urunler).length;
  const kayitsizSayisi = kayitsizlar.length;

  // Rozetleri güncelle
  const navBadge = $("navKayitsizBadge");
  if (navBadge) {
    navBadge.innerText = kayitsizSayisi;
    navBadge.style.display = isAdmin && kayitsizSayisi > 0 ? "inline-block" : "none";
  }
  const tileBadge = $("tileKayitsizBadge");
  if (tileBadge) {
    tileBadge.innerText = kayitsizSayisi + " yeni bildirim";
    tileBadge.style.display = isAdmin && kayitsizSayisi > 0 ? "inline-block" : "none";
  }

  if (isAdmin) {
    wrap.innerHTML =
      '<div class="kpi-card clickable" onclick="portalBolumAc(\'yonetim\',\'faturalar\')">' +
        '<span class="kpi-label">Toplam Fatura</span>' +
        '<span class="kpi-value">' + faturaList.length + '</span>' +
        '<span class="kpi-sub">Bugün: ' + bugunFaturaSayisi + ' fatura</span>' +
      '</div>' +
      '<div class="kpi-card clickable" onclick="portalBolumAc(\'yonetim\',\'faturalar\')">' +
        '<span class="kpi-label">Sayılan Toplam Adet</span>' +
        '<span class="kpi-value">' + sayiYaz(toplam.adet) + '</span>' +
        '<span class="kpi-sub">' + (toplam.kg ? "+ " + sayiYaz(toplam.kg) + " KG tartılı ürün" : "Tüm kayıtlı faturalar") + '</span>' +
      '</div>' +
      '<div class="kpi-card clickable" onclick="portalBolumAc(\'yonetim\',\'kayitsiz\')">' +
        '<span class="kpi-label">Bekleyen Ürün Bildirimi</span>' +
        '<span class="kpi-value' + (kayitsizSayisi > 0 ? ' accent' : '') + '">' + kayitsizSayisi + '</span>' +
        '<span class="kpi-sub">' + (kayitsizSayisi > 0 ? 'İncelemek için tıklayın' : 'Bekleyen bildirim yok') + '</span>' +
      '</div>' +
      '<div class="kpi-card clickable" onclick="portalBolumAc(\'yonetim\',\'urunler\')">' +
        '<span class="kpi-label">Kayıtlı Ürün</span>' +
        '<span class="kpi-value">' + urunSayisi.toLocaleString("tr-TR") + '</span>' +
        '<span class="kpi-sub">Aktif ürün kataloğu</span>' +
      '</div>';
  } else {
    wrap.innerHTML =
      '<div class="kpi-card clickable" onclick="portalBolumAc(\'sayim\',\'aktif\')">' +
        '<span class="kpi-label">Aktif Taslak</span>' +
        '<span class="kpi-value' + (aktifKalemler.length > 0 ? ' accent' : '') + '">' + aktifKalemler.length + ' kalem</span>' +
        '<span class="kpi-sub">Toplam ' + toplamYaz(aktifKalemler) + '</span>' +
      '</div>' +
      '<div class="kpi-card clickable" onclick="portalBolumAc(\'sayim\',\'gecmis\')">' +
        '<span class="kpi-label">Kayıtlı Faturalarım</span>' +
        '<span class="kpi-value">' + faturaList.length + '</span>' +
        '<span class="kpi-sub">Bugün: ' + bugunFaturaSayisi + ' fatura</span>' +
      '</div>' +
      '<div class="kpi-card">' +
        '<span class="kpi-label">Kayıtlı Ürün Kataloğu</span>' +
        '<span class="kpi-value">' + urunSayisi.toLocaleString("tr-TR") + '</span>' +
        '<span class="kpi-sub">Barkod eşleşmesi aktif</span>' +
      '</div>';
  }
}

/* SEKMELER */
function adminSekmeDegis(t) {
  // Yönetici olmayan ama ürün listesi yetkisi olan personel yalnızca "Ürün Listesi" sekmesini görür.
  if (aktifKullanici && aktifKullanici.rol !== "admin") t = "urunler";
  ["faturalar", "kayitsiz", "kullanicilar", "urunler", "cop", "gecmis", "karsilastir", "bulut", "yedek", "manav", "duyuru", "zam"].forEach(x => {
    const panel = $("adminSekme" + x[0].toUpperCase() + x.slice(1));
    const btn = $("btnTab" + x[0].toUpperCase() + x.slice(1));
    if (panel) panel.style.display = x === t ? "block" : "none";
    if (btn) btn.className = x === t ? "active" : "";
  });
  if (t === "cop") copKutusuCiz();
  if (t === "kayitsiz") kayitsizlariCiz();   // şube etiketleri ürün listesinin son haline göre
  // Manav Mal Alım ayrı bir bölümdür: yönetim sekmeleri gizlenir.
  const sekmeler = document.querySelector("#adminPaneli .tabs"), ad = document.querySelector("#adminPaneli .screen-title span");
  if (sekmeler) sekmeler.style.display = t === "manav" ? "none" : "";
  if (ad) ad.textContent = t === "manav" ? "🥬 Manav Mal Alım" : "🛠️ Yönetim Bölümü";
  if (t === "manav") manavCiz();
  if (t === "duyuru") duyuruAc();
  if (t === "yedek") yedekCiz();
  if (t === "zam") zamAc();
  if (t === "karsilastir") karsFaturaListesiDoldur();
  if (t === "gecmis" && !islemKayitlari.length) islemGecmisiYukle();
}

function sayimSekmeDegis(t) {
  const isAktif = t !== "gecmis";
  if ($("sayimSekmeAktif")) $("sayimSekmeAktif").style.display = isAktif ? "block" : "none";
  if ($("sayimSekmeGecmis")) $("sayimSekmeGecmis").style.display = isAktif ? "none" : "block";
  if ($("btnSayimTabAktif")) $("btnSayimTabAktif").className = isAktif ? "active" : "";
  if ($("btnSayimTabGecmis")) $("btnSayimTabGecmis").className = isAktif ? "" : "active";
  if (!isAktif) {
    kameraKapat();
    personelGecmisFaturalariGuncelle();
  } else if (subeSorulacak) { sayimListesiniAc(); subeSor(); }
}

/* KAYITSIZ ÜRÜNLER */
// Bildirilen ürün hangi şubenin ürün listesine girildi. durum: listedeki ad, "" girilmedi, null o şubenin listesi bu cihaza henüz inmedi.
function kayitsizSubeleri(x) {
  const b = barkodTemizle(x.barkod), sade = b.replace(/^0+/, "");
  const adaylar = /^\d+$/.test(b) && sade ? [b, sade].concat([8, 12, 13, 14].map(n => sade.padStart(n, "0"))) : [b];
  return topluSubeleri().map(sube => {
    const id = subeListeId(sube), l = id === urunListeId ? urunler : (listeBellek[id] || {}).urunler;
    return { sube, id, durum: urunHaritasiGecerli(l) ? adaylar.map(k => l[k]).find(Boolean) || "" : null };
  });
}
function kayitsizEtiketleri(s) {
  return s.map(y => '<span class="' + (y.durum ? "badge-status-ok" : y.durum === "" ? "badge-status-off" : "badge") + '">' + (y.durum ? "✅ " : y.durum === "" ? "❌ " : "⏳ ") + esc(subeAdi(y.sube)) + (y.durum ? " girildi" : y.durum === "" ? " girilmedi" : " bakılıyor") + '</span>').join(" ");
}
// Girilmediği her liste için ayrı düğme; iki şube aynı listeyi kullanıyorsa tek düğme.
function kayitsizEkleDugmeleri(x, s) {
  const eksik = s.filter((y, i) => !y.durum && s.findIndex(z => z.id === y.id) === i);
  return eksik.map(y => '<button class="btn-del" style="background:#178968" onclick="kayitsizUrunuEkle(\'' + esc(x.id) + '\',\'' + y.sube + '\')">✔️ ' +
    (s.filter(z => z.id === y.id).length > 1 ? "Ürün Listesine Ekle" : esc(subeAdi(y.sube)) + " listesine ekle") + '</button>').join("");
}
function kayitsizSilSorusu(x) {
  const s = kayitsizSubeleri(x), ad = l => l.map(y => subeAdi(y.sube)).join(" ve ");
  const var_ = s.filter(y => y.durum), yok = s.filter(y => y.durum === ""), belirsiz = s.filter(y => y.durum === null);
  if (!yok.length && !belirsiz.length) return "✅ " + ad(var_) + " girildi.\nBildirim silinsin mi?";
  return (yok.length ? "⚠️ " + ad(yok) + " henüz GİRİLMEDİ!\n" : "") + (belirsiz.length ? "⏳ " + ad(belirsiz) + " listesi yüklenmedi, girilip girilmediği bilinmiyor.\n" : "") +
    (var_.length ? "✅ " + ad(var_) + " girildi.\n" : "") + "\nBildirim yine de silinsin mi?";
}
function kayitsizlariCiz() {
  if (!$("kayitsizUrunListesi")) return;
  $("kayitsizSayacBadge").innerText = kayitsizlar.length;
  if (!kayitsizlar.length) {
    $("kayitsizUrunListesi").innerHTML = '<div class="not">Bekleyen ürün bildirimi yok.</div>';
    return;
  }
  $("kayitsizUrunListesi").innerHTML = kayitsizlar.map(x => {
    const s = kayitsizSubeleri(x);
    const img = typeof x.fotoBase64 === "string" && x.fotoBase64.startsWith("data:image/")
      ? '<img class="kayitsiz-thumb" src="' + esc(x.fotoBase64) + '" alt="Ürün fotoğrafı" title="Büyütmek için tıklayın" onclick="resimOnizle(this.src)">'
      : '';
    return '<div class="kayitsiz-item">' +
      img +
      '<div style="flex:1">' +
        '<b>' + esc(x.barkod || "") + '</b>' +
        '<div>' + esc(x.not || "Ürün adı girilmemiş") + '</div>' +
        '<div class="not">Bildiren: ' + esc(x.personel || "") + ' · <b>Şube: ' + esc(x.subeId ? subeAdi(x.subeId) : "Belirtilmemiş") + '</b> · ' + esc(x.tarih || "") + '</div>' +
        '<div style="margin-top:6px;">' + kayitsizEtiketleri(s) + '</div>' +
        '<div class="action-group">' +
          kayitsizEkleDugmeleri(x, s) +
          '<button class="btn-del" onclick="kayitsizSil(\'' + esc(x.id) + '\')">Sil</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }).join("");
}

function kayitsizModalAc() {
  if (typeof bolumKameraKapat === "function") bolumKameraKapat();
  kayitsizFotoData = "";
  // Az önce okunan ya da kutuda yazan ürün listede yoksa barkodu hazır gelir.
  const yazili = barkodTemizle($("barkodGiris").value), son = sonOkunanDurum && !sonOkunanDurum.bulundu ? sonOkunanDurum.ham : "";
  $("kayitsizBarkod").value = yazili ? (urunAdi(yazili) || !gecerliBarkod(yazili) || !/\d/.test(yazili) ? "" : yazili) : son;
  $("kayitsizNot").value = "";
  $("kayitsizFoto").value = "";
  $("fotoOnizlemeAlani").style.display = "none";
  $("kayitsizModal").style.display = "flex";
}

async function kayitsizModalKapat() {
  if (kayitsizQr) {
    try { await kayitsizQr.stop(); kayitsizQr.clear(); } catch (e) {}
    kayitsizQr = null;
  }
  $("kayitsizReader").style.display = "none";
  $("kayitsizModal").style.display = "none";
}

function fotoSecildi(input) {
  const f = input.files && input.files[0];
  if (!f) return;
  if (!f.type.startsWith("image/")) { alert("Lütfen resim dosyası seçin."); return; }
  const r = new FileReader();
  r.onload = () => {
    kayitsizFotoData = String(r.result || "");
    $("kayitsizFotoOnizleme").src = kayitsizFotoData;
    $("fotoOnizlemeAlani").style.display = "block";
  };
  r.readAsDataURL(f);
}

async function fotoKucult(data, enBuyuk = 600, kalite = 0.55) {
  if (!data) return "";
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => {
      const scale = Math.min(1, enBuyuk / Math.max(im.width, im.height));
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(im.width * scale));
      c.height = Math.max(1, Math.round(im.height * scale));
      c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
      resolve(c.toDataURL("image/jpeg", kalite));
    };
    im.onerror = reject;
    im.src = data;
  });
}

async function kayitsizBarkodKameraBaslat() {
  try {
    await kameraKapat();   // iki kamera aynı anda açılamaz (iPhone'da ilki donar)
    $("kayitsizReader").style.display = "block";
    if (kayitsizQr) { await kayitsizQr.stop(); kayitsizQr.clear(); }
    kayitsizQr = new BarkodOkuyucu("kayitsizReader");
    await kayitsizQr.start(async text => {
      $("kayitsizBarkod").value = text;
      if (kayitsizQr) {
        try { await kayitsizQr.stop(); kayitsizQr.clear(); } catch (e) {}
        kayitsizQr = null;
      }
      $("kayitsizReader").style.display = "none";
    });
    surekliOdakDene("#kayitsizReader");
  } catch (e) {
    kayitsizQr = null;
    $("kayitsizReader").style.display = "none";
    alert("Barkod kamerası açılamadı: " + e);
  }
}

function bildirimYaz(barkod, aciklama, foto) {
  return db.collection("unlisted").add({
    barkod,
    not: aciklama,
    fotoBase64: foto,
    ownerUid: aktifKullanici.id,
    personel: aktifKullanici.ad,
    subeId: aktifSayimSubesi(),
    tarih: new Date().toLocaleString("tr-TR"),
    createdAt: firebase.firestore.FieldValue.serverTimestamp()
  });
}

/* Soru penceresinden bildirim: listede olmayan ürün faturaya eklenirken adı ve fotoğrafı yöneticiye kendiliğinden gider. */
let modalFotoData = "", modalAdSoruldu = false;
const bildirilenler = new Set();   // aynı barkod bu oturumda bir kez bildirilir
function modalFotoSecildi(input) {
  const f = input.files && input.files[0], b = bekleyenBarkod;
  input.value = "";
  if (!f) return;
  if (!f.type.startsWith("image/")) { $("modalMevcut").innerText = "⚠️ Resim dosyası seçin."; return; }
  const r = new FileReader();
  r.onload = () => {
    if (!b || b !== bekleyenBarkod) return;   // okunurken başka ürüne geçildi
    modalFotoData = String(r.result || "");
    $("btnModalFoto").innerText = "✅ Fotoğraf eklendi (değiştir)";
  };
  r.readAsDataURL(f);
}
async function modaldanBildir(barkod, ad, fotoHam) {
  if (bildirilenler.has(barkod) || kayitsizBildirimi(barkod)) return;
  bildirilenler.add(barkod);
  try {
    let foto = "";
    try { foto = await fotoKucult(fotoHam); } catch (e) { /* fotoğraf açılamazsa ad yine gider */ }
    await bildirimYaz(barkod, ad, foto.length > 850000 ? "" : foto);
  } catch (e) {
    bildirilenler.delete(barkod);
    uyari("Ürün faturaya eklendi ama yöneticiye bildirilemedi: " + hataMetni(e), true);
  }
}

async function kayitsizUrunGonder() {
  const barkod = barkodTemizle($("kayitsizBarkod").value);
  const aciklama = $("kayitsizNot").value.trim();
  if (!aktifKullanici) { alert("Önce giriş yapın."); return; }
  if (!barkod) { alert("Barkod girin veya okutun."); return; }
  if (!gecerliBarkod(barkod)) { alert("Barkod geçersiz: / içeremez, en fazla 64 karakter olabilir."); return; }
  const dugme = $("btnBildirimGonder");
  if (dugme.disabled) return;
  dugme.disabled = true;   // çift dokunuşta iki bildirim gitmesin
  try {
    const foto = await fotoKucult(kayitsizFotoData);
    if (foto.length > 850000) { alert("Fotoğraf çok büyük. Daha küçük bir fotoğraf seçin."); return; }
    await bildirimYaz(barkod, aciklama, foto);
    await kayitsizModalKapat();
    uyari("📤 Ürün bildirimi yöneticiye gönderildi.");
  } catch (e) {
    alert("Bildirim gönderilemedi: " + hataMetni(e));
  } finally { dugme.disabled = false; }
}

async function kayitsizUrunuEkle(id, sube) {
  if (aktifKullanici?.rol !== "admin") return;
  const x = kayitsizlar.find(a => a.id === id);
  if (!x) return;
  sube = sube || x.subeId;
  if (!await urunSubesiAyarla(sube)) { alert(listeAdi(istenenListe()) + " açılamadı. İnterneti kontrol edip yeniden deneyin."); return; }
  const girilen = kayitsizSubeleri(x).map(y => y.durum).find(Boolean);   // öteki şubede verilen ad hazır gelir
  const barkod = barkodCoz(x.barkod), mevcut = urunAdi(barkod);
  const ad = prompt(barkod + (mevcut ? " listede zaten var: '" + mevcut + "'. Adı değişmeyecekse Tamam'a basın:" : " barkodu için ürün adını onaylayın veya düzenleyin:"), mevcut || girilen || x.not || "");
  if (ad === null || !ad.trim()) return;
  try {
    if (!gecerliBarkod(barkod)) throw new Error("Bu barkod ürün listesine eklenemez (boşluk veya / içeriyor).");
    if (ad.trim() !== mevcut) await urunleriBirlestir({ [barkod]: ad.trim() });
    // Öteki şubeye de girilene kadar bildirim durur, girilen şube etiketinde görünür.
    const kalan = kayitsizSubeleri(x).filter(y => !y.durum).map(y => subeAdi(y.sube));
    if (!kalan.length) await db.collection("unlisted").doc(id).delete();
    islemKaydet("bildirim_onay", x.barkod + " — " + ad.trim() + " (bildiren: " + (x.personel || "-") + ")", id, sube);
    kayitsizlariCiz();
    uyari("✅ " + subeAdi(sube) + " girildi: " + ad.trim() + (kalan.length ? ". " + kalan.join(", ") + " henüz girilmedi, bildirim duruyor." : ""), false, kalan.length ? 5000 : undefined);
  } catch (e) {
    alert("Ürün eklenemedi: " + hataMetni(e));
  }
}

async function kayitsizSil(id) {
  const x = kayitsizlar.find(a => a.id === id);
  if (aktifKullanici?.rol !== "admin" || !x || !confirm((x.not || x.barkod || "") + "\n" + kayitsizSilSorusu(x))) return;
  try {
    await db.collection("unlisted").doc(id).delete();
    islemKaydet("bildirim_sil", (x.barkod || "-") + " — " + (x.not || "") + " (bildiren: " + (x.personel || "-") + ")", id, x.subeId);
  } catch (e) { alert(hataMetni(e)); }
}

async function tumKayitsizlariTemizle() {
  if (aktifKullanici?.rol !== "admin" || !kayitsizlar.length) return;
  const eksik = kayitsizlar.filter(x => kayitsizSubeleri(x).some(y => !y.durum)).length;
  if (!confirm((eksik ? "⚠️ " + kayitsizlar.length + " bildirimden " + eksik + " tanesi bütün şubelere girilmedi!\n\n" : "") + "Tüm ürün bildirimleri silinsin mi?")) return;
  const sayi = kayitsizlar.length;
  try {
    let b = db.batch(), n = 0;
    for (const x of kayitsizlar) {
      b.delete(db.collection("unlisted").doc(x.id));
      if (++n === 400) { await b.commit(); b = db.batch(); n = 0; }
    }
    if (n) await b.commit();
    islemKaydet("bildirim_sil", "Tüm ürün bildirimleri silindi (" + sayi + ")");
  } catch (e) {
    alert(hataMetni(e));
  }
}

/* PERSONEL YÖNETİMİ */
async function adminKullaniciTablosuCiz() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  const snap = await db.collection("profiles").get();
  kullanicilar = snap.docs.map(d => Object.assign({ id: d.id }, d.data()));
  $("kullaniciTablosu").innerHTML = kullanicilar.map(u => {
    const kapali = u.active === false;
    const durumRozet = kapali
      ? '<span class="badge-status-off">Erişim Kapalı</span>'
      : '<span class="badge-status-ok">Aktif</span>';
    const erisimButon = u.role === "admin"
      ? ""
      : (kapali
          ? '<button class="btn-del" style="background:#178968" onclick="personelAktifEt(\'' + esc(u.id) + '\')">Erişimi Aç</button> '
          : '<button class="btn-del" onclick="personelSil(\'' + esc(u.id) + '\')">Erişimi Kapat</button> ') +
        '<button class="btn-del" style="background:#7f1d1d" onclick="personelProfiliSil(\'' + esc(u.id) + '\')">Profili Sil</button>';

    return '<tr>' +
      '<td><b>' + esc(u.ad) + '</b></td>' +
      '<td>' + esc(u.email) + '<br><small style="font-weight:700;color:' + (u.emailDogru === true ? "#137a5e" : "#b45309") + '">' + (u.emailDogru === true ? "✅ Doğrulandı" : "⚠️ Doğrulanmadı") + '</small></td>' +
      '<td><span class="badge">' + esc(String(u.role || "personel").toUpperCase()) + '</span> ' + durumRozet + ' ' +
        '<span class="badge">🏬 ' + esc(subeAdi(profilSubeId(u))) + '</span> ' +
        (u.id === aktifKullanici.id ? '' : '<button class="btn-del" style="background:#1d6fd6;margin-top:4px;" onclick="personelRolDegistir(\'' + esc(u.id) + '\')">' + (u.role === "admin" ? "Personel Yap" : "Yönetici Yap") + '</button>') +
      '</td>' +
      '<td><div class="action-group" style="margin-top:0;">' +
        '<button class="btn-del" style="background:#475569" onclick="personelAdiDegistir(\'' + esc(u.id) + '\')">Adı Değiştir</button>' +
        '<button class="btn-del" style="background:#0f766e" onclick="personelYetkiAc(\'' + esc(u.id) + '\')">Şube / Yetkiler</button>' +
        '<button class="btn-del" style="background:#c7782c" onclick="sifreSifirlamaGonder(\'' + esc(u.id) + '\')">Sıfırlama E-postası</button>' +
        erisimButon +
      '</div></td>' +
    '</tr>';
  }).join("");
}

async function personelEkle() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  const ad = $("yeniPersonelAd").value.trim();
  const email = $("yeniPersonelEmail").value.trim().toLowerCase();
  const sifre = $("yeniPersonelSifre").value;
  const role = $("yeniPersonelRol").value;
  let subeId = $("yeniPersonelSube") ? $("yeniPersonelSube").value : "osmangazi";
  if (role !== "admin" && subeId === "tum" && !confirm("Bu personele 'Tüm Şubeler' yetkisi verilsin mi? Personel iki şubenin de kendi kayıtlarını görebilir.")) return;
  if (!subeId) subeId = role === "admin" ? "tum" : "osmangazi";
  if (!ad || !email || !sifre) { alert("Ad, e-posta ve başlangıç şifresi girin."); return; }
  if (sifre.length < 8) { alert("Şifre en az 8 karakter olmalı."); return; }
  // Giriş hesabı açılmadan önce denetlenir: kurallar reddederse profilsiz hesap kalmasın.
  if (!tumSube() && (role !== "personel" || subeId !== aktifKullanici.subeId)) { alert("Yalnızca kendi şubenize personel ekleyebilirsiniz."); return; }
  try {
    const c = await personelAuth.createUserWithEmailAndPassword(email, sifre);
    await db.collection("profiles").doc(c.user.uid).set({
      ad, email, role, active: true, subeId,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });
    c.user.sendEmailVerification().catch(() => {});   // gelmezse personel "E-postam" düğmesinden yeniden ister
    islemKaydet("personel_ekle", ad + " (" + role + ", " + subeAdi(subeId) + ") eklendi", c.user.uid);
    await personelAuth.signOut();
    $("yeniPersonelAd").value = "";
    $("yeniPersonelEmail").value = "";
    $("yeniPersonelSifre").value = "";
    $("yeniPersonelRol").value = "personel";
    await adminKullaniciTablosuCiz();
    uyari("✅ " + ad + " hesabı oluşturuldu.");
  } catch (e) {
    try { await personelAuth.signOut(); } catch (x) {}
    alert("Hesap oluşturulamadı: " + hataMetni(e));
  }
}

async function personelAdiDegistir(id) {
  const u = kullanicilar.find(x => x.id === id);
  if (!u || aktifKullanici.rol !== "admin") return;
  const ad = prompt(u.ad + " için yeni görünen ad:", u.ad);
  if (!ad || !ad.trim()) return;
  try {
    await db.collection("profiles").doc(id).update({ ad: ad.trim() });
    if (id === aktifKullanici.id) {
      aktifKullanici.ad = ad.trim();
      $("aktifKullaniciTag").innerText = "👤 " + ad.trim();
      $("personelAd").value = ad.trim();
    }
    await adminKullaniciTablosuCiz();
  } catch (e) {
    alert("Ad güncellenemedi: " + hataMetni(e));
  }
}

async function sifreSifirlamaGonder(id) {
  const u = kullanicilar.find(x => x.id === id);
  if (!u || !u.email || aktifKullanici.rol !== "admin") return;
  if (!confirm(u.email + " adresine şifre sıfırlama bağlantısı gönderilsin mi?")) return;
  try {
    await auth.sendPasswordResetEmail(u.email);
    alert("Sıfırlama bağlantısı gönderildi: " + u.email);
  } catch (e) {
    alert(hataMetni(e));
  }
}

async function personelProfiliSil(id) {
  const u = kullanicilar.find(x => x.id === id);
  if (!u || u.role === "admin" || aktifKullanici?.rol !== "admin") return;
  if (!confirm(u.ad + " profilini portal listesinden kalıcı olarak kaldırayım mı? Portal erişimi kapanır. Faturalar ve eski kayıtlar korunur.")) return;
  try {
    await db.collection("profiles").doc(id).delete();
    islemKaydet("personel_sil", u.ad + " profili silindi", id);
    kullanicilar = kullanicilar.filter(x => x.id !== id);
    await adminKullaniciTablosuCiz();
    alert("Portal profili silindi. Tam hesap silme için Firebase Console → Authentication → Users bölümünden bu e-posta hesabını da silin.");
  } catch (e) {
    alert("Profil silinemedi: " + hataMetni(e));
  }
}

async function personelRolDegistir(id) {
  const u = kullanicilar.find(x => x.id === id);
  if (!u || aktifKullanici?.rol !== "admin" || id === aktifKullanici.id) return;
  const role = u.role === "admin" ? "personel" : "admin";
  if (!confirm(u.ad + " kullanıcısının yetkisi " + (role === "admin" ? "YÖNETİCİ" : "PERSONEL") + " olarak değiştirilsin mi?")) return;
  try {
    await db.collection("profiles").doc(id).update({ role });
    islemKaydet("personel_rol", u.ad + ": " + (role === "admin" ? "YÖNETİCİ" : "PERSONEL") + " yapıldı", id);
    await adminKullaniciTablosuCiz();
    uyari("✅ " + u.ad + " yetkisi güncellendi.");
  } catch (e) {
    alert("Yetki değiştirilemedi: " + hataMetni(e));
  }
}

async function personelSil(id) {
  const u = kullanicilar.find(x => x.id === id);
  if (!u || u.role === "admin" || aktifKullanici.rol !== "admin") return;
  if (!confirm(u.ad + " hesabının erişimi kapatılsın mı? Kayıtları korunur.")) return;
  try {
    await db.collection("profiles").doc(id).update({ active: false });
    islemKaydet("personel_erisim", u.ad + ": erişim kapatıldı", id);
    await adminKullaniciTablosuCiz();
    uyari("Erişim kapatıldı: " + u.ad);
  } catch (e) {
    alert(hataMetni(e));
  }
}

async function personelAktifEt(id) {
  const u = kullanicilar.find(x => x.id === id);
  if (!u || aktifKullanici.rol !== "admin") return;
  if (!confirm(u.ad + " hesabının portal erişimi tekrar açılsın mı?")) return;
  try {
    await db.collection("profiles").doc(id).update({ active: true });
    islemKaydet("personel_erisim", u.ad + ": erişim açıldı", id);
    await adminKullaniciTablosuCiz();
    uyari("✅ Erişim tekrar açıldı: " + u.ad);
  } catch (e) {
    alert(hataMetni(e));
  }
}

/* ÜRÜN LİSTESİ
   Her ürünü ayrı belge yapmak 22 bin+ üründe ücretsiz kotayı (günlük 20 bin yazma / 50 bin okuma) aşar.
   Bu yüzden ürünler 64 "kova" belgesine bölünür: productBuckets/kNN → { items: { barkod: ad } }
   (22 bin ürün = 64 yazma, giriş başına ~128 okuma). */
const URUN_KOVA_SAYISI = 64;
function urunKovaId(b) {
  let h = 0;
  for (let i = 0; i < b.length; i++) h = (h * 31 + b.charCodeAt(i)) >>> 0;
  return "k" + String(h % URUN_KOVA_SAYISI).padStart(2, "0");
}
function urunleriKovala(obj) {
  const k = {};
  for (const b in obj) { const id = urunKovaId(b); (k[id] = k[id] || {})[b] = obj[b]; }
  return k;
}
// Kova belgesindeki ürünleri okur. Beklenen biçim { items: { barkod: ad } }; farklı biçimler de (urunler/products/urunlar alanı,
// doğrudan barkod anahtarları, değeri { ad: "…" } olan kayıtlar) kabul edilir ki eski/farklı yazılmış belgeler boş görünmesin.
const KOVA_META_ALANLARI = new Set(["updatedAt", "guncelleme", "guncelleyen", "surum", "sayi", "createdAt"]);
function urunDegeriMetne(v) {
  if (v == null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  if (typeof v === "object") {
    const a = v.ad !== undefined ? v.ad : (v.urunAdi !== undefined ? v.urunAdi : (v.name !== undefined ? v.name : v.urun));
    return typeof a === "string" ? a : "";
  }
  return "";
}
function kovaUrunleri(veri) {
  if (!veri || typeof veri !== "object") return {};
  const harita = ["items", "urunler", "products", "urunlar"].map(k => veri[k]).find(v => v && typeof v === "object" && !Array.isArray(v));
  const kaynak = harita || veri;
  const o = {};
  for (const b in kaynak) {
    if (!harita && (KOVA_META_ALANLARI.has(b) || (kaynak[b] && typeof kaynak[b] === "object" && typeof kaynak[b].toDate === "function"))) continue;
    const ad = urunDegeriMetne(kaynak[b]);
    if (ad !== "" || harita) o[b] = ad;
  }
  return o;
}
function kovalardanUrunler(snap) {
  const o = {};
  snap.forEach(d => Object.assign(o, kovaUrunleri(d.data())));
  return o;
}

/* ŞUBEYE ÖZEL ÜRÜN LİSTESİ
   Ana liste ("") Hatıp'ındır (ANA_SUBE); ekranda "Hatıp listesi" diye görünür. Osmangazi kendi Excel'i yüklenene kadar onu kullanır.
   Liste kimliği: "" ana (ortak) liste, "hatip" / "osmangazi" o şubenin kendi listesi. Kendi Excel'i yüklenmemiş şube ortak listeyi kullanır.
   Şube listesinin ürünleri productBuckets/<şube>_kNN, fiyatları fiyatKovalari/<şube>_kNN belgelerindedir; ortak listeye dokunulmaz.
   meta/urunListesi → surum, birimEk (ortak) + subeListe {hatip: true}, subeSurum {hatip: 3}, subeBirimEk {hatip: {...}}.
   Şube sürümü hiç geri gitmez: ortak listeye dönülüp yeniden yüklense de cihazdaki eski kopya güncel sanılmaz. */
const ANA_SUBE = "hatip";
let urunListeId = "";        // şu an açık olan (urunler içindeki) liste
let urunMeta = null;         // meta/urunListesi belgesinin son hali
let listeSubesi = "";        // listesi açılan şube: Tüm Şubeler yetkilisi ya da Mal Alım'da öteki şubeyi seçen personel
let listeBellek = {};        // kimlik → {surum, urunler}: öteki şubenin listesi (yönetici faturalara bakarken)
let subeListesiKuruluyor = false;
function urunSubesi() { return aktifKullanici ? (subeSecebilir() && listeSubesi) || kullaniciSubesi() : ""; }
function subeListeId(sube) { return urunMeta && urunMeta.subeListe && urunMeta.subeListe[sube] === true ? sube : ""; }
function subeListesiVar() { return SUBE_IDLERI.some(subeListeId); }
function istenenListe() { return subeListeId(urunSubesi()); }
function metaSurumu(id) { return !urunMeta ? -1 : +(id ? (urunMeta.subeSurum || {})[id] : urunMeta.surum) || 0; }
function metaIzli(id) { return !urunMeta ? 0 : +(id ? (urunMeta.subeIzli || {})[id] : urunMeta.izli) || 0; }
function metaBirim(id) { return (urunMeta && (id ? (urunMeta.subeBirimEk || {})[id] : urunMeta.birimEk)) || {}; }
function listeBelgeId(kova, id) { return (id ? id + "_" : "") + kova; }
function listeAnahtari(id) { return "urunListesi" + (id ? "_" + id : ""); }
function urunKovaRef(b, id) { return db.collection("productBuckets").doc(listeBelgeId(urunKovaId(b), id === undefined ? urunListeId : id)); }
function listeBelgeleri(koleksiyon, id) {
  const ad = firebase.firestore.FieldPath.documentId();
  return db.collection(koleksiyon).where(ad, ">=", listeBelgeId("k", id)).where(ad, "<", listeBelgeId("l", id));
}
function listeAdi(id) { return subeAdi(id || ANA_SUBE) + " listesi"; }
// Açık listeyi değiştirir; öncekini yönetici için bellekte tutar.
function urunListesiniAc(id, harita, surum, iz) {   // iz: {izli, kovaZamani}
  if (id !== urunListeId && urunHaritasiGecerli(urunler)) listeBellek[urunListeId] = { surum: urunSurum, izli: urunIzli, kovaZamani, urunler };
  delete listeBellek[id];
  urunListeId = id;
  urunler = harita;
  urunSurum = surum;
  urunIzli = (iz && +iz.izli) || 0;
  kovaZamani = (iz && iz.kovaZamani) || null;
  birimEk = metaBirim(id);
}
// Açık liste şubenin listesi değilse ya da eskiyse: önce bellekten / cihazdan, sonra sunucudan. Yenisi gelene kadar eldeki liste durur.
async function urunListesiniEsitle(yalnizCihaz) {
  const id = istenenListe();
  if (id !== urunListeId) {
    const o = listeBellek[id] || await idbOku(listeAnahtari(id));
    if (!aktifKullanici || id !== istenenListe()) return;
    if (o && urunHaritasiGecerli(o.urunler)) { urunListesiniAc(id, o.urunler, +o.surum || 0, o); urunArayuziniYenile(); }
  }
  if (urunListeId === id && urunHaritasiGecerli(urunler) && (yalnizCihaz || urunSurum === sonMetaSurum)) return;
  if (await urunDegisenleriCek(id)) return;
  await urunKovalariCek(sonMetaSurum >= 0 ? sonMetaSurum : urunSurum, false);
}
// Seçilen şubenin listesini açar. Liste hazırsa true döner.
async function urunSubesiAyarla(sube) {
  if (subeSecebilir() && SUBE_IDLERI.includes(sube)) listeSubesi = sube;
  const id = istenenListe();
  sonMetaSurum = metaSurumu(id);
  urunListeSeciciCiz();
  if (id !== urunListeId) {
    await urunListesiniEsitle();
    for (let i = 0; i < 120 && urunListeId !== id && urunCekiliyor && istenenListe() === id; i++) await new Promise(r => setTimeout(r, 250));   // süren indirme
    urunListeSeciciCiz();
  }
  return urunListeId === id;
}
// Mal Alım'da: düzenlenen faturanın ya da seçili şubenin listesi.
function sayimListesiniAc() {
  if (!subeSecebilir()) return;
  const f = duzenlenenFaturaId && tumFaturalar[duzenlenenFaturaId];
  urunSubesiAyarla(f ? faturaSubeId(f) : aktifSayimSubesi());
}
// Şubeye bağlı personel Mal Alım'dan çıkınca ürün listesi kendi şubesine döner: Eksik ve Ürün Listesi bölümleri öteki şubenin listesiyle açılmasın.
function kendiListemeDon() {
  if (!aktifKullanici || tumSube() || !listeSubesi || listeSubesi === aktifKullanici.subeId) return;
  urunSubesiAyarla(aktifKullanici.subeId);
}
// Yönetici iki şubenin faturasına da bakar: öteki şubenin listesi de cihaza alınır, "kayıtsız" işareti doğru şubeye göre konur.
async function digerListeleriYukle() {
  if (!tumSube() || aktifKullanici.rol !== "admin") return;
  let degisti = false;
  for (const id of new Set(SUBE_IDLERI.map(subeListeId))) {
    const surum = metaSurumu(id);
    if (id === urunListeId || (listeBellek[id] && listeBellek[id].surum === surum)) continue;
    try {
      let o = await idbOku(listeAnahtari(id));
      if (!o || +o.surum !== surum || !urunHaritasiGecerli(o.urunler)) {
        o = { surum, urunler: kovalardanUrunler(await listeBelgeleri("productBuckets", id).get()), zaman: Date.now() };
        if (!urunHaritasiGecerli(o.urunler)) continue;
        await idbYaz(listeAnahtari(id), o);
      }
      if (!aktifKullanici) return;
      if (id !== urunListeId) { listeBellek[id] = { surum: +o.surum, izli: +o.izli || 0, kovaZamani: o.kovaZamani || null, urunler: o.urunler }; degisti = true; }
    } catch (e) { /* bağlantı yoksa açık liste kullanılır */ }
  }
  if (degisti) { faturaDetayGoster(); kayitsizlariCiz(); if (typeof sigaraCiz === "function") sigaraCiz(); }
}
// Faturanın şubesindeki ürün adı. O şubenin listesi cihazda yoksa açık listeye bakılır.
function subeUrunAdi(b, sube) {
  const id = sube === undefined || !subeSecebilir() ? urunListeId : subeListeId(sube), l = id === urunListeId ? null : (listeBellek[id] || {}).urunler;
  if (!l) return urunAdi(b);
  b = String(b == null ? "" : b).trim();
  return l[b] || l[b.replace(/^0+/, "")] || l[b.padStart(13, "0")] || "";
}

/* ÜRÜN LİSTESİ SÜRÜMÜ VE YEREL ÖNBELLEK (IndexedDB)
   meta/urunListesi → { surum, guncelleme, guncelleyen }. Liste her değiştiğinde sürüm 1 artar.
   Açılışta yalnızca bu belge okunur (1 okuma); cihazdaki sürüm aynıysa 64 kova yeniden indirilmez. */
let idbBaglanti = null;
function idbAc() {
  if (!idbBaglanti) {
    idbBaglanti = new Promise((res, rej) => {
      const r = indexedDB.open("zumrutPortal", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    idbBaglanti.catch(() => { idbBaglanti = null; });
  }
  return idbBaglanti;
}
// IndexedDB bazı tarayıcılarda (gizli sekme, engellenmiş bağlantı) hiç yanıt vermeyebilir; bu yüzden her işlem zaman aşımına bağlıdır.
// Önbellek takılırsa ürün listesi yüklemesi beklemez, doğrudan Firestore'dan indirilir.
const idbSure = (sozu, ms) => Promise.race([sozu, new Promise(res => setTimeout(() => res(undefined), ms))]);
async function idbOku(k) {
  try {
    return await idbSure((async () => {
      const d = await idbAc();
      return await new Promise((res, rej) => {
        const q = d.transaction("kv").objectStore("kv").get(k);
        q.onsuccess = () => res(q.result);
        q.onerror = () => rej(q.error);
      });
    })(), 2500);
  } catch (e) { return undefined; }
}
async function idbYaz(k, v) {
  try {
    await idbSure((async () => {
      const d = await idbAc();
      await new Promise((res, rej) => {
        const t = d.transaction("kv", "readwrite");
        t.objectStore("kv").put(v, k);
        t.oncomplete = res;
        t.onerror = () => rej(t.error);
      });
    })(), 4000);
  } catch (e) { /* önbellek yazılamazsa uygulama yine çalışır, sadece sonraki açılışta kovalar yeniden indirilir */ }
}
// Önbellekteki ürün haritası kullanılabilir mi? (nesne, en az bir kayıt, değerler metin)
function urunHaritasiGecerli(o) {
  if (!o || typeof o !== "object" || Array.isArray(o)) return false;
  const k = Object.keys(o);
  if (!k.length) return false;
  for (let i = 0; i < Math.min(k.length, 20); i++) if (typeof o[k[i]] !== "string") return false;
  return true;
}
let urunOnbellekZamanlayici = null;
function urunOnbellegiKaydet() {
  clearTimeout(urunOnbellekZamanlayici);
  urunOnbellekZamanlayici = setTimeout(() => idbYaz(listeAnahtari(urunListeId), { surum: urunSurum, izli: urunIzli, kovaZamani, urunler, zaman: Date.now() }), 800);
}
function urunArayuziniYenile() {
  if (!aktifKullanici) return;
  if (urunYetkisi() && document.activeElement !== $("urunMetin")) urunMetniniDoldur();
  tabloCiz();
  barkodOnizlemeGuncelle();
  portalOzetCiz();
  if (aktifKullanici.rol === "admin") kayitsizlariCiz();
  urunDurumuGuncelle();
  urunListeSeciciCiz();
  if (typeof sigaraCiz === "function") sigaraCiz();   // sigara deposu açıkken liste sonradan yüklendiyse
}

let urunCekiliyor = false, urunCekimTekrar = false, eskiUrunlerSoruldu = false;
let urunSebep = "Henüz yüklenmedi";         // liste boşken ekranda gösterilen gerçek neden
let sonOkunanDurum = null;                   // { ham, bulundu } son okutulan/yazılan barkod
function urunSayisiMetni() { return Object.keys(urunler).length.toLocaleString("tr-TR"); }
// Barkod kutusunun altındaki durum satırı: yüklü ürün sayısı, boşsa gerçek neden, son okunan barkod eşleşmediyse uyarı.
function urunDurumuGuncelle() {
  const el = $("urunDurumSatiri");
  if (!el) return;
  const sayi = Object.keys(urunler).length;
  let html = sayi > 0
    ? '<span style="color:#137a5e;">Yüklü ürün: ' + sayi.toLocaleString("tr-TR") + (subeListesiVar() ? " · " + esc(listeAdi(urunListeId)) : "") + '</span>' +
      (istenenListe() !== urunListeId ? '<br><span style="color:#b45309;">⏳ ' + esc(listeAdi(istenenListe())) + ' açılıyor' + (urunSebep && !urunCekiliyor ? ": " + esc(urunSebep) : "…") + '</span>' : "")
    : '<span style="color:#b91c1c;">Yüklü ürün: 0 — Sebep: ' + esc(urunSebep || "bilinmiyor") + '</span>';
  if (sonOkunanDurum && !sonOkunanDurum.bulundu) {
    html += '<br><span style="color:#b45309;">Okunan: ' + esc(sonOkunanDurum.ham) + ' (Listede bulunamadı)</span>';
    // Tanı: listede benzer (son 6 / ilk 6 hane aynı) kayıtlar varsa gösterilir; barkod farkını görmek için.
    const h = sonOkunanDurum.ham.replace(/^0+/, "");
    if (h.length >= 6) {
      const son = h.slice(-6), ilk = h.slice(0, 6), benzer = [];
      for (const k in urunler) { if (k.endsWith(son) || k.replace(/^0+/, "").startsWith(ilk)) { benzer.push(k + " = " + urunler[k]); if (benzer.length >= 3) break; } }
      html += '<br><span style="color:#64748b;">Benzer kayıt: ' + (benzer.length ? esc(benzer.join(" | ")) : "yok") + '</span>';
    }
    const ornek = Object.keys(urunler).slice(0, 2).map(k => k + " (" + k.length + " hane)").join(", ");
    html += '<br><span style="color:#64748b;">Listeden örnek anahtar: ' + esc(ornek) + '</span>';
  }
  html += '<br><span style="color:#64748b;">Sürüm: ' + esc(SURUM || "?") + ' · Ürün haritası: ' + sayi + '</span>';
  el.innerHTML = html;
}
/* Yalnız değişen kovaları indirir: tek ürün değişince 64 yerine 1-2 okuma. Yapılamıyorsa false döner, liste tamamen indirilir.
   Aradaki yazımların hepsi izli değilse (eski sürümdeki bir cihaz yazmışsa) silinen ürün kaçabilir, bu yüzden kullanılmaz. */
function kovaZamaniBul(ks, z) {
  ks.forEach(d => { const t = d.data().updatedAt; if (t && typeof t.seconds === "number") { const n = t.nanoseconds || 0; if (!z || t.seconds > z.s || (t.seconds === z.s && n > z.n)) z = { s: t.seconds, n }; } });
  return z;
}
async function urunDegisenleriCek(id) {
  const surum = metaSurumu(id), izli = metaIzli(id);
  if (urunCekiliyor || id !== urunListeId || !kovaZamani || !urunHaritasiGecerli(urunler) || surum <= urunSurum || surum - urunSurum !== izli - urunIzli) return false;
  urunCekiliyor = true;
  const eski = urunler, eskiSurum = urunSurum;
  let tamam = false;
  try {
    // Kimlik süzgeci sorguya eklenmez: iki alanda aralık, sunucuda ayrıca dizin ister. Öteki şubenin kovaları burada elenir.
    const ks = await idbSure(db.collection("productBuckets").where("updatedAt", ">", new firebase.firestore.Timestamp(kovaZamani.s, kovaZamani.n)).get({ source: "server" }), 15000);
    if (!ks || !aktifKullanici || id !== urunListeId || id !== istenenListe() || urunler !== eski || urunSurum !== eskiSurum) return false;
    const yeni = Object.assign({}, urunler), degisen = new Map();
    ks.forEach(d => degisen.set(d.id, d));
    for (const b in yeni) if (degisen.has(listeBelgeId(urunKovaId(b), id))) delete yeni[b];
    const benim = [];
    for (let i = 0; i < URUN_KOVA_SAYISI; i++) { const d = degisen.get(listeBelgeId("k" + String(i).padStart(2, "0"), id)); if (d) { benim.push(d); Object.assign(yeni, kovaUrunleri(d.data())); } }
    if (!benim.length || !urunHaritasiGecerli(yeni)) return false;
    urunListesiniAc(id, yeni, surum, { izli, kovaZamani: kovaZamaniBul(benim, kovaZamani) });
    tamam = true;
    urunArayuziniYenile();
    urunOnbellegiKaydet();
    return true;
  } catch (e) {
    console.warn("Değişen ürünler alınamadı, liste tamamen indirilecek", e);
    return false;
  } finally {
    urunCekiliyor = false;
    if (tamam) { urunSebep = ""; urunCekimTekrar = false; if (sonMetaSurum !== urunSurum || istenenListe() !== urunListeId) urunListesiniEsitle(); }   // indirirken yeni değişiklik geldi
  }
}
// 64 kovayı sunucudan indirip belleğe ve IndexedDB'ye yazar. { ok, sayi, hata } döndürür.
async function urunKovalariCek(surum, metaYok) {
  if (urunCekiliyor) { urunCekimTekrar = true; return { ok: false, sayi: 0, hata: "Başka bir indirme sürüyor" }; }
  urunCekiliyor = true;
  const id = istenenListe(), izli = metaIzli(id);
  urunSebep = "Ürün listesi indiriliyor…";
  urunDurumuGuncelle();
  let sonuc = { ok: false, sayi: 0, hata: "" }, sunucudan = true;
  try {
    const zamanAsimi = (s, ms) => Promise.race([s, new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error("Sunucu 30 sn içinde yanıt vermedi."), { code: "zaman-asimi" })), ms))]);
    let ks;
    try {
      ks = await zamanAsimi(listeBelgeleri("productBuckets", id).get({ source: "server" }), 30000);
      // Belge adı farklı yazılmış eski ortak liste
      if (ks.empty && !id) { sunucudan = false; const d = (await db.collection("productBuckets").get()).docs.filter(x => !SUBE_IDLERI.some(s => x.id.startsWith(s + "_"))); ks = { empty: !d.length, size: d.length, forEach: f => d.forEach(f) }; }
    } catch (e) {
      // Sunucuya ulaşılamıyorsa Firestore'un cihazdaki önbelleği denenir (daha önce indirilmiş kovalar).
      try { ks = await listeBelgeleri("productBuckets", id).get({ source: "cache" }); } catch (e2) { ks = null; }
      if (!ks || ks.empty) throw e;
      sunucudan = false;
    }
    let yeni = ks.empty ? {} : kovalardanUrunler(ks);
    let kaynak = "productBuckets (" + ks.size + " belge)";
    // Kovalar boşsa eski düzen (products/{barkod}.ad) denenir; yalnızca yönetici okuyup kovalara taşıyabilir (22 bin okuma).
    if (!id && !urunHaritasiGecerli(yeni) && aktifKullanici && aktifKullanici.rol === "admin" && !eskiUrunlerSoruldu) {
      eskiUrunlerSoruldu = true;
      if (confirm("productBuckets koleksiyonunda ürün bulunamadı.\nEski 'products' koleksiyonundaki ürünler okunup yeni düzene taşınsın mı?\n(Ürün sayısı kadar okuma yapılır; Spark planda günlük 50 bin okuma sınırı vardır.)")) {
        const ps = await db.collection("products").get();
        const eski = {};
        ps.forEach(d => { const ad = urunDegeriMetne(d.data()); if (ad && gecerliBarkod(d.id)) eski[d.id] = ad; });
        if (urunHaritasiGecerli(eski)) {
          const kovalar = urunleriKovala(eski);
          await urunYaz(batch => {
            for (let i = 0; i < URUN_KOVA_SAYISI; i++) {
              const k = "k" + String(i).padStart(2, "0");
              batch.set(db.collection("productBuckets").doc(k), { items: kovalar[k] || {}, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
            }
          }, "urun_tasima", "Eski products koleksiyonundan " + Object.keys(eski).length + " ürün kovalara taşındı", "");
          yeni = eski;
          kaynak = "products (taşındı, " + ps.size + " belge)";
        }
      }
    }
    if (!urunHaritasiGecerli(yeni)) {
      sonuc.hata = ks.empty
        ? "Firestore'da productBuckets boş" + (aktifKullanici && aktifKullanici.rol === "admin" ? "; ürün listesini Excel'den yükleyin." : "; yöneticinin ürün listesini yüklemesi gerekir.")
        : "productBuckets belgeleri var (" + ks.size + ") ama içlerinde okunabilir ürün yok (beklenen alan: items).";
    } else if (id !== istenenListe()) {   // indirme sürerken şube değişti
      urunCekimTekrar = true;
      sonuc.hata = "Şube değişti";
    } else {
      {
        urunListesiniAc(id, yeni, surum, { izli, kovaZamani: sunucudan ? kovaZamaniBul(ks, null) : null });
        urunKovalarOturumdaCekildi = true;
        sonuc = { ok: true, sayi: Object.keys(yeni).length, hata: "" };
        urunArayuziniYenile();   // önce ekran: önbellek yazımı takılsa bile ürün adları görünür
        // Eski kurulumda metadata belgesi yoksa yönetici ilk girişte oluşturur (sürüm 1).
        if (metaYok && !id && aktifKullanici && aktifKullanici.rol === "admin") {
          urunSurum = 1;
          try {
            await db.collection("meta").doc("urunListesi").set({ surum: 1, guncelleme: firebase.firestore.FieldValue.serverTimestamp(), guncelleyen: aktifKullanici.ad });
          } catch (e) { urunSurum = 0; }
        }
        await idbYaz(listeAnahtari(id), { surum: urunSurum, izli: urunIzli, kovaZamani, urunler: yeni, zaman: Date.now() });
      }
    }
  } catch (e) {
    sonuc.hata = (e && e.code ? e.code + ": " : "") + hataMetni(e);
    if ($("bulutDurum")) $("bulutDurum").innerText = "Ürün listesi indirilemedi: " + sonuc.hata;
  } finally {
    urunCekiliyor = false;
    urunSebep = sonuc.ok ? "" : sonuc.hata;
    urunDurumuGuncelle();
    if (urunCekimTekrar) { urunCekimTekrar = false; if (sonMetaSurum >= 0 && (sonMetaSurum !== urunSurum || istenenListe() !== urunListeId)) urunListesiniEsitle(); }
  }
  return sonuc;
}

// firebaseKaydet() içinden çağrılır; dinleyiciyi kapatacak fonksiyonu döndürür.
function urunListesiBaslat() {
  const onbellekHazir = (async () => {
    // Bozuk ya da boş önbellek kullanılmaz; sürüm aynı görünse bile kovalar yeniden indirilir. Şubenin kendi listesi cihazdaysa önce o açılır.
    for (const id of [urunSubesi(), ""]) {
      const o = await idbOku(listeAnahtari(id));
      if (!aktifKullanici || Object.keys(urunler).length) return;
      if (o && urunHaritasiGecerli(o.urunler)) { urunListesiniAc(id, o.urunler, +o.surum || 0, o); urunArayuziniYenile(); return; }
    }
  })();
  const kapat = db.collection("meta").doc("urunListesi").onSnapshot({ includeMetadataChanges: true }, async snap => {
    // includeMetadataChanges: sunucuyla doğrulama yalnızca "meta" değişikliği olduğundan, bu seçenek olmadan
    // önbellekten gelen ilk anlık görüntüden sonra sunucu onayı hiç iletilmeyebilir.
    await onbellekHazir;
    if (!aktifKullanici) return;
    urunMeta = (snap.exists && snap.data()) || {};
    const surum = metaSurumu(istenenListe());
    sonMetaSurum = surum;
    birimEk = metaBirim(urunListeId);
    urunListeSeciciCiz();
    if (snap.metadata.hasPendingWrites || subeListesiKuruluyor) return;   // kendi yazımız: urunYaz() sürümü zaten ilerletir
    if (!snap.metadata.fromCache) setTimeout(digerListeleriYukle, 1500);
    if (istenenListe() !== urunListeId) { urunListesiniEsitle(snap.metadata.fromCache); return; }
    const onbellekVar = urunHaritasiGecerli(urunler);
    // Cihazda ürün yoksa sürüm ne olursa olsun (önbellekten gelen anlık görüntüde bile) indirmeyi dene.
    if (!onbellekVar) { urunKovalariCek(surum, !snap.exists); return; }
    if (snap.metadata.fromCache) return;          // sunucu onayını bekle
    if (snap.exists && surum === urunSurum) return;
    if (!snap.exists && urunKovalarOturumdaCekildi) return;
    if (snap.exists && await urunDegisenleriCek(urunListeId)) return;
    if (!aktifKullanici) return;
    urunKovalariCek(sonMetaSurum, !snap.exists);
  }, e => {
    $("bulutDurum").innerText = "Ürün sürümü okunamadı: " + hataMetni(e);
    // Kurallar yayınlanmadıysa veya meta okunamıyorsa liste boş kalmasın: kovalar doğrudan indirilir.
    onbellekHazir.then(() => { if (!urunKovalarOturumdaCekildi || !urunHaritasiGecerli(urunler)) urunKovalariCek(urunSurum, false); });
  });
  // Emniyet: açılıştan 6 sn sonra hâlâ ürün yoksa (ne snapshot ne hata geldiyse) kovaları zorla indir.
  const bekci = setTimeout(() => {
    if (aktifKullanici && !urunHaritasiGecerli(urunler) && !urunCekiliyor) urunKovalariCek(sonMetaSurum >= 0 ? sonMetaSurum : urunSurum, false);
  }, 6000);
  return () => { clearTimeout(bekci); kapat(); };
}

// Kurtarma: yerel önbelleği siler ve 64 kovayı sunucudan zorla yeniden indirir (tek tık).
async function urunListesiniYenidenIndir() {
  if (!aktifKullanici) return;
  const dugmeler = ["btnUrunYenidenIndir", "btnUrunYenidenIndir2"].map($).filter(Boolean);
  dugmeler.forEach(b => { b.disabled = true; });
  try {
    for (let i = 0; i < 40 && urunCekiliyor; i++) await new Promise(r => setTimeout(r, 250));   // süren indirme bitsin
    await idbYaz(listeAnahtari(istenenListe()), null);
    const onceki = Object.keys(urunler).length;
    uyari("⏳ Ürün listesi indiriliyor…");
    const s = await urunKovalariCek(sonMetaSurum >= 0 ? sonMetaSurum : urunSurum, false);
    if (s.ok) uyari("✅ Ürün listesi yenilendi: " + s.sayi.toLocaleString("tr-TR") + " ürün");
    else alert("Ürün listesi indirilemedi: " + s.hata + (onceki ? "\nMevcut liste (" + onceki + " ürün) kullanılmaya devam ediyor." : ""));
  } finally {
    dugmeler.forEach(b => { b.disabled = false; });
  }
}

// Yönetici/yetkili ürün yazımı: kova değişiklikleri ile sürüm artışı tek batch'te yazılır.
async function urunYaz(batchDoldur, islem, ozet, hedef, metaEk) {
  const id = urunListeId;
  if (istenenListe() !== id) throw new Error(listeAdi(istenenListe()) + " henüz açılmadı. Birkaç saniye sonra yeniden deneyin.");
  const senkron = urunSurum === sonMetaSurum, artis = firebase.firestore.FieldValue.increment(1);
  const batch = db.batch();
  batchDoldur(batch);
  batch.set(db.collection("meta").doc("urunListesi"), {
    ...(id ? { subeSurum: { [id]: artis }, subeIzli: { [id]: artis }, ...(metaEk && metaEk.birimEk ? { subeBirimEk: { [id]: metaEk.birimEk } } : {}) } : { ...metaEk, surum: artis, izli: artis }),
    guncelleme: firebase.firestore.FieldValue.serverTimestamp(),
    guncelleyen: aktifKullanici.ad
  }, { merge: true });
  // Sunucu onayı (includeMetadataChanges) commit() dönmeden gelebilir; kendi yazımız için beklenen sürüm önceden işlenir.
  const eskiSurum = urunSurum, eskiIzli = urunIzli;
  if (senkron) { urunSurum = sonMetaSurum + 1; urunIzli = metaIzli(id) + 1; }
  try {
    await batch.commit();
  } catch (e) {
    urunSurum = eskiSurum;
    urunIzli = eskiIzli;
    throw e;
  }
  urunOnbellegiKaydet();
  if (islem) islemKaydet(islem, ozet, hedef);
}

function urunMetniniDoldur() {
  $("urunMetin").value = Object.entries(urunler).map(x => x[0] + ";" + x[1]).join("\n");
  $("urunSayac").innerText = Object.keys(urunler).length;
  if ($("urunTablosu")) urunListesiCiz();
}

// Panelden tek ürün ekleme / Excel ile toplu ekleme: yalnızca verilen ürünleri yazar, diğerlerine dokunmaz.
function gecerliBarkod(b) { return b.length > 0 && b.length <= 64 && !/[\/\s]/.test(b) && !/^__.*__$/.test(b); }

async function urunleriBirlestir(yeni, islem, ozet, metaEk, silinecek = []) {   // silinecek: aynı işlemde listeden çıkan barkodlar
  const yaz = Object.assign({}, yeni);
  silinecek.forEach(b => { yaz[b] = firebase.firestore.FieldValue.delete(); });
  const kovalar = urunleriKovala(yaz), idler = Object.keys(kovalar);
  if (!idler.length) return 0;
  await urunYaz(batch => {
    idler.forEach(id => {
      batch.set(db.collection("productBuckets").doc(listeBelgeId(id, urunListeId)), { items: kovalar[id], updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
    });
  }, islem || "urun_listesi", ozet || (Object.keys(yeni).length + " ürün eklendi / güncellendi"), "", metaEk);
  Object.assign(urunler, yeni);
  silinecek.forEach(b => { delete urunler[b]; });
  if (silinecek.length) urunOnbellegiKaydet();
  urunIndeks = null;
  urunMetniniDoldur();
  if (typeof portalOzetCiz === "function") portalOzetCiz();
  return Object.keys(yeni).length;
}

async function urunTekEkle() {
  if (!aktifKullanici || !urunYetkisi()) return;
  const yazilan = barkodTemizle($("yeniUrunBarkod").value), a = $("yeniUrunAd").value.trim();
  // Baştaki sıfırı eksik yazılmış aynı ürün ikinci kez açılmasın
  const eski = barkodCoz(yazilan), b = eski !== yazilan && confirm("Bu ürün listede " + eski + " barkoduyla kayıtlı: '" + urunler[eski] + "'. Onun adı güncellensin mi?\n(İptal: " + yazilan + " ayrı ürün olarak eklenir.)") ? eski : yazilan;
  if (!b || !a) { alert("Barkod ve ürün adını girin."); return; }
  if (!gecerliBarkod(b)) { alert("Barkod boşluk veya / içeremez (en fazla 64 karakter)."); return; }
  if (urunler[b] && urunler[b] !== a && !confirm(b + " zaten kayıtlı: '" + urunler[b] + "'. Adı '" + a + "' olarak güncellensin mi?")) return;
  try {
    await urunleriBirlestir({ [b]: a }, "urun_ekle", b + " — " + a);
    $("yeniUrunBarkod").value = ""; $("yeniUrunAd").value = ""; $("yeniUrunBarkod").focus();
    uyari("✅ Ürün kaydedildi: " + b + " — " + a);
  } catch (e) { alert("Ürün kaydedilemedi: " + hataMetni(e)); }
}

async function urunSil(b) {
  if (!aktifKullanici || !urunYetkisi() || !b || !confirm(b + " (" + (urunler[b] || "") + ") ürün listesinden silinsin mi?")) return;
  try {
    const ad = urunler[b] || "";
    await urunYaz(batch => {
      batch.update(urunKovaRef(b), new firebase.firestore.FieldPath("items", b), firebase.firestore.FieldValue.delete(), "updatedAt", firebase.firestore.FieldValue.serverTimestamp());
    }, "urun_sil", b + " — " + ad, "");
    delete urunler[b];
    urunIndeks = null;
    urunMetniniDoldur();
    portalOzetCiz();
  } catch (e) { alert("Ürün silinemedi: " + hataMetni(e)); }
}

// Mevcut ürünün barkodunu ve/veya adını değiştirir. Barkod değişirse eski kayıt silinir, yeni kovaya yazılır; sürüm 1 artar.
async function urunDuzenle(eskiB) {
  if (!aktifKullanici || !urunYetkisi() || urunler[eskiB] === undefined) return;
  const yeniB0 = prompt("Barkod (değiştirmek için düzenleyin):", eskiB);
  if (yeniB0 === null) return;
  const yeniB = yeniB0.trim();
  if (!gecerliBarkod(yeniB)) { alert("Barkod boşluk veya / içeremez (en fazla 64 karakter)."); return; }
  const yeniAd0 = prompt("Ürün adı:", urunler[eskiB]);
  if (yeniAd0 === null) return;
  const yeniAd = yeniAd0.trim();
  if (!yeniAd) { alert("Ürün adı boş olamaz."); return; }
  const barkodDegisti = yeniB !== eskiB;
  if (!barkodDegisti && yeniAd === urunler[eskiB]) return;
  if (barkodDegisti && urunler[yeniB] !== undefined && !confirm(yeniB + " zaten kayıtlı: '" + urunler[yeniB] + "'. Üzerine yazılsın mı?")) return;
  try {
    await urunYaz(batch => {
      const yeniRef = urunKovaRef(yeniB);
      batch.set(yeniRef, { items: { [yeniB]: yeniAd }, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
      if (barkodDegisti) {
        batch.update(urunKovaRef(eskiB), new firebase.firestore.FieldPath("items", eskiB), firebase.firestore.FieldValue.delete(), "updatedAt", firebase.firestore.FieldValue.serverTimestamp());
      }
    }, "urun_duzenle", eskiB + " — " + urunler[eskiB] + "  →  " + yeniB + " — " + yeniAd, "",
      // Dosyadan gelen birim bilgisi eski barkodda kalmasın
      barkodDegisti && birimEk[eskiB] ? { birimEk: { [yeniB]: birimEk[eskiB], [eskiB]: firebase.firestore.FieldValue.delete() } } : undefined);
    if (barkodDegisti) delete urunler[eskiB];
    urunler[yeniB] = yeniAd;
    urunIndeks = null;   // ürün sayısı değişmediği için arama dizini kendiliğinden yenilenmez
    if (barkodDegisti && aktifKullanici.rol === "admin") {
      try {   // fiyat da yeni barkoda taşınır; yeni barkodun kendi fiyatı varsa ona dokunulmaz
        const oku = async b => (((await db.collection("fiyatKovalari").doc(listeBelgeId(urunKovaId(b), urunListeId)).get()).data() || {}).fiyat || {})[b];
        const f = await oku(eskiB);
        if (f && !(await oku(yeniB))) await fiyatlariKaydet({ [yeniB]: f });
      } catch (e) { alert("Barkod değişti ama fiyatı taşınamadı: " + hataMetni(e) + "\nStok dosyasını yeniden yükleyince düzelir."); }
    }
    urunMetniniDoldur();
    portalOzetCiz();
    tabloCiz();
    uyari("✅ Ürün güncellendi: " + yeniB);
  } catch (e) { alert("Ürün güncellenemedi: " + hataMetni(e)); }
}

function urunListesiCiz() {
  const tb = $("urunTablosu");
  if (!tb) return;
  const q = aramaSade($("urunAra").value).trim();
  const hepsi = Object.entries(urunler).filter(([b, a]) => !q || b.includes(q) || kucukHarf(a).includes(q));
  const goster = hepsi.slice(0, 50);
  tb.innerHTML = goster.map(([b, a]) => '<tr><td>' + esc(barkodGoster(b)) + '</td><td>' + esc(a) + '</td><td><div class="action-group" style="margin-top:0;"><button class="btn-del" style="background:#1d6fd6" data-b="' + esc(b) + '" onclick="urunDuzenle(this.dataset.b)">✏️ Düzenle</button><button class="btn-del" data-b="' + esc(b) + '" onclick="urunSil(this.dataset.b)">Sil</button></div></td></tr>').join("");
  $("urunTabloNot").innerText = hepsi.length ? (hepsi.length > 50 ? "İlk 50 / " + hepsi.length + " ürün gösteriliyor. Aramayı daraltın." : hepsi.length + " ürün") : (q ? "Aramaya uyan ürün yok." : "Henüz ürün eklenmedi.");
}

function urunMetniniCoz(m) {
  const o = {};
  m.split(/\r?\n/).forEach(s => {
    s = s.trim();
    if (!s) return;
    const i = s.search(/[;,\t]/);
    if (i < 1) return;
    const b = s.slice(0, i).trim().replace(/^"|"$/g, "");
    const a = s.slice(i + 1).trim().replace(/^"|"$/g, "");
    if (b && a) o[b] = a;
  });
  return o;
}

async function urunleriKaydet() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  const next = urunMetniniCoz($("urunMetin").value);
  for (const b in next) if (!gecerliBarkod(b)) { alert("Geçersiz barkod (boşluk veya / içeremez): " + b); return; }
  const yeniSayi = Object.keys(next).length, eskiSayi = Object.keys(urunler).length;
  if (!yeniSayi) { alert("Metinde hiç ürün yok. Liste değiştirilmedi."); return; }
  if (urunSurum !== sonMetaSurum) { alert("Ürün listesi henüz güncel değil. Liste yüklendikten sonra tekrar deneyin."); return; }
  const silinecek = Object.keys(urunler).filter(b => next[b] === undefined).length;
  if (!confirm((subeListesiVar() ? listeAdi(urunListeId) + ". " : "") + "Liste bu metinle değiştirilecek: " + eskiSayi + " ürün → " + yeniSayi + " ürün.\n" + silinecek + " ürün SİLİNECEK. Devam edilsin mi?")) return;
  if (silinecek > 100 && prompt(silinecek + " ürün silinecek. Onaylamak için bu sayıyı yazın:") !== String(silinecek)) { alert("Onaylanmadı. Liste değiştirilmedi."); return; }
  try {
    const kovalar = urunleriKovala(next);
    await urunYaz(batch => {
      for (let i = 0; i < URUN_KOVA_SAYISI; i++) {
        const id = "k" + String(i).padStart(2, "0");
        batch.set(db.collection("productBuckets").doc(listeBelgeId(id, urunListeId)), { items: kovalar[id] || {}, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
      }
    }, "urun_liste_degistir", "Ürün listesi metinle değiştirildi (" + Object.keys(next).length + " ürün)", "");
    urunler = next;
    urunMetniniDoldur();
    portalOzetCiz();
    uyari("💾 " + Object.keys(next).length + " ürün kaydedildi.");
  } catch (e) {
    alert("Ürünler kaydedilemedi: " + hataMetni(e));
  }
}

// Excel/CSV stok listesini okur. İlk 10 satırda "Barkod" başlığı varsa sütunlar başlıktan bulunur (sıra serbest);
// yoksa 1. barkod, 2. ürün adı, 3. alış fiyatı, 4. satış fiyatı kabul edilir.
function baslikSade(v) {
  return String(v == null ? "" : v).toLocaleLowerCase("tr-TR").replace(/ı/g, "i").replace(/ş/g, "s").replace(/ü/g, "u").trim();
}
// "1.234,50", "12,50 TL", "12.50" ve sayı hücreleri → sayı; boş ya da okunamayan → null.
function fiyatCoz(v) {
  if (typeof v === "number") return isFinite(v) && v >= 0 ? v : null;
  let t = String(v == null ? "" : v).replace(/[^\d.,-]/g, "");
  if (!t) return null;
  if (t.includes(",") && t.lastIndexOf(",") > t.lastIndexOf(".")) t = t.replace(/\./g, "").replace(",", ".");
  else t = t.replace(/,/g, "");
  const n = Number(t);
  return isFinite(n) && n >= 0 ? n : null;
}
// Barkodu olmayan ürün de listeye girer (personel adıyla arayıp elle ekler). Anahtar addan üretilir, böylece her gece aynı kalır.
function barkodsuzAnahtar(ad) {
  const h = tohum => { let x = tohum; for (const c of ad.toLocaleLowerCase("tr-TR")) x = Math.imul(x ^ c.charCodeAt(0), 16777619); return (x >>> 0).toString(36); };
  return "BZ-" + h(2166136261) + h(5381);
}
function barkodGoster(b) { return String(b == null ? "" : b).startsWith("BZ-") ? "Barkodsuz" : b; }
function stokSatirlariniCoz(satirlar) {
  let k = { b: 0, ad: 1, a: 2, s: 3, k: -1, g: -1, br: -1, tz: -1 }, bas = -1, bizim = false, eskiBicim = false;
  for (let i = 0; i < Math.min(satirlar.length, 10) && bas < 0; i++) {
    const h = Array.from(satirlar[i] || [], baslikSade);
    const b = h.findIndex(x => x.includes("barkod"));
    if (b < 0) continue;
    const bul = f => h.findIndex((x, n) => n !== b && !x.includes("tarih") && f(x));
    const ad = bul(x => /(urun|stok|mal).*(ad|isim)|^adi?$|aciklama/.test(x));
    bas = i;
    bizim = h.includes("marka") && h.some(x => /^[uü]r[uü]n grubu$/.test(x));   // uygulamadan indirilen stok listesi
    eskiBicim = h.includes("kayitli kdv");   // v20261226-5 dosyası: KDV sütunu hiç alınmaz
    k = { b, ad: ad >= 0 ? ad : 1, a: bul(x => /alis|^a\.\s*birim fiyat/.test(x) && !x.includes("kdv")), s: bul(x => /satis|^s\.\s*birim fiyat/.test(x) && !x.includes("kdv")), k: bul(x => /^kdv(\s*oran.*)?$|^(alis|satis)\s*kdv/.test(x)), g: bul(x => /grup.*1$|^grup( adi)?$/.test(x)), br: bul(x => /^((olcu|ölcü|ölçü|stok)\s*)?birimi?$/.test(x)), tz: bul(x => /^[oö]zel\s*kod\s*-?\s*3$/.test(x)) };
  }
  const urunListesi = {}, fiyatlar = {}, birimler = {};   // birimler: yalnız dosyada birim bilgisi varsa dolar
  let atlanan = 0;
  satirlar.forEach((s, i) => {
    if (i <= bas) return;
    let barkod = String(s[k.b] == null ? "" : s[k.b]).replace(/\s/g, "");
    let ad = String(s[k.ad] == null ? "" : s[k.ad]).trim();
    if (!ad) return;
    if (i === 0 && bas < 0 && !/^\d+$/.test(barkod)) return;   // tanınmayan başlık satırı
    // İndirirken büyük harfe çevrilen ad, dosya geri yüklenince ürün listesini değiştirmez; yalnız elle değiştirilen ad alınır.
    if (bizim && typeof urunCozumle === "function") {
      if (!barkod) barkod = Object.keys(urunler).find(b => b.startsWith("BZ-") && buyukAd(urunler[b]) === ad) || "";
      if (urunler[barkod] && buyukAd(urunler[barkod]) === ad) ad = urunler[barkod];
    }
    if (!barkod) barkod = barkodsuzAnahtar(ad);
    if (!gecerliBarkod(barkod)) { atlanan++; return; }
    urunListesi[barkod] = ad;
    const br = k.br >= 0 ? baslikSade(s[k.br]) : "", terazi = k.tz >= 0 && baslikSade(s[k.tz]).replace(/[^a-z]/g, "") === "terazi";
    if (br) birimler[barkod] = /^(kg|kilo|kilogram)\b/.test(br) ? "KG" : "Adet";
    else if (k.br >= 0 || k.tz >= 0) birimler[barkod] = terazi || adKg(ad) ? "KG" : "Adet";
    const f = {}, alis = k.a >= 0 ? fiyatCoz(s[k.a]) : null, satis = k.s >= 0 ? fiyatCoz(s[k.s]) : null;
    if (alis) f.a = alis;                  // 0 = fiyat girilmemiş
    if (satis) f.s = satis;
    const kdv = k.k >= 0 ? fiyatCoz(s[k.k]) : null;
    if (kdv !== null) f.k = kdv;                   // %0 KDV geçerli bir değerdir
    if (k.g >= 0) f.m = baslikSade(s[k.g]) === "manav" ? 1 : 0;   // Manav bölümü bu işarete göre listelenir
    if (alis || satis || kdv !== null || k.g >= 0) fiyatlar[barkod] = f;
  });
  return { urunler: urunListesi, fiyatlar, birimler, atlanan, bizim, eskiBicim };
}
/* Uygulamadan indirilmiş stok listesi geri yüklenirken: indirirken otomatik yazılmış KDV kayıtlı oranın yerine geçmez.
   kayitli: o anki fiyat kayıtları. Dosyadaki oran bugün yazılacak otomatik orandan farklıysa elle değiştirilmiştir, alınır. */
function otomatikKdvAyikla(okunan, kayitli) {
  if (!okunan.bizim) return;
  for (const b in okunan.fiyatlar) {
    const f = okunan.fiyatlar[b];
    if (f.k !== undefined && (okunan.eskiBicim || f.k === excelBilgisi(okunan.urunler[b], kayitli[b] || {}, b).kdv)) delete f.k;
    if (f.k !== undefined && typeof (kayitli[b] || {}).kd === "number") f.kd = f.k;   // dosyada elle değiştirilen oran, fiyat ekranında seçilmiş olanın yerine geçer
    if (!Object.keys(f).length) delete okunan.fiyatlar[b];
  }
}

// Fiyatlar ürün listesinden ayrı tutulur: fiyatKovalari koleksiyonunu yalnızca yönetici okuyup yazabilir (firestore.rules).
// Dosyada olmayan ürünün ya da boş hücrenin eski fiyatı korunur.
// ekle(batch): aynı işlemde yazılacak başka kayıt varsa; ya hepsi yazılır ya hiçbiri.
async function fiyatlariKaydet(fiyatlar, ekle, silinecek = []) {   // açık listenin (şubenin) fiyatları; silinecek: fiyatı kalkan barkodlar
  const yaz = Object.assign({}, fiyatlar);
  silinecek.forEach(b => { yaz[b] = firebase.firestore.FieldValue.delete(); });
  const kovalar = urunleriKovala(yaz), liste = urunListeId;
  const batch = db.batch();
  if (ekle) ekle(batch);
  Object.keys(kovalar).forEach(id => {
    batch.set(db.collection("fiyatKovalari").doc(listeBelgeId(id, liste)), { fiyat: kovalar[id], updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
  });
  await batch.commit();
}

// İndirme anındaki güncel fiyatlar (yalnızca yönetici okuyabilir).
async function fiyatlariOku(id = urunListeId) {
  const fiyat = {};
  (await listeBelgeleri("fiyatKovalari", id).get()).forEach(d => Object.assign(fiyat, d.data().fiyat));
  return fiyat;
}
// Fatura dışa aktarımında fiyatlar okunamazsa dosya yine iner, fiyat sütunları boş kalır ve neden söylenir.
// Her faturaya kendi şubesinin fiyatları: dönen fonksiyon faturadan fiyat haritasını verir.
async function faturaFiyatlari(faturalar, hazir) {   // listedeki fiyatlar; faturaya fiyat yazıldıysa (alis-fiyat.js) alış o olur
  const m = {}, liste = f => subeListeId(faturaSubeId(f));
  let giris = {};
  try {
    for (const id of new Set(faturalar.map(liste))) m[id] = hazir || await fiyatlariOku(id);
    giris = await alislariOku(faturalar.map(f => f.id).filter(Boolean));
  } catch (e) { alert("Fiyatlar okunamadı, dosya fiyatsız indirilecek: " + hataMetni(e)); }
  return f => alisUygula(m[liste(f)] || {}, giris[f.id]);
}

/* MANAV: halden dönünce fiyat girme ekranı (yalnızca yönetici). Ürünler, stok dosyasında grup adı MANAV olanlardır. */
let manavFiyat = {}, manavGirilen = {};   // seçilen ürünler: { barkod: { q, a, s } } (yazılan metin) — bölüme her girişte boş başlar
async function manavCiz() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  const not = $("manavNot");
  not.textContent = "Yükleniyor…";
  try { manavFiyat = await fiyatlariOku(); }
  catch (e) { not.textContent = "Fiyatlar okunamadı: " + hataMetni(e); return; }
  manavGirilen = {};
  manavSorular = [];
  manavYazilan = [];
  manavCikan = new Set();
  $("manavYazi").value = $("manavYaziSonuc").innerHTML = "";
  $("manavAra").value = "";
  $("manavSube").innerHTML = '<option value="">Şube seçin</option>' + SUBE_IDLERI.map(id => '<option value="' + id + '">' + esc(subeler[id]) + '</option>').join("");
  // Şubelerin listeleri ayrıysa ürünler ve fiyatlar seçilen şubenindir: şube değişince ekran yeniden kurulur.
  if (subeListesiVar()) $("manavSube").value = urunSubesi();
  $("manavSube").onchange = async e => {
    const v = e.target.value;
    if (!v || !subeListesiVar() || subeListeId(v) === urunListeId) { if (v && tumSube()) listeSubesi = v; return; }
    if (Object.keys(manavGirilen).length && !confirm("Şube değişince yazdığınız manav fiyatları silinecek. Devam edilsin mi?")) { e.target.value = urunSubesi(); return; }
    not.textContent = "Yükleniyor…";
    if (await urunSubesiAyarla(v)) manavCiz(); else not.textContent = listeAdi(subeListeId(v)) + " açılamadı. İnterneti kontrol edin.";
  };
  const sayi = manavUrunleri().length;
  $("manavSayac").innerText = sayi;
  not.textContent = sayi ? "" : "Manav ürünü yok: stok dosyasını Yönetim → Ürün Listesi → Excel'den Toplu Ekle ile bir kez daha yükleyin.";
  manavGruplariCiz();
  manavAdim(false);
}
function manavUrunleri() {
  return Object.keys(manavFiyat).filter(b => manavFiyat[b].m === 1 && urunler[b] !== undefined)
    .sort((x, y) => urunler[x].localeCompare(urunler[y], "tr"));
}
// Grup, ürün adındaki anahtar kelimeden bulunur; eşleşmeyen "Diğer"e düşer.
const MANAV_GRUPLARI = [
  ["🍅 Domates", /domate/], ["🌶️ Biber", /biber/], ["🥔 Patates", /patates/], ["🧅 Soğan & sarımsak", /sogan|sarimsak/],
  ["🥒 Salatalık, patlıcan, kabak", /salatalik|patlican|kabak/], ["🥬 Yeşillik & sebze", /marul|maydano|maydono|ispanak|lahana|pirasa|brokoli|karnibahar|havuc|turp|pancar|fasulye|mantar/],
  ["🍎 Elma & armut", /elma|armut|ayva/], ["🍋 Limon, portakal, mandalina", /limon|portakal|mandalina|greyfurt/], ["🍇 Üzüm", /uzum/],
  ["🍉 Karpuz & kavun", /karpuz|kavun/], ["🍑 Yaz meyveleri", /kiraz|erik|kayisi|seftali|nektarin|cilek/], ["🍌 Muz & diğer meyve", /muz|kivi|incir|hurma|nar |ananas|avakado|ejder/]
];
function manavSade(v) { return baslikSade(v).replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ö/g, "o"); }
function manavGrubu(ad) {
  const n = manavSade(ad) + " ", g = MANAV_GRUPLARI.find(x => x[1].test(n));
  return g ? g[0] : "🛒 Diğer";
}
/* En çok kullanılanlar: önce yıldızla sabitlenenler (bu cihazda saklanır), sonra kayıtlı manav faturalarında en çok geçenler. */
const manavSabitAnahtar = () => "zumrut_manav_sabit_" + aktifKullanici.id;
function manavSikKullanilan() {
  const sayac = {};
  Object.values(tumFaturalar).filter(f => f.tur === "manav").forEach(f => (f.kalemler || []).forEach(k => { sayac[k.barkod] = (sayac[k.barkod] || 0) + 1; }));
  const urunlerim = manavUrunleri(), sabit = Depo.oku(manavSabitAnahtar(), []).filter(b => urunlerim.includes(b));
  return { sabit, sik: urunlerim.filter(b => sayac[b] && !sabit.includes(b)).sort((a, b) => sayac[b] - sayac[a]).slice(0, 15) };
}
function manavSabitle(b) {
  const l = Depo.oku(manavSabitAnahtar(), []);
  Depo.yaz(manavSabitAnahtar(), l.includes(b) ? l.filter(x => x !== b) : l.concat(b));
  const acik = Array.from(document.querySelectorAll("#manavGruplar .manav-grup[open]"), d => d.dataset.g);
  manavGruplariCiz();
  document.querySelectorAll("#manavGruplar .manav-grup").forEach(d => { if (acik.includes(d.dataset.g)) d.open = true; });
}
function manavGruplariCiz() {
  const { sabit, sik } = manavSikKullanilan(), SIK = "⭐ En çok kullanılanlar";
  const gruplar = {};
  manavUrunleri().forEach(b => { const g = manavGrubu(urunler[b]); (gruplar[g] = gruplar[g] || []).push(b); });
  const sira = MANAV_GRUPLARI.map(x => x[0]).concat("🛒 Diğer").filter(g => gruplar[g]);
  if (sabit.length + sik.length) { gruplar[SIK] = sabit.concat(sik); sira.unshift(SIK); }
  $("manavGruplar").innerHTML = sira.map(g =>
    '<details class="manav-grup" data-g="' + g + '"' + (g === SIK ? " open" : "") + '><summary>' + g + ' <span></span></summary>' +
    '<label class="manav-satir tumu"><input type="checkbox" onchange="manavGrupSec(this)"> Grubun tümünü seç</label>' +
    gruplar[g].map(b => '<label class="manav-satir urun"><input type="checkbox" data-b="' + esc(b) + '"' + (manavGirilen[b] ? " checked" : "") + ' onchange="manavSec(this.dataset.b, this.checked)"> <span class="manav-ad">' + esc(urunler[b]) + '</span>' +
      '<button type="button" class="manav-yildiz" data-b="' + esc(b) + '" onclick="event.preventDefault();manavSabitle(this.dataset.b)" aria-pressed="' + sabit.includes(b) + '" title="' + (sabit.includes(b) ? "Sabitlemeyi kaldır" : "En üste sabitle") + '" aria-label="' + (sabit.includes(b) ? "Sabitlemeyi kaldır" : "En üste sabitle") + '">' + (sabit.includes(b) ? "★" : "☆") + '</button></label>').join("") +
    '</details>').join("");
  manavSayilar();
  manavAraCiz();
}
function manavAraCiz() {
  const q = manavSade($("manavAra").value);
  document.querySelectorAll("#manavGruplar .manav-grup").forEach(d => {
    let uyan = 0;
    d.querySelectorAll(".urun").forEach(l => { const gor = manavSade(l.textContent).includes(q); l.style.display = gor ? "" : "none"; if (gor) uyan++; });
    d.style.display = uyan && !(q && d.dataset.g.startsWith("⭐")) ? "" : "none";   // aramada aynı ürün iki kez çıkmasın
    d.querySelector(".tumu").style.display = q ? "none" : "";
    if (q && !d.open) { d.open = true; d.dataset.ara = "1"; }
    if (!q && d.dataset.ara) { d.open = false; delete d.dataset.ara; }   // aramanın açtığı gruplar geri kapanır
  });
}
function manavSec(b, secili) {
  if (secili) manavGirilen[b] = manavGirilen[b] || {}; else delete manavGirilen[b];
  document.querySelectorAll("#manavGruplar .urun input").forEach(i => { if (i.dataset.b === b) i.checked = secili; });   // ürün iki grupta birden görünebilir
  manavSayilar();
}
function manavGrupSec(kutu) {
  const secili = kutu.checked;   // manavSayilar kutuyu yeniden hesapladiğı için önce alınır
  kutu.closest("details").querySelectorAll(".urun input").forEach(i => { i.checked = secili; manavSec(i.dataset.b, secili); });
}
function manavSayilar() {
  document.querySelectorAll("#manavGruplar .manav-grup").forEach(d => {
    const tum = d.querySelectorAll(".urun input").length, sec = d.querySelectorAll(".urun input:checked").length;
    d.querySelector("summary span").textContent = "(" + (sec ? sec + " / " : "") + tum + ")";
    d.querySelector(".tumu input").checked = sec === tum;
  });
  const n = Object.keys(manavGirilen).length;
  $("btnManavFiyat").textContent = "➡️ Fiyat gir (" + n + " ürün seçili)";
  $("btnManavFiyat").disabled = !n;
}
// 1. adım: ürün seçimi. 2. adım: yalnızca seçilenlere fiyat.
function manavAdim(fiyat) {
  $("manavSecim").style.display = fiyat ? "none" : "";
  $("manavFiyatlar").style.display = fiyat ? "" : "none";
  if (!fiyat) return;
  manavListeCiz();
  $("manavFiyatlar").scrollIntoView();
}
function manavYaz(i) {
  manavGirilen[i.dataset.b][i.dataset.alan] = i.value;
  document.querySelectorAll("#manavListe .manav-uyari").forEach(u => { if (u.dataset.b === i.dataset.b) u.textContent = manavUyarisi(i.dataset.b); });
}
function manavUyarisi(b) {
  const g = manavGirilen[b] || {}, a = g.a && fiyatCoz(g.a), s = g.s && fiyatCoz(g.s);
  return a && s && s < a ? "⚠️ Satış alıştan düşük, ters mi yazıldı?" : "";
}

/* YAZARAK DOLDURMA: "domates 20 30" → alış 20, satış 30; üçüncü sayı ya da "50 kg" miktardır.
   Ad kısaltılmış, yanlış yazılmış ya da eksik olabilir ("pates", "yesil sogam", "finike"). Birden çok çeşide uyarsa hepsi eklenir ve sarı görünür,
   yanlış olanı kullanıcı çıkarır; kaydedince hangisinin kaldığı hatırlanır. Kaydetme yine fiyat ekranında elle yapılır. */
let manavSorular = [];   // doldurulamayan satırlar: [{yazi, a, s, q, sor: [barkod], hata}]
let manavYazilan = [];   // doldurulan satırlar: [{yazi, a, s, q, secim: [barkod], disarda: [barkod], tahmin}]; manavGirilen[b].y buradaki sırasıdır
let manavCikan = new Set();   // bu oturumda çıkarılanlar: "yazı|barkod"
const manavSozlukAnahtari = () => "zumrut_manav_sozluk_" + aktifKullanici.id;
const manavKelime = v => manavSade(v).split(/[^a-z0-9]+/).filter(Boolean);
function manavYaziCoz(metin) {   // → [{yazi, a, s, q, hata}]
  const sonuc = [], BIRIM = /^(kg|kilo|kilogram|adet|ad)$/, BOS = /^(tl|lira|ve|den|dan|x)$/;
  let x = null;
  const bitir = () => {
    if (x && (x.ad.length || x.n)) {
      x.yazi = x.ad.join(" ");
      x.hata = !x.yazi ? "Ürün adı yazılmamış" : x.fazla ? "Sayılar anlaşılmadı: ürün, alış, satış yazın" : x.a === undefined && x.s === undefined && x.q === undefined ? "Fiyat yazılmamış" : "";
      sonuc.push(x);
    }
    x = { ad: [], n: 0 };
  };
  String(metin || "").split(/\n|;/).forEach(satir => {
    bitir();
    const t = satir.match(/\d+[.,]\d+|\d\.(?=\s)|\d+|\p{L}+/gu) || [];   // "muz 2. 40 60": "2." ürün adındandır
    let alan = "";
    for (let i = 0; i < t.length; i++) {
      const k = manavSade(t[i]), sonraki = t[i + 1] ? manavSade(t[i + 1]) : "";
      if (/^\d+([.,]\d+)?$/.test(t[i])) {
        x.n++;
        if (sonraki === "kasa" || sonraki === "cuval") { x.fazla = true; i++; continue; }   // kaç KG olduğu bilinmez
        const nere = alan || (BIRIM.test(sonraki) ? "q" : x.a === undefined ? "a" : x.s === undefined ? "s" : "q");   // "50 kg" nerede yazılırsa yazılsın miktardır
        if (x[nere] !== undefined) x.fazla = true; else x[nere] = t[i];
        alan = "";
      } else if (k === "alis") alan = "a";
      else if (k === "satis") alan = "s";
      else if (BOS.test(k) || (BIRIM.test(k) && x.n)) continue;
      else { if (x.n) bitir(); x.ad.push(t[i]); }   // sayılardan sonra gelen ad yeni üründür
    }
  });
  bitir();
  return sonuc;
}
/* Ürün adlarının sözcükleri. Ana sözcük ürünün ailesidir (domates, biber, turp): çoğu zaman adın başında durur. */
function manavSozcukleri() {
  const l = manavUrunleri().map(b => ({ b, k: [...new Set(manavKelime(urunler[b]).filter(w => !/^(kg|kilo|adet|ad|tane|bag|normal|manav|\d+kg|\d\d+)$/.test(w)))] })), say = {}, bas = {};
  l.forEach(x => x.k.forEach((w, i) => { say[w] = (say[w] || 0) + 1; if (!i) bas[w] = (bas[w] || 0) + 1; }));
  return { l, sozluk: Object.keys(say), ana: new Set(Object.keys(bas).filter(w => bas[w] >= say[w] / 3 && !/^(yesil|kirmizi|beyaz|siyah|mor|pembe|sari|ekonomik|kislik|\d+)$/.test(w))) };
}
// Yazılan sözcüğün ürün adlarındaki karşılıkları: aynısı, çoğulu (elmalar), başı (dom), yanlış ya da eksik yazılmışı (sogam, pates)
function manavAnlam(w, sozluk) {
  const tekil = w.replace(/l[ae]r[i]?$/, "");
  if (sozluk.includes(w)) return [w];
  if (tekil.length > 2 && sozluk.includes(tekil)) return [tekil];
  const bas = w.length > 2 ? sozluk.filter(k => k.startsWith(w)) : [];
  if (bas.length) return bas;
  const icinde = k => { let i = 0; for (const h of k) if (h === w[i]) i++; return i === w.length; };
  return w.length < 5 ? [] : sozluk.filter(k => k.length > 3 && (manavHarfFarki(k, w) || (k.length - w.length <= 2 && k.slice(0, 2) === w.slice(0, 2) && icinde(k))));
}
const MANAV_IKINCI = /^(ekonomik|paket|cuval|kislik|sikmaklik|[2-9])$/;   // ucuz ya da ayrı satılan çeşit: yazılmadıkça eklenmez
const MANAV_COK = 8;   // bundan çok çeşide uyan ad ("biber") sorulur
/* Bütün satırları birlikte eşler: başka satırda açıkça yazılan ürün, belirsiz satırın çeşitlerinden düşer.
   Yalnız çeşit yazılmışsa ("Mor turp" satırından sonra "Beyaz") bir üstteki ürünün ailesine bakılır. */
function manavEsle(satirlar) {
  const { l, sozluk, ana } = manavSozcukleri(), soz = Depo.oku(manavSozlukAnahtari(), {}), var_ = new Set(l.map(x => x.b));
  let aile = [];
  satirlar.forEach(x => {
    if (x.hata) return;
    const q = manavKelime(x.yazi).filter(w => !/^(kg|adet|tane|bag|normal)$/.test(w)), m = q.map(w => manavAnlam(w, sozluk)), anaM = m.filter(a => a.some(w => ana.has(w)));
    const uyan = (k, a) => k.some(w => a.includes(w)), hepsi = (u, a) => a.length ? u.filter(p => a.every(z => uyan(p.k, z))) : [];
    let u = hepsi(l, m);
    x.tahmin = m.some((a, i) => !a.includes(q[i]) && !a.some(w => w.startsWith(q[i])));
    if (!anaM.length && aile.length) { const y = u.filter(p => aile.every(a => uyan(p.k, a))); if (y.length) u = y; }
    if (!u.length) {   // bilinmeyen sözcük var ("kutu elma", "mor turp"): ailedeki en çok uyanlar
      const puan = p => m.filter(a => uyan(p.k, a)).length, y = anaM.length ? hepsi(l, anaM) : l.filter(p => puan(p)), en = Math.max(0, ...y.map(puan));
      u = y.filter(p => puan(p) === en);
      x.tahmin = true;
    }
    if (anaM.length) aile = anaM;
    // Adı tam yazılan ürün varken öteki çeşitleri eklenmez. "Salkım", "Finike" gibi ailesi yazılmayanlar da tam sayılır.
    const tam = u.filter(p => p.k.every(w => m.some(a => a.includes(w)))), tam2 = tam.length ? tam : anaM.length ? [] : u.filter(p => p.k.every(w => ana.has(w) || m.some(a => a.includes(w))));
    const ikinci = p => p.k.some(w => MANAV_IKINCI.test(w) && !m.some(a => a.includes(w))), birinci = u.filter(p => !ikinci(p));
    x.secim = (tam2.length ? tam2 : birinci.length ? birinci : u).map(p => p.b);
    // Eklenmeyenler ekranda "+" düğmesi olur; adı tam yazılanda yalnız en yakın üç çeşit (limon → limon ekonomik)
    x.disarda = u.filter(p => !x.secim.includes(p.b) && (!tam2.length || (p.k.length <= tam2[0].k.length + 1 && !p.k.some(w => /^(cuval|kislik)$/.test(w))))).slice(0, tam2.length ? 3 : 20).map(p => p.b);
    x.anahtar = q.join(" ");
    const once = [].concat(soz[x.anahtar] || []).filter(b => var_.has(b));   // geçen sefer bırakılanlar
    if (once.length && (x.secim.length !== 1 || x.disarda.length)) { x.disarda = [...new Set(x.secim.concat(x.disarda))].filter(b => !once.includes(b)); x.secim = once; x.tahmin = false; }
    if (!x.secim.length) x.hata = "Manav listesinde bulunamadı";
  });
  const acik = satirlar.filter(x => !x.hata), sahip = new Map();
  for (let degisti = true; degisti;) {
    degisti = false;
    acik.forEach(x => { if (x.secim.length === 1 && !sahip.has(x.secim[0])) { sahip.set(x.secim[0], x); degisti = true; } });
    acik.forEach(x => {
      if (x.secim.length < 2) return;
      const y = x.secim.filter(b => !sahip.has(b));
      if (y.length && y.length < x.secim.length) { x.secim = y; degisti = true; }
    });
  }
  acik.slice().sort((x, y) => x.secim.length - y.secim.length).forEach(x => {   // dar yazılan önce alır
    const y = x.secim.filter(b => !sahip.has(b) || sahip.get(b) === x);
    if (!y.length) { x.hata = urunler[x.secim[0]] + " iki kez yazılmış"; return; }
    x.secim = y;
    y.forEach(b => sahip.set(b, x));
  });
  acik.forEach(x => {
    if (x.hata) return;
    x.disarda = x.disarda.filter(b => !sahip.has(b));
    const y = x.secim.filter(b => !manavCikan.has(x.anahtar + "|" + b));
    if (y.length) { x.disarda = x.secim.filter(b => !y.includes(b)).concat(x.disarda); x.secim = y; }
    if (x.secim.length > MANAV_COK) x.sor = x.secim;
  });
  return satirlar;
}
function manavHarfFarki(a, b) {   // en çok bir harf farklı, eksik ya da fazla
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0, x = a.length, y = b.length;
  while (i < x && i < y && a[i] === b[i]) i++;
  while (x > i && y > i && a[x - 1] === b[y - 1]) { x--; y--; }
  return x - i <= 1 && y - i <= 1;
}
function manavYaziYaz(b, x, y) {
  const g = manavGirilen[b] = manavGirilen[b] || {};
  ["a", "s", "q"].forEach(k => { if (x[k] !== undefined) g[k] = x[k].replace(".", ","); });
  g.y = y;
}
function manavYaziDoldur() {
  const l = manavYaziCoz($("manavYazi").value);
  if (!l.length) { uyari("Önce ürünleri ve fiyatları yazın", true); $("manavYazi").focus(); return; }
  if (document.activeElement) document.activeElement.blur();
  for (const b in manavGirilen) if (manavGirilen[b].y !== undefined) delete manavGirilen[b];   // yazı düzeltilip yeniden dolduruluyor
  manavEsle(l);
  manavSorular = l.filter(x => x.hata || x.sor);
  manavYazilan = l.filter(x => !x.hata && !x.sor);
  manavYazilan.forEach((x, y) => x.secim.forEach(b => manavYaziYaz(b, x, y)));
  manavGruplariCiz();
  manavSoruBitti();
}
function manavSoruBitti() {
  const kac = Object.keys(manavGirilen).length, cok = manavYazilan.filter(x => x.secim.length > 1).length;
  if (!manavSorular.length && kac) { $("manavYaziSonuc").innerHTML = ""; manavAdim(true); uyari("⚡ " + kac + " ürün dolduruldu." + (cok ? "\n" + cok + " satırda birden çok çeşit var, yanlış olanı çıkarın" : "\nKontrol edip Kaydet'e basın"), false, 4000); return; }
  const fiyat = x => [x.a !== undefined ? "alış " + x.a : "", x.s !== undefined ? "satış " + x.s : "", x.q !== undefined ? "miktar " + x.q : ""].filter(Boolean).join(", ");
  $("manavYaziSonuc").innerHTML = (kac ? '<div class="not">✅ ' + kac + ' ürün dolduruldu. Kalanlara bakın:</div>' : "") + manavSorular.map((x, i) => x.hata
    ? '<div class="manav-soru hata"><b>' + esc(x.yazi || fiyat(x)) + '</b>: ' + esc(x.hata) + '</div>'
    : '<div class="manav-soru"><b>' + esc(x.yazi) + '</b> hangisi? <small>(' + esc(fiyat(x)) + ')</small><div class="oneri-liste">' + x.sor.map(b => {
      const f = manavFiyat[b] || {};
      return '<button type="button" class="oneri" data-b="' + esc(b) + '" onclick="manavSoruSec(' + i + ',this.dataset.b)"><b>' + esc(urunler[b]) + '</b><span>' + esc(manavEski(f)) + '</span></button>';
    }).join("") + '</div></div>').join("") +
    (manavSorular.some(x => x.hata) ? '<div class="not">Kırmızı satırları yukarıda düzeltip yeniden Otomatik doldur\'a basın ya da dolanlarla devam edin.</div>' : "") +
    (kac ? '<button type="button" class="btn btn-primary" onclick="manavAdim(true)">➡️ Dolan ' + kac + ' ürünle devam et</button>' : "");
}
const manavEski = f => "Eski alış " + (f.a === undefined ? "-" : sayiYaz(f.a)) + ", satış " + (f.s === undefined ? "-" : sayiYaz(f.s));
function manavSoruSec(i, b) {
  const x = manavSorular[i];
  if (!x || urunler[b] === undefined) return;
  if (manavGirilen[b] && (manavGirilen[b].a || manavGirilen[b].s) && !confirm(urunler[b] + " zaten dolduruldu. Üzerine yazılsın mı?")) return;
  x.disarda = x.sor.filter(y => y !== b);
  x.secim = [b];
  delete x.sor;
  manavYaziYaz(b, x, manavYazilan.push(x) - 1);
  manavSorular.splice(i, 1);
  manavGruplariCiz();
  manavSoruBitti();
}
/* Fiyat ekranı: yazıdan gelenler yazılış sırasıyla, elle seçilenler ada göre. Bir satıra birden çok çeşit eklendiyse sarı görünür. */
function manavListeCiz() {
  const kutu = (b, alan, etiket, soluk) => '<div><label>' + etiket + '</label><input type="text" inputmode="decimal" data-b="' + esc(b) + '" data-alan="' + alan +
    '" value="' + esc(manavGirilen[b][alan] || "") + '" placeholder="' + (soluk === undefined ? "—" : String(soluk).replace(".", ",")) + '" oninput="manavYaz(this)"></div>';
  const satir = b => {
    const f = manavFiyat[b];
    return '<div class="manav-urun"><div class="manav-bas"><b>' + esc(urunler[b]) + '</b><button type="button" class="manav-cikar" data-b="' + esc(b) + '" onclick="manavCikar(this.dataset.b)">✕ Çıkar</button></div>' +
      '<div class="manav-kutular">' + kutu(b, "a", "Alış", f.a) + kutu(b, "s", "Satış", f.s) + kutu(b, "q", kgMi(b) ? "KG" : "Adet") + '</div><small class="manav-eski">' + esc(manavEski(f)) + '</small>' +
      '<div class="manav-uyari" data-b="' + esc(b) + '">' + esc(manavUyarisi(b)) + '</div></div>';
  };
  $("manavListe").innerHTML = manavYazilan.map((x, y) => {
    const l = manavUrunleri().filter(b => manavGirilen[b] && manavGirilen[b].y === y), kalan = x.secim.concat(x.disarda).filter(b => !manavGirilen[b]);
    if (!l.length && !kalan.length) return "";
    return '<div class="manav-yazilan' + (l.length > 1 ? " cok" : "") + '"><div class="not">✍️ <b>' + esc(x.yazi) + '</b>' + (l.length > 1 ? ": " + l.length + " çeşit eklendi, yanlış olanı çıkarın" : !l.length ? ": eklenmedi" : x.tahmin ? ": bu mu? Değilse çıkarın" : "") + '</div>' +
      l.map(satir).join("") + (kalan.length ? '<div class="manav-ekle">' + kalan.map(b => '<button type="button" data-b="' + esc(b) + '" onclick="manavGeriEkle(' + y + ',this.dataset.b)">+ ' + esc(urunler[b]) + '</button>').join("") + '</div>' : "") + '</div>';
  }).join("") + manavUrunleri().filter(b => manavGirilen[b] && manavGirilen[b].y === undefined).map(satir).join("");
}
function manavCikar(b) {
  const x = manavYazilan[(manavGirilen[b] || {}).y];
  if (x) manavCikan.add(x.anahtar + "|" + b);
  manavSec(b, false);
  manavListeCiz();
}
function manavGeriEkle(y, b) {
  const x = manavYazilan[y];
  if (!x || urunler[b] === undefined) return;
  manavCikan.delete(x.anahtar + "|" + b);
  manavYaziYaz(b, x, y);
  manavSec(b, true);
  manavListeCiz();
}
// Kaydedilince: birden çok çeşide uyan yazıda hangileri bırakıldıysa sonraki sefer onlar gelir.
function manavOgren() {
  const soz = Depo.oku(manavSozlukAnahtari(), {});
  manavYazilan.forEach((x, y) => {
    const kalan = Object.keys(manavGirilen).filter(b => manavGirilen[b].y === y);
    if (kalan.length && new Set(x.secim.concat(x.disarda)).size > 1) soz[x.anahtar] = kalan;
  });
  try { Depo.yaz(manavSozlukAnahtari(), soz); } catch (e) { /* hafıza dolu: sonraki sefer yine hepsi eklenir */ }
}
// Girilen fiyatlar listeye yazılır; miktar girilen satırlar seçilen şubeye "Manav" faturası olarak kaydedilir.
async function manavKaydet() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  const fiyatlar = {}, miktar = {};
  for (const i of document.querySelectorAll("#manavListe input")) {
    if (!i.value.trim()) continue;            // boş kutu: eski fiyat kalır
    const n = fiyatCoz(i.value), b = i.dataset.b, alan = i.dataset.alan;
    if (!n) { alert("Geçersiz sayı: " + urunler[b] + " = " + i.value); i.focus(); return; }
    if (alan === "q" && miktarCoz(i.value, kgMi(b)) === null) { alert(urunler[b] + ": " + miktarUyari(kgMi(b))); i.focus(); return; }
    if (alan === "q") miktar[b] = miktarCoz(i.value, kgMi(b)); else (fiyatlar[b] = fiyatlar[b] || {})[alan] = n;
  }
  // Satış fiyatı gerçekten değişen ürün etiketlenir; miktar yazılmasa da faturaya 0 miktarla girer.
  for (const b in fiyatlar) if (fiyatlar[b].s && fiyatlar[b].s !== (manavFiyat[b] || {}).s) fiyatlar[b].e = tarihYmd(new Date());
  const degisen = Object.keys(fiyatlar).filter(b => fiyatlar[b].e);
  const kalemler = Array.from(new Set(Object.keys(miktar).concat(degisen)));
  const kalemSayisi = kalemler.length, fiyatSayisi = Object.keys(fiyatlar).length;
  if (!kalemSayisi && !fiyatSayisi) { alert("Fiyat ya da miktar girilmedi."); return; }
  const sube = $("manavSube").value;
  if (kalemSayisi && !SUBE_IDLERI.includes(sube)) { alert("Önce şube seçin."); $("manavSube").focus(); return; }
  const cok = manavYazilan.map((x, y) => [x.yazi, Object.keys(manavGirilen).filter(b => manavGirilen[b].y === y)]).filter(x => x[1].length > 1).map(x => x[0] + ": " + x[1].map(b => urunler[b]).join(", "));
  const now = new Date(), baslik = "Manav " + now.toLocaleDateString("tr-TR") + " " + now.toLocaleTimeString("tr-TR").slice(0, 5);
  if (!confirm((kalemSayisi ? subeAdi(sube) + " şubesine '" + baslik + "' faturası (" + kalemSayisi + " ürün) kaydedilecek. " : "") +
    (fiyatSayisi ? fiyatSayisi + " ürünün fiyatı güncellenecek." : "") + (cok.length ? "\n\n⚠️ Birden çok çeşit eklenen satırlar:\n" + cok.join("\n") : "") + "\n\nDevam edilsin mi?")) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) { alert("📴 İnternet yok. Girdikleriniz ekranda duruyor; bağlantı gelince yeniden Kaydet'e basın."); return; }
  const dugme = $("btnManavKaydet");
  let sonuc;
  dugme.disabled = true;                      // çift dokunuşta iki fatura oluşmasın
  try {
    // Fiyatlar ve fatura tek işlemde yazılır: biri kaydedilip diğeri kaybolmaz.
    sonuc = await sureliBekle(fiyatlariKaydet(fiyatlar, batch => {
      if (!kalemSayisi) return;
      const saat = now.toLocaleTimeString("tr-TR");
      batch.set(db.collection("invoices").doc(), {
        baslik, tur: "manav", ownerUid: aktifKullanici.id, personel: aktifKullanici.ad, subeId: sube,
        tarih: now.toLocaleDateString("tr-TR") + " " + saat,
        kalemler: kalemler.map((b, i) => ({ sira: i + 1, barkod: b, adet: miktar[b] || 0, birim: kgMi(b) ? "KG" : "Adet", saat, urun: urunler[b], etiket: degisen.includes(b) })),
        createdAt: firebase.firestore.FieldValue.serverTimestamp(), updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
    }), 20000);
  } catch (e) { alert("Kaydedilemedi: " + hataMetni(e)); return; }
  finally { dugme.disabled = false; }
  manavOgren();
  islemKaydet("manav_alim", (kalemSayisi ? baslik + " — " + kalemSayisi + " ürün; " : "") + fiyatSayisi + " fiyat güncellendi", "", kalemSayisi ? sube : undefined);
  if (sonuc === "bekliyor") { alert("⏳ İnternet çok yavaş. Kayıt sırada bekliyor ve bağlantı gelince gidecek.\nYeniden kaydetmeyin; Yönetim → Faturalar'da göründüğünü kontrol edin."); return; }
  alert("✅ Kaydedildi." + (kalemSayisi ? "\n'" + baslik + "' faturasını Yönetim → Faturalar'dan Excel indirebilirsiniz." : ""));
  manavCiz();
}

// Etiket programı için: satış fiyatı değişen ürün, indirilen Excel'de "Grup Adı -2" = ETİKET ile gelir.
const ETIKET_ISARETI = "ETİKET";
// İndirilen Excel'de Özelkod-1: yalnız satış fiyatı değişen üründe ETIKET, ötekilerde boş. Özelkod-2 her üründe aynıdır (stok programının sütun adları).
const ozelkod = degisti => [degisti ? "ETIKET" : "", "HATIPSTOK"];
function etiketMi(f) { return !!f && f.e === tarihYmd(new Date()); }   // stok listesinde: fiyatı bugün değişen

// Stok listesi Excel'inin sütunları; zam listesinin etiket Excel'i de (zam.js) aynı düzende iner.
const STOK_BASLIKLARI = ["Barkod", "Ürün Adı", "S.Birim Fiyat-1", "A.Birim Fiyat-1", "Alış Kdv", "Satış Kdv", "Grup Adı -2", "Marka", "Ürün Grubu", "Özelkod-1", "Özelkod-2"], STOK_GENISLIK = [18, 45, 16, 16, 10, 10, 12, 18, 22, 12, 14];
function stokSatiri(b, ad, f, etiket) {
  const kt = excelBilgisi(ad, f, b);
  return [b.startsWith("BZ-") ? "" : b, kt.ad, f.s === undefined ? "" : f.s, f.a === undefined ? "" : f.a, kt.kdv, kt.kdv, etiket ? ETIKET_ISARETI : "", kt.marka, kt.grup, ...ozelkod(etiket)];
}

async function stokListesiIndir() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  if (!window.XLSX) { alert("Excel kütüphanesi yüklenemedi."); return; }
  if (!Object.keys(urunler).length) { alert("Ürün listesi henüz yüklenmedi."); return; }
  let fiyat;
  try {
    fiyat = await fiyatlariOku();
  } catch (e) { alert("Fiyatlar okunamadı: " + hataMetni(e)); return; }
  uyari("⏳ Excel hazırlanıyor…");
  await new Promise(r => setTimeout(r, 60));   // binlerce ürün işlenirken yazı görünsün
  const satirlar = Object.keys(urunler).map(b => stokSatiri(b, urunler[b], fiyat[b] || {}, etiketMi(fiyat[b])));
  const ws = XLSX.utils.aoa_to_sheet([STOK_BASLIKLARI].concat(satirlar));
  ws["!cols"] = STOK_GENISLIK.map(wch => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Stok Listesi");
  XLSX.writeFile(wb, "Stok_Listesi_" + (urunListeId ? buyukAd(subeAdi(urunListeId)) + "_" : "") + tarihYmd(new Date()) + ".xlsx");
}

/* ŞUBENİN KENDİ LİSTESİ: seçim, kurma, ortak listeye dönüş (yalnız yönetici) */
let urunDosyaKur = false;   // seçilen dosya şubenin kendi listesini kursun mu, yoksa açık listeye eklensin mi
function urunListeSeciciCiz() {
  const el = $("urunListeSecici");
  if (!el || !aktifKullanici) return;
  const admin = aktifKullanici.rol === "admin", sube = urunSubesi(), kendi = !!subeListeId(sube), sahip = kendi || sube === ANA_SUBE, ad = subeAdi(sube), ana = subeAdi(ANA_SUBE), hazir = istenenListe() === urunListeId;
  const bekleyen = !kendi && sahip && SUBE_IDLERI.find(x => x !== ANA_SUBE && !subeListeId(x));   // henüz bu listeyi kullanan öteki şube
  el.style.display = admin ? "block" : "none";
  $("btnUrunExcel").style.display = admin ? "none" : "";   // yöneticinin yükleme düğmesi yukarıda
  if (!admin) return;
  el.innerHTML = (tumSube() ? '<label>Hangi şubenin listesi?</label><div class="tabs iki-sekme">' + SUBE_IDLERI.map(id =>
      '<button type="button" class="' + (id === sube ? "active" : "") + '" onclick="urunSubesiAyarla(\'' + id + '\')">' + esc(subeAdi(id)) + '</button>').join("") + '</div>' : "") +
    '<div class="liste-durum' + (sahip ? " kendi" : "") + '"><b>' + esc(!hazir ? "⏳ " + listeAdi(istenenListe()) + " açılıyor…" : sahip ? "✅ " + ad + " listesi" : "⚠️ " + ad + " listesi henüz yüklenmedi") + '</b><span>' +
      (hazir ? Object.keys(urunler).length.toLocaleString("tr-TR") + " ürün. " : "") + esc(bekleyen ? subeAdi(bekleyen) + " kendi Excel'i yüklenene kadar bu listeyi kullanır." : sahip ? "Buradaki değişiklik yalnız bu şubede görünür." :
        "Şimdilik " + ana + " listesi kullanılıyor; burada yapılan değişiklik " + ana + " listesine yazılır. " + ad + " Excel'ini yükleyince iki liste ayrılır, " + ana + " listesi değişmez.") + '</span></div>' +
    '<button type="button" class="btn btn-purple" onclick="urunDosyaSec(' + !sahip + ')">📊 ' + esc(ad) + (sahip ? " Listesini Excel'le Güncelle" : " Şubesinin Excel'ini Yükle") + '</button>' +
    (kendi && sube !== ANA_SUBE ? '<button type="button" class="btn-inline btn-gray" onclick="ortakListeyeDon()">↩️ ' + esc(ana) + ' listesini kullan</button>' : "");
}
function urunDosyaSec(kur) { urunDosyaKur = kur; $("urunDosya").click(); }

// Şubenin listesini dosyadaki ürünlerle sıfırdan kurar: 64 kova + sürüm tek işlemde yazılır, ortak listeye dokunulmaz.
async function subeListesiKur(sube, okunan, dosyaAdi) {
  const yeni = okunan.urunler, kovalar = urunleriKovala(yeni), ts = firebase.firestore.FieldValue.serverTimestamp(), eskiBirim = metaBirim(sube), ek = {}, sayi = Object.keys(yeni).length;
  for (const b in eskiBirim) ek[b] = firebase.firestore.FieldValue.delete();
  for (const b in okunan.birimler) if (okunan.birimler[b] !== (adKg(yeni[b]) ? "KG" : "Adet")) ek[b] = okunan.birimler[b];
  const surum = metaSurumu(sube) + 1, batch = db.batch();
  for (let i = 0; i < URUN_KOVA_SAYISI; i++) {
    const k = "k" + String(i).padStart(2, "0");
    batch.set(db.collection("productBuckets").doc(listeBelgeId(k, sube)), { items: kovalar[k] || {}, updatedAt: ts });
  }
  batch.set(db.collection("meta").doc("urunListesi"), { subeListe: { [sube]: true }, subeSurum: { [sube]: firebase.firestore.FieldValue.increment(1) }, subeBirimEk: { [sube]: ek }, guncelleme: ts, guncelleyen: aktifKullanici.ad }, { merge: true });
  subeListesiKuruluyor = true;   // kendi yazdığımız listeyi sunucudan geri indirmeyelim
  try {
    await batch.commit();
    if (!subeListeId(sube) || metaSurumu(sube) < surum) {
      const birim = {}; for (const b in ek) if (typeof ek[b] === "string") birim[b] = ek[b];
      urunMeta = Object.assign({}, urunMeta, { subeListe: Object.assign({}, urunMeta.subeListe, { [sube]: true }), subeSurum: Object.assign({}, urunMeta.subeSurum, { [sube]: surum }), subeBirimEk: Object.assign({}, urunMeta.subeBirimEk, { [sube]: birim }) });
    }
    sonMetaSurum = metaSurumu(sube);
    urunListesiniAc(sube, Object.assign({}, yeni), sonMetaSurum);
  } finally { subeListesiKuruluyor = false; }
  urunOnbellegiKaydet();
  urunArayuziniYenile();
  islemKaydet("urun_excel", subeAdi(sube) + " şubesinin kendi listesi kuruldu: " + sayi + " ürün, " + dosyaAdi, "", sube);
}

async function ortakListeyeDon() {
  const sube = urunSubesi();
  if (!aktifKullanici || aktifKullanici.rol !== "admin" || !subeListeId(sube)) return;
  if (!confirm(subeAdi(sube) + " şubesi yeniden " + listeAdi("") + "ni kullansın mı?\nŞubenin kendi listesi ve fiyatları kullanılmaz olur. " + listeAdi("") + " değişmez.")) return;
  try {
    await db.collection("meta").doc("urunListesi").set({ subeListe: { [sube]: false }, guncelleme: firebase.firestore.FieldValue.serverTimestamp(), guncelleyen: aktifKullanici.ad }, { merge: true });
    islemKaydet("urun_excel", subeAdi(sube) + " şubesi " + listeAdi("") + "ne döndü", "", sube);
    uyari("↩️ " + subeAdi(sube) + " artık " + listeAdi("") + "ni kullanıyor", false, 2500);
  } catch (e) { alert("Yapılamadı: " + hataMetni(e)); }
}

// Dosyadaki birimin üründen (adından) anlaşılanla çeliştiği ürünler; çelişki kalkmışsa eski kayıt silinir.
function birimFarki({ urunler: yeni, birimler }) {
  const ek = {};
  for (const b in birimler) {
    if (birimler[b] !== (adKg(yeni[b]) ? "KG" : "Adet")) ek[b] = birimler[b];
    else if (birimEk[b]) ek[b] = firebase.firestore.FieldValue.delete();
  }
  return Object.keys(ek).length ? { birimEk: ek } : undefined;
}

/* Excel dosyasını okur. Stok programlarının ".xls" diye verdiği dosya çoğu kez web tablosu ya da düz metindir; o zaman hücreler yazıldığı gibi alınır:
   05.12.2026 "12 Mayıs"a, 2,00 "200"e çevrilmesin, barkodun başındaki sıfır düşmesin, Windows Türkçesi bozulmasın. */
function excelOku(tampon) {
  const b = new Uint8Array(tampon, 0, Math.min(4, tampon.byteLength)), ikili = (b[0] === 0x50 && b[1] === 0x4B) || (b[0] === 0xD0 && b[1] === 0xCF) || (b[0] === 0x09 && [0, 2, 4, 8].includes(b[1]));
  return ikili ? XLSX.read(tampon, { type: "array", raw: true }) : XLSX.read(hareketMetni(tampon), { type: "string", raw: true });
}
function urunDosyaYukle(i) {
  const f = i.files[0];
  if (!f) return;
  if (!aktifKullanici || !urunYetkisi()) { i.value = ""; return; }
  const sube = urunSubesi(), kur = urunDosyaKur && aktifKullanici.rol === "admin" && !subeListeId(sube);
  urunDosyaKur = false;
  const excelMi = /\.(xlsx|xlsm|xls)$/i.test(f.name);
  const r = new FileReader();
  r.onerror = () => { alert("Dosya okunamadı."); i.value = ""; };
  r.onload = async () => {
    try {
      if (!window.XLSX) { alert("Excel kütüphanesi yüklenemedi. İnternet bağlantınızı kontrol edin."); return; }
      // raw:true → uzun barkodlar "8.69E+12" değil gerçek değeriyle, CSV'deki "12,50" ise metin olarak okunur
      const wb = excelMi ? excelOku(r.result) : XLSX.read(String(r.result || "").replace(/^\uFEFF/, ""), { type: "string", raw: true });
      const satirlar = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" });
      const okunan = stokSatirlariniCoz(satirlar), yeni = okunan.urunler, atlanan = okunan.atlanan;
      let silinen = [];   // yeni dosyada olmadığı için listeden çıkan barkodlar
      let degisen = 0;   // portaldan inen Excel'de satış fiyatı değiştirilmiş ürünler: yeniden indirilince ETIKET'li gelir
      if (okunan.bizim && aktifKullanici.rol === "admin") {
        const kayitli = await fiyatlariOku();
        otomatikKdvAyikla(okunan, kayitli);
        for (const b in okunan.fiyatlar) { const s = okunan.fiyatlar[b].s, eski = (kayitli[b] || {}).s; if (s && eski && s !== eski) { okunan.fiyatlar[b].e = tarihYmd(new Date()); degisen++; } }
      }
      const toplam = Object.keys(yeni).length, fiyatli = Object.keys(okunan.fiyatlar).length;
      const admin = aktifKullanici.rol === "admin";
      if (!toplam) { alert("Dosyada barkod ve ürün adı bulunamadı."); return; }
      if (sube !== urunSubesi() || istenenListe() !== urunListeId || !urunMeta) { alert("Ürün listesi henüz açılmadı. Birkaç saniye sonra yeniden deneyin."); return; }
      // Yanlış şubeye yükleme: dosya adında öteki şubenin adı geçiyorsa
      const oteki = kur || urunListeId || sube === ANA_SUBE ? SUBE_IDLERI.find(x => x !== sube && manavSade(f.name).includes(manavSade(subeler[x]))) : "";
      if (oteki && !confirm("⚠️ Dosyanın adında " + buyukAd(subeAdi(oteki)) + " yazıyor ama " + buyukAd(subeAdi(sube)) + " şubesine yükleniyor:\n" + f.name + "\nYine de devam edilsin mi?")) return;
      const guncel = Object.keys(yeni).filter(b => urunler[b] !== undefined && urunler[b] !== yeni[b]).length;
      const yeniSayi = Object.keys(yeni).filter(b => urunler[b] === undefined).length;
      const kgSayi = Object.keys(yeni).filter(b => (okunan.birimler[b] || (kgMi(b, yeni[b]) ? "KG" : "Adet")) === "KG");
      if (kur) {
        const olmayan = Object.keys(urunler).filter(b => yeni[b] === undefined).length;
        if (!confirm("🏬 " + buyukAd(subeAdi(sube)) + " ŞUBESİ\nBu dosyadaki " + toplam + " ürün bu şubenin kendi listesi olacak (" + (fiyatli ? fiyatli + " üründe fiyat var" : "⚠️ fiyat sütunu yok") + (atlanan ? ", " + atlanan + " geçersiz barkod atlandı" : "") + ").\n" +
          (olmayan ? listeAdi("") + "nde olup dosyada olmayan " + olmayan + " ürün bu şubede KAYITSIZ görünür.\n" : "") + listeAdi("") + " değişmez. Devam edilsin mi?")) return;
        await subeListesiKur(sube, okunan, f.name);
      } else {
      // Yöneticinin yüklediği dosya listenin yerine geçer: dosyada olmayan ürünler silinir. Personelin yüklediği yalnız ekler.
      const olmayan = admin ? Object.keys(urunler).filter(b => yeni[b] === undefined) : [];
      if (olmayan.length) {
        const secim = await urunYukleSor(toplam, yeniSayi, guncel, fiyatli, atlanan, olmayan);
        if (!secim) return;
        if (sube !== urunSubesi() || istenenListe() !== urunListeId) { alert("Şube değişti, dosya yüklenmedi. Yeniden deneyin."); return; }
        if (secim === "sil") silinen = olmayan;
      } else if (!confirm("🏬 " + buyukAd(subeAdi(urunListeId || ANA_SUBE)) + " ŞUBESİNİN LİSTESİ\n" + toplam + " ürün bulundu: " + yeniSayi + " yeni, " + guncel + " adı güncellenecek, " + (fiyatli ? fiyatli + " üründe fiyat" + (admin ? "" : " (fiyatları yalnızca yönetici yükleyebilir)") : "fiyat sütunu yok") + (atlanan ? ", " + atlanan + " geçersiz barkod atlandı" : "") + ".\nBirim: " + kgSayi.length + " ürün KG, " + (toplam - kgSayi.length) + " ürün adet" + (kgSayi.length ? " (KG örnekleri: " + kgSayi.slice(0, 5).map(b => yeni[b]).join(", ") + ")" : "") + "." + (admin ? "" : "\nMevcut diğer ürünler silinmez.") + "\nDevam edilsin mi?")) return;
      const birim = (birimFarki(okunan) || {}).birimEk || {};
      silinen.forEach(b => { if (birimEk[b]) birim[b] = firebase.firestore.FieldValue.delete(); });
      await urunleriBirlestir(yeni, "urun_excel", "Dosyadan " + toplam + " ürün yüklendi (" + yeniSayi + " yeni, " + guncel + " güncellendi" + (silinen.length ? ", dosyada olmayan " + silinen.length + " ürün silindi" : "") + "): " + f.name, Object.keys(birim).length ? { birimEk: birim } : undefined, silinen);
      }
      let fiyatSonuc = "";
      if ((fiyatli || silinen.length) && admin) {
        try {
          await fiyatlariKaydet(okunan.fiyatlar, null, silinen);
          if (fiyatli) fiyatSonuc = " (" + fiyatli + " fiyat)";
        } catch (e) {
          alert("Ürünler yüklendi ama fiyatlar kaydedilemedi: " + hataMetni(e) + "\nFirebase Console'da güncel firestore.rules yayınlanmış olmalı.");
        }
      }
      // Liste yüklendiyse, listedeki ürünler okutulunca otomatik eklensin
      if (!hizliTarama) {
        hizliTarama = true;
        Depo.yaz("zumrut_hizli_tarama", true);
        if ($("hizliTaramaModu")) $("hizliTaramaModu").checked = true;
      }
      if (fiyatSonuc) alert("✅ " + toplam + " ürün ve " + fiyatli + " ürünün fiyatı kaydedildi." + (silinen.length ? "\n🗑️ Dosyada olmayan " + silinen.length + " eski ürün silindi." : "") + (degisen ? "\n🏷️ " + degisen + " ürünün satış fiyatı değişti. Bugün indireceğiniz Excel'lerde yalnız bunların Özelkod-1'i ETIKET olur." : ""));
      else if (!fiyatli) alert("⚠️ " + toplam + " ürün kaydedildi ama dosyada fiyat sütunu bulunamadı; fiyat kaydedilmedi.");
      uyari("💾 " + (kur ? subeAdi(sube) + " listesi hazır: " + toplam + " ürün" : toplam + " ürün eklendi/güncellendi") + fiyatSonuc + ".\n⚡ Hızlı tarama açıldı", false, kur ? 3500 : undefined);
    } catch (e) {
      alert("Dosya işlenemedi: " + hataMetni(e));
    } finally {
      i.value = "";
    }
  };
  if (excelMi) r.readAsArrayBuffer(f); else r.readAsText(f, "utf-8");
}

/* Yeni liste eskinin yerine geçsin mi: silinecek ürünler gösterilir. → "sil", "ekle" (eskiler kalsın) ya da "" (vazgeç) */
let urunYukleCevap = null;
function urunYukleSor(toplam, yeniSayi, guncel, fiyatli, atlanan, olmayan) {
  const n = x => x.toLocaleString("tr-TR"), eski = Object.keys(urunler).length, oran = olmayan.length / eski, riskli = oran > 0.1;
  $("urunYukleBaslik").innerText = "🏬 " + subeAdi(urunListeId || ANA_SUBE) + " ürün listesi";
  $("urunYukleYazi").innerText = "Dosyada " + n(toplam) + " ürün var: " + n(yeniSayi) + " yeni, " + n(guncel) + " adı değişecek" + (fiyatli ? "" : ", ⚠️ fiyat sütunu yok") + (atlanan ? ", " + n(atlanan) + " geçersiz barkod atlandı" : "") + ".\nEski listede olup dosyada olmayan " + n(olmayan.length) + " ürün fiyatıyla birlikte silinecek.";
  $("urunYukleRisk").style.display = riskli ? "block" : "none";
  $("urunYukleRisk").innerText = riskli ? "⚠️ Eski listenin %" + Math.round(oran * 100) + "'i silinecek. Dosya eksik ya da başka şubenin olabilir, kontrol edin." : "";
  $("urunYukleListe").innerHTML = olmayan.slice(0, 300).map(b => esc(urunler[b]) + ' <small>' + esc(b.startsWith("BZ-") ? "barkodsuz" : b) + '</small>').join("<br>") + (olmayan.length > 300 ? "<br>… ve " + n(olmayan.length - 300) + " ürün daha" : "");
  $("urunYukleDetay").open = false;
  $("urunYukleSil").innerText = (riskli ? "🗑️ Eminim, " : "✅ Yeni listeyi koy, ") + n(olmayan.length) + " eski ürünü sil";
  $("urunYukleSil").className = "btn " + (riskli ? "btn-danger" : "btn-success");
  $("urunYukleModal").style.display = "flex";
  if (urunYukleCevap) urunYukleCevap("");
  return new Promise(tamam => { urunYukleCevap = tamam; });
}
function urunYukleSec(secim) { $("urunYukleModal").style.display = "none"; if (urunYukleCevap) { const t = urunYukleCevap; urunYukleCevap = null; t(secim); } }

/* SES, KAMERA, HIZLI TARAMA VE BARKOD SAYIM */
function sesButonuGuncelle() {
  $("btnSes").innerText = sesAcik ? "🔊 Ses: Açık" : "🔇 Ses: Kapalı";
}

function sesDegistir() {
  sesAcik = !sesAcik;
  Depo.yaz("zumrut_ses", sesAcik);
  sesButonuGuncelle();
}

function hizliTaramaDegistir() {
  hizliTarama = !!$("hizliTaramaModu").checked;
  Depo.yaz("zumrut_hizli_tarama", hizliTarama);
  uyari(hizliTarama ? "⚡ Hızlı Tarama (+1) açıldı" : "Adet sorma penceresi aktif");
}

function bip(err) {
  if (!sesAcik) return;
  try {
    const c = new (window.AudioContext || window.webkitAudioContext)();
    const o = c.createOscillator();
    o.frequency.value = err ? 300 : 900;
    o.connect(c.destination);
    o.start();
    setTimeout(() => { o.stop(); c.close(); }, err ? 300 : 150);
  } catch (e) {}
}

function uyari(m, h, ms) {
  const e = $("okunduUyari");
  e.innerText = m;
  e.className = h ? "hata" : "";
  e.style.display = "block";
  clearTimeout(uyari.t);
  uyari.t = setTimeout(() => { e.style.display = "none"; }, ms || 1600);
}

/* BARKOD ÇÖZME, EAN SAĞLAMA VE HIZLI ÜRÜN ARAMA */
// Baştaki sıfırı kaybolmuş (Excel) ya da UPC/EAN farkı olan barkodu listedeki gerçek anahtara eşler.
// Kameradan/klavyeden gelen barkoddaki boşlukları ve görünmez karakterleri (sıfır genişlikli boşluk, BOM, kontrol karakterleri) siler.
function barkodTemizle(b) {
  return String(b == null ? "" : b).replace(/[\u0000-\u0020\u007F-\u00A0\u1680\u180E\u2000-\u200F\u2028-\u202F\u205F-\u206F\u3000\uFEFF]/g, "");
}
// Listedeki anahtarların temizlenmiş/sıfırsız karşılıkları (listede görünmez karakter veya farklı sıfır dolgusu varsa yine eşleşsin).
let urunIndeks = null, urunIndeksSayisi = -1, urunIndeksHaritasi = null;
function urunIndeksiHazirla() {
  const sayi = Object.keys(urunler).length;
  if (urunIndeks && urunIndeksSayisi === sayi && urunIndeksHaritasi === urunler) return urunIndeks;
  const idx = new Map();
  for (const k in urunler) {
    const t = barkodTemizle(k);
    const anahtar = /^\d+$/.test(t) ? (t.replace(/^0+/, "") || "0") : t.toLocaleLowerCase("tr-TR");
    if (!idx.has(anahtar)) idx.set(anahtar, k);
  }
  urunIndeks = idx; urunIndeksSayisi = sayi; urunIndeksHaritasi = urunler;
  return idx;
}
// Eşleştirme sırası: tam eşleşme → baştaki sıfırları atılmış → 12 haneli UPC'nin başına 0 eklenmiş (EAN-13) → 8/13/14 haneye sıfır dolgusu
// → listedeki anahtarlar temizlenip karşılaştırılır. Bulunamazsa temizlenmiş barkod aynen döner.
function barkodCoz(b) {
  b = barkodTemizle(b);
  if (!b || urunler[b] !== undefined) return b;
  if (/^\d+$/.test(b)) {
    const sade = b.replace(/^0+/, "");
    const adaylar = [sade];
    if (b.length === 12) adaylar.push("0" + b);
    [8, 12, 13, 14].forEach(len => adaylar.push(sade.padStart(len, "0")));
    for (const k of adaylar) if (k && urunler[k] !== undefined) return k;
  }
  const idx = urunIndeksiHazirla();
  const anahtar = /^\d+$/.test(b) ? (b.replace(/^0+/, "") || "0") : b.toLocaleLowerCase("tr-TR");
  return idx.has(anahtar) ? idx.get(anahtar) : b;
}

// Ürün adı: önce barkod olduğu gibi, olmazsa baştaki sıfır / UPC-EAN farkı giderilmiş haliyle aranır. Bulunamazsa "".
/* ADET / KG. Birim elle seçilmez: adında tek başına KG/KİLO yazan ürün KG'dir ("5 KG" gibi paket ağırlığı değildir), gerisi Adet.
   Stok dosyasındaki "Birim" ya da Özelkod-3 = TERAZİ bilgisi adla çelişiyorsa yalnız o ürünler meta/urunListesi.birimEk içinde durur. */
let birimEk = {};
function adKg(ad) {   // geriye bakan arama (?<!) kullanılmaz: eski iPhone'larda dosyanın tamamı yüklenmez
  const t = String(ad || "").toLocaleUpperCase("tr-TR");
  return /(^|[^\p{L}\p{N}])(KG|KİLO|KILO)(?![\p{L}\p{N}])/u.test(t) && !/\d[\d.,]*\s*(KG|KİLO|KILO)(?![\p{L}\p{N}])/u.test(t);
}
function kgMi(b, ad) { return (birimEk[b] || (adKg(ad || urunAdi(b)) ? "KG" : "Adet")) === "KG"; }
function kalemKg(k) { return k.birim ? k.birim === "KG" : kgMi(k.barkod, k.urun); }
function sayiYaz(n) { return (+n || 0).toLocaleString("tr-TR", { maximumFractionDigits: 3 }); }
function miktarYaz(k) { return sayiYaz(k.adet) + (kalemKg(k) ? " KG" : ""); }
// Yazılan miktar: KG'de 1,5 olur; adette yalnız tam sayı. Geçersizse null.
function miktarCoz(v, kg) {
  const t = String(v == null ? "" : v).trim().replace(",", ".");
  if (!(kg ? /^\d+(\.\d{1,3})?$/ : /^\d+$/).test(t)) return null;
  return +t > 0 && +t <= 99999 ? +t : null;   // üst sınır: el okuyucusu barkodu miktar kutusuna yazarsa kabul edilmesin
}
/* ELİMİZDE KAÇ VAR: mal gelmeden önce o şubede olan miktar (k.elde). Her fatura aynı zamanda sayım olur. Yazılmadıysa alan hiç yoktur; 0 geçerlidir. */
function eldeCoz(v, kg) {   // "" → undefined (yazılmadı), anlaşılmazsa null
  const t = String(v == null ? "" : v).trim().replace(",", ".");
  if (!t) return undefined;
  return (kg ? /^\d+(\.\d{1,3})?$/ : /^\d+$/).test(t) && +t <= 99999 ? +t : null;
}
const eldeVar = k => typeof k.elde === "number";
const eldeYaz = k => sayiYaz(k.elde) + (kalemKg(k) ? " KG" : "");
const eldeUyari = kg => kg ? "Elimizdeki ağırlığı yazın (örnek: 1,5). Hiç yoksa 0 yazın." : "Elimizdeki adedi tam sayı yazın. Hiç yoksa 0 yazın.";
function kalemEldeSor(i) {
  const k = aktifKalemler[i];
  if (!k) return;
  const kg = kalemKg(k), v = prompt((kalemAdi(k) || k.barkod) + "\nBu mal gelmeden önce elimizde kaç " + (kg ? "KG" : "adet") + " var? Hiç yoksa 0 yazın.", eldeVar(k) ? String(k.elde).replace(".", ",") : "");
  if (v === null) return;
  const n = eldeCoz(v, kg);
  if (n === null) { alert(eldeUyari(kg)); return; }
  if (n === undefined) delete k.elde; else k.elde = n;
  tabloCiz();
  taslakKaydet();
}
function miktarUyari(kg) { return kg ? "Bu ürün KG ile sayılır. Sıfırdan büyük bir ağırlık yazın (örnek: 1,5; en çok 99.999)." : "Bu ürün adet ile sayılır. 1 ile 99.999 arasında bir tam sayı yazın."; }
function miktarTopla(kalemler) {
  const t = { adet: 0, kg: 0 };
  (kalemler || []).forEach(k => { t[kalemKg(k) ? "kg" : "adet"] += +k.adet || 0; });
  t.kg = Math.round(t.kg * 1000) / 1000;   // 0,1 + 0,2 kalıntısı
  return t;
}
// Adet ve KG birbirine eklenmez: "24 adet · 12,5 KG"
function toplamYaz(kalemler) {
  const t = miktarTopla(kalemler);
  return [t.adet || !t.kg ? sayiYaz(t.adet) + " adet" : "", t.kg ? sayiYaz(t.kg) + " KG" : ""].filter(Boolean).join(" · ");
}
const tumKalemler = faturalar => faturalar.flatMap(f => f.kalemler || []);

function urunAdi(b) {
  b = String(b == null ? "" : b).trim();
  if (!b) return "";
  const a = urunler[b];
  if (a !== undefined && a !== "") return a;
  const c = urunler[barkodCoz(b)];
  return c === undefined ? "" : c;
}

// EAN-8 / UPC-A / EAN-13 sağlama hanesi; bozuk kamera okumalarını eler. Diğer biçimlerde hep true.
/* KAYITSIZ KALEM: listede olmayan barkod; adını personel yazar (k.urun), faturada "KAYITSIZ" işaretiyle görünür.
   Ürün sonradan listeye girerse işaret kendiliğinden kalkar ve listedeki ad gösterilir. */
function kalemAdi(k, sube) { return (k.kayitsiz ? subeUrunAdi(k.barkod, sube) || k.urun : k.urun || subeUrunAdi(k.barkod, sube)) || altAd(k.barkod) || (kayitsizBildirimi(k.barkod) || {}).not || ""; }
function kalemKayitsiz(k, sube) { return !(k.urun || subeUrunAdi(k.barkod, sube)) || (!!k.kayitsiz && !subeUrunAdi(k.barkod, sube)); }
// Aynı barkod için fotoğraflı "Ürün Bildir" kaydı (yalnız yöneticide yüklüdür): adı ve fotoğrafı faturada da gösterilir.
function kayitsizBildirimi(b) { return kayitsizlar.find(x => x.barkod === b && x.not) || kayitsizlar.find(x => x.barkod === b); }
function okutulanKg(b, ad, kalem) { return kgMi(b, urunAdi(b) || ad || (kalem && kalem.urun)); }
// Elle yazılan ürün adı: büyük harf, Türkçe karaktersiz (ürün listesindeki ve Excel'deki yazımla aynı).
function urunAdiSade(v) {
  const t = String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, 120);
  return typeof buyukAd === "function" ? buyukAd(t) : t;
}
/* RENKLİ / AŞAĞI KAT ÜRÜNLERİ (bolumler.js doldurur): barkod → {ad, renk, ortak, yeniBarkod...}. renk: o barkodun rengi/modeli; ortak: bütün renk ve modeller aynı barkod. */
let altKat = {};
function altAd(b) { const x = altKat[b]; return x ? x.ad + (x.renk ? " " + x.renk : "") : ""; }
function renkDigerleri(b) {   // aynı ürünün öteki renkleri (barkodu değişmiş eskiler sayılmaz)
  const x = altKat[b];
  return x ? Object.keys(altKat).filter(k => k !== b && altKat[k].ad === x.ad && altKat[k].renk && !altKat[k].yeniBarkod) : [];
}
function renkEtiketi(b) { const x = altKat[b]; return x && x.renk ? '<span class="renk-etiket">🎨 ' + esc(x.renk) + '</span>' : ""; }
function renkUyarisi(b) {
  const x = altKat[b];
  if (!x) return "";
  const diger = [...new Set(renkDigerleri(b).map(k => altKat[k].renk))].filter(r => r !== x.renk);
  return (x.yeniBarkod ? '<div class="renk-uyari">⚠️ Bu ürünün barkodu değişti. Yeni barkodu: <b>' + esc(x.yeniBarkod) + '</b></div>' : "") +
    (x.renk ? '<div class="renk-buyuk">🎨 ' + esc(x.renk) + '</div>' : x.ortak ? '<div class="renk-uyari">🎨 Bütün renk ve modelleri bu barkod</div>' : "") +
    (x.renk && diger.length ? '<div class="renk-uyari">Diğer renk / modellerinin barkodu ayrı: ' + esc(diger.join(", ")) + '. Elinizdeki ' + esc(x.renk) + ' mı?</div>' : "");
}
const KAYITSIZ_ISARET = '<span class="kayitsiz-isaret">⚠️ KAYITSIZ</span>';
function kayitsizAdSor(b, eski) {   // null: vazgeçildi, "": adı bilinmiyor
  const v = prompt(b + " ürün listesinde yok.\nÜrünün adını yazın (bilmiyorsanız boş bırakın):", eski || "");
  return v === null ? null : urunAdiSade(v);
}
function barkodSagMi(b) {
  if (!/^\d+$/.test(b) || ![8, 12, 13].includes(b.length)) return true;
  let t = 0;
  for (let i = 0; i < b.length - 1; i++) t += ((b.length - 1 - i) % 2 === 1 ? 3 : 1) * Number(b[i]);
  return (10 - (t % 10)) % 10 === Number(b[b.length - 1]);
}

// Aramada büyük/küçük harf ve Türkçe karakter farkı sayılmaz: "rize", "RİZE" ve "RIZE" aynı ürünü bulur.
const ARAMA_HARF = { "ı": "i", "ğ": "g", "ü": "u", "ş": "s", "ö": "o", "ç": "c", "â": "a", "î": "i", "û": "u", "\u0307": "" };
function aramaSade(s) { return String(s == null ? "" : s).toLocaleLowerCase("tr-TR").replace(/[ığüşöçâîû\u0307]/g, h => ARAMA_HARF[h]); }
const kucukAdOnbellek = new Map();
function kucukHarf(s) {
  let k = kucukAdOnbellek.get(s);
  if (k === undefined) { k = aramaSade(s); kucukAdOnbellek.set(s, k); }
  return k;
}

// Boşlukla ayrılan her kelime ürün adında ya da barkodda geçmeli.
function urunBulListe(q, limit) {
  const kel = aramaSade(q).split(/\s+/).filter(Boolean);
  const out = [];
  if (!kel.length) return out;
  for (const b in urunler) {
    const ad = kucukHarf(urunler[b]);
    if (kel.every(k => ad.includes(k) || b.includes(k))) {
      out.push([b, urunler[b]]);
      if (out.length >= limit) break;
    }
  }
  return out;
}

let oneriZamanlayici = null;
function urunOnerileriCiz(q) {
  const el = $("urunOneriler");
  if (!el) return;
  if (q.length < 2) { el.innerHTML = ""; return; }
  const r = urunBulListe(q, 8);
  el.innerHTML = r.length
    ? r.map(([b, a]) => '<button type="button" class="oneri" data-b="' + esc(b) + '" onclick="urunOneriSec(this.dataset.b)"><b>' + esc(a) + '</b><span>' + esc(barkodGoster(b)) + '</span></button>').join("")
    : '<div class="oneri-bos">Eşleşen ürün yok</div>';
}

function urunOneriSec(b) {
  $("barkodGiris").value = b;
  $("urunOneriler").innerHTML = "";
  barkodOnizlemeGuncelle();
  $("adet").focus();
  $("adet").select();
}

// Enter: yazılan ürün adıysa ilk öneriyi seçer (true), değilse normal ekleme akışına bırakır (false).
function urunOneriEnter() {
  const v = ($("barkodGiris").value || "").trim();
  if (!v || urunler[barkodCoz(v)] !== undefined || /^\d+$/.test(v)) return false;
  const r = urunBulListe(v, 2);
  if (!r.length) return false;
  if (r.length === 1) { urunOneriSec(r[0][0]); return true; }
  // Birden fazla çeşit var: otomatik seçme, listeyi hemen göster ve kullanıcıya bırak.
  clearTimeout(oneriZamanlayici);
  urunOnerileriCiz(v);
  return true;
}

let urunAraZamanlayici = null;
function urunListesiCizGecikmeli() {
  clearTimeout(urunAraZamanlayici);
  urunAraZamanlayici = setTimeout(urunListesiCiz, 150);
}

function surekliOdakDene(sel) {
  setTimeout(() => {
    try {
      const v = document.querySelector(sel + " video");
      const t = v && v.srcObject && v.srcObject.getVideoTracks()[0];
      if (t) t.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
      // 2x düğmesi yalnızca kamera yakınlaştırmayı destekliyorsa çıkar; son seçim hatırlanır.
      const z = sel === "#reader" && t && t.getCapabilities && t.getCapabilities().zoom;
      if (z && z.max >= 2) {
        $("btnZoom").style.display = "block";
        zoomUygula(Depo.oku("zumrut_zoom", false));
      }
    } catch (e) {}
  }, 800);
}

// Yakından netlenemeyen kameralarda telefonu uzakta tutup barkodu büyük görmek için.
async function zoomUygula(acik) {
  try {
    const t = document.querySelector("#reader video").srcObject.getVideoTracks()[0];
    await t.applyConstraints({ advanced: [{ zoom: acik ? 2 : Math.max(1, t.getCapabilities().zoom.min) }] });
    if (kameraOkuyucu) kameraOkuyucu.zoomIlk = 0;   // otomatik yakınlaştırma bundan sonra kullanıcının seçtiği duruma döner
    $("btnZoom").dataset.acik = acik ? "1" : "";
    $("btnZoom").innerText = acik ? "🔍 2x: Açık" : "🔍 2x Yakınlaştır";
  } catch (e) {}
}
function zoomDegistir() {
  const acik = !$("btnZoom").dataset.acik;
  Depo.yaz("zumrut_zoom", acik);
  zoomUygula(acik);
}

function barkodOnizlemeGuncelle() {
  const el = $("barkodOnizleme");
  if (!el) return;
  const ham = ($("barkodGiris")?.value || "").trim();
  const b = barkodCoz(ham);
  clearTimeout(oneriZamanlayici);
  if ($("adetEtiket")) $("adetEtiket").textContent = ham && kgMi(b) ? "KG" : "Adet";
  if (!ham) { el.textContent = ""; el.className = "barkod-preview"; urunOnerileriCiz(""); return; }
  const adi = urunAdi(b);
  if (adi) {
    urunOnerileriCiz("");
    el.textContent = "✅ " + adi + (kgMi(b) ? " · KG ile sayılır" : "");
    el.className = "barkod-preview found";
  } else {
    oneriZamanlayici = setTimeout(() => urunOnerileriCiz(ham), 120);
    el.textContent = "⚠️ Ürün listesinde kayıtlı değil (kayıtsız barkod olarak eklenecek)";
    el.className = "barkod-preview missing";
  }
}

async function kameraDegistir() {
  kameraAcik ? await kameraKapat() : kameraAc();
}

async function siradakiKamerayaGec() {
  const o = kameraOkuyucu;
  if (!o) return;
  try { await o.siradakiKamera(); } catch (e) {}
  await kameraKapat();
  kameraAc();
}

let qrModu = false;
async function qrModuDegistir() {
  qrModu = !qrModu;
  $("btnQr").innerText = qrModu ? "📊 Barkoda Dön" : "🔳 QR Kod Oku";
  await kameraKapat();
  kameraAc();
}

// QR kodun içindeki ürün barkodu: yalnız rakam ya da GS1 (01) alanı. Ürün barkodu yoksa boş döner.
function qrdanBarkod(m) {
  m = String(m || "").trim();
  if (/^\d{8,14}$/.test(m)) return m;
  const g = m.match(/\/01\/(\d{14})(?!\d)/) || m.match(/^(?:\]Q3)?\u001d?\(?01\)?(\d{14})/);
  return g ? g[1].replace(/^0(?=\d{13}$)/, "") : "";
}

function kameraAc() {
  if (kameraOkuyucu) return;
  const okuyucu = kameraOkuyucu = new BarkodOkuyucu("reader");
  const okundu = text => {
    const ham = qrModu ? qrdanBarkod(text) : String(text == null ? "" : text);
    if (qrModu && !ham) {
      if (Date.now() - sonOkunanZaman > 3000) {
        sonOkunanZaman = Date.now();
        bip(true);
        uyari("Bu QR kodda ürün barkodu yok", true);
      }
      return;
    }
    text = barkodCoz(ham);   // boşluk/görünmez karakter temizlenir, sıfır ve UPC farkları listeye göre giderilir
    if (!text) return;
    const n = Date.now();
    const bekleme = hizliTarama ? 1800 : 3000;
    if (kilit || kayitSuruyor) return;
    // Aynı ürün kameranın önünde durdukça yeniden sayılmaz. Ürün çekilince okuyucu "cekildi" der ve aynı barkod hemen okunur;
    // çekildiği anlaşılamazsa eskisi gibi süre dolunca okunur.
    if (text === sonOkunan && n - sonOkunanZaman < bekleme) { sonOkunanZaman = n; return; }
    kilit = true;
    sonOkunan = text;
    sonOkunanZaman = n;
    sonOkunanDurum = { ham: barkodTemizle(ham), bulundu: urunAdi(text) !== "" };
    urunDurumuGuncelle();

    if (!$("faturaBaslik").value.trim()) {
      uyari("⚠️ Önce Fatura / İrsaliye adını yazın!", true);
      bip(true);
      setTimeout(() => { kilit = false; }, 1400);
      return;
    }

    // Hızlı mod: listedeki ürün otomatik +1 eklenir; listede olmayan ürün için adet/bildirim penceresi açılır.
    // (Ürün listesi hiç yoksa eski davranış: her barkod otomatik eklenir.)
    if (hizliTarama && !kgMi(text) && (urunAdi(text) !== "" || !Object.keys(urunler).length)) {   // KG üründe ağırlık hep sorulur
      $("barkodGiris").value = text;
      $("adet").value = 1;
      $("elde").value = "";
      const ad = urunAdi(text);
      const ok = kalemEkle(true);
      if (ok) {
        bip();
        if (navigator.vibrate) navigator.vibrate(100);
        uyari("⚡ +1 EKLENDİ: " + text + (ad ? "\n" + ad : "\n(Listede bulunamadı)") + (altKat[text] && altKat[text].renk ? "\n🎨 " + altKat[text].renk : ""));
      }
      setTimeout(() => { kilit = false; }, 250);
      return;
    }

    adetSor(text);
  };
  okuyucu.start(okundu, { listede: t => urunAdi(barkodCoz(t)) !== "", liste: () => Object.keys(urunler), beklet: () => kilit, cekildi: () => { sonOkunan = ""; }, qr: qrModu }).then(acildi => {
    if (!acildi) return;
    kameraAcik = true;
    $("btnKamera").innerText = "⏹️ Kamerayı Durdur";
    $("btnKamera").className = "btn btn-gray";
    $("btnFener").style.display = "block";
    surekliOdakDene("#reader");
    okuyucu.arkaKameralar().then(l => { if (kameraOkuyucu === okuyucu && l.length > 1) $("btnKameraSec").style.display = ""; }).catch(() => {});
  }).catch(e => {
    if (kameraOkuyucu === okuyucu) kameraOkuyucu = null;
    alert("Kamera açılamadı: " + e);
  });
}

/* Okutulan ürün için sorular tek pencerede sırayla gelir; ekranı kaydırmak gerekmez.
   1: barkod doğru mu, (listede yoksa) ürünün adı, 2: fatura sıra no (ürün listede varsa sırası bellidir, sorulmaz), 3: miktar. Sonra listeye eklenir. */
// Listedeki kalemlerin yazılacağı şube: düzenlenen faturada kendi şubesi, yenisinde ekrandaki seçim
const kayitSubesi = () => duzenlenenFaturaId && tumFaturalar[duzenlenenFaturaId] ? faturaSubeId(tumFaturalar[duzenlenenFaturaId]) : aktifSayimSubesi();
function adetSor(b) {
  bekleyenBarkod = b;
  modalFotoData = "";
  modalAdSoruldu = false;
  bekleyenAd = altAd(b) || null;   // aşağı katta kaydedildiyse adı bellidir, sorulmaz
  $("modalBarkod").innerText = b;
  $("modalRenk").innerHTML = renkUyarisi(b);
  $("modalUrun").innerText = urunAdi(b) || (altKat[b] ? altKat[b].ad + " (kayıtsız)" : "Kayıtsız barkod");
  $("modalUrun").className = "modal-urun" + (urunAdi(b) ? "" : " yok");
  $("okunduUyari").style.display = "none";   // önceki ürünün bildirimi soruyu kapatmasın
  $("adetModal").style.display = "flex";
  adimGit(1);
  bip();
  if (navigator.vibrate) navigator.vibrate(150);
}

function adimGit(n) {
  const b = bekleyenBarkod, m = aktifKalemler.find(x => x.barkod === b), kg = okutulanKg(b, bekleyenAd, m);
  // Liste hiç yüklenmediyse her barkod "kayıtsız" görünür: ad sorulmaz.
  const adSor = n === 2 && bekleyenAd === null && !urunAdi(b) && !(m && m.urun) && Object.keys(urunler).length > 0;
  if (n === 2 && m && !adSor) n = 3;
  $("adimAd").style.display = adSor ? "block" : "none";
  [1, 2, 3].forEach(i => {
    $("adim" + i).style.display = i === n && !adSor ? "block" : "none";
    $("adimCubuk" + i).className = i <= n - (adSor ? 1 : 0) ? "dolu" : "";
  });
  if (adSor) {
    $("modalSoru").innerText = "Ürünün adı ne?";
    $("modalMevcut").innerText = "Bu ürün listede yok. Faturaya yazdığınız adla, KAYITSIZ olarak eklenir ve yöneticiye bildirilir.";
    modalAdSoruldu = true;
    $("btnModalFoto").innerText = modalFotoData ? "✅ Fotoğraf eklendi (değiştir)" : "📸 Fotoğraf ekle";
    $("modalAd").value = "";
    $("modalAd").focus();
    return;
  }
  $("modalSoru").innerText = n === 1 ? "Barkod doğru mu?" : n === 2 ? "Fatura sıra no kaç?" : kg ? "Kaç KG? (örnek: 1,5)" : "Kaç adet?";
  $("modalMevcut").innerText = m && n !== 2 ? "Listede #" + m.sira + " sırada " + miktarYaz(m) + (kg ? "" : " adet") + " var, üzerine eklenir." : "";
  if (n === 1) return;
  const g = $(n === 2 ? "modalSira" : "modalAdet");
  if (n === 2) { g.value = parseInt($("siraNo").value, 10) || (aktifKalemler.length + 1); g.dataset.uyarilan = ""; }
  else {
    g.inputMode = $("modalElde").inputMode = kg ? "decimal" : "numeric"; g.value = kg ? "" : 1;
    $("modalElde").value = m && eldeVar(m) ? String(m.elde).replace(".", ",") : "";
    $("modalEldeSoru").innerText = "🏬 " + subeAdi(kayitSubesi()) + ": gelmeden önce elimizde kaç " + (kg ? "KG" : "adet") + " var?";
  }
  g.focus();   // dokunuşla aynı anda odaklanmalı, yoksa iPhone klavyeyi açmaz
  g.select();
}

function adimAdOnayla(bilinmiyor) {
  const v = bilinmiyor ? "" : urunAdiSade($("modalAd").value);
  if (!bilinmiyor && v.length < 2) { $("modalMevcut").innerText = "⚠️ Ürünün üstünde yazan adı yazın."; $("modalAd").focus(); return; }
  bekleyenAd = v;
  $("modalUrun").innerText = v ? v + " (kayıtsız)" : "Kayıtsız barkod";
  adimGit(2);
}

function adimSiraOnayla() {
  const g = $("modalSira"), v = g.value.trim();
  if (!/^[1-9]\d{0,5}$/.test(v)) { $("modalMevcut").innerText = "⚠️ Faturadaki sıra numarasını yazın (1, 2, 3...)."; g.focus(); return; }
  const x = aktifKalemler.find(k => String(k.sira) === v);
  if (x && g.dataset.uyarilan !== v) {   // ikinci basışta kabul edilir
    g.dataset.uyarilan = v;
    $("modalMevcut").innerText = "⚠️ #" + v + " sırada zaten " + (kalemAdi(x) || x.barkod) + " var. Doğruysa yine Devam'a basın.";
    g.focus();
    g.select();
    return;
  }
  $("siraNo").value = v;
  adimGit(3);
}

function adetModalKapat() {
  $("adetModal").style.display = "none";
  bekleyenBarkod = "";
  bekleyenAd = null;
  if (document.activeElement) document.activeElement.blur();   // klavye kapansın, kamera görünsün
  sonOkunanZaman = Date.now();
  kilit = false;
}

function adetOnayla() {
  const b = bekleyenBarkod, ad = bekleyenAd || "", kg = okutulanKg(b, ad, aktifKalemler.find(x => x.barkod === b)), a = miktarCoz($("modalAdet").value, kg);
  if (!b) return;
  if (a === null) { $("modalMevcut").innerText = "⚠️ " + miktarUyari(kg); $("modalAdet").focus(); return; }
  if (eldeCoz($("modalElde").value, kg) === null) { $("modalMevcut").innerText = "⚠️ " + eldeUyari(kg); $("modalElde").focus(); return; }
  $("barkodGiris").value = b;
  $("adet").value = a;
  $("elde").value = $("modalElde").value;
  const ok = kalemEkle(true, ad);
  const s = (aktifKalemler.find(x => x.barkod === b) || {}).sira;
  if (ok && modalAdSoruldu && (ad || modalFotoData)) modaldanBildir(b, ad, modalFotoData);
  adetModalKapat();
  if (ok) {
    bip();
    uyari("✅ #" + s + " EKLENDİ: " + (urunAdi(b) || ad || b) + " × " + sayiYaz(a) + (kg ? " KG" : "") + "\nSıradaki barkodu okutun");
  }
}

function adetIptal() {
  $("barkodGiris").value = "";
  barkodOnizlemeGuncelle();
  adetModalKapat();
  sonOkunan = "";   // aynı barkod hemen yeniden okutulabilsin
  kilit = true;
  setTimeout(() => { kilit = false; }, 700);
  uyari("Eklenmedi. Barkodu yeniden okutun");
}

async function kameraKapat() {
  if (kameraOkuyucu) {
    try { await kameraOkuyucu.stop(); kameraOkuyucu.clear(); } catch (e) {}
  }
  kameraOkuyucu = null;
  kameraAcik = false;
  fenerAcik = false;
  if ($("btnKamera")) {
    $("btnKamera").innerText = "📷 Kamerayı Başlat";
    $("btnKamera").className = "btn btn-primary";
  }
  if ($("btnFener")) $("btnFener").style.display = "none";
  if ($("btnZoom")) $("btnZoom").style.display = "none";
  if ($("btnKameraSec")) $("btnKameraSec").style.display = "none";
}

async function fenerDegistir() {
  try {
    const v = document.querySelector("#reader video");
    const t = v.srcObject.getVideoTracks()[0];
    fenerAcik = !fenerAcik;
    await t.applyConstraints({ advanced: [{ torch: fenerAcik }] });
    $("btnFener").innerText = fenerAcik ? "🔦 Fener: Açık" : "🔦 Fener";
  } catch (e) {
    fenerAcik = false;
    alert("Bu cihaz veya tarayıcı fener kontrolünü desteklemiyor.");
  }
}

/* KALEM EKLEME VE YERİNDE ADET DÜZENLEME */
// ad: listede olmayan barkod için personelin yazdığı ürün adı. Elle eklemede burada sorulur.
function kalemEkle(auto, ad) {
  if (kayitSuruyor) { uyari("⏳ Fatura kaydediliyor, biraz bekleyin", true); return false; }
  if (!$("faturaBaslik").value.trim()) {
    uyari("⚠️ Önce Fatura / İrsaliye adını yazın!", true);
    if (!auto) alert("Önce Fatura / İrsaliye adını yazın!");
    return false;
  }
  const b = barkodCoz($("barkodGiris").value);
  if (!b) { alert("Lütfen barkod okutun veya yazın!"); return false; }
  const m = aktifKalemler.find(x => x.barkod === b), kayitsiz = !urunAdi(b) && Object.keys(urunler).length > 0;
  if (!auto && kayitsiz && !(m && m.urun)) {
    ad = altAd(b) || kayitsizAdSor(b);
    if (ad === null) return false;
  }
  const kg = okutulanKg(b, ad, m), a = miktarCoz($("adet").value || (kg ? "" : 1), kg);
  if (a === null) { alert(miktarUyari(kg)); $("adet").focus(); return false; }
  const elde = eldeCoz($("elde").value, kg);
  if (elde === null) { alert(eldeUyari(kg)); $("elde").focus(); return false; }
  sonOkunanDurum = { ham: barkodTemizle($("barkodGiris").value), bulundu: urunAdi(b) !== "" };
  urunDurumuGuncelle();

  if (m) {
    m.adet = Math.round((m.adet + a) * 1000) / 1000;
    m.birim = kg ? "KG" : "Adet";
    if (elde !== undefined) m.elde = elde;
    if (kayitsiz && ad) { m.urun = ad; m.kayitsiz = true; }
    m.saat = new Date().toLocaleTimeString("tr-TR");
  } else {
    const s = parseInt($("siraNo").value, 10) || (aktifKalemler.length + 1);
    aktifKalemler.push(Object.assign({ sira: s, barkod: b, adet: a, birim: kg ? "KG" : "Adet", saat: new Date().toLocaleTimeString("tr-TR") },
      kayitsiz ? { urun: ad || "", kayitsiz: true } : null, elde === undefined ? null : { elde }));
    $("siraNo").value = s + 1;
  }
  $("barkodGiris").value = "";
  $("adet").value = 1;
  $("elde").value = "";
  barkodOnizlemeGuncelle();
  tabloCiz();
  taslakKaydet();
  portalOzetCiz();
  return true;
}

function kalemAdetDegistir(i, delta) {
  const k = aktifKalemler[i];
  if (!k) return;
  const yeni = Math.round(((+k.adet || 0) + delta) * 1000) / 1000;
  if (yeni <= 0) {
    if (kalemKg(k) && +k.adet !== 1) { kalemAdetSor(i); return; }   // 0,5 KG'de "−": silmek yerine ağırlık sorulur
    kalemSil(i);
    return;
  }
  k.adet = yeni;
  k.saat = new Date().toLocaleTimeString("tr-TR");
  tabloCiz();
  taslakKaydet();
  portalOzetCiz();
}

function kalemAdetSor(i) {
  const k = aktifKalemler[i];
  if (!k) return;
  const kg = kalemKg(k), v = prompt((kalemAdi(k) || k.barkod) + (kg ? " için yeni KG:" : " için yeni adet:"), String(k.adet).replace(".", ","));
  if (v === null) return;
  const n = miktarCoz(v, kg);
  if (n === null) { alert(miktarUyari(kg)); return; }
  k.adet = n;
  k.saat = new Date().toLocaleTimeString("tr-TR");
  tabloCiz();
  taslakKaydet();
  portalOzetCiz();
}

// Yanlış okunan barkodu satırı silmeden düzeltir; adet korunur, ürün adı yeni barkoda göre listeden gelir.
function kalemBarkodDuzenle(i) {
  const k = aktifKalemler[i];
  if (!k) return;
  const girilen = prompt("Doğru barkodu yazın (eski: " + k.barkod + "):", k.barkod);
  if (girilen === null) return;
  const yeni = barkodCoz(girilen.trim());
  if (!yeni || !gecerliBarkod(yeni)) { alert("Geçerli bir barkod girin (boşluk veya / içeremez, en fazla 64 karakter)."); return; }
  if (yeni === k.barkod) return;
  const ad = urunler[yeni];
  const yazilan = ad === undefined ? altAd(yeni) || kayitsizAdSor(yeni, k.kayitsiz ? k.urun : "") : "";
  if (yazilan === null) return;
  // Yeni ürünün birimi farklıysa eski miktar anlamsızdır (3 adet, 3 KG değildir): yeniden sorulur.
  const kg = kgMi(yeni, yazilan);
  let adet = +k.adet || 0;
  if (kg !== kalemKg(k)) {
    const v = prompt((ad || yeni) + (kg ? " KG ile sayılır. Kaç KG?" : " adet ile sayılır. Kaç adet?"), "");
    if (v === null) return;
    adet = miktarCoz(v, kg);
    if (adet === null) { alert(miktarUyari(kg)); return; }
  }
  const baska = aktifKalemler.findIndex((x, j) => j !== i && x.barkod === yeni);
  if (baska >= 0) {
    if (!confirm(yeni + " zaten listede (" + miktarYaz(aktifKalemler[baska]) + "). İki satır birleştirilsin mi?")) return;
    aktifKalemler[baska].adet = Math.round(((+aktifKalemler[baska].adet || 0) + adet) * 1000) / 1000;
    aktifKalemler[baska].birim = kg ? "KG" : "Adet";
    if (!eldeVar(aktifKalemler[baska]) && eldeVar(k) && kg === kalemKg(k)) aktifKalemler[baska].elde = k.elde;
    aktifKalemler[baska].saat = new Date().toLocaleTimeString("tr-TR");
    aktifKalemler.splice(i, 1);
  } else {
    if (kg !== kalemKg(k)) delete k.elde;   // birim değişti, elimizdeki miktar yeniden yazılır
    k.barkod = yeni;
    delete k.urun;   // eski ürünün adı yeni barkodda kalmasın
    delete k.kayitsiz;
    if (ad === undefined) { k.urun = yazilan; k.kayitsiz = true; }
    k.adet = adet;
    k.birim = kg ? "KG" : "Adet";
    k.saat = new Date().toLocaleTimeString("tr-TR");
  }
  tabloCiz();
  taslakKaydet();
  portalOzetCiz();
  uyari("✏️ Barkod düzeltildi: " + yeni + (ad || yazilan ? "\n" + (ad || yazilan) : ""));
}

function kalemAdDuzenle(i) {
  const k = aktifKalemler[i];
  if (!k || urunAdi(k.barkod)) return;
  const v = kayitsizAdSor(barkodGoster(k.barkod), k.urun);
  if (v === null) return;
  k.urun = v;
  k.kayitsiz = true;
  tabloCiz();
  taslakKaydet();
}

function kalemSil(i) {
  const k = aktifKalemler[i];
  if (!k || !confirm((kalemAdi(k) || k.barkod) + " satırı silinsin mi?")) return;
  aktifKalemler.splice(i, 1);
  tabloCiz();
  taslakKaydet();
  portalOzetCiz();
}

function tabloCiz() {
  $("kalemTablosu").innerHTML = aktifKalemler.map((k, i) => ({ k, i })).reverse().map(x =>
    '<tr' + (kalemKayitsiz(x.k) && Object.keys(urunler).length ? ' class="kayitsiz-tr"' : "") + '>' +
      '<td><span class="badge">#' + esc(x.k.sira) + '</span></td>' +
      '<td>' + (urunAdi(x.k.barkod) || !kalemKayitsiz(x.k) ? '<span class="kalem-ad">' + esc(urunAdi(x.k.barkod) || kalemAdi(x.k)) + '</span>' + renkEtiketi(x.k.barkod)
        : KAYITSIZ_ISARET + '<button type="button" class="kalem-ad yok" onclick="kalemAdDuzenle(' + x.i + ')">' + (kalemAdi(x.k) ? esc(kalemAdi(x.k)) : "Ürün adını yazın") + ' ✏️</button>') +
        '<span class="kalem-barkod">' + esc(barkodGoster(x.k.barkod)) + '</span> <button type="button" class="qty-btn barkod-duzelt" onclick="kalemBarkodDuzenle(' + x.i + ')" title="Barkodu düzelt" aria-label="Barkodu düzelt">✏️</button>' +
        '<button type="button" class="elde-dugme' + (eldeVar(x.k) ? "" : " yok") + '" onclick="kalemEldeSor(' + x.i + ')">' + (eldeVar(x.k) ? '🏬 Elimizde: <b>' + esc(eldeYaz(x.k)) + '</b>' : '🏬 Elimizde kaç var?') + ' ✏️</button></td>' +
      '<td>' +
        '<div class="qty-control">' +
          '<button type="button" class="qty-btn" onclick="kalemAdetDegistir(' + x.i + ',-1)" title="1 azalt">−</button>' +
          '<span class="badge-qty qty-val" onclick="kalemAdetSor(' + x.i + ')" title="Elle miktar girmek için tıklayın">' + esc(miktarYaz(x.k)) + '</span>' +
          '<button type="button" class="qty-btn" onclick="kalemAdetDegistir(' + x.i + ',1)" title="1 artır">+</button>' +
        '</div>' +
      '</td>' +
      '<td><button class="btn-del" onclick="kalemSil(' + x.i + ')">Sil</button></td>' +
    '</tr>'
  ).join("");
  if (aktifKalemler.length) kayitSonucuGizle();
  $("kalemSayac").innerText = aktifKalemler.length;
  $("toplamAdet").innerText = toplamYaz(aktifKalemler);
}

/* TASLAK VE DÜZENLEME DURUMU */
function duzenlemeDurumTemizle() {
  duzenlenenFaturaId = "";
  duzenlenenFaturaOwnerUid = "";
  duzenlenenFaturaPersonel = "";
  duzenlenenSurum = 0;
  duzenlemeNo = "";
  if ($("duzenlemeBilgi")) $("duzenlemeBilgi").style.display = "none";
}

function duzenlemeIptal() {
  if (aktifKalemler.length && !confirm("Düzenleme bırakılsın ve aktif liste temizlensin mi?")) return;
  duzenlemeDurumTemizle();
  aktifKalemler = [];
  $("faturaBaslik").value = "";
  $("siraNo").value = 1;
  $("barkodGiris").value = "";
  barkodOnizlemeGuncelle();
  tabloCiz();
  portalOzetCiz();
}

function faturayiDuzenlemeyeYukle(id) {
  const f = tumFaturalar[id];
  if (!f) return;
  if (kayitSuruyor) { alert("Önceki fatura hâlâ kaydediliyor. Bitince tekrar deneyin."); return; }
  if (f.tur === "manav") { alert("Manav faturası burada düzenlenemez. Yanlışsa silip Manav Mal Alım'dan yeniden girin."); return; }
  if (aktifKullanici.rol !== "admin" && !izinVar("faturaDuzenle")) { alert("Kayıtlı faturayı düzenleme yetkiniz yok."); return; }
  if (aktifKalemler.length && !confirm("Aktif sayım listesinde kaydedilmemiş kalemler var. Seçili faturayı düzenlemek için üzerlerine yazılsın mı?")) return;
  duzenlenenFaturaId = id;
  sayimListesiniAc();
  duzenlenenFaturaOwnerUid = f.ownerUid || aktifKullanici.id;
  duzenlenenFaturaPersonel = f.personel || aktifKullanici.ad;
  $("faturaBaslik").value = f.baslik || "";
  duzenlenenSurum = zamanMs(f.updatedAt);
  duzenlemeNo = "";
  // Kalemin tanınmayan alanları da korunur (yeni sürümlerin eklediği bilgiler düzenlemede silinmesin).
  aktifKalemler = (f.kalemler || []).map((k, idx) => Object.assign({}, k, {
    sira: k.sira || (idx + 1),
    barkod: k.barkod || "",
    adet: +k.adet > 0 ? +k.adet : 1,
    birim: kalemKg(k) ? "KG" : "Adet",
    saat: k.saat || ""
  }));
  const maxSira = aktifKalemler.reduce((m, k) => Math.max(m, +k.sira || 0), 0);
  $("siraNo").value = maxSira + 1;
  if ($("duzenlemeMetin")) {
    $("duzenlemeMetin").innerText = "✏️ Kayıtlı fatura düzenleniyor: " + (f.baslik || "") + " (" + (f.personel || "") + ")";
  }
  if ($("duzenlemeBilgi")) $("duzenlemeBilgi").style.display = "flex";
  tabloCiz();
  portalBolumAc("sayim", "aktif");
  uyari("✏️ Fatura düzenleme için yüklendi");
}

function taslakKaydet() {
  if (!aktifKullanici || duzenlenenFaturaId) return;
  const uid = aktifKullanici.id;   // yazma gecikmeli: bu arada kullanıcı değişirse taslak başkasına yazılmasın
  const t = { baslik: $("faturaBaslik").value, kalemler: aktifKalemler, sira: $("siraNo").value, subeId: aktifSayimSubesi() };
  Depo.yaz("zumrut_taslak_" + aktifKullanici.id, t);
  clearTimeout(taslakKaydet.timer);
  taslakKaydet.timer = setTimeout(() => {
    if (!aktifKullanici || aktifKullanici.id !== uid) return;
    db.collection("drafts").doc(uid)
      .set(Object.assign({}, t, { updatedAt: firebase.firestore.FieldValue.serverTimestamp() }))
      .catch(e => console.error("Taslak kaydedilemedi", e));
  }, 500);
}

async function taslakYukle() {
  let t = null;
  try {
    const s = await db.collection("drafts").doc(aktifKullanici.id).get();
    if (s.exists) t = s.data();
  } catch (e) {}
  if (!t) t = Depo.oku("zumrut_taslak_" + aktifKullanici.id, null);
  // Başka şubeye ait taslak şubeye bağlı yöneticiye gösterilmez.
  if (t && t.subeId && !subeSecebilir() && t.subeId !== aktifKullanici.subeId) t = null;
  if (t && t.subeId && subeSecebilir() && $("sayimSube") && SUBE_IDLERI.includes(t.subeId)) $("sayimSube").value = t.subeId;
  if (tumSube()) sayimListesiniAc();   // personelde liste Mal Alım'a girince açılır
  aktifKalemler = (t && t.kalemler) || [];
  $("faturaBaslik").value = (t && t.baslik) || "";
  $("siraNo").value = (t && t.sira) || (aktifKalemler.length + 1);
  tabloCiz();
  if (aktifKalemler.length) uyari("📝 Yarım kalan sayımınız geri yüklendi (" + aktifKalemler.length + " kalem)");
}

async function taslakTemizle() {
  if (aktifKalemler.length && !confirm("Listedeki tüm kalemler silinecek. Emin misiniz?")) return;
  duzenlemeDurumTemizle();
  aktifKalemler = [];
  $("faturaBaslik").value = "";
  $("siraNo").value = 1;
  $("barkodGiris").value = "";
  barkodOnizlemeGuncelle();
  Depo.sil("zumrut_taslak_" + aktifKullanici.id);
  clearTimeout(taslakKaydet.timer);
  db.collection("drafts").doc(aktifKullanici.id).delete().catch(e => console.error("Taslak silinemedi", e));   // internet yokken ekran beklemesin
  tabloCiz();
  portalOzetCiz();
}

function zamanMs(t) { return t && typeof t.toMillis === "function" ? t.toMillis() : t && typeof t.seconds === "number" ? t.seconds * 1000 : 0; }

/* İNTERNETSİZ KAYIT. Yeni fatura önce bu cihaza yazılır, sunucu onaylayınca silinir. Kimliği baştan belli olduğundan
   kaç kez gönderilirse gönderilsin tek fatura oluşur. */
const bekleyenAnahtar = uid => "zumrut_bekleyen_" + uid;
function bekleyenYaz(uid, id, payload) {
  const l = Depo.oku(bekleyenAnahtar(uid), []).filter(x => x.id !== id);
  if (payload) l.push({ id, payload });
  try { l.length ? Depo.yaz(bekleyenAnahtar(uid), l) : Depo.sil(bekleyenAnahtar(uid)); } catch (e) { return false; }   // hafıza dolu / gizli sekme
  bekleyenCiz();
  return true;
}
function bekleyenCiz() {
  const el = $("bekleyenBilgi");
  if (!el || !aktifKullanici) return;
  const l = Depo.oku(bekleyenAnahtar(aktifKullanici.id), []).filter(x => !gonderilenler.has(x.id));
  el.style.display = l.length ? "block" : "none";
  el.innerText = l.length ? "📴 İnternet bekleyen fatura: " + l.map(x => "'" + x.payload.baslik + "'").join(", ") + ". İnternet gelince kendiliğinden gönderilecek, yeniden girmeyin." : "";
}
const gonderilenler = new Set();   // şu anda yanıtı beklenen kayıtlar (henüz "bekliyor" sayılmaz)
function zamanDamgali(p) {
  const z = firebase.firestore.FieldValue.serverTimestamp();
  return Object.assign({}, p, { createdAt: z, updatedAt: z });
}
async function bekleyenleriGonder() {
  if (!aktifKullanici) return;
  const uid = aktifKullanici.id;
  for (const x of Depo.oku(bekleyenAnahtar(uid), [])) {
    if (gonderilenler.has(x.id)) continue;
    const ref = db.collection("invoices").doc(x.id);
    try {
      // Firestore kendi kuyruğundan göndermiş olabilir. Kurallar olmayan belgeyi okutmaz: "izin yok" yanıtı "henüz yok" demektir.
      const s = await ref.get({ source: "server" }).catch(e => { if (e && e.code === "permission-denied") return { exists: false }; throw e; });
      if (!aktifKullanici || aktifKullanici.id !== uid) return;
      if (!s.exists) await ref.set(zamanDamgali(x.payload));
      bekleyenYaz(uid, x.id, null);
      uyari("✅ Bekleyen fatura gönderildi: " + x.payload.baslik);
    } catch (e) { console.warn("Bekleyen fatura gönderilemedi", e); }
  }
  bekleyenCiz();
}
if (typeof window !== "undefined" && window.addEventListener) window.addEventListener("online", () => setTimeout(bekleyenleriGonder, 1500));

/* Söz verilen sürede bitmezse "bekliyor" döner; iş arka planda sürer. */
function sureliBekle(is, ms) {
  return Promise.race([is.then(() => "tamam"), new Promise(r => setTimeout(() => r("bekliyor"), ms))]);
}

/* Kayıtlı faturanın üstüne yazar. Arada başkası değiştirdiyse "degismis" hatası verir. Bir önceki hali "onceki" alanında saklanır. */
function faturaUstuneYaz(ref, payload, bilinenSurum) {
  return db.runTransaction(async tx => {
    const s = await tx.get(ref);
    if (s.exists) {
      const e = s.data();
      if (e.kayitNo && e.kayitNo === payload.kayitNo) return;   // yanıtı gecikmiş önceki deneme zaten yazılmış
      if (bilinenSurum && zamanMs(e.updatedAt) !== bilinenSurum) throw Object.assign(new Error("degismis"), { kod: "degismis", kim: e.sonDuzenleyen || e.personel || "başka biri", surum: zamanMs(e.updatedAt) });
      if (e.createdAt) payload.createdAt = e.createdAt;
      const copte = (e.copKalemler || []).filter(k => !(payload.kalemler || []).some(y => y.barkod === k.barkod));   // çöpe atılmış ürünler düzenlemede kaybolmasın
      if (copte.length) payload.copKalemler = copte;
      payload.onceki = { baslik: e.baslik || "", tarih: e.tarih || "", kaydeden: e.sonDuzenleyen || e.personel || "", kalemler: e.kalemler || [] };
    }
    if (!payload.createdAt) payload.createdAt = firebase.firestore.FieldValue.serverTimestamp();
    tx.set(ref, payload);
  });
}

/* Kayıt sürerken liste kilitlenir: bitince liste boşaltıldığı için o arada eklenen ürünler kaybolurdu; çift dokunuş da ikinci fatura açardı. */
let kayitSuruyor = false;
function kayitKilidi(acik) {
  kayitSuruyor = acik;
  $("sayimSekmeAktif").inert = acik;
  $("btnFaturaKaydet").innerText = acik ? "⏳ Kaydediliyor…" : "💾 Faturayı Tamamla ve Kaydet";
  clearTimeout(kayitKilidi.t);
  if (acik) kayitKilidi.t = setTimeout(() => { $("btnFaturaKaydet").innerText = "📶 İnternet yavaş, bekleyin… Sayfayı kapatmayın"; }, 6000);
}
window.addEventListener("beforeunload", e => {
  if (kayitSuruyor || (duzenlenenFaturaId && aktifKalemler.length)) { e.preventDefault(); e.returnValue = ""; }   // düzenleme taslağa yazılmaz, yenilenince kaybolur
});

/* Kaydettikten sonra aynı ekranda: hangi fatura kaydedildi ve (yöneticiye) Excel düğmesi. Yeni faturaya başlanınca kaybolur. */
function kayitSonucuGoster(id, baslik, kalemSayisi) {
  const el = $("kayitSonucu");
  if (!el) return;
  el.innerHTML = '<div>✅ <b>' + esc(baslik) + '</b> kaydedildi (' + kalemSayisi + ' kalem).</div>' +
    (aktifKullanici.rol === "admin" ? '<button type="button" class="btn btn-success" data-id="' + esc(id) + '" onclick="alisGirAc(this.dataset.id)">💰 Alış fiyatlarını yaz</button><button type="button" class="btn btn-gray" data-id="' + esc(id) + '" onclick="excelIndir(this.dataset.id)">📊 Bu faturanın Excel\'ini indir</button>' : "");
  el.style.display = "block";
}
function kayitSonucuGizle() { if ($("kayitSonucu")) $("kayitSonucu").style.display = "none"; }

async function faturaKaydet() {
  if (kayitSuruyor) return;
  const baslik = $("faturaBaslik").value.trim();
  if (!baslik) { alert("Lütfen fatura adını yazın!"); return; }
  if (!aktifKalemler.length) { alert("Listede hiç ürün yok!"); return; }

  let targetId = duzenlenenFaturaId;
  let targetOwnerUid = duzenlenenFaturaOwnerUid || aktifKullanici.id;
  let targetPersonel = duzenlenenFaturaPersonel || aktifKullanici.ad;
  let bilinenSurum = duzenlenenSurum;
  // Şube: düzenlenen faturada kendi şubesi korunur; yenisinde işlemi yapanın şubesi yazılır.
  let hedefSube = kayitSubesi();
  const eldesiz = aktifKalemler.filter(k => !eldeVar(k)).length;
  if (eldesiz && !confirm("🏬 " + eldesiz + " üründe elimizde kaç tane olduğu yazılmadı (" + subeAdi(hedefSube) + ").\n\nTamam: böyle kaydet\nİptal: listeye dönüp yaz")) return;

  if (!targetId) {
    const ex = Object.entries(tumFaturalar).find(x =>
      x[1].baslik === baslik && x[1].tur !== "manav" && faturaSubeId(x[1]) === hedefSube && (aktifKullanici.rol === "admin" || x[1].ownerUid === aktifKullanici.id)
    );
    if (ex) {
      const eski = (ex[1].kalemler || []).length;
      if (!confirm("'" + baslik + "' faturası zaten var (" + eski + " kalem, " + (ex[1].tarih || "") + "). Bu listeyle DEĞİŞTİRİLSİN mi?\nYeni bir faturaysa İptal'e basıp adını değiştirin.")) return;
      targetId = ex[0];
      targetOwnerUid = ex[1].ownerUid || aktifKullanici.id;
      targetPersonel = ex[1].personel || aktifKullanici.ad;
      bilinenSurum = zamanMs(ex[1].updatedAt);
    }
  }
  if (targetId && aktifKullanici.rol !== "admin" && !izinVar("faturaDuzenle")) { alert("Kayıtlı faturayı düzenleme yetkiniz yok."); return; }

  const now = new Date(), uid = aktifKullanici.id;
  const govde = {
    baslik,
    ownerUid: targetOwnerUid,
    personel: targetPersonel,
    subeId: hedefSube,
    tarih: now.toLocaleDateString("tr-TR") + " " + now.toLocaleTimeString("tr-TR"),
    kalemler: aktifKalemler.map(k => {
      const ad = urunAdi(k.barkod), y = Object.assign({}, k, { urun: ad || k.urun || "", birim: kalemKg(k) ? "KG" : "Adet" });
      if (ad) delete y.kayitsiz;
      return y;
    })
  };
  const cevrimdisi = typeof navigator !== "undefined" && navigator.onLine === false;
  const gecmiseYaz = id => aktifKullanici && aktifKullanici.id === uid && islemKaydet(targetId ? "fatura_duzenle" : "fatura_olustur",
    "'" + baslik + "' — " + govde.kalemler.length + " kalem / " + toplamYaz(govde.kalemler) + " (" + targetPersonel + ")", id, hedefSube);
  let bekliyor = false, kayitId = targetId;

  kayitKilidi(true);
  try {
    if (targetId) {
      // Kayıtlı faturayı değiştirmek için internet gerekir: üzerine yazmadan önce sunucudaki son hali denetlenir.
      if (cevrimdisi) { alert("📴 İnternet yok. Kayıtlı faturadaki değişiklik internet gelince kaydedilebilir.\nListeniz ekranda duruyor, sayfayı kapatmayın."); return; }
      const ref = db.collection("invoices").doc(targetId);
      if (!duzenlemeNo) duzenlemeNo = uid + "-" + Date.now();
      const payload = Object.assign({}, govde, { sonDuzenleyen: aktifKullanici.ad || "", kayitNo: duzenlemeNo, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
      let sonuc;
      try { sonuc = await sureliBekle(faturaUstuneYaz(ref, payload, bilinenSurum), 15000); }
      catch (e) {
        if (!e || e.kod !== "degismis") throw e;
        if (!confirm("⚠️ Bu fatura siz düzenlerken " + e.kim + " tarafından değiştirildi.\nTamam: sizin listeniz kaydedilir, onun değişikliği önceki hal olarak saklanır.\nİptal: kaydedilmez, listeniz ekranda kalır.")) return;
        sonuc = await sureliBekle(faturaUstuneYaz(ref, payload, e.surum), 15000);
      }
      if (sonuc === "bekliyor") { alert("⏳ İnternet çok yavaş, kayıt doğrulanamadı.\nListeniz ekranda duruyor; bağlantı düzelince Kaydet'e yeniden basın (çift kayıt oluşmaz)."); return; }
      gecmiseYaz(targetId);
    } else {
      const ref = db.collection("invoices").doc(), id = kayitId = ref.id;
      const saklandi = bekleyenYaz(uid, id, govde);
      gonderilenler.add(id);
      bekleyenCiz();
      const yazim = ref.set(zamanDamgali(govde));
      const bitti = () => { gonderilenler.delete(id); };
      let sonuc;
      try { sonuc = await sureliBekle(yazim, cevrimdisi && saklandi ? 1200 : saklandi ? 8000 : 60000); }
      catch (e) { bitti(); bekleyenYaz(uid, id, null); throw e; }
      if (sonuc === "tamam") { bitti(); bekleyenYaz(uid, id, null); }
      else {
        if (!saklandi) { bitti(); alert("⏳ İnternet yok ve bu cihazda saklanamıyor. Listeniz ekranda duruyor; bağlantı gelince yeniden kaydedin."); return; }
        bekliyor = true;
        bitti();
        bekleyenCiz();
        yazim.then(() => { bekleyenYaz(uid, id, null); uyari("✅ Bekleyen fatura gönderildi: " + baslik); }).catch(e => {
          console.error("Bekleyen fatura reddedildi", e);
          alert("'" + baslik + "' faturası gönderilemedi: " + hataMetni(e) + "\nFatura bu cihazda saklanıyor, yöneticinize haber verin.");
        });
      }
      gecmiseYaz(id);
    }
    if (!aktifKullanici || aktifKullanici.id !== uid) return;   // beklerken çıkış yapıldıysa yeni kullanıcının listesine dokunulmaz

    const duzenlemeMiydi = !!duzenlenenFaturaId;
    clearTimeout(taslakKaydet.timer);   // bekleyen taslak yazımı, kaydedilmiş faturayı taslak olarak geri getirmesin
    duzenlemeDurumTemizle();
    aktifKalemler = [];
    $("faturaBaslik").value = "";
    $("barkodGiris").value = "";
    $("siraNo").value = 1;
    barkodOnizlemeGuncelle();
    Depo.sil("zumrut_taslak_" + uid);
    db.collection("drafts").doc(uid).delete().catch(() => {});   // beklenmez: internet yokken yanıt gelmez
    tabloCiz();
    // Fatura listesi canlı dinleyiciyle kendiliğinden güncellenir; tüm koleksiyonu yeniden okumaya gerek yok.
    personelGecmisFaturalariGuncelle();
    if (aktifKullanici.rol === "admin") {
      faturaPersonelFiltreDoldur();
      faturaListesiGuncelle();
    }
    portalOzetCiz();
    if (bekliyor) alert("📴 İnternet yok ya da çok yavaş.\n'" + baslik + "' bu telefonda saklandı; internet gelince kendiliğinden gönderilecek.\nYeniden girmeyin.");
    else {
      uyari(duzenlemeMiydi ? "✅ Fatura güncellendi: " + baslik : "💾 Fatura kaydedildi: " + baslik);
      kayitSonucuGoster(kayitId, baslik, govde.kalemler.length);
    }
  } catch (e) {
    alert("Fatura kaydedilemedi: " + hataMetni(e) + "\nListeniz ekranda duruyor.");
  } finally {
    if (aktifKullanici && aktifKullanici.id === uid) kayitKilidi(false);
  }
}

/* PERSONEL GEÇMİŞ FATURALARI */
function personelGecmisFaturalariGuncelle() {
  if (!aktifKullanici || !$("gecmisFaturaSecici")) return;
  const q = ($("gecmisFaturaAra")?.value || "").trim().toLocaleLowerCase("tr-TR");
  const kendi = Object.entries(tumFaturalar)
    .filter(x => x[1].ownerUid === aktifKullanici.id)
    .sort((a, b) => faturaTarihi(b[1]) - faturaTarihi(a[1]));

  if ($("gecmisFaturaSayac")) $("gecmisFaturaSayac").innerText = kendi.length;

  const filtered = kendi.filter(x => !q || (x[1].baslik || "").toLocaleLowerCase("tr-TR").includes(q));
  const sel = $("gecmisFaturaSecici");
  const old = sel.value;

  if (!filtered.length) {
    sel.innerHTML = "<option value=''>Kayıtlı fatura bulunamadı</option>";
    $("gecmisDetayTablosu").innerHTML = "";
    $("gecmisFaturaOzet").innerHTML = "";
    return;
  }

  sel.innerHTML = filtered.map(x => {
    const kSay = (x[1].kalemler || []).length;
    return '<option value="' + esc(x[0]) + '">' + esc(x[1].baslik) + ' (' + esc(x[1].tarih || "") + ' · ' + kSay + ' kalem)</option>';
  }).join("");

  if (filtered.some(x => x[0] === old)) sel.value = old;
  personelGecmisDetayGoster();
}

function faturaOzetHtml(f) {
  const kalemler = f.kalemler || [];
  const kayitsizAdet = kalemler.filter(kalemKayitsiz).length;
  return '<div class="fatura-ozet-grid">' +
    '<div class="fatura-ozet-item"><span>Personel / Şube</span><b>' + esc(f.personel || "-") + ' · ' + esc(subeAdi(faturaSubeId(f))) + '</b></div>' +
    '<div class="fatura-ozet-item"><span>Son Kayıt Tarihi</span><b>' + esc(f.tarih || "-") + '</b></div>' +
    '<div class="fatura-ozet-item"><span>Kalem / Toplam</span><b>' + kalemler.length + ' kalem / ' + toplamYaz(kalemler) + '</b></div>' +
    '<div class="fatura-ozet-item"><span>Kayıtsız Barkod</span><b style="color:' + (kayitsizAdet > 0 ? '#b45309' : '#137a5e') + ';">' + kayitsizAdet + ' adet</b></div>' +
  '</div>' + oncekiHalHtml(f);
}

/* Son değişiklikten önceki hali: düzenleme ekranına yüklenir, ancak Kaydet'e basılınca geçerli olur. */
function oncekiHalHtml(f) {
  const o = f.onceki, id = o && (o.kalemler || []).length && Object.keys(tumFaturalar).find(i => tumFaturalar[i] === f);
  if (!id || (aktifKullanici.rol !== "admin" && !izinVar("faturaDuzenle"))) return "";
  return '<div class="not">🕘 Önceki hali: ' + o.kalemler.length + ' kalem / ' + esc(toplamYaz(o.kalemler)) + ' (' + esc(o.tarih || "-") + (o.kaydeden ? ", " + esc(o.kaydeden) : "") + ') ' +
    '<button type="button" class="btn-inline btn-gray" data-id="' + esc(id) + '" onclick="oncekiHaliYukle(this.dataset.id)">Önceki hali aç</button></div>';
}
function oncekiHaliYukle(id) {
  const f = tumFaturalar[id], o = f && f.onceki;
  if (!o) return;
  faturayiDuzenlemeyeYukle(id);
  if (duzenlenenFaturaId !== id) return;   // vazgeçildi
  aktifKalemler = o.kalemler.map(k => Object.assign({}, k));
  $("faturaBaslik").value = o.baslik || f.baslik || "";
  $("siraNo").value = aktifKalemler.reduce((m, k) => Math.max(m, +k.sira || 0), 0) + 1;
  tabloCiz();
  uyari("🕘 Önceki hali yüklendi. Geçerli olması için Kaydet'e basın");
}

function faturaSatirlariHtml(f) {
  const duzeltebilir = !!f.id && (aktifKullanici.rol === "admin" || izinVar("faturaDuzenle"));
  return (f.kalemler || []).map(k => {
    const sube = faturaSubeId(f), ad = kalemAdi(k, sube), kayitsiz = kalemKayitsiz(k, sube), foto = kayitsiz && (kayitsizBildirimi(k.barkod) || {}).fotoBase64;
    return '<tr' + (kayitsiz ? ' class="kayitsiz-tr"' : "") + '>' +
      '<td><span class="badge">#' + esc(k.sira) + '</span></td>' +
      '<td><b>' + esc(barkodGoster(k.barkod)) + '</b>' + (!kayitsiz ? '<span class="urun-ad">' + esc(ad) + '</span>' + renkEtiketi(k.barkod) :
        '<div class="kayitsiz-satir">' + KAYITSIZ_ISARET + (ad ? '<span class="urun-ad">' + esc(ad) + '</span>' : "") +
          (typeof foto === "string" && foto.startsWith("data:image/") ? '<img class="kayitsiz-mini" src="' + esc(foto) + '" alt="Ürün fotoğrafı" title="Büyütmek için dokunun" onclick="resimOnizle(this.src)">' : "") +
          (duzeltebilir ? '<button type="button" class="btn-inline btn-gray" data-f="' + esc(f.id) + '" data-b="' + esc(k.barkod) + '" onclick="faturaKalemAdYaz(this.dataset.f,this.dataset.b)">✏️ ' + (ad ? "Düzelt" : "Adını yaz") + '</button>' : "") +
        '</div>') + '</td>' +
      '<td><span class="badge-qty">' + esc(miktarYaz(k)) + '</span>' + (eldeVar(k) ? '<span class="elde-not">Elde: ' + esc(eldeYaz(k)) + '</span>' : "") + '</td>' +
      '<td>' + esc(k.saat || "-") + '</td>' +
    '</tr>';
  }).join("");
}

/* Kayıtlı faturadaki kayıtsız barkodun adını yerinde yazar. Yalnız ad değişir; fatura tarihi ve miktarlar aynı kalır. */
async function faturaKalemAdYaz(id, barkod) {
  const f = tumFaturalar[id], k = f && (f.kalemler || []).find(x => x.barkod === barkod);
  if (!k) return;
  const ad = kayitsizAdSor(barkodGoster(barkod), kalemAdi(k, faturaSubeId(f)));
  if (!ad) return;
  const ref = db.collection("invoices").doc(id);
  try {
    await db.runTransaction(async t => {
      const s = await t.get(ref);
      if (!s.exists) throw new Error("Fatura bulunamadı.");
      t.update(ref, { kalemler: (s.data().kalemler || []).map(x => x.barkod === barkod ? Object.assign({}, x, { urun: ad, kayitsiz: true }) : x) });
    });
    islemKaydet("fatura_duzenle", "'" + (f.baslik || "") + "' — kayıtsız " + barkod + " adı: " + ad, id, faturaSubeId(f));
    uyari("✅ Adı yazıldı: " + ad);
  } catch (e) { alert("Ad yazılamadı: " + hataMetni(e)); }
}

function personelGecmisDetayGoster() {
  const f = tumFaturalar[$("gecmisFaturaSecici").value];
  if (!f) {
    $("gecmisDetayTablosu").innerHTML = "";
    $("gecmisFaturaOzet").innerHTML = "";
    return;
  }
  $("gecmisFaturaOzet").innerHTML = faturaOzetHtml(f);
  $("gecmisDetayTablosu").innerHTML = faturaSatirlariHtml(f);
}

function seciliGecmisFaturayiDuzenle() {
  const id = $("gecmisFaturaSecici").value;
  if (!id || !tumFaturalar[id]) { alert("Önce bir fatura seçin."); return; }
  faturayiDuzenlemeyeYukle(id);
}

/* YÖNETİCİ FATURA FİLTRELEME, SIRALAMA VE RAPORLAMA */
function faturaPersonelFiltreDoldur() {
  const sel = $("faturaPersonelFiltre");
  if (!sel) return;
  const onceki = sel.value;
  const isimler = new Set();
  Object.values(tumFaturalar).forEach(f => { if (f.personel) isimler.add(f.personel); });
  kullanicilar.forEach(u => { if (u.ad) isimler.add(u.ad); });
  const sirali = Array.from(isimler).sort((a, b) => a.localeCompare(b, "tr"));
  sel.innerHTML = '<option value="">Tüm Personeller</option>' +
    sirali.map(ad => '<option value="' + esc(ad) + '">' + esc(ad) + '</option>').join("");
  if (onceki && sirali.includes(onceki)) sel.value = onceki;
}

function faturaFiltreTemizle() {
  $("faturaAra").value = "";
  $("faturaPersonelFiltre").value = "";
  $("faturaTarihBas").value = "";
  $("faturaTarihBit").value = "";
  faturaListesiGuncelle();
}

// Hızlı tarih düğmeleri iki tarih kutusunu doldurur; seçili düğmeye yeniden basmak süzgeci kaldırır.
function hizliTarihAraligi(t) {
  const b = new Date(), gun = n => tarihYmd(new Date(b.getFullYear(), b.getMonth(), b.getDate() - n));
  return { bugun: [gun(0), gun(0)], dun: [gun(1), gun(1)], hafta: [gun(6), gun(0)], ay: [gun(b.getDate() - 1), gun(0)] }[t];
}
function hizliTarihSec(t) {
  const [bas, bit] = hizliTarihAraligi(t), acik = $("faturaTarihBas").value === bas && $("faturaTarihBit").value === bit;
  $("faturaTarihBas").value = acik ? "" : bas;
  $("faturaTarihBit").value = acik ? "" : bit;
  faturaListesiGuncelle();
}
function hizliTarihIsaretle() {
  document.querySelectorAll(".hizli-tarih button").forEach(d => {
    const [bas, bit] = hizliTarihAraligi(d.dataset.t);
    d.setAttribute("aria-pressed", $("faturaTarihBas").value === bas && $("faturaTarihBit").value === bit);
  });
}

function filtrelenmisFaturalar() {
  const q = ($("faturaAra")?.value || "").trim().toLocaleLowerCase("tr-TR");
  const personel = $("faturaPersonelFiltre")?.value || "";
  const tBas = $("faturaTarihBas")?.value || "";
  const tBit = $("faturaTarihBit")?.value || "";

  return Object.entries(tumFaturalar)
    .filter(x => {
      const f = x[1];
      if (!subeUygun(f)) return false;
      if (q && !(f.baslik || "").toLocaleLowerCase("tr-TR").includes(q) && !(f.personel || "").toLocaleLowerCase("tr-TR").includes(q)) return false;
      if (personel && (f.personel || "") !== personel) return false;
      if (tBas || tBit) {
        const ymd = tarihYmd(faturaTarihi(f));
        if (!ymd) return false;
        if (tBas && ymd < tBas) return false;
        if (tBit && ymd > tBit) return false;
      }
      return true;
    })
    .sort((a, b) => faturaTarihi(b[1]) - faturaTarihi(a[1]));
}

function faturaListesiGuncelle() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  hizliTarihIsaretle();
  topluGunCiz();
  const s = $("faturaSecici");
  const old = s.value;
  const rows = filtrelenmisFaturalar();
  genelRaporCiz(rows);
  if ($("topluSilPanel") && $("topluSilPanel").style.display === "block") {
    topluSilListesiCiz(rows);
  }

  if (!rows.length) {
    s.innerHTML = "<option value=''>Filtreye uyan fatura yok</option>";
    $("detayTablosu").innerHTML = "";
    $("faturaOzet").innerHTML = "";
    return;
  }

  s.innerHTML = rows.map(x => {
    const f = x[1];
    const kSay = (f.kalemler || []).length;
    return '<option value="' + esc(x[0]) + '">' + esc(f.baslik) + ' — ' + esc(f.personel) + ' [' + esc(subeAdi(faturaSubeId(f))) + '] (' + esc(f.tarih || "") + ' · ' + kSay + ' kalem)</option>';
  }).join("");

  if (rows.some(x => x[0] === old)) s.value = old;
  faturaDetayGoster();
}

function genelRaporCiz(filteredRows) {
  const tum = gorunenFaturalar();
  const gosterilen = filteredRows ? filteredRows.map(x => x[1]) : tum;
  const k = gosterilen.reduce((n, f) => n + (f.kalemler || []).length, 0);
  const filtreNotu = gosterilen.length !== tum.length ? " (toplam " + tum.length + " faturadan filtrelendi)" : "";
  $("genelRapor").innerHTML = "<b>Rapor özeti:</b> " + gosterilen.length + " fatura" + filtreNotu + ", " + k + " kalem, " + toplamYaz(tumKalemler(gosterilen)) + ".";
}

function faturaDetayGoster() {
  const f = tumFaturalar[$("faturaSecici").value];
  if (!f) {
    $("detayTablosu").innerHTML = "";
    $("faturaOzet").innerHTML = "";
    return;
  }
  $("faturaOzet").innerHTML = faturaOzetHtml(f);
  $("detayTablosu").innerHTML = faturaSatirlariHtml(f);
}

function adminFaturaDuzenle() {
  const id = $("faturaSecici").value;
  if (!id || !tumFaturalar[id]) { alert("Önce bir fatura seçin."); return; }
  faturayiDuzenlemeyeYukle(id);
}

async function faturaSil() {
  const id = $("faturaSecici").value;
  const f = tumFaturalar[id];
  if (!id || !f || aktifKullanici.rol !== "admin" || !confirm("'" + f.baslik + "' faturası Çöp Kutusu'na taşınsın mı? (Yönetici geri yükleyebilir.)")) return;
  try {
    await faturalariCopeAt([id]);
    seciliFaturaIdler.delete(id);
    uyari("🗑️ Fatura Çöp Kutusu'na taşındı.");
  } catch (e) {
    alert(hataMetni(e));
  }
}

// Soft delete: belge silinmez; silindi=true, silinmeTarihi ve silenKullanici yazılır. Canlı dinleyici listeleri günceller.
async function faturalariCopeAt(idler) {
  const secili = idler.filter(id => tumFaturalar[id]);
  if (!secili.length) return 0;
  // Canlı dinleyici, commit() dönmeden faturaları listeden çıkarır; geçmiş kaydı için bilgiler önceden alınır.
  const silinen = secili.map(id => tumFaturalar[id]);
  let b = db.batch(), n = 0;
  for (const id of secili) {
    b.update(db.collection("invoices").doc(id), {
      silindi: true,
      silinmeTarihi: firebase.firestore.FieldValue.serverTimestamp(),
      silenKullanici: aktifKullanici.ad,
      silenUid: aktifKullanici.id
    });
    if (++n >= 400) { await b.commit(); b = db.batch(); n = 0; }
  }
  if (n) await b.commit();
  const adlar = silinen.map(f => f.baslik).slice(0, 5).join(", ");
  islemKaydet("fatura_sil", secili.length + " fatura çöp kutusuna taşındı: " + adlar + (secili.length > 5 ? " …" : ""),
    secili.length === 1 ? secili[0] : "", secili.length === 1 ? faturaSubeId(silinen[0]) : "");
  secili.forEach((id, i) => {
    copFaturalar[id] = Object.assign({}, silinen[i], { silindi: true, silenKullanici: aktifKullanici.ad });
    delete tumFaturalar[id];
  });
  personelGecmisFaturalariGuncelle();
  if (aktifKullanici.rol === "admin") { faturaListesiGuncelle(); copKutusuCiz(); }
  portalOzetCiz();
  return secili.length;
}

// Personel (faturaSil yetkisiyle) kendi faturasını çöp kutusuna taşır.
async function personelFaturaSil() {
  const id = $("gecmisFaturaSecici").value;
  const f = tumFaturalar[id];
  if (!f) { alert("Önce bir fatura seçin."); return; }
  if (!izinVar("faturaSil")) { alert("Fatura silme yetkiniz yok."); return; }
  if (!confirm("'" + f.baslik + "' faturası Çöp Kutusu'na taşınsın mı? Geri yüklemek için yöneticiye başvurmanız gerekir.")) return;
  try {
    await faturalariCopeAt([id]);
    uyari("🗑️ Fatura Çöp Kutusu'na taşındı.");
  } catch (e) { alert(hataMetni(e)); }
}

/* SEÇİLEN FATURALAR: hepsine tek pencerede fiyat girme (alis-fiyat.js), toplu Excel, çöpe atma */
function seciliFaturalar() { return filtrelenmisFaturalar().filter(x => seciliFaturaIdler.has(x[0])).map(x => x[1]); }
async function seciliExcelIndir(kimlikler) {   // kimlikler verilmezse ekranda işaretli olanlar. Tek dosya: bütün faturaların ürünleri alt alta, her satırda faturası ve şubesi
  if (!aktifKullanici || aktifKullanici.rol !== "admin" || topluHazirlaniyor) return;
  if (!window.XLSX) { alert("Excel kütüphanesi yüklenemedi. İnterneti kontrol edip sayfayı yenileyin."); return; }
  const sira = f => SUBE_IDLERI.indexOf(faturaSubeId(f));
  const l = (kimlikler ? kimlikler.map(id => tumFaturalar[id]).filter(Boolean) : seciliFaturalar()).filter(f => (f.kalemler || []).length).sort((a, b) => sira(a) - sira(b) || faturaTarihi(a) - faturaTarihi(b));
  if (!l.length) { alert("Önce faturaları işaretleyin."); return; }
  topluHazirlaniyor = true;
  uyari("⏳ Excel hazırlanıyor…", false, 20000);
  try {
    const fiyatlar = await faturaFiyatlari(l), satirlar = l.flatMap(f => satirlariHazirla(f, fiyatlar)), wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, kalemSayfasi(satirlar), "Tüm Kalemler");
    XLSX.utils.book_append_sheet(wb, faturaOzetSayfasi(l), "Fatura Özeti");
    const ad = "Secilen_" + l.length + "_fatura_" + tarihYmd(new Date()) + ".xlsx", blob = new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    $("okunduUyari").style.display = "none";
    excelHazirAc(blob, ad, l.length + " faturanın " + satirlar.length + " ürünü alt alta, tek Excel'de.");
    dosyaIndir(blob, ad);
  } catch (e) { uyari("Excel hazırlanamadı", true); alert("Excel hazırlanamadı: " + hataMetni(e)); }
  finally { topluHazirlaniyor = false; }
}
/* Telefonlar fiyatlar okunduktan sonra kendiliğinden başlayan indirmeyi engelleyebiliyor: dosya pencerede de durur, dokununca iner ya da paylaşılır. */
let excelHazir = null;   // {url, dosya}
function excelHazirAc(blob, ad, yazi, tur) {   // tur: "Excel" (verilmezse), "PDF" ya da "Yedek" (düğmelerini yedek.js açar)
  excelHazirKapat();
  tur = tur || "Excel";
  $("excelHazirBaslik").innerText = "✅ " + tur + " hazır";
  $("excelHazirIndir").innerText = "⬇️ " + (tur === "Yedek" ? "Yedeği" : tur + "'i") + " indir";
  const dosya = new File([blob], ad, { type: blob.type }), url = URL.createObjectURL(blob);
  excelHazir = { url, dosya };
  $("excelHazirYazi").innerText = yazi;
  $("excelHazirIndir").href = url; $("excelHazirIndir").download = ad;
  const paylasir = !!(navigator.canShare && navigator.canShare({ files: [dosya] }));
  $("excelHazirPaylas").style.display = paylasir ? "" : "none";
  $("excelHazirInmezse").innerText = "Yine inmezse " + (paylasir ? "“Paylaş / Dosyalara kaydet” düğmesine basın." : "portalı WhatsApp gibi bir uygulamanın içinden değil, Safari ya da Chrome'dan açın.");
  $("excelHazirYer").style.display = $("excelHazirTemizle").style.display = "none";
  $("excelHazirModal").style.display = "flex";
}
function excelHazirPaylas() { if (excelHazir) navigator.share({ files: [excelHazir.dosya], title: excelHazir.dosya.name }).catch(() => {}); }   // vazgeçilirse sessiz
function excelHazirKapat() {
  $("excelHazirModal").style.display = "none";
  if (excelHazir) { const u = excelHazir.url; excelHazir = null; setTimeout(() => URL.revokeObjectURL(u), 60000); }
}
function seciliFiyatGir() {
  const l = seciliFaturalar().filter(f => (f.kalemler || []).length).sort((a, b) => faturaTarihi(a) - faturaTarihi(b));
  if (!l.length) { alert("Önce faturaları işaretleyin."); return; }
  alisGirAc(l.map(f => f.id));
}

let seciliFaturaIdler = new Set();

function topluSilPanelDegistir(zorlaAcik) {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  const panel = $("topluSilPanel");
  if (!panel) return;
  const acilacak = typeof zorlaAcik === "boolean" ? zorlaAcik : panel.style.display !== "block";
  panel.style.display = acilacak ? "block" : "none";
  if (acilacak) {
    hizliTarihIsaretle();
    topluSilListesiCiz();
    panel.scrollIntoView({ block: "start", behavior: "instant" });   // yumuşak kayma, hemen işaretleme yapılınca yarıda kalıyordu
  } else {
    seciliFaturaIdler.clear();
    if ($("topluSeciliSayac")) $("topluSeciliSayac").innerText = "0";
  }
}

function topluSilListesiCiz(verilenRows) {
  const liste = $("topluSilListesi");
  if (!liste) return;
  const rows = verilenRows || filtrelenmisFaturalar();
  const gorunenIdler = new Set(rows.map(x => x[0]));
  for (const id of Array.from(seciliFaturaIdler)) {
    if (!gorunenIdler.has(id)) seciliFaturaIdler.delete(id);
  }
  if ($("topluSeciliSayac")) $("topluSeciliSayac").innerText = seciliFaturaIdler.size;

  if (!rows.length) {
    liste.innerHTML = '<div class="not" style="padding:12px;">Filtreye uyan fatura yok.</div>';
    return;
  }

  liste.innerHTML = rows.map(x => {
    const id = x[0];
    const f = x[1];
    const kSay = (f.kalemler || []).length;
    const checked = seciliFaturaIdler.has(id) ? " checked" : "";
    return '<label class="bulk-row">' +
      '<input type="checkbox" data-id="' + esc(id) + '"' + checked + ' onchange="faturaSecimDegistir(this.dataset.id, this.checked)">' +
      '<span><b>' + esc(f.baslik || "(Başlıksız)") + '</b> — ' + esc(f.personel || "-") + '</span>' +
      '<span class="bulk-meta">' + subeEtiketi(faturaSubeId(f)) + " " + esc(f.tarih || "") + ' · ' + kSay + ' kalem / ' + toplamYaz(f.kalemler) + '</span>' +
    '</label>';
  }).join("");
}

function faturaSecimDegistir(id, secili) {
  if (!id) return;
  if (secili) seciliFaturaIdler.add(id);
  else seciliFaturaIdler.delete(id);
  if ($("topluSeciliSayac")) $("topluSeciliSayac").innerText = seciliFaturaIdler.size;
}

function topluSilTumunuSec(sec) {
  const rows = filtrelenmisFaturalar();
  if (sec) {
    rows.forEach(x => seciliFaturaIdler.add(x[0]));
  } else {
    seciliFaturaIdler.clear();
  }
  topluSilListesiCiz(rows);
}

async function topluFaturaSil() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  const silinecekler = Array.from(seciliFaturaIdler).filter(id => !!tumFaturalar[id]);
  if (!silinecekler.length) {
    alert("Lütfen silmek istediğiniz faturaları işaretleyin.");
    return;
  }
  if (!confirm("Seçili " + silinecekler.length + " fatura Çöp Kutusu'na taşınacak (geri yüklenebilir). Devam edilsin mi?")) return;

  const btn = $("btnTopluFaturaSil");
  if (btn) btn.disabled = true;
  try {
    await faturalariCopeAt(silinecekler);
    silinecekler.forEach(id => seciliFaturaIdler.delete(id));
    faturaListesiGuncelle();
    uyari("🗑️ " + silinecekler.length + " fatura Çöp Kutusu'na taşındı.");
  } catch (e) {
    alert("Toplu silme tamamlanamadı: " + hataMetni(e));
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ESKİ VERİ AKTARIMI */
async function eskiVerileriAktar() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  const ps = Depo.oku("zumrut_urunler", {});
  const fs = Depo.oku("zumrut_faturalar", {});
  const draft = Depo.oku("zumrut_taslak_admin", null);
  const pn = Object.keys(ps).length;
  const fn = Object.keys(fs).length;
  if (!pn && !fn && !draft) { alert("Bu tarayıcıda aktarılacak eski kayıt yok."); return; }
  if (!confirm("Bu cihazdaki " + pn + " ürün ve " + fn + " fatura Firebase'e kopyalansın mı? Yerel kayıtlar silinmez.")) return;
  try {
    const eskiUrunler = {};
    for (const k in ps) if (gecerliBarkod(k) && ps[k]) eskiUrunler[k] = String(ps[k]);
    await urunleriBirlestir(eskiUrunler);
    let b = db.batch(), n = 0;
    for (const title in fs) {
      const dup = Object.values(tumFaturalar).some(f => f.baslik === title && f.ownerUid === aktifKullanici.id);
      if (!dup) {
        const f = fs[title];
        b.set(db.collection("invoices").doc(), {
          baslik: title,
          ownerUid: aktifKullanici.id,
          personel: f.personel || aktifKullanici.ad,
          subeId: aktifSayimSubesi(),
          tarih: f.tarih || new Date().toLocaleString("tr-TR"),
          kalemler: f.kalemler || [],
          createdAt: firebase.firestore.FieldValue.serverTimestamp(),
          updatedAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        if (++n >= 400) { await b.commit(); b = db.batch(); n = 0; }
      }
    }
    if (n) await b.commit();
    if (draft) {
      await db.collection("drafts").doc(aktifKullanici.id).set(Object.assign({}, draft, { updatedAt: firebase.firestore.FieldValue.serverTimestamp() }), { merge: true });
    }
    await bulutVerisiniYukle();
    urunMetniniDoldur();
    faturaPersonelFiltreDoldur();
    faturaListesiGuncelle();
    portalOzetCiz();
    alert("Eski veriler Firebase'e aktarıldı. Yerel kopyalar korunuyor.");
  } catch (e) {
    alert("Aktarım tamamlanamadı: " + hataMetni(e));
  }
}

/* EXCEL & CSV DIŞA AKTARIM */
const BASLIKLAR = ["Sıra No", "Barkod", "Ürün Adı", "Adet", "S.Birim Fiyat-1", "A.Birim Fiyat-1", "Alış Kdv", "Satış Kdv", "Kayıt Saati", "Personel", "Fatura Başlığı", "Fatura Tarihi", "Şube", "Grup Adı -2", "Birim", "Marka", "Ürün Grubu", "Durum", "Özelkod-1", "Özelkod-2", "Eski Alış", "Şimdiki Alış", "KDV Dahil Alış", "Kar Oranı %", "Elimizde"];   // satırların iç sırası: yeni sütun sona eklenir ve EXCEL_SUTUNLARI'na da yazılır, Excel'deki sıra oradadır

/* Yalnızca indirilen Excel/CSV için: büyük harfli Türkçe karaktersiz ad ve ürün adından bulunan marka, grup, KDV (katalog.js). Ad yetmezse barkodun üretici hanelerine bakılır.
   Uygulamadaki ürün listesi değişmez. Oran kesin değilse kayıtlı KDV yazılır; kayıtlı oran yoksa ya da 0 ise ürün cinsinin beklenen oranı.
   Cinsi hiç anlaşılmayan üründe 0 yerine boş bırakılır. Yalnız basılı kitapta 0 geçerlidir (istisna). */
function excelBilgisi(ad, f, barkod) {
  if (typeof urunCozumle !== "function") return { ad, marka: "", grup: "", kdv: f.k === undefined ? "" : f.k };
  const o = urunCozumle(ad || "", String(barkod || "")), manav = o.ana === GRUPSUZ && f.m === 1, olasi = manav ? 1 : o.olasi;
  let kdv = typeof f.kd === "number" ? f.kd : o.kdv;   // kd: yöneticinin fiyat ekranında seçtiği oran (alis-fiyat.js), her şeyden önce gelir
  if (kdv === null) kdv = f.k || (olasi !== null ? olasi : o.ana === "KITAP" && f.k === 0 ? 0 : "");
  return { ad: buyukAd(ad), marka: o.marka, grup: manav ? "MEYVE SEBZE" : genelGrup(o.grup, o.ana, ad), kdv };
}

function satirlariHazirla(f, fiyatlar) {
  if (typeof fiyatlar === "function") fiyatlar = fiyatlar(f);
  return (f.kalemler || []).map(k => {
    const fy = fiyatlar[k.barkod] || fiyatlar[barkodCoz(k.barkod)] || {}, kt = excelBilgisi(kalemAdi(k, faturaSubeId(f)), fy, k.barkod);
    return [
    k.sira,
    barkodGoster(k.barkod),
    kt.ad,
    k.adet,
    fy.s === undefined ? "" : fy.s,
    fy.a === undefined ? "" : fy.a,
    kt.kdv,      // Alış Kdv
    kt.kdv,      // Satış Kdv
    k.saat,
    f.personel,
    f.baslik,
    f.tarih,
    subeAdi(faturaSubeId(f)),
    k.etiket ? ETIKET_ISARETI : "",
    kalemKg(k) ? "KG" : "Adet",
    kt.marka,
    kt.grup,
    kalemKayitsiz(k, faturaSubeId(f)) ? "KAYITSIZ" : "",
    ...ozelkod(k.etiket || fy.etiket || etiketMi(fy)),
    fy.eskiA !== undefined ? fy.eskiA : fy.a === undefined ? "" : fy.a,   // Eski Alış: bu faturaya fiyat yazılmadıysa listedeki alış, Şimdiki ile aynı
    fy.a === undefined ? "" : fy.a,
    ...karHesapla(fy, kt.kdv),
    eldeVar(k) ? k.elde : ""   // mal gelmeden önce şubede olan
    ];
  });
}
/* Şimdiki alış + KDV = maliyet; kâr oranı maliyetin üstüne konan yüzde: 100 TL alış, %1 KDV, 120 TL satış → 101 ve 18,81. Satış fiyatı KDV dahil raf fiyatıdır.
   Alış, KDV ya da satış bilinmiyorsa hücre boş kalır. → [KDV dahil alış, kâr %] */
function karHesapla(fy, kdv) {
  if (!(fy.a > 0) || typeof kdv !== "number") return ["", ""];
  const maliyet = fy.a * (1 + kdv / 100), iki = n => Math.round(n * 100) / 100;
  return [iki(maliyet), fy.s > 0 ? iki((fy.s / maliyet - 1) * 100) : ""];
}

/* İndirilen Excel'in sütun sırası ve genişliği. satirlariHazirla satırları BASLIKLAR sırasında kurar, burada dizilir: fiyatlar önde, bilgi sütunları en sonda.
   Tek alış fiyatı vardır: A.Birim Fiyat-1 = fiyat ekranında girilen alış, bir adet için, KDV hariç; eskisi yanında. (BASLIKLAR'daki Şimdiki Alış ve KDV Dahil Alış Excel'e yazılmaz.)
   Hücrelerde formül olmaz: stok programı yalnız düz rakam okuyor. */
const EXCEL_SUTUNLARI = [["Sıra No", 8], ["Barkod", 18], ["Ürün Adı", 28], ["Adet", 8], ["S.Birim Fiyat-1", 16], ["A.Birim Fiyat-1", 16], ["Eski Alış", 12], ["Alış Kdv", 10], ["Satış Kdv", 10], ["Kar Oranı %", 12], ["Elimizde", 10], ["Özelkod-1", 11],
  ["Kayıt Saati", 12], ["Personel", 20], ["Fatura Başlığı", 24], ["Fatura Tarihi", 20], ["Şube", 12], ["Grup Adı -2", 12], ["Birim", 8], ["Marka", 18], ["Ürün Grubu", 30], ["Durum", 11], ["Özelkod-2", 11]];
function excelTablosu(satirlar) {   // → [başlıklar, ...satırlar]
  const yer = EXCEL_SUTUNLARI.map(([ad]) => BASLIKLAR.indexOf(ad));
  return [EXCEL_SUTUNLARI.map(x => x[0])].concat(satirlar.map(r => yer.map(i => r[i])));
}
function kalemSayfasi(satirlar) {
  const ws = XLSX.utils.aoa_to_sheet(excelTablosu(satirlar));
  ws["!cols"] = EXCEL_SUTUNLARI.map(x => ({ wch: x[1] }));
  return ws;
}
function faturaOzetSayfasi(faturalar) {
  const ws = XLSX.utils.aoa_to_sheet([["Fatura Başlığı", "Personel", "Fatura Tarihi", "Kalem Sayısı", "Toplam Adet", "Şube", "Toplam KG"]].concat(faturalar.map(f => {
    const kalemler = f.kalemler || [], toplam = miktarTopla(kalemler);
    return [f.baslik || "", f.personel || "", f.tarih || "", kalemler.length, toplam.adet, subeAdi(faturaSubeId(f)), toplam.kg];
  })));
  ws["!cols"] = [26, 20, 20, 14, 14].map(wch => ({ wch }));
  return ws;
}

async function excelIndir(ozelId, liste) {   // liste: az önce okunmuş fiyat listesi (alis-fiyat.js)
  if (!aktifKullanici || aktifKullanici.rol !== "admin") { alert("Excel indirme yalnızca yöneticiye açıktır."); return; }
  const id = ozelId || $("faturaSecici").value;
  const f = tumFaturalar[id];
  if (!f) { alert("İndirilecek fatura seçilmedi."); return; }
  if (!window.XLSX) { alert("Excel kütüphanesi yüklenemedi; CSV indiriliyor."); csvIndir(id); return; }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, kalemSayfasi(satirlariHazirla(f, await faturaFiyatlari([f], liste))), "Fatura");
  XLSX.writeFile(wb, (f.baslik || "fatura").replace(/[\\/:*?"<>|]/g, "_") + ".xlsx");
}

async function csvIndir(ozelId) {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") { alert("Excel indirme yalnızca yöneticiye açıktır."); return; }
  const id = ozelId || $("faturaSecici").value;
  const f = tumFaturalar[id];
  if (!f) { alert("İndirilecek fatura seçilmedi."); return; }
  const q = v => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
  const csv = "\uFEFF" + excelTablosu(satirlariHazirla(f, await faturaFiyatlari([f]))).map(a => a.map(q).join(";")).join("\n") + "\n";
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  link.download = (f.baslik || "fatura").replace(/[\\/:*?"<>|]/g, "_") + ".csv";
  link.click();
  URL.revokeObjectURL(link.href);
}

/* XML FATURA: UBL 2.1 Invoice düzeni (e-Fatura programlarının okuduğu etiketler). Her fatura ayrı dosyadır.
   Resmî e-Fatura DEĞİLDİR: imza, ETTN ve vergi numarası yoktur, belgenin içinde de öyle yazar. Satıcı adı portalda tutulmadığından faturaya verilen ad yazılır.
   Birim fiyat KDV hariç şimdiki alıştır; fiyatı ya da KDV'si bilinmeyen satır 0 yazılır ve satır notunda belirtilir. */
const XML_GORUNUM = `@namespace a "urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2";@namespace b "urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2";
*{display:none}:root{display:flex;flex-direction:column;font:14px Arial,sans-serif;color:#1f2937;max-width:1000px;margin:24px auto;padding:0 16px}
:root>b|ID{display:block;font-size:24px;font-weight:700;color:#b0070f}:root>b|IssueDate{display:block;margin-top:4px}:root>b|IssueDate::before{content:"Tarih: "}:root>b|Note{display:block;margin:4px 0;color:#9a3412;font-size:12px}
a|AccountingSupplierParty,a|AccountingCustomerParty,a|Party,a|PartyName,a|PartyName>b|Name{display:block}a|PartyName>b|Name{margin:4px 0;font-weight:700}a|AccountingSupplierParty a|PartyName>b|Name::before{content:"Satıcı / fatura adı: ";font-weight:400}a|AccountingCustomerParty a|PartyName>b|Name::before{content:"Alıcı: ";font-weight:400}a|AccountingCustomerParty{margin-bottom:14px}
a|InvoiceLine{display:grid;grid-template-columns:36px minmax(0,1fr) 90px 110px 80px 120px;gap:2px 10px;padding:9px 0;border-top:1px solid #d1d5db}
a|InvoiceLine>b|ID{display:block;order:1}a|InvoiceLine>a|Item{display:block;order:2}a|InvoiceLine>b|InvoicedQuantity{display:block;order:3;text-align:right}a|InvoiceLine>a|Price{display:block;order:4;text-align:right}a|InvoiceLine>a|TaxTotal{display:block;order:5;text-align:right}a|InvoiceLine>b|LineExtensionAmount{display:block;order:6;text-align:right;font-weight:700}a|InvoiceLine>b|Note{display:block;order:7;grid-column:2/-1;font-size:12px;color:#475569}
a|InvoiceLine>b|InvoicedQuantity[unitCode="KGM"]::after{content:" KG"}a|InvoiceLine>b|InvoicedQuantity[unitCode="C62"]::after{content:" adet"}a|InvoiceLine>b|LineExtensionAmount::after,a|Price>b|PriceAmount::after{content:" TL"}a|InvoiceLine a|TaxSubtotal,a|InvoiceLine a|TaxSubtotal>b|Percent{display:block}a|InvoiceLine b|Percent::before{content:"KDV %"}
a|Item>b|Name{display:block;font-weight:700}a|SellersItemIdentification,a|SellersItemIdentification>b|ID{display:block;font-size:12px;color:#475569}a|Price>b|PriceAmount{display:block}
a|LegalMonetaryTotal{display:block;order:9;margin:0 0 24px;padding:12px;background:#f3f4f6;text-align:right}a|LegalMonetaryTotal>b|TaxExclusiveAmount,a|LegalMonetaryTotal>b|TaxInclusiveAmount,a|LegalMonetaryTotal>b|PayableAmount{display:block}a|LegalMonetaryTotal>b|TaxExclusiveAmount::before{content:"KDV hariç toplam: "}a|LegalMonetaryTotal>b|TaxInclusiveAmount::before{content:"KDV dahil toplam: "}a|LegalMonetaryTotal>b|PayableAmount{font-size:18px;font-weight:700}a|LegalMonetaryTotal>b|PayableAmount::before{content:"Genel toplam: "}a|LegalMonetaryTotal>*::after{content:" TL"}`;
function faturaXml(f, fiyatlar) {
  const temiz = v => esc(String(v == null ? "" : v).replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD]/g, "")), e = (ad, v, ek) => "<cbc:" + ad + (ek || "") + ">" + temiz(v) + "</cbc:" + ad + ">", TL = ' currencyID="TRY"';
  const kurus = n => Math.round(n * 100 + 1e-6) / 100, para = (ad, n) => e(ad, n.toFixed(2), TL), al = (r, ad) => r[BASLIKLAR.indexOf(ad)], t = faturaTarihi(f), oranlar = new Map();
  const vergi = (l, matrah, tutar) => "<cac:TaxTotal>" + para("TaxAmount", tutar) + l.map(([oran, m, v]) => "<cac:TaxSubtotal>" + para("TaxableAmount", m) + para("TaxAmount", v) + e("Percent", oran) + "<cac:TaxCategory><cac:TaxScheme>" + e("Name", "KDV") + e("TaxTypeCode", "0015") + "</cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal>").join("") + "</cac:TaxTotal>";
  let toplam = 0, kdvToplam = 0;
  const satirlar = satirlariHazirla(f, fiyatlar).map((r, i) => {
    const k = f.kalemler[i], miktar = +k.adet || 0, alis = +al(r, "Şimdiki Alış") || 0, kdvVar = typeof al(r, "Alış Kdv") === "number", oran = kdvVar ? al(r, "Alış Kdv") : 0, tutar = kurus(alis * miktar), kdv = kurus(tutar * oran / 100), b = al(r, "Barkod") === "Barkodsuz" ? "" : al(r, "Barkod");
    toplam += tutar; kdvToplam += kdv;
    const o = oranlar.get(oran) || [oran, 0, 0]; o[1] += tutar; o[2] += kdv; oranlar.set(oran, o);
    const yaz = (ad, v, son) => v === "" || v === undefined ? "" : ad + ": " + (typeof v === "number" ? sayiYaz(v) : v) + (son || "");
    const not = [alis ? "" : "Alış fiyatı yazılmadı", kdvVar ? "" : "KDV oranı bilinmiyor", al(r, "Durum") ? "Kayıtsız ürün" : "", yaz("Eski alış", al(r, "Eski Alış")), yaz("Satış", al(r, "S.Birim Fiyat-1")), yaz("Kâr", al(r, "Kar Oranı %"), " %"), yaz("Elimizde", al(r, "Elimizde"))].filter(Boolean).join(" · ");
    return "  <cac:InvoiceLine>" + e("ID", i + 1) + (not ? e("Note", not) : "") + e("InvoicedQuantity", miktar, ' unitCode="' + (kalemKg(k) ? "KGM" : "C62") + '"') + para("LineExtensionAmount", tutar) + vergi([[oran, tutar, kdv]], tutar, kdv) +
      "<cac:Item>" + e("Name", al(r, "Ürün Adı")) + (al(r, "Marka") ? e("BrandName", al(r, "Marka")) : "") + (b ? ["Buyers", "Sellers", "Manufacturers"].map(x => "<cac:" + x + "ItemIdentification>" + e("ID", b) + "</cac:" + x + "ItemIdentification>").join("") : "") + "</cac:Item><cac:Price>" + e("PriceAmount", dortHane(alis), TL) + "</cac:Price></cac:InvoiceLine>\n";
  }).join("");
  const taraf = (tur, ad) => "  <cac:" + tur + "><cac:Party><cac:PartyName>" + e("Name", ad) + "</cac:PartyName></cac:Party></cac:" + tur + ">\n", matrah = kurus(toplam), kdvli = kurus(toplam + kdvToplam);
  return '<?xml version="1.0" encoding="UTF-8"?>\n<?xml-stylesheet type="text/css" href="data:text/css;charset=utf-8,' + encodeURIComponent(XML_GORUNUM).replace(/'/g, "%27") + '"?>\n' +
    '<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">\n  ' +
    [e("UBLVersionID", "2.1"), e("CustomizationID", "ZUMRUT-PORTAL"), e("ProfileID", "MALALIMSAYIMI"), e("ID", f.baslik || "Fatura"), e("CopyIndicator", "false"), e("IssueDate", tarihYmd(t)), e("IssueTime", [t.getHours(), t.getMinutes(), t.getSeconds()].map(n => String(n).padStart(2, "0")).join(":")), e("InvoiceTypeCode", "SATIS"),
      e("Note", "Zümrüt Portal mal alım kaydıdır, resmî e-Fatura değildir."), e("Note", "Sayan: " + (f.personel || "-")), e("DocumentCurrencyCode", "TRY"), e("LineCountNumeric", (f.kalemler || []).length)].join("\n  ") + "\n" +
    taraf("AccountingSupplierParty", f.baslik || "Fatura") + taraf("AccountingCustomerParty", "ZÜMRÜT GROSS - " + subeAdi(faturaSubeId(f))) +
    "  " + vergi([...oranlar.values()].sort((a, b) => a[0] - b[0]).map(([o, m, v]) => [o, kurus(m), kurus(v)]), matrah, kurus(kdvToplam)) + "\n" +
    "  <cac:LegalMonetaryTotal>" + para("LineExtensionAmount", matrah) + para("TaxExclusiveAmount", matrah) + para("TaxInclusiveAmount", kdvli) + para("PayableAmount", kdvli) + "</cac:LegalMonetaryTotal>\n" + satirlar + "</Invoice>\n";
}
const xmlAdi = f => (dosyaAdiSade(f.baslik) || "fatura") + ".xml";
async function xmlIndir(hepsi) {   // hepsi: ekrandaki süzgece uyan bütün faturalar, her biri ayrı XML olarak tek ZIP'te
  if (!aktifKullanici || aktifKullanici.rol !== "admin") { alert("XML indirme yalnızca yöneticiye açıktır."); return; }
  const f = tumFaturalar[$("faturaSecici").value], l = hepsi ? filtrelenmisFaturalar().map(x => x[1]) : f ? [f] : [];
  if (!l.length) { alert(hepsi ? "Dışa aktarılacak fatura bulunamadı." : "İndirilecek fatura seçilmedi."); return; }
  const fiyatlar = await faturaFiyatlari(l), kod = new TextEncoder();
  if (hepsi) dosyaIndir(zipYaz(l.map(x => ({ ad: dosyaAdiSade(subeAdi(faturaSubeId(x))) + "/" + xmlAdi(x), veri: kod.encode(faturaXml(x, fiyatlar)) }))), "Zumrut_Faturalar_XML_" + tarihYmd(new Date()) + ".zip");
  else dosyaIndir(new Blob([faturaXml(f, fiyatlar)], { type: "application/xml;charset=utf-8" }), xmlAdi(f));
  uyari("📑 " + l.length + " fatura XML olarak indirildi.");
}

async function topluExcelIndir() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  const rows = filtrelenmisFaturalar().map(x => x[1]);
  if (!rows.length) { alert("Dışa aktarılacak fatura bulunamadı."); return; }
  if (!window.XLSX) { alert("Excel kütüphanesi yüklenemedi."); return; }

  const fiyatlar = await faturaFiyatlari(rows), wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, faturaOzetSayfasi(rows), "Fatura Özeti");
  XLSX.utils.book_append_sheet(wb, kalemSayfasi(rows.flatMap(f => satirlariHazirla(f, fiyatlar))), "Tüm Kalemler");

  const dosyaAdi = "Zumrut_Faturalar_" + tarihYmd(new Date()) + ".xlsx";
  XLSX.writeFile(wb, dosyaAdi);
  uyari("📦 " + rows.length + " fatura Excel olarak indirildi.");
}

/* GÜNÜN TOPLU EXCEL'İ: seçilen günün bütün faturalarındaki ürünler, her şube için tek dosyada.
   İlk sayfa tek tek inen faturayla aynı sütunlardadır (etiket programı ilk sayfayı okur). Ekrandaki süzgeçlere ve üstteki şube seçimine bakmaz. */
let topluHazirlaniyor = false;
function topluSubeleri() { return SUBE_IDLERI.filter(id => tumSube() || aktifKullanici.subeId === id); }
function topluGunFaturalari(sube) {
  const g = $("topluGun").value;
  return Object.values(tumFaturalar).filter(f => faturaSubeId(f) === sube && (f.kalemler || []).length && tarihYmd(faturaTarihi(f)) === g).sort((a, b) => faturaTarihi(a) - faturaTarihi(b));
}
function topluGunCiz() {
  const g = $("topluGun"), bugun = tarihYmd(new Date());
  if (!g.value || (g.value === g.dataset.bugun && g.value !== bugun)) g.value = bugun;   // sayfa ertesi güne açık kaldıysa yeni güne geçer
  g.dataset.bugun = bugun;
  const l = topluSubeleri().map(id => [id, topluGunFaturalari(id)]), dolu = l.filter(x => x[1].length).length;
  $("topluSubeler").innerHTML = l.map(([id, f]) => '<button type="button" class="sube-' + id + '" onclick="topluSubeIndir(\'' + id + '\')"' + (f.length ? "" : " disabled") + '><b>📊 ' + esc(subeAdi(id)) + '</b><span>' +
    (f.length ? f.length + " fatura · " + tumKalemler(f).length + " kalem" : "bu gün fatura yok") + '</span></button>').join("") +
    (dolu > 1 ? '<button type="button" class="toplu-iki" onclick="topluSubeIndir()"><b>⬇️ İkisini birden indir</b><span>2 ayrı Excel iner</span></button>' : "");
}
async function topluSubeIndir(sube) {
  if (!aktifKullanici || aktifKullanici.rol !== "admin" || topluHazirlaniyor) return;
  if (!window.XLSX) { alert("Excel kütüphanesi yüklenemedi. İnterneti kontrol edip sayfayı yenileyin."); return; }
  const gun = $("topluGun").value, l = topluSubeleri().filter(id => !sube || id === sube).map(id => [id, topluGunFaturalari(id)]).filter(x => x[1].length);
  if (!l.length) { alert("Bu gün için fatura yok."); return; }
  topluHazirlaniyor = true;
  uyari("⏳ Excel hazırlanıyor…", false, 20000);
  try {
    const fiyatlar = await faturaFiyatlari(l.flatMap(x => x[1]));
    for (let i = 0; i < l.length; i++) {
      const [id, faturalar] = l[i], wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, kalemSayfasi(faturalar.flatMap(f => satirlariHazirla(f, fiyatlar))), "Tüm Kalemler");
      XLSX.utils.book_append_sheet(wb, faturaOzetSayfasi(faturalar), "Fatura Özeti");
      if (i) await new Promise(r => setTimeout(r, 900));   // art arda iki indirmede tarayıcı ikinciyi yutmasın
      XLSX.writeFile(wb, "Toplu_" + buyukAd(subeAdi(id)).replace(/[^A-Z0-9]+/g, "_") + "_" + gun + ".xlsx");
    }
    uyari("📦 İndirildi: " + l.map(([id, f]) => subeAdi(id) + " " + tumKalemler(f).length + " kalem").join(" · "), false, 4000);
  } catch (e) { uyari("Excel hazırlanamadı", true); alert("Excel hazırlanamadı: " + hataMetni(e)); }
  finally { topluHazirlaniyor = false; }
}

/* YENİ SÜRÜM UYARISI */
function uygulamaSurumunuKontrolEt(snap) {
  if (!aktifKullanici || !SURUM || snap.metadata.hasPendingWrites) return;
  const guncel = snap.exists ? String(snap.data().guncelSurum || "") : "";
  // "Tüm Şubeler" yöneticisi yeni sürümü açtığında yayınlanan sürüm belgeye yazılır; diğer cihazlar farkı görür.
  if (aktifKullanici.rol === "admin" && tumSube() && surumKarsilastir(SURUM, guncel) > 0) {
    db.collection("meta").doc("uygulama").set({
      guncelSurum: SURUM,
      guncelleme: firebase.firestore.FieldValue.serverTimestamp(),
      guncelleyen: aktifKullanici.ad
    }, { merge: true }).catch(e => console.error("Sürüm bilgisi yazılamadı", e));
    return;
  }
  const bar = $("guncellemeCubugu");
  if (bar) bar.style.display = guncel && surumKarsilastir(guncel, SURUM) > 0 ? "flex" : "none";
}
// Adrese zaman damgası eklenir: telefon önbelleğindeki eski index.html yerine sunucudaki yenisi istenir.
function yeniSurumeGec() {
  location.replace(location.pathname + "?s=" + Date.now());
}

/* ŞUBE ARAYÜZÜ, YETKİLER VE SÜRÜM GÖSTERGESİ */
function profilSubeId(u) {
  return (u.subeId === "tum" || SUBE_IDLERI.includes(u.subeId)) ? u.subeId : (u.role === "admin" ? "tum" : "osmangazi");
}

function subeSecicileriDoldur() {
  const secenek = (tumu, bos) =>
    (bos ? '<option value="">' + bos + '</option>' : '') +
    SUBE_IDLERI.map(id => '<option value="' + id + '">' + esc(subeler[id]) + '</option>').join("") +
    (tumu ? '<option value="tum">Tüm Şubeler</option>' : '');
  const doldur = (id, html) => { const el = $(id); if (!el) return; const o = el.value; el.innerHTML = html; if (o && Array.from(el.options).some(x => x.value === o)) el.value = o; };
  doldur("subeFiltre", secenek(false, "Tüm Şubeler"));
  doldur("sayimSube", secenek(false));
  doldur("yeniPersonelSube", secenek(true));
  doldur("yetkiSube", secenek(true));
  if ($("sayimSube") && !$("sayimSube").value) $("sayimSube").value = Depo.oku("zumrut_sayim_sube", "osmangazi");
  if ($("subeAdOsmangazi")) $("subeAdOsmangazi").value = subeler.osmangazi;
  if ($("subeAdHatip")) $("subeAdHatip").value = subeler.hatip;
}

function arayuzuSubeVeYetkiyeGoreKur() {
  if (!aktifKullanici) return;
  if ($("surumRozet")) $("surumRozet").textContent = SURUM ? "Sürüm " + SURUM : "";
  subeSecicileriDoldur();
  const tum = tumSube(), admin = aktifKullanici.rol === "admin";
  $("aktifKullaniciTag").innerText = "👤 " + aktifKullanici.ad + " · " + subeAdi(aktifKullanici.subeId);
  if ($("subeFiltreAlani")) $("subeFiltreAlani").style.display = tum ? "flex" : "none";
  if ($("sayimSubeAlani")) $("sayimSubeAlani").style.display = subeSecebilir() ? "block" : "none";
  if ($("yeniPersonelSube")) $("yeniPersonelSube").value = "osmangazi";
  if ($("subeAdlariKart")) $("subeAdlariKart").style.display = admin && tum ? "block" : "none";
  const goster = (id, acik) => { if ($(id)) $(id).style.display = acik ? "" : "none"; };
  goster("btnGecmisDuzenle", izinVar("faturaDuzenle"));
  goster("btnGecmisSil", izinVar("faturaSil"));
  goster("btnGecmisExcel", admin);
  goster("btnGecmisPdf", izinVar("raporGor"));
  goster("urunGelismis", admin);
  goster("btnStokIndir", admin);
  goster("btnTabUrunler", admin || urunYetkisi());
}

function subeFiltreDegisti() {
  subeFiltre = $("subeFiltre") ? $("subeFiltre").value : "";
  faturaListesiGuncelle();
  portalOzetCiz();
  copKutusuCiz();
  islemGecmisiCiz();
  karsFaturaListesiDoldur();
}

// Şube alanı olmayan eski faturalara bir kez "osmangazi" yazılır; böylece şube kurallarıyla eski kayıtlar da okunabilir kalır.
let subeAtamaDenendi = false;
async function eskiFaturalaraSubeAta() {
  if (subeAtamaDenendi || !tumSube() || aktifKullanici.rol !== "admin") return;
  const eksik = Object.values(tumFaturalar).concat(Object.values(copFaturalar)).filter(f => !f.subeId);
  if (!eksik.length) return;
  subeAtamaDenendi = true;
  try {
    let b = db.batch(), n = 0;
    for (const f of eksik) {
      b.update(db.collection("invoices").doc(f.id), { subeId: faturaSubeId(f) });   // sahibinin şubesi, bilinmiyorsa Osmangazi
      if (++n >= 400) { await b.commit(); b = db.batch(); n = 0; }
    }
    if (n) await b.commit();
    islemKaydet("sube_atama", eksik.length + " eski faturaya şube atandı (sahibinin şubesi, bilinmiyorsa Osmangazi)", "", "osmangazi");
    uyari("🏬 " + eksik.length + " eski faturaya şube atandı");
  } catch (e) {
    subeAtamaDenendi = false;
    console.error("Eski faturalara şube atanamadı", e);
  }
}

async function subeAdlariKaydet() {
  if (!tumSube() || aktifKullanici.rol !== "admin") return;
  const o = $("subeAdOsmangazi").value.trim(), h = $("subeAdHatip").value.trim();
  if (!o || !h) { alert("İki şube adı da dolu olmalı."); return; }
  try {
    await db.collection("meta").doc("subeler").set({ osmangazi: o, hatip: h });
    subeler.osmangazi = o; subeler.hatip = h;
    arayuzuSubeVeYetkiyeGoreKur();
    adminKullaniciTablosuCiz();
    islemKaydet("sube_adlari", "Şube adları: " + o + " / " + h, "");
    uyari("✅ Şube adları kaydedildi");
  } catch (e) { alert("Şube adları kaydedilemedi: " + hataMetni(e)); }
}

/* PERSONEL ŞUBE VE YETKİLERİ */
let yetkiHedefId = "";
function personelYetkiAc(id) {
  const u = kullanicilar.find(x => x.id === id);
  if (!u || aktifKullanici.rol !== "admin") return;
  yetkiHedefId = id;
  const admin = u.role === "admin";
  $("yetkiBaslik").innerText = u.ad + " — Şube ve Yetkiler";
  $("yetkiSube").value = profilSubeId(u);
  Object.keys(IZIN_ETIKETLERI).forEach(k => {
    const el = $("izin_" + k);
    const v = (u.izinler || {})[k];
    el.checked = admin ? true : (v === undefined ? !!VARSAYILAN_IZIN[k] : !!v);
    el.disabled = admin;
  });
  $("yetkiNot").innerText = admin ? "Yönetici rolünde tüm yetkiler açıktır; yalnızca şube seçilebilir." : "İşaretli olmayan yetkiler hem ekranda hem veritabanı kurallarında kapalıdır.";
  $("yetkiModal").style.display = "flex";
}
function personelYetkiKapat() { $("yetkiModal").style.display = "none"; yetkiHedefId = ""; }
async function personelYetkiKaydet() {
  const u = kullanicilar.find(x => x.id === yetkiHedefId);
  if (!u || aktifKullanici.rol !== "admin") return;
  const subeId = $("yetkiSube").value;
  if (u.id === aktifKullanici.id && subeId !== "tum" && !confirm("Kendi hesabınızı tek bir şubeye bağlıyorsunuz; diğer şubenin kayıtlarını artık göremezsiniz. Devam edilsin mi?")) return;
  const izinler = {};
  Object.keys(IZIN_ETIKETLERI).forEach(k => { izinler[k] = !!$("izin_" + k).checked; });
  try {
    await db.collection("profiles").doc(u.id).update({ subeId, izinler });
    islemKaydet("personel_yetki", u.ad + ": şube=" + subeAdi(subeId) + ", yetkiler: " +
      Object.keys(izinler).filter(k => izinler[k]).map(k => IZIN_ETIKETLERI[k]).join(", "), u.id);
    personelYetkiKapat();
    await adminKullaniciTablosuCiz();
    uyari("✅ " + u.ad + " için şube ve yetkiler kaydedildi");
  } catch (e) { alert("Kaydedilemedi: " + hataMetni(e)); }
}

/* FATURADAN ÇÖPE ATILAN ÜRÜNLER: faturanın copKalemler alanında durur. kalemler'de olmadıkları için Excel, XML, PDF ve toplamlara girmezler.
   Alış fiyatı buraya yazılmaz (personel kendi faturasını okur). updatedAt'e dokunulmaz: faturanın günü odur. */
const copKimlik = k => [k.barkod, k.sira, k.silinme].join("|");
async function faturaKalemTasi(id, yon, k) {   // yon: "cop" | "geri" | "sil" (k birden çok kalem de olabilir) → taşınan kalem
  if (yon === "sil") return copKalemleriSil(id, [].concat(k));
  const f = tumFaturalar[id], ref = db.collection("invoices").doc(id), ayni = y => copKimlik(y) === copKimlik(k);
  let kalemler, cop, x;
  await db.runTransaction(async t => {
    const s = await t.get(ref), e = s.exists ? s.data() : {};
    kalemler = (e.kalemler || []).map(y => Object.assign({}, y)); cop = (e.copKalemler || []).slice();
    const l = yon === "cop" ? kalemler : cop;
    let i = l.findIndex(yon === "cop" ? y => y.barkod === k.barkod && String(y.sira) === String(k.sira) : ayni);
    if (i < 0 && yon === "cop") i = l.findIndex(y => y.barkod === k.barkod);
    if (i < 0 || e.silindi === true || (yon === "cop" && l.length < 2)) throw new Error("Fatura bu arada değişmiş. Sayfayı yenileyip yeniden deneyin.");
    x = Object.assign({}, l.splice(i, 1)[0]);
    if (yon === "cop") { if (!x.urun && k.urun) x.urun = k.urun; Object.assign(x, { silinme: Date.now(), silen: aktifKullanici.ad || "" }); cop.push(x); }
    if (yon === "geri") {
      const y = Object.assign({}, x), var_ = kalemler.find(q => q.barkod === y.barkod);
      delete y.silinme; delete y.silen;
      if (var_) var_.adet = uclu((+var_.adet || 0) + (+y.adet || 0));
      else { const j = kalemler.findIndex(q => +q.sira > +y.sira); kalemler.splice(j < 0 ? kalemler.length : j, 0, y); }   // eski sırasına
    }
    t.update(ref, { kalemler, copKalemler: cop.length ? cop : firebase.firestore.FieldValue.delete() });
  });
  for (const g of new Set([f, tumFaturalar[id]])) if (g) { g.kalemler = kalemler; g.copKalemler = cop; }   // canlı dinleyici gelmeden Excel de doğru olsun
  const n = { cop: "çöpe atıldı", geri: "çöpten geri yüklendi" }[yon], sube = faturaSubeId(f || {});
  islemKaydet("urun_cop", ("'" + ((f || {}).baslik || "") + "' — " + (x.urun || x.barkod) + " (" + x.barkod + ", " + sayiYaz(+x.adet || 0) + ") " + n).slice(0, 300), id, sube);
  copKutusuCiz(); faturaListesiGuncelle(); portalOzetCiz();
  return x;
}
async function copKalemleriSil(id, l) {
  const f = tumFaturalar[id], ref = db.collection("invoices").doc(id), sil = new Set(l.map(copKimlik));
  let cop;
  await db.runTransaction(async t => {
    const s = await t.get(ref);
    cop = ((s.exists && s.data().copKalemler) || []).filter(y => !sil.has(copKimlik(y)));
    if (s.exists) t.update(ref, { copKalemler: cop.length ? cop : firebase.firestore.FieldValue.delete() });
  });
  for (const g of new Set([f, tumFaturalar[id]])) if (g) g.copKalemler = cop;
  islemKaydet("urun_cop", ("'" + ((f || {}).baslik || "") + "' — çöpten kalıcı silinen " + l.length + " ürün: " + l.map(x => (x.urun || "") + " " + x.barkod).join(", ")).slice(0, 300), id, faturaSubeId(f || {}));
  copKutusuCiz();
}
const copUrunleri = () => Object.values(tumFaturalar).flatMap(f => (f.copKalemler || []).map(k => ({ f, k }))).sort((a, b) => (b.k.silinme || 0) - (a.k.silinme || 0));
function copUrunHtml(l) {
  return '<h3 style="margin-top:16px;">📦 Faturadan çıkarılan ürünler (' + l.length + ')</h3>' + l.slice(0, 200).map(({ f, k }) =>
    '<div class="kayitsiz-item">' + copKutuHtml(copUrunAnahtar({ f, k })) + '<div style="flex:1"><b>' + esc(kalemAdi(k, faturaSubeId(f)) || "Adsız ürün") + '</b> — ' + sayiYaz(+k.adet || 0) + (kalemKg(k) ? " KG" : " adet") +
      '<div class="not">' + esc(barkodGoster(k.barkod)) + ' · 🧾 ' + esc(f.baslik || "(Başlıksız)") + ' · 🏬 ' + esc(subeAdi(faturaSubeId(f))) + ' · Silen: ' + esc(k.silen || "-") + ' · ' + esc(k.silinme ? new Date(k.silinme).toLocaleString("tr-TR") : "-") + '</div>' +
      '<div class="action-group"><button class="btn-del" style="background:#178968" data-id="' + esc(f.id) + '" data-k="' + esc(copKimlik(k)) + '" onclick="copUrunIs(this,\'geri\')">♻️ Geri Yükle</button>' +
      '<button class="btn-del" style="background:#7f1d1d" data-id="' + esc(f.id) + '" data-k="' + esc(copKimlik(k)) + '" onclick="copUrunIs(this,\'sil\')">Kalıcı Sil</button></div></div></div>').join("") +
    (l.length > 200 ? '<div class="not">İlk 200 ürün gösteriliyor.</div>' : "");
}
/* Toplu silme: kutular işaretlenir ya da "Hepsini seç". Yalnız ekrandaki şube süzgecine uyan kayıtlar seçilir. */
const copSecili = new Set(), copUrunAnahtar = x => "u|" + x.f.id + "|" + copKimlik(x.k);
const copGorunen = () => Object.values(copFaturalar).filter(subeUygun).map(f => ({ a: "f|" + f.id, f })).concat(copUrunleri().filter(x => subeUygun(x.f)).map(x => ({ a: copUrunAnahtar(x), f: x.f, k: x.k })));
const copKutuHtml = a => '<input type="checkbox" class="cop-sec" aria-label="Seç" data-a="' + esc(a) + '"' + (copSecili.has(a) ? " checked" : "") + ' onchange="copSec(this)">';
function copSec(e) { if (e.checked) copSecili.add(e.dataset.a); else copSecili.delete(e.dataset.a); copBarCiz(); }
function copHepsiniSec(ac) { copSecili.clear(); if (ac) copGorunen().forEach(x => copSecili.add(x.a)); document.querySelectorAll("#copListesi .cop-sec").forEach(e => { e.checked = ac; }); copBarCiz(); }
function copBarCiz() {
  const n = copGorunen().length, s = copSecili.size;
  $("copBar").style.display = n ? "" : "none";
  $("copHepsi").checked = n > 0 && s === n; $("copHepsi").indeterminate = s > 0 && s < n;
  $("copHepsiYazi").innerText = "Hepsini seç (" + n + ")";
  $("btnCopTopluSil").disabled = copSiliniyor || !s;
  $("btnCopTopluSil").innerText = copSiliniyor ? "⏳ Siliniyor…" : s ? "🗑️ Seçilen " + s + " kaydı kalıcı sil" : "🗑️ Silmek için seçin";
}
let copSiliniyor = false;
async function copTopluSil() {
  if (copSiliniyor || !aktifKullanici || aktifKullanici.rol !== "admin") return;
  const sec = copGorunen().filter(x => copSecili.has(x.a)), fl = sec.filter(x => !x.k), ul = sec.filter(x => x.k);
  if (!sec.length || !confirm([fl.length ? fl.length + " fatura" : "", ul.length ? ul.length + " ürün" : ""].filter(Boolean).join(" ve ") + " KALICI olarak silinecek." + (fl.length ? "\nFaturalara yazdığınız alış fiyatları da gider." : "") + "\n\nGeri alınamaz. Devam edilsin mi?")) return;
  let silinen = 0;
  copSiliniyor = true; copBarCiz();
  try {
    for (let i = 0; i < fl.length; i += 200) {
      const l = fl.slice(i, i + 200).map(x => x.f).filter(f => copFaturalar[f.id]), w = db.batch();   // bu arada geri yüklenen silinmez
      if (!l.length) continue;
      l.forEach(f => { w.delete(db.collection("invoices").doc(f.id)); w.delete(alisBelge(f.id)); });
      await w.commit();
      silinen += l.length;
      islemKaydet("fatura_kalici_sil", (l.length + " fatura kalıcı olarak silindi: " + l.map(f => f.baslik).join(", ")).slice(0, 300), l.length === 1 ? l[0].id : "", l.length === 1 ? faturaSubeId(l[0]) : "");
      l.forEach(f => { delete copFaturalar[f.id]; });
    }
    for (const id of new Set(ul.map(x => x.f.id))) { const l = ul.filter(x => x.f.id === id).map(x => x.k); await copKalemleriSil(id, l); silinen += l.length; }
    uyari("🗑️ " + silinen + " kayıt kalıcı olarak silindi");
  } catch (e) { alert("Silme tamamlanamadı: " + hataMetni(e) + "\n" + silinen + " / " + sec.length + " kayıt silindi, kalanlar çöp kutusunda duruyor."); }
  finally { copSiliniyor = false; copKutusuCiz(); }
}
async function copUrunIs(d, yon) {
  const f = tumFaturalar[d.dataset.id], k = f && (f.copKalemler || []).find(y => copKimlik(y) === d.dataset.k);
  if (!k || !aktifKullanici || aktifKullanici.rol !== "admin") return;
  const ad = kalemAdi(k, faturaSubeId(f)) || "Adsız ürün", var_ = (f.kalemler || []).find(y => y.barkod === k.barkod);
  if (yon === "sil" && !confirm(ad + " KALICI olarak silinecek. Geri alınamaz. Devam edilsin mi?")) return;
  if (yon === "geri" && var_ && !confirm(ad + " bu faturada zaten var (" + sayiYaz(+var_.adet || 0) + "). Çöpteki " + sayiYaz(+k.adet || 0) + " üstüne eklensin mi?")) return;
  d.disabled = true;
  try { await faturaKalemTasi(f.id, yon, k); uyari(yon === "geri" ? "♻️ " + ad + " faturaya geri yüklendi" : "🗑️ " + ad + " kalıcı olarak silindi"); }
  catch (e) { d.disabled = false; alert((yon === "geri" ? "Geri yüklenemedi: " : "Silinemedi: ") + hataMetni(e)); }
}

/* ÇÖP KUTUSU */
function copKutusuCiz() {
  const el = $("copListesi");
  if (!el || !aktifKullanici || aktifKullanici.rol !== "admin") return;
  const tarih = f => f.silinmeTarihi && typeof f.silinmeTarihi.toDate === "function" ? f.silinmeTarihi.toDate() : new Date(0);
  const rows = Object.values(copFaturalar).filter(subeUygun).sort((a, b) => tarih(b) - tarih(a));
  if ($("copSayac")) $("copSayac").innerText = Object.keys(copFaturalar).length + copUrunleri().length;
  const urunler_ = copUrunleri().filter(x => subeUygun(x.f)), gorunen = new Set(copGorunen().map(x => x.a));
  copSecili.forEach(a => { if (!gorunen.has(a)) copSecili.delete(a); });
  copBarCiz();
  if (!rows.length && !urunler_.length) { el.innerHTML = '<div class="not" style="padding:12px;">Çöp kutusu boş.</div>'; return; }
  el.innerHTML = (rows.length && urunler_.length ? '<h3>🧾 Silinen faturalar (' + rows.length + ')</h3>' : "") + rows.map(f => {
    const t = tarih(f);
    return '<div class="kayitsiz-item">' + copKutuHtml("f|" + f.id) + '<div style="flex:1">' +
      '<b>' + esc(f.baslik || "(Başlıksız)") + '</b> — ' + esc(f.personel || "-") + ' · 🏬 ' + esc(subeAdi(faturaSubeId(f))) +
      '<div class="not">' + (f.kalemler || []).length + ' kalem / ' + toplamYaz(f.kalemler) + ' · Silen: ' + esc(f.silenKullanici || "-") +
      ' · ' + (t.getTime() > 0 ? esc(t.toLocaleString("tr-TR")) : "-") + '</div>' +
      '<div class="action-group">' +
        '<button class="btn-del" style="background:#178968" data-id="' + esc(f.id) + '" onclick="copGeriYukle(this.dataset.id)">♻️ Geri Yükle</button>' +
        '<button class="btn-del" style="background:#7f1d1d" data-id="' + esc(f.id) + '" onclick="copKaliciSil(this.dataset.id)">Kalıcı Sil</button>' +
      '</div></div></div>';
  }).join("") + (urunler_.length ? copUrunHtml(urunler_) : "");
}

async function copGeriYukle(id) {
  const f = copFaturalar[id];
  if (!f || aktifKullanici.rol !== "admin" || !confirm("'" + f.baslik + "' faturası geri yüklensin mi?")) return;
  const FV = firebase.firestore.FieldValue;
  try {
    await db.collection("invoices").doc(id).update({ silindi: FV.delete(), silinmeTarihi: FV.delete(), silenKullanici: FV.delete(), silenUid: FV.delete() });
    islemKaydet("fatura_geri_yukle", "'" + f.baslik + "' çöp kutusundan geri yüklendi (" + (f.personel || "") + ")", id, faturaSubeId(f));
    uyari("♻️ Fatura geri yüklendi");
  } catch (e) { alert("Geri yüklenemedi: " + hataMetni(e)); }
}

async function copKaliciSil(id) {
  const f = copFaturalar[id];
  if (!f || aktifKullanici.rol !== "admin") return;
  if (!confirm("'" + f.baslik + "' faturası KALICI olarak silinecek. Bu işlem geri alınamaz. Devam edilsin mi?")) return;
  try {
    await db.collection("invoices").doc(id).delete();
    if (aktifKullanici.rol === "admin") alisBelge(id).delete().catch(() => {});   // yazılmış alış fiyatları da gider
    islemKaydet("fatura_kalici_sil", "'" + f.baslik + "' kalıcı olarak silindi (" + (f.personel || "") + ")", id, faturaSubeId(f));
    delete copFaturalar[id];
    copKutusuCiz();
    uyari("🗑️ Fatura kalıcı olarak silindi");
  } catch (e) { alert("Silinemedi: " + hataMetni(e)); }
}

/* İŞLEM GEÇMİŞİ */
let islemKayitlari = [];
const ISLEM_ADLARI = {
  eksik_duzelt: "Ana Eksik ürün düzeltme", yedek: "Yedek alma", temizlik: "Eski kayıt temizliği", tahsilat_sil: "Tahsilat fotoğrafı silme",
  fatura_olustur: "Fatura oluşturma", fatura_duzenle: "Fatura düzenleme", fatura_sil: "Fatura silme (çöp)", urun_cop: "Faturadan ürün çıkarma (çöp)", fiyat_kontrol: "Fiyat Kontrol: satış fiyatı değişikliği",
  fatura_geri_yukle: "Fatura geri yükleme", fatura_kalici_sil: "Fatura kalıcı silme",
  urun_ekle: "Ürün ekleme", urun_duzenle: "Ürün düzenleme", urun_sil: "Ürün silme", urun_excel: "Ürün Excel yükleme",
  urun_listesi: "Ürün listesi güncelleme", urun_liste_degistir: "Ürün listesi toplu değiştirme",
  personel_ekle: "Personel ekleme", personel_yetki: "Şube / yetki değişikliği", personel_rol: "Rol değişikliği", personel_erisim: "Erişim açma / kapama", personel_sil: "Profil silme",
  bildirim_onay: "Ürün bildirimi onayı", bildirim_sil: "Ürün bildirimi silme", manav_alim: "Manav alımı", sube_atama: "Eski faturalara şube atama", sube_adlari: "Şube adları"
};
async function islemGecmisiYukle() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  const bas = $("islemTarihBas").value, bit = $("islemTarihBit").value;
  $("islemDurum").innerText = "Yükleniyor…";
  try {
    let q = db.collection("auditLog");
    if (tumSube()) {
      q = q.orderBy("ts", "desc");
      if (bas) q = q.where("ts", ">=", firebase.firestore.Timestamp.fromDate(new Date(bas + "T00:00:00")));
      if (bit) q = q.where("ts", "<=", firebase.firestore.Timestamp.fromDate(new Date(bit + "T23:59:59.999")));
    } else {
      q = q.where("subeId", "==", aktifKullanici.subeId);   // bileşik indeks gerekmesin: tarih süzmesi tarayıcıda
    }
    const s = await q.limit(300).get();
    islemKayitlari = s.docs.map(d => Object.assign({ id: d.id }, d.data()));
    if (!tumSube()) {
      islemKayitlari = islemKayitlari.filter(r => {
        const t = r.ts && r.ts.toDate ? tarihYmd(r.ts.toDate()) : "";
        return (!bas || t >= bas) && (!bit || t <= bit);
      }).sort((a, b) => ((b.ts && b.ts.seconds) || 0) - ((a.ts && a.ts.seconds) || 0));
    }
    const sel = $("islemPersonel"), onceki = sel.value;
    const adlar = Array.from(new Set(islemKayitlari.map(r => r.ad).filter(Boolean))).sort((a, b) => a.localeCompare(b, "tr"));
    sel.innerHTML = '<option value="">Tüm Personeller</option>' + adlar.map(a => '<option value="' + esc(a) + '">' + esc(a) + '</option>').join("");
    if (adlar.includes(onceki)) sel.value = onceki;
    islemGecmisiCiz();
  } catch (e) {
    $("islemDurum").innerText = "Yüklenemedi: " + hataMetni(e);
  }
}
function islemGecmisiCiz() {
  const tb = $("islemTablosu");
  if (!tb) return;
  const p = $("islemPersonel").value;
  // Şube süzgecinde ortak ("tum") kayıtlar da görünür: ürün listesi gibi iki şubeyi birden ilgilendirir.
  const rows = islemKayitlari.filter(r => (!p || r.ad === p) && (!subeFiltre || r.subeId === "tum" || (r.subeId || "osmangazi") === subeFiltre));
  $("islemDurum").innerText = rows.length + " kayıt gösteriliyor" + (islemKayitlari.length >= 300 ? " (en yeni 300 kayıt yüklendi; tarih aralığını daraltın)" : "") + ".";
  tb.innerHTML = rows.map(r => {
    const t = r.ts && r.ts.toDate ? r.ts.toDate().toLocaleString("tr-TR") : "-";
    return '<tr><td>' + esc(t) + '</td><td>' + esc(r.ad || "-") + '</td><td>' + esc(subeAdi(r.subeId || "osmangazi")) + '</td>' +
      '<td><span class="badge">' + esc(ISLEM_ADLARI[r.islem] || r.islem || "") + '</span></td><td>' + esc(r.ozet || "") + '</td></tr>';
  }).join("");
}
function islemFiltreTemizle() {
  $("islemTarihBas").value = ""; $("islemTarihBit").value = ""; $("islemPersonel").value = "";
  islemGecmisiYukle();
}

/* TEDARİKÇİ FATURASI İLE SAYIM KARŞILAŞTIRMA */
let karsSonuc = null;
function barkodAnahtari(b) {
  b = String(b == null ? "" : b).trim().replace(/\s/g, "");
  return /^\d+$/.test(b) ? (b.replace(/^0+/, "") || "0") : b.toLocaleLowerCase("tr-TR");
}
function karsFaturaListesiDoldur() {
  const sel = $("karsFaturalar");
  if (!sel) return;
  ikiFaturaDoldur();
  const secili = new Set(Array.from(sel.selectedOptions).map(o => o.value));
  const rows = Object.entries(tumFaturalar).filter(x => subeUygun(x[1])).sort((a, b) => faturaTarihi(b[1]) - faturaTarihi(a[1]));
  sel.innerHTML = rows.map(x => '<option value="' + esc(x[0]) + '"' + (secili.has(x[0]) ? " selected" : "") + '>' +
    esc(x[1].baslik) + ' — ' + esc(x[1].personel || "") + ' [' + esc(subeAdi(faturaSubeId(x[1]))) + '] (' + (x[1].kalemler || []).length + ' kalem)</option>').join("");
}
/* İKİ KAYITLI FATURA: seçilen günün herhangi iki faturasında, birinde olup diğerinde olmayan barkodlar bulunur. */
let ikiSon = null;
const ikiTarih = f => faturaTarihi({ createdAt: f.createdAt, tarih: f.tarih });   // eklendiği gün; sonradan düzenlenince değişmez
function ikiFaturaSatirlari(gun) {
  return Object.entries(tumFaturalar).filter(x => subeUygun(x[1]) && (!gun || tarihYmd(ikiTarih(x[1])) === gun)).sort((a, b) => ikiTarih(b[1]) - ikiTarih(a[1]));
}
function ikiFaturaDoldur() {
  const g = $("ikiGun");
  if (!g.dataset.hazir) { g.dataset.hazir = "1"; g.value = tarihYmd(new Date()); }
  const l = ikiFaturaSatirlari(g.value), secili = () => $("ikiA").value + "|" + $("ikiB").value, once = secili();
  [["ikiA", 1], ["ikiB", 0]].forEach(([id, sira]) => {   // başta o günün son iki faturası, eskisi 1. sırada
    const s = $(id), eski = s.value;
    s.innerHTML = l.length ? l.map(([k, f]) => '<option value="' + esc(k) + '">' + esc(f.baslik) + ' · ' + esc(f.personel || "") + ' · ' + esc(subeAdi(faturaSubeId(f))) + ' · ' + esc(g.value ? String(f.tarih || "").split(" ")[1] || "" : f.tarih || "") + ' · ' + (f.kalemler || []).length + ' kalem</option>').join("")
      : '<option value="">' + (g.value ? "Bu gün fatura yok" : "Fatura yok") + '</option>';
    s.value = l.some(x => x[0] === eski) ? eski : (l[Math.min(sira, l.length - 1)] || [""])[0];
  });
  if (l.length > 1 && $("ikiA").value === $("ikiB").value) $("ikiB").value = l.find(x => x[0] !== $("ikiA").value)[0];
  if (secili() !== once) ikiSonucTemizle();
}
function ikiGunHepsi() { $("ikiGun").value = ""; ikiFaturaDoldur(); }
function ikiSonucTemizle() { ikiSon = null; $("ikiSonuc").innerHTML = ""; }
function ikiFaturaKarsilastir() {
  const a = tumFaturalar[$("ikiA").value], b = tumFaturalar[$("ikiB").value];
  if (!a || !b) { alert("Karşılaştırmak için iki fatura seçin."); return; }
  if (a === b) { alert("İki farklı fatura seçin."); return; }
  // Yalnız barkoda bakılır, adet farkı önemsizdir. Barkodsuz ürünün kodu her faturada başkadır: adıyla eşleşir.
  const [A, B] = [a, b].map(f => {
    const m = new Map();
    (f.kalemler || []).forEach(k => {
      const key = /^BZ-/.test(k.barkod) && k.urun ? "ad:" + k.urun.trim().toLocaleLowerCase("tr-TR") : barkodAnahtari(k.barkod), r = m.get(key) || { barkod: k.barkod, urun: "", birim: k.birim, adet: 0 };
      r.urun = r.urun || k.urun || urunAdi(barkodCoz(k.barkod));
      r.adet = Math.round((r.adet + (+k.adet || 0)) * 1000) / 1000;
      m.set(key, r);
    });
    return m;
  });
  const olmayan = (x, y) => [...x].filter(([key]) => !y.has(key)).map(z => z[1]).sort((p, q) => String(p.urun).localeCompare(String(q.urun), "tr"));
  ikiSon = { a, b, yalnizA: olmayan(A, B), yalnizB: olmayan(B, A), ortak: [...A.keys()].filter(key => B.has(key)).length };
  ikiFaturaCiz();
}
function ikiFaturaCiz() {
  const s = ikiSon, ad = f => esc(f.baslik) + ' <small>(' + esc(f.personel || "") + ', ' + esc(f.tarih || "") + ')</small>', fark = s.yalnizA.length + s.yalnizB.length;
  const bolum = (baslik, renk, l) => '<h3 class="kontrol-baslik" style="color:' + renk + '">' + baslik + ' (' + l.length + ')</h3>' + (l.length ? '<div class="table-wrap"><table><thead><tr><th>Barkod / Ürün</th><th>Adet</th></tr></thead><tbody>' +
    l.map(r => '<tr><td><b>' + esc(barkodGoster(r.barkod)) + '</b><span class="urun-ad">' + esc(r.urun || "Kayıtsız barkod") + '</span></td><td>' + esc(miktarYaz(r)) + '</td></tr>').join("") + '</tbody></table></div>' : '<div class="not">Yok.</div>');
  $("ikiSonuc").innerHTML = '<div class="iki-ozet"><div>1. ' + ad(s.a) + '</div><div>2. ' + ad(s.b) + '</div><div style="color:' + (fark ? "#b91c1c" : "#137a5e") + '">' +
    (fark ? "⚠️ " + fark + " barkod diğer faturada yok" : "✅ Bütün barkodlar iki faturada da var") + ' · ' + s.ortak + ' barkod ikisinde de var</div></div>' +
    (fark ? bolum("1. faturada var, 2. faturada yok", "#b91c1c", s.yalnizA) + bolum("2. faturada var, 1. faturada yok", "#6d28d9", s.yalnizB) + '<button class="btn btn-success" onclick="ikiFaturaExcel()">📊 Excel indir</button>' : "");
}
function ikiFaturaExcel() {
  if (!ikiSon) return;
  if (!window.XLSX) { alert("Excel kütüphanesi yüklenemedi."); return; }
  const s = ikiSon, sat = (l, d) => l.map(r => [barkodGoster(r.barkod), r.urun || "Kayıtsız barkod", kalemKg(r) ? "KG" : "Adet", r.adet, d]);
  const ws = XLSX.utils.aoa_to_sheet([["1. fatura", s.a.baslik, s.a.personel || "", s.a.tarih || ""], ["2. fatura", s.b.baslik, s.b.personel || "", s.b.tarih || ""], [], ["Barkod", "Ürün Adı", "Birim", "Adet", "Durum"]]
    .concat(sat(s.yalnizA, "1. faturada var, 2. faturada yok"), sat(s.yalnizB, "2. faturada var, 1. faturada yok")));
  ws["!cols"] = [{ wch: 18 }, { wch: 40 }, { wch: 14 }, { wch: 20 }, { wch: 34 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Karşılaştırma");
  XLSX.writeFile(wb, "Iki_Fatura_Karsilastirma_" + tarihYmd(new Date()) + ".xlsx");
}
function csvSatirlari(metin) {
  const ilk = metin.split(/\r?\n/).find(s => s.trim()) || "";
  const say = c => ilk.split(c).length - 1;
  const ayrac = say(";") >= say("\t") && say(";") >= say(",") ? ";" : (say("\t") >= say(",") ? "\t" : ",");
  const satirlar = [];
  let satir = [], hucre = "", tirnak = false;
  for (let i = 0; i < metin.length; i++) {
    const c = metin[i];
    if (tirnak) {
      if (c === '"' && metin[i + 1] === '"') { hucre += '"'; i++; }
      else if (c === '"') tirnak = false;
      else hucre += c;
    } else if (c === '"') tirnak = true;
    else if (c === ayrac) { satir.push(hucre); hucre = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && metin[i + 1] === "\n") i++;
      satir.push(hucre); hucre = "";
      if (satir.some(x => String(x).trim())) satirlar.push(satir);
      satir = [];
    } else hucre += c;
  }
  satir.push(hucre);
  if (satir.some(x => String(x).trim())) satirlar.push(satir);
  return satirlar;
}
// Tedarikçi dosyasını { anahtar → { barkod, adet } } olarak okur. Başlık varsa "barkod" ve "adet/miktar" sütunlarını bulur; yoksa 1. sütun barkod, 2. sütun adet.
async function tedarikciDosyasiOku(dosya) {
  let satirlar;
  if (/\.(xlsx|xlsm|xls)$/i.test(dosya.name)) {
    if (!window.XLSX) throw new Error("Excel kütüphanesi yüklenemedi; dosyayı CSV olarak kaydedip deneyin.");
    const wb = excelOku(await dosya.arrayBuffer());
    satirlar = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: "" });
  } else {
    satirlar = csvSatirlari((await dosya.text()).replace(/^\uFEFF/, ""));
  }
  let bi = 0, ai = 1, baslangic = 0;
  // Fatura dosyalarında tablonun üstünde firma adı, tarih gibi satırlar olabilir: başlık ilk 15 satırda aranır.
  const bas = Math.max(0, satirlar.slice(0, 15).findIndex(s => s.some(h => /barkod|^ean|gtin/.test(String(h).toLocaleLowerCase("tr-TR")))));
  const ilk = satirlar[bas] || [];
  if (ilk.some(h => /[a-zA-ZğüşıöçĞÜŞİÖÇ]/.test(String(h)))) {
    baslangic = bas + 1;
    const idx = re => ilk.findIndex(h => re.test(String(h).toLocaleLowerCase("tr-TR")));
    const b = idx(/barkod|ean|gtin/), a = idx(/adet|miktar|qty|quantity/);
    if (b >= 0) bi = b;
    if (a >= 0) ai = a; else if (bi === 0) ai = 1; else ai = 0;
  }
  const harita = new Map();
  let atlanan = 0;
  for (let r = baslangic; r < satirlar.length; r++) {
    const barkod = String(satirlar[r][bi] == null ? "" : satirlar[r][bi]).trim().replace(/\s/g, "");
    const adetHam = satirlar[r][ai];
    const adet = typeof adetHam === "number" ? adetHam : fiyatCoz(adetHam);   // "1.250,5" → 1250,5
    if (!barkod || adet === null || !isFinite(adet)) { if (barkod || String(adetHam).trim()) atlanan++; continue; }
    const k = barkodAnahtari(barkod);
    const m = harita.get(k) || { barkod, adet: 0 };
    m.adet = Math.round((m.adet + adet) * 1000) / 1000;
    harita.set(k, m);
  }
  return { harita, atlanan };
}

async function faturalariKarsilastir() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  const idler = Array.from($("karsFaturalar").selectedOptions).map(o => o.value);
  const dosya = $("karsDosya").files[0];
  if (!idler.length) { alert("Karşılaştırmak için en az bir kayıtlı sayım/fatura seçin."); return; }
  if (!dosya) { alert("Tedarikçi faturasının Excel veya CSV dosyasını seçin."); return; }
  try {
    const ted = await tedarikciDosyasiOku(dosya);
    const sayim = new Map();
    idler.forEach(id => (tumFaturalar[id].kalemler || []).forEach(k => {
      const key = barkodAnahtari(k.barkod);
      const m = sayim.get(key) || { barkod: k.barkod, adet: 0, urun: k.urun || "" };
      m.adet = Math.round((m.adet + (+k.adet || 0)) * 1000) / 1000;
      if (!m.urun && k.urun) m.urun = k.urun;
      sayim.set(key, m);
    }));
    const ad = (key, b, urun) => urun || urunler[barkodCoz(b)] || urunler[b] || "";
    const sonuc = { tam: [], eksik: [], fazla: [], faturadaSayimdaYok: [], sayimdaFaturadaYok: [], atlanan: ted.atlanan, dosya: dosya.name, faturalar: idler.map(id => tumFaturalar[id].baslik) };
    ted.harita.forEach((t, key) => {
      const s = sayim.get(key);
      const satir = { barkod: t.barkod, urun: ad(key, t.barkod, s && s.urun), fatura: t.adet, sayim: s ? s.adet : 0 };
      satir.fark = Math.round((satir.sayim - satir.fatura) * 1000) / 1000;
      if (!s) sonuc.faturadaSayimdaYok.push(satir);
      else if (satir.fark === 0) sonuc.tam.push(satir);
      else if (satir.fark < 0) sonuc.eksik.push(satir);
      else sonuc.fazla.push(satir);
    });
    sayim.forEach((s, key) => {
      if (!ted.harita.has(key)) sonuc.sayimdaFaturadaYok.push({ barkod: s.barkod, urun: ad(key, s.barkod, s.urun), fatura: 0, sayim: s.adet, fark: s.adet });
    });
    karsSonuc = sonuc;
    karsSonucCiz();
  } catch (e) {
    alert("Karşılaştırma yapılamadı: " + (e && e.message || e));
  }
}
function karsTablo(baslik, renk, satirlar, aciklama) {
  const MAX = 500;
  return '<div class="card" style="border-left:5px solid ' + renk + ';"><h3><span>' + baslik + ' (' + satirlar.length + ')</span></h3>' +
    '<div class="not" style="margin-top:0;">' + aciklama + '</div>' +
    (satirlar.length ? '<div class="table-wrap"><table><thead><tr><th>Barkod / Ürün</th><th>Fatura</th><th>Sayım</th><th>Fark</th></tr></thead><tbody>' +
      satirlar.slice(0, MAX).map(r => '<tr><td><b>' + esc(barkodGoster(r.barkod)) + '</b>' + (r.urun ? '<span class="urun-ad">' + esc(r.urun) + '</span>' : '<span class="urun-ad" style="color:#94a3b8;">Kayıtsız barkod</span>') + '</td>' +
        '<td>' + sayiYaz(r.fatura) + '</td><td>' + sayiYaz(r.sayim) + '</td><td><b style="color:' + (r.fark < 0 ? "#b91c1c" : r.fark > 0 ? "#b45309" : "#137a5e") + '">' + (r.fark > 0 ? "+" : "") + sayiYaz(r.fark) + '</b></td></tr>').join("") +
      '</tbody></table></div>' + (satirlar.length > MAX ? '<div class="not">İlk ' + MAX + ' satır gösteriliyor; tamamı Excel raporunda.</div>' : "") : '<div class="not">Kayıt yok.</div>') +
    '</div>';
}
function karsSonucCiz() {
  const s = karsSonuc;
  if (!s) { $("karsSonuc").innerHTML = ""; return; }
  $("btnKarsExcel").style.display = "inline-flex";
  $("karsSonuc").innerHTML =
    '<div class="not"><b>Dosya:</b> ' + esc(s.dosya) + ' · <b>Sayım:</b> ' + esc(s.faturalar.join(", ")) + (s.atlanan ? ' · ' + s.atlanan + ' satır okunamadı (barkod veya adet boş/geçersiz)' : '') + '</div>' +
    karsTablo("✅ Tam Eşleşenler", "#178968", s.tam, "Fatura ve sayım adedi aynı.") +
    karsTablo("⬇️ Eksik Gelenler", "#b91c1c", s.eksik, "Faturada yazandan az sayılan ürünler (sayım &lt; fatura).") +
    karsTablo("⬆️ Fazla Gelenler", "#b45309", s.fazla, "Faturada yazandan fazla sayılan ürünler (sayım &gt; fatura).") +
    karsTablo("❓ Tedarikçi faturasında olup sayımda çıkmayanlar", "#7f1d1d", s.faturadaSayimdaYok, "Faturada var, hiç sayılmamış.") +
    karsTablo("❔ Sayımda olup faturada olmayanlar", "#6d28d9", s.sayimdaFaturadaYok, "Sayılmış ama tedarikçi faturasında yok.");
}
function karsExcelIndir() {
  const s = karsSonuc;
  if (!s) { alert("Önce karşılaştırma yapın."); return; }
  if (!window.XLSX) { alert("Excel kütüphanesi yüklenemedi."); return; }
  const bas = ["Barkod", "Ürün Adı", "Fatura Adedi", "Sayım Adedi", "Fark"];
  const sat = r => [barkodGoster(r.barkod), r.urun || "Kayıtsız barkod", r.fatura, r.sayim, r.fark];
  const sayfa = (wb, ad, rows, ek) => {
    const ws = XLSX.utils.aoa_to_sheet([bas.concat(ek ? ["Durum"] : [])].concat(rows.map(r => sat(r).concat(ek ? [ek(r)] : []))));
    ws["!cols"] = [{ wch: 18 }, { wch: 34 }, { wch: 13 }, { wch: 13 }, { wch: 9 }, { wch: 28 }];
    XLSX.utils.book_append_sheet(wb, ws, ad);
  };
  const wb = XLSX.utils.book_new();
  const ozet = XLSX.utils.aoa_to_sheet([
    ["Tedarikçi dosyası", s.dosya], ["Karşılaştırılan sayımlar", s.faturalar.join(", ")], [],
    ["Kategori", "Kalem sayısı"],
    ["Tam eşleşen", s.tam.length], ["Eksik gelen", s.eksik.length], ["Fazla gelen", s.fazla.length],
    ["Faturada olup sayımda çıkmayan", s.faturadaSayimdaYok.length], ["Sayımda olup faturada olmayan", s.sayimdaFaturadaYok.length]
  ]);
  ozet["!cols"] = [{ wch: 34 }, { wch: 40 }];
  XLSX.utils.book_append_sheet(wb, ozet, "Özet");
  sayfa(wb, "Tam Eşleşen", s.tam);
  sayfa(wb, "Eksik Gelen", s.eksik);
  sayfa(wb, "Fazla Gelen", s.fazla);
  sayfa(wb, "Eşleşmeyenler", s.faturadaSayimdaYok.concat(s.sayimdaFaturadaYok), r => r.sayim === 0 && r.fatura > 0 ? "Faturada var, sayımda yok" : "Sayımda var, faturada yok");
  XLSX.writeFile(wb, "Fatura_Karsilastirma_" + tarihYmd(new Date()) + ".xlsx");
}

/* PDF RAPOR (pdfmake + Roboto: Türkçe karakterleri destekler; yalnızca ilk kullanımda yüklenir) */
let pdfYuklemeSozu = null;
function pdfKutuphanesiYukle() {
  if (window.pdfMake && window.pdfMake.vfs && Object.keys(window.pdfMake.vfs).length) return Promise.resolve();
  if (!pdfYuklemeSozu) {
    const yukle = src => new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = src; s.crossOrigin = "anonymous"; s.referrerPolicy = "no-referrer";
      s.onload = res; s.onerror = () => rej(new Error("PDF kütüphanesi yüklenemedi. İnternet bağlantınızı kontrol edin."));
      document.head.appendChild(s);
    });
    pdfYuklemeSozu = yukle("https://cdn.jsdelivr.net/npm/pdfmake@0.2.20/build/pdfmake.min.js")
      .then(() => yukle("https://cdn.jsdelivr.net/npm/pdfmake@0.2.20/build/vfs_fonts.js"))
      .catch(e => { pdfYuklemeSozu = null; throw e; });
  }
  return pdfYuklemeSozu;
}
function pdfDosyaAdi(ad) { return String(ad || "rapor").replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, "_"); }
async function pdfOlustur(icerik, dosyaAdi) {
  await pdfKutuphanesiYukle();
  const baslik = s => ({ text: s, fontSize: 9, bold: true, fillColor: "#e2e8f0", margin: [0, 2, 0, 2] });
  pdfMake.createPdf({
    pageSize: "A4",
    pageMargins: [30, 40, 30, 40],
    defaultStyle: { font: "Roboto", fontSize: 9 },
    content: icerik(baslik),
    footer: (sayfa, toplam) => ({ text: "Zümrüt Gross · " + new Date().toLocaleDateString("tr-TR") + " · Sayfa " + sayfa + "/" + toplam, alignment: "center", fontSize: 8, color: "#64748b", margin: [0, 12, 0, 0] })
  }).download(pdfDosyaAdi(dosyaAdi) + ".pdf");
}

async function pdfFaturaIndir(ozelId) {
  const id = ozelId || ($("faturaSecici") && $("faturaSecici").value);
  const f = tumFaturalar[id];
  if (!f) { alert("İndirilecek fatura seçilmedi."); return; }
  if (!izinVar("raporGor")) { alert("Rapor alma yetkiniz yok."); return; }
  try {
    const kalemler = f.kalemler || [];
    await pdfOlustur(baslik => [
      { text: "ZÜMRÜT GROSS — Fatura / İrsaliye Raporu", fontSize: 14, bold: true, margin: [0, 0, 0, 6] },
      { text: [{ text: "Fatura: ", bold: true }, f.baslik || "-", "\n", { text: "Personel: ", bold: true }, f.personel || "-", "   ", { text: "Şube: ", bold: true }, subeAdi(faturaSubeId(f)), "\n", { text: "Tarih: ", bold: true }, f.tarih || "-", "   ", { text: "Kalem / Toplam: ", bold: true }, kalemler.length + " kalem / " + toplamYaz(kalemler)], margin: [0, 0, 0, 8] },
      { table: { headerRows: 1, widths: [26, 95, "*", 50, 48], body: [[baslik("Sıra"), baslik("Barkod"), baslik("Ürün"), baslik("Miktar"), baslik("Saat")]].concat(
        kalemler.map(k => [String(k.sira == null ? "" : k.sira), String(barkodGoster(k.barkod || "")), (kalemAdi(k, faturaSubeId(f)) + (kalemKayitsiz(k, faturaSubeId(f)) ? " (KAYITSIZ)" : "")).trim(), { text: miktarYaz(k), alignment: "right" }, String(k.saat || "")])) },
        layout: "lightHorizontalLines" },
      { text: "Toplam: " + kalemler.length + " kalem / " + toplamYaz(kalemler), bold: true, alignment: "right", margin: [0, 8, 0, 0] }
    ], f.baslik || "fatura");
  } catch (e) { alert(e.message || e); }
}

async function pdfGenelOzetIndir() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  const rows = filtrelenmisFaturalar().map(x => x[1]);
  if (!rows.length) { alert("Rapora eklenecek fatura bulunamadı."); return; }
  try {
    const toplamKalem = rows.reduce((n, f) => n + (f.kalemler || []).length, 0);
    const filtre = [
      "Şube: " + (subeFiltre ? subeAdi(subeFiltre) : "Tüm Şubeler"),
      $("faturaPersonelFiltre").value ? "Personel: " + $("faturaPersonelFiltre").value : "",
      $("faturaTarihBas").value || $("faturaTarihBit").value ? "Tarih: " + ($("faturaTarihBas").value || "…") + " – " + ($("faturaTarihBit").value || "…") : ""
    ].filter(Boolean).join("   ·   ");
    await pdfOlustur(baslik => [
      { text: "ZÜMRÜT GROSS — Genel Fatura Özeti", fontSize: 14, bold: true, margin: [0, 0, 0, 4] },
      { text: filtre, color: "#475569", margin: [0, 0, 0, 8] },
      { table: { headerRows: 1, widths: ["*", 75, 55, 78, 32, 70], body: [[baslik("Fatura"), baslik("Personel"), baslik("Şube"), baslik("Tarih"), baslik("Kalem"), baslik("Toplam")]].concat(
        rows.map(f => [String(f.baslik || ""), String(f.personel || ""), subeAdi(faturaSubeId(f)), String(f.tarih || ""), { text: String((f.kalemler || []).length), alignment: "right" }, { text: toplamYaz(f.kalemler), alignment: "right" }])) },
        layout: "lightHorizontalLines" },
      { text: "Toplam: " + rows.length + " fatura, " + toplamKalem + " kalem, " + toplamYaz(tumKalemler(rows)), bold: true, alignment: "right", margin: [0, 8, 0, 0] }
    ], "Genel_Ozet_" + tarihYmd(new Date()));
  } catch (e) { alert(e.message || e); }
}

$("loginEmail").addEventListener("keydown", e => { if (e.key === "Enter") girisYap(); });
$("loginSifre").addEventListener("keydown", e => { if (e.key === "Enter") girisYap(); });
