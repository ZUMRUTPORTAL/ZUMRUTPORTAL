/* TAHSİLAT DOSYALARI ve ZIP. pdf-liste.js'ten sonra yüklenir.
   Firestore: tahsilat (gün listesi için küçük kayıt), tahsilatFoto (aynı kimlikle fotoğraf). Yalnız yöneticinin "Tahsilat dosyası ekleme" yetkisi verdiği personel ekler,
   personel yalnız kendi eklediğini görür. Kurallar: firestore.rules */
let tahsilatlar = [], tahsilatHata = "", tahsilatAcik = new Set(), tahsilatYukleniyor = false;   // tahsilatAcik: açılmış gün dosyaları
const tahsilatFotolar = new Map();   // kimlik → data adresi
const tahsilatYetkisi = () => izinVar("tahsilat");

function tahsilatDinle() {
  let q = db.collection("tahsilat");
  if (aktifKullanici.rol !== "admin") q = q.where("uid", "==", aktifKullanici.id);
  else if (!tumSube()) q = q.where("subeId", "==", aktifKullanici.subeId);
  return q.onSnapshot(s => {
    tahsilatHata = "";
    tahsilatlar = s.docs.map(d => Object.assign({ id: d.id }, d.data()));
    tahsilatCiz();
    if (typeof yedekCiz === "function") yedekCiz();
  }, e => { tahsilatHata = bolumHatasi(e); tahsilatCiz(); });
}
const tahsilatZamani = x => zamanMs(x.createdAt) || Date.now();   // sunucu saati henüz gelmediyse şimdi
async function tahsilatFotoOku(id) {
  if (tahsilatFotolar.has(id)) return tahsilatFotolar.get(id);
  let f = await idbOku("tahsilatFoto_" + id);
  if (typeof f !== "string" || !f.startsWith("data:image/")) {
    const d = await db.collection("tahsilatFoto").doc(id).get();
    f = d.exists ? d.data().foto : "";
    if (typeof f !== "string" || !f.startsWith("data:image/")) return "";
    idbYaz("tahsilatFoto_" + id, f);
  }
  tahsilatFotolar.set(id, f);
  return f;
}
// Gün ve şube → bir dosya; en yeni gün üstte
function tahsilatDosyalari(l) {
  const m = new Map();
  l.slice().sort((a, b) => tahsilatZamani(a) - tahsilatZamani(b)).forEach(x => {
    const k = tarihYmd(new Date(tahsilatZamani(x))) + " " + x.subeId;
    if (!m.has(k)) m.set(k, { k, gun: k.slice(0, 10), sube: x.subeId, l: [] });
    m.get(k).l.push(x);
  });
  return [...m.values()].sort((a, b) => a.k < b.k ? 1 : -1);
}
const gunAdi = g => new Date(g + "T12:00:00").toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric", weekday: "long" });

function tahsilatAc() {
  $("tahsilatEkleKart").style.display = tahsilatYetkisi() ? "" : "none";
  const s = $("tahsilatSube"), o = s.value;
  s.innerHTML = '<option value="">Şube seçin</option>' + (aktifKullanici.rol === "admin" ? topluSubeleri() : SUBE_IDLERI).map(id => '<option value="' + id + '">' + esc(subeAdi(id)) + '</option>').join("");
  s.value = o || (s.options.length === 2 ? s.options[1].value : "");
  const ilk = tahsilatDosyalari(tahsilatlar)[0];
  if (ilk && !tahsilatAcik.size) tahsilatAcik.add(ilk.k);
  tahsilatCiz();
}
function tahsilatCiz() {
  const k = $("tahsilatListe");
  if (!k || !aktifKullanici || $("tahsilatEkrani").style.display === "none") return;
  $("tahsilatHata").innerText = tahsilatHata; $("tahsilatHata").style.display = tahsilatHata ? "block" : "none";
  const admin = aktifKullanici.rol === "admin", d = tahsilatDosyalari(tahsilatlar);
  k.innerHTML = d.map(g => {
    const acik = tahsilatAcik.has(g.k);
    return '<div class="card tahsilat-gun"><button type="button" class="tahsilat-baslik" data-k="' + esc(g.k) + '" aria-expanded="' + acik + '" onclick="tahsilatGunAc(this.dataset.k)"><span>' + (acik ? "📂" : "📁") + ' <b>' + esc(gunAdi(g.gun)) + '</b></span><span><span class="sube-etiket sube-' + esc(g.sube) + '">' + esc(subeAdi(g.sube)) + '</span> ' + g.l.length + ' fotoğraf</span></button>' +
      (!acik ? "" : (admin ? '<div class="action-group"><button type="button" class="btn-inline btn-info" data-k="' + esc(g.k) + '" onclick="tahsilatIndir(this.dataset.k,\'pdf\')">📄 PDF indir</button><button type="button" class="btn-inline btn-success" data-k="' + esc(g.k) + '" onclick="tahsilatIndir(this.dataset.k,\'foto\')">🖼️ Fotoğrafları indir</button></div>' : "") +
        '<div class="tahsilat-izgara">' + g.l.map(x => '<figure><button type="button" class="tahsilat-kare" data-id="' + esc(x.id) + '" onclick="tahsilatBuyut(this.dataset.id)" aria-label="Fotoğrafı büyüt"><img data-foto="' + esc(x.id) + '" alt=""></button><figcaption><b>' + esc(x.not || "Notsuz") + '</b>' + esc(x.personel || "") + " · " + new Date(tahsilatZamani(x)).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) +
          (tahsilatSilebilir(x) ? ' <button type="button" class="tahsilat-sil" data-id="' + esc(x.id) + '" onclick="tahsilatSil(this.dataset.id)">Sil</button>' : "") + '</figcaption></figure>').join("") + '</div>') + '</div>';
  }).join("") || (tahsilatHata ? "" : '<div class="not" style="text-align:center;padding:18px;">Henüz tahsilat dosyası yok.</div>');
  k.querySelectorAll("img[data-foto]").forEach(async e => { try { const f = await tahsilatFotoOku(e.dataset.foto); if (f) e.src = f; } catch (h) { /* internet yok */ } });
}
function tahsilatGunAc(k) { if (tahsilatAcik.has(k)) tahsilatAcik.delete(k); else tahsilatAcik.add(k); tahsilatCiz(); }
function tahsilatBuyut(id) { const f = tahsilatFotolar.get(id); if (f) resimOnizle(f); }
// Personel yanlış çektiğini bir saat içinde siler, sonra yalnız yönetici (firestore.rules ile aynı)
const tahsilatSilebilir = x => aktifKullanici.rol === "admin" || (x.uid === aktifKullanici.id && Date.now() - tahsilatZamani(x) < 55 * 60000);
async function tahsilatSil(id) {
  const x = tahsilatlar.find(t => t.id === id);
  if (!x || !confirm("Bu fotoğraf kalıcı olarak silinsin mi?\n" + (x.not || "Notsuz") + " · " + (x.personel || ""))) return;
  const w = db.batch();
  w.delete(db.collection("tahsilat").doc(id)); w.delete(db.collection("tahsilatFoto").doc(id));
  if (await eksikYaz(w.commit(), "🗑️ Silindi")) islemKaydet("tahsilat_sil", (x.not || "Notsuz") + " (ekleyen: " + (x.personel || "-") + ")", id, x.subeId);
}

const dosyaOku = f => new Promise((tamam, hata) => { const r = new FileReader(); r.onload = () => tamam(String(r.result || "")); r.onerror = () => hata(new Error("Dosya okunamadı")); r.readAsDataURL(f); });
async function tahsilatSecildi(input) {
  const l = Array.from(input.files || []).filter(f => f.type.startsWith("image/")), sube = $("tahsilatSube").value, not = $("tahsilatNot").value.trim().slice(0, 120);
  input.value = "";
  if (!l.length || tahsilatYukleniyor) return;
  if (!SUBE_IDLERI.includes(sube)) { uyari("Önce şubeyi seçin", true); return; }
  tahsilatYukleniyor = $("btnTahsilatEkle").disabled = true;
  let tamam = 0, bekleyen = 0;
  try {
    for (const f of l) {
      $("btnTahsilatEkle").innerText = "⏳ Yükleniyor " + (tamam + 1) + " / " + l.length;
      const ham = await dosyaOku(f);
      let v = "";
      // Slipteki yazı okunaklı kalsın: önce büyük ve temiz, sığmazsa küçült
      for (const [boy, kalite] of [[1500, 0.7], [1300, 0.6], [1100, 0.55], [900, 0.5]]) { v = await fotoKucult(ham, boy, kalite); if (v.length < 420000) break; }
      const ref = db.collection("tahsilat").doc(), ts = sunucuSaati(), w = db.batch();
      w.set(ref, { subeId: sube, not, uid: aktifKullanici.id, personel: aktifKullanici.ad || "", createdAt: ts });
      w.set(db.collection("tahsilatFoto").doc(ref.id), { foto: v, subeId: sube, uid: aktifKullanici.id, createdAt: ts });
      tahsilatFotolar.set(ref.id, v);
      if (await sureliBekle(w.commit(), 20000) !== "tamam") bekleyen++;
      tamam++;
    }
    $("tahsilatNot").value = "";
    tahsilatAcik.add(tarihYmd(new Date()) + " " + sube);
    uyari(bekleyen ? "📴 İnternet yavaş. " + bekleyen + " fotoğraf bağlantı gelince gönderilecek, sayfayı kapatmayın." : "✅ " + tamam + " fotoğraf eklendi", !!bekleyen, 4000);
  } catch (e) { alert(tamam + " fotoğraf eklendi, sonraki eklenemedi: " + bolumHatasi(e)); }
  finally { tahsilatYukleniyor = $("btnTahsilatEkle").disabled = false; $("btnTahsilatEkle").innerText = "📸 Fotoğraf çek / seç"; tahsilatCiz(); }
}

/* ---------- İNDİRME: fotoğraf (ZIP) ve PDF ---------- */
const dosyaAdiSade = s => String(s || "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
function dataBayt(d) { const s = atob(d.slice(d.indexOf(",") + 1)), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }
// → [{ad, veri: Uint8Array, foto: data adresi, x}]; okunamayan fotoğraf eksik listesine yazılır, sessizce atlanmaz
async function tahsilatFotolariTopla(l, eksik) {
  const o = [];
  for (const [i, x] of l.entries()) {
    const f = await tahsilatFotoOku(x.id);
    if (!f) { eksik.push(x); continue; }
    const t = new Date(tahsilatZamani(x));
    o.push({ x, foto: f, veri: dataBayt(f), ad: String(i + 1).padStart(2, "0") + " " + String(t.getHours()).padStart(2, "0") + "." + String(t.getMinutes()).padStart(2, "0") + " " + dosyaAdiSade((x.personel || "") + " " + (x.not || "")).trim() + ".jpg" });
  }
  return o;
}
const resimBoyu = src => new Promise((tamam, hata) => { const i = new Image(); i.onload = () => tamam([i.naturalWidth, i.naturalHeight]); i.onerror = () => hata(new Error("Fotoğraf açılamadı")); i.src = src; });
async function tahsilatPdf(g, fotolar, yazi) {   // her sayfada bir fotoğraf, üstünde gün, şube, ekleyen ve not
  const s = [];
  for (const [i, f] of fotolar.entries()) {
    const [w, h] = await resimBoyu(f.foto), K = 36, ust = 64, oran = Math.min((A4.en - 2 * K) / w, (A4.boy - ust - 2 * K) / h), en = w * oran, boy = h * oran;
    s.push([["yazi", K, A4.boy - K - 12, "TAHSİLAT  ·  " + subeAdi(g.sube) + "  ·  " + g.gun.split("-").reverse().join("."), "k", 14, 0],
      ["yazi", K, A4.boy - K - 30, (i + 1) + " / " + fotolar.length + "  ·  " + (f.x.personel || "") + "  ·  " + new Date(tahsilatZamani(f.x)).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) + (f.x.not ? "  ·  " + f.x.not : ""), "n", 10.5, 0.25],
      ["foto", (A4.en - en) / 2, A4.boy - ust - K / 2 - boy, en, boy, atob(f.foto.slice(f.foto.indexOf(",") + 1)), w, h]]);
  }
  return pdfYaz(s, yazi, "Tahsilat " + subeAdi(g.sube) + " " + g.gun);
}
const tahsilatDosyaAdi = g => g.gun + " " + dosyaAdiSade(subeAdi(g.sube));
let tahsilatIniyor = false;
async function tahsilatIndir(k, tur) {
  const g = tahsilatDosyalari(tahsilatlar).find(x => x.k === k);
  if (!g || aktifKullanici.rol !== "admin" || tahsilatIniyor) return;
  tahsilatIniyor = true;
  uyari("⏳ Hazırlanıyor…", false, 30000);
  try {
    const eksik = [], f = await tahsilatFotolariTopla(g.l, eksik);
    if (!f.length) throw new Error("Fotoğraflar okunamadı. İnterneti kontrol edin.");
    if (tur === "pdf") dosyaIndir(new Blob([await tahsilatPdf(g, f, await pdfYazisiYukle())], { type: "application/pdf" }), "Tahsilat_" + tahsilatDosyaAdi(g).replace(/ /g, "_") + ".pdf");
    else if (f.length === 1) dosyaIndir(new Blob([f[0].veri], { type: "image/jpeg" }), f[0].ad);
    else dosyaIndir(zipYaz(f.map(x => ({ ad: x.ad, veri: x.veri }))), "Tahsilat_" + tahsilatDosyaAdi(g).replace(/ /g, "_") + ".zip");
    uyari("⬇️ " + f.length + " fotoğraf indirildi" + (eksik.length ? ", " + eksik.length + " tanesi okunamadı" : ""), !!eksik.length, 3500);
  } catch (e) { $("okunduUyari").style.display = "none"; alert("İndirilemedi: " + bolumHatasi(e)); }
  finally { tahsilatIniyor = false; }
}

/* ZIP yazıcı (sıkıştırmasız: fotoğraf ve Excel zaten sıkışıktır). dosyalar: [{ad: "klasör/ad.jpg", veri: Uint8Array}] */
const crcTablo = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = crcTablo[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zipYaz(dosyalar) {
  const kod = new TextEncoder(), parca = [], merkez = [], t = new Date(), var_ = new Set();
  const saat = t.getHours() << 11 | t.getMinutes() << 5 | t.getSeconds() >> 1, gun = (t.getFullYear() - 1980) << 9 | (t.getMonth() + 1) << 5 | t.getDate();
  const sayi = l => { const b = new Uint8Array(l.reduce((n, [u]) => n + u, 0)), v = new DataView(b.buffer); let y = 0; l.forEach(([u, d]) => { if (u === 2) v.setUint16(y, d, true); else v.setUint32(y, d, true); y += u; }); return b; };
  let yer = 0;
  dosyalar.forEach(f => {
    let ad = f.ad; for (let n = 2; var_.has(ad.toLowerCase()); n++) ad = f.ad.replace(/(\.[^./]+)?$/, " (" + n + ")$1");   // aynı adlı iki dosya birbirini ezmesin
    var_.add(ad.toLowerCase());
    const a = kod.encode(ad), crc = crc32(f.veri), n = f.veri.length, ortak = [[2, 20], [2, 0x0800], [2, 0], [2, saat], [2, gun], [4, crc], [4, n], [4, n], [2, a.length], [2, 0]];
    const bas = sayi([[4, 0x04034b50], ...ortak]);
    merkez.push(sayi([[4, 0x02014b50], [2, 20], ...ortak, [2, 0], [2, 0], [2, 0], [4, 0], [4, yer]]), a);
    parca.push(bas, a, f.veri);
    yer += bas.length + a.length + n;
  });
  const m = merkez.reduce((n, b) => n + b.length, 0);
  return new Blob([...parca, ...merkez, sayi([[4, 0x06054b50], [2, 0], [2, 0], [2, dosyalar.length], [2, dosyalar.length], [4, m], [4, yer], [2, 0]])], { type: "application/zip" });
}

function tahsilatSifirla() {
  tahsilatlar = []; tahsilatHata = ""; tahsilatAcik = new Set(); tahsilatFotolar.clear();
  if ($("tahsilatListe")) { $("tahsilatListe").innerHTML = ""; $("tahsilatSube").value = $("tahsilatNot").value = ""; }
}
function tahsilatBaslat() {
  $("portalTahsilatTile").style.display = tahsilatYetkisi() ? "block" : "none";
  if (tahsilatYetkisi()) canliAbonelikler.push(tahsilatDinle());
}
