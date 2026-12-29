/* ANA EKSİK LİSTESİ (yalnız yönetici): hareket listesinden satış adetleri + A4 PDF.
   bolumler.js'ten sonra yüklenir. Satış adetleri ve alış fiyatları yalnız yöneticinin okuyabildiği fiyatKovalari koleksiyonundadır (satis_N belgeleri).
   PDF kitaplıksız yazılır; yazı tipi (pdf-yazi.js) yalnız PDF hazırlanırken yüklenir. */

/* ---------- HAREKET LİSTESİNİ OKUMA ---------- */
const hareketBaslik = v => aramaSade(v).replace(/\s+/g, " ").trim();
const HAREKET_ARA = {   // sütun → aranan başlıklar, önce gelen kazanır
  b: [/barkod/],
  ad: [/^(stok|urun|mal|malzeme) ?(hizmet )?(adi?|ismi?|cinsi?)$/, /(stok|urun|mal).*(adi?|isim|ismi|cinsi)\b/, /^(adi?|isim|cinsi?)$/],
  t: [/^(islem|hareket|fis|evrak|fatura|belge) ?tarihi?$/, /^tarihi?$/, /tarih(?!.*(vade|kayit|degis|sevk))/],
  m: [/(satis|satilan|cikan|cikis).*(miktar|ade[dt])|(miktar|ade[dt]).*(satis|satilan|cikan|cikis)/, /^(satis|satilan|cikis|cikan)$/, /^(net |toplam )?(miktari?|adedi?|adet)$/, /^(?!.*(giris|giren|alis|alinan|kalan|bakiye|mevcut|devir)).*(miktar|ade[dt])/],
  tur: [/(islem|hareket|fis|evrak|belge|fatura).*(tur|tip|cins)|^(tur|tip)u?i?$/, /giris.*cikis|^g ?\/? ?c$/, /^(islem|hareket)( adi)?$/, /^aciklama$/]
};
function hareketSutunlari(satirlar) {   // başlık satırını ve sütunları bulur; bulunamayan sütun -1
  let en = null;
  for (let i = 0; i < Math.min(satirlar.length, 30); i++) {
    const h = Array.from(satirlar[i] || [], hareketBaslik), k = { bas: i, basliklar: Array.from(satirlar[i] || [], v => String(v == null ? "" : v).trim()) }, dolu = new Set();
    let puan = 0;
    for (const a of ["b", "t", "m", "ad", "tur"]) {
      k[a] = -1;
      for (const re of HAREKET_ARA[a]) { const n = h.findIndex((x, j) => x && !dolu.has(j) && re.test(x)); if (n >= 0) { k[a] = n; break; } }
      if (k[a] >= 0) { dolu.add(k[a]); puan += a === "tur" ? 1 : 2; }
    }
    if ((k.b >= 0 || k.ad >= 0) && k.m >= 0 && (!en || puan > en.puan)) en = Object.assign(k, { puan });
  }
  if (en) return en;
  const i = satirlar.findIndex(s => (s || []).filter(v => String(v == null ? "" : v).trim()).length >= 3);
  return { bas: Math.max(0, i), basliklar: Array.from(satirlar[Math.max(0, i)] || [], v => String(v == null ? "" : v).trim()), b: -1, ad: -1, t: -1, m: -1, tur: -1, puan: 0 };
}
const hareketTek = k => k.m >= 0 && /satis|satilan|cikan|cikis/.test(hareketBaslik(k.basliklar[k.m]));   // sütun zaten yalnız satışı yazıyor
function hareketGun(v) {   // hücre → 20261228 (yıl ay gün); okunamazsa 0
  const yap = (y, a, g) => y >= 2000 && y < 2100 && a >= 1 && a <= 12 && g >= 1 && g <= 31 ? y * 10000 + a * 100 + g : 0;
  if (v instanceof Date) return yap(v.getFullYear(), v.getMonth() + 1, v.getDate());
  if (typeof v === "number") {
    if (v > 20000101 && v < 21000000) return yap(Math.floor(v / 10000), Math.floor(v / 100) % 100, Math.floor(v) % 100);
    if (v < 36526 || v > 73050) return 0;   // Excel'in gün sayısı
    const d = new Date(Math.round((Math.floor(v) - 25569) * 864e5));
    return yap(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  }
  const t = String(v == null ? "" : v).trim();
  let r = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})\b/.exec(t);
  if (r) return yap(+r[3] < 100 ? 2000 + +r[3] : +r[3], +r[2], +r[1]);
  r = /^(\d{4})[./-](\d{1,2})[./-](\d{1,2})/.exec(t);
  return r ? yap(+r[1], +r[2], +r[3]) : 0;
}
function hareketSayi(v) {   // eksi olabilir (iade)
  const n = fiyatCoz(typeof v === "number" ? Math.abs(v) : String(v == null ? "" : v).replace(/-/g, ""));
  return n === null ? 0 : (typeof v === "number" ? v < 0 : /^\s*-|-\s*$/.test(String(v))) ? -n : n;
}
// Satış mı? 1: satış, -1: satış iadesi (düşülür), 0: sayılmaz (alış, giriş, depo, sayım…)
function hareketTuru(v) {
  const t = hareketBaslik(v);
  if (/satis|perakende|market|kasa|yazar|pos\b|z rapor/.test(t)) return /iade|iptal/.test(t) ? -1 : 1;
  if (/alis|alim|giris|depo|transfer|sayim|fire|sarf|devir|uretim|virman/.test(t)) return 0;
  return /^c$|cikis|cikan/.test(t) ? (/iade/.test(t) ? 0 : 1) : 0;
}
const gunSayisi = g => new Date(Math.floor(g / 10000), Math.floor(g / 100) % 100 - 1, g % 100);
const gunNo = d => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
const gunYaz = g => g ? String(g % 100).padStart(2, "0") + "." + String(Math.floor(g / 100) % 100).padStart(2, "0") + "." + Math.floor(g / 10000) : "";
function ayGeri(g, n) {   // 31 Mart'tan bir ay geri: 28 Şubat
  const d = gunSayisi(g), a = new Date(d.getFullYear(), d.getMonth() - n, 1), son = new Date(a.getFullYear(), a.getMonth() + 1, 0).getDate();
  return gunNo(new Date(a.getFullYear(), a.getMonth(), Math.min(d.getDate(), son)));
}
// Dosyadaki işlem türleri: [{ad, satir, isaret}]
function hareketTurleri(dosyalar) {
  const m = new Map();
  dosyalar.forEach(({ satirlar, k }) => { if (k.tur >= 0) for (let i = k.bas + 1; i < satirlar.length; i++) { const s = satirlar[i] || []; if (!hareketSayi(s[k.m])) continue; const a = String(s[k.tur] == null ? "" : s[k.tur]).trim(); m.set(a, (m.get(a) || 0) + 1); } });
  return [...m].map(([ad, satir]) => ({ ad, satir, isaret: hareketTuru(ad) })).sort((a, b) => b.satir - a.satir);
}
/* dosyalar: [{satirlar, k, donem}]; donem yalnız tarihsiz dosyada: 1 ya da 3 ay. isaretler: işlem türü → 1 / -1 / 0. bugun: yıl ay gün.
   Dönem, dosyadaki en yeni günden geriye sayılır. Sonuç: {bas, son, satis: {anahtar: [1 ay, 3 ay]}, ad: {anahtar: ad}, satir, sayilan} — anahtar barkod, barkod yoksa "ad:" + ad */
function hareketTopla(dosyalar, isaretler, bugun) {
  let son = 0, ilk = 0, satir = 0, sayilan = 0;
  const tarihli = dosyalar.filter(d => d.k.t >= 0), satis = {}, ad = {};
  tarihli.forEach(({ satirlar, k }) => { for (let i = k.bas + 1; i < satirlar.length; i++) { const g = hareketGun((satirlar[i] || [])[k.t]); if (g && g <= bugun) { if (g > son) son = g; if (!ilk || g < ilk) ilk = g; } } });
  const bir = son ? ayGeri(son, 1) : 0, uc = son ? ayGeri(son, 3) : 0;
  dosyalar.forEach(({ satirlar, k, donem }) => {
    const tek = hareketTek(k);
    for (let i = k.bas + 1; i < satirlar.length; i++) {
      const s = satirlar[i] || [], m = hareketSayi(s[k.m]);
      if (!m) continue;
      const isim = k.ad >= 0 ? String(s[k.ad] == null ? "" : s[k.ad]).trim() : "", b = k.b >= 0 ? String(s[k.b] == null ? "" : s[k.b]).replace(/\s/g, "") : "";
      if (!isim && !b) continue;
      satir++;
      let n = m;
      if (k.tur >= 0 && !(tek && k.tur < 0)) { const y = isaretler.get(String(s[k.tur] == null ? "" : s[k.tur]).trim()) || 0; if (!y) continue; n = Math.abs(m) * y; }
      let a1 = 0, a3 = 0;
      if (k.t >= 0) { const g = hareketGun(s[k.t]); if (!g || g > bugun || g <= uc) continue; a3 = n; if (g > bir) a1 = n; }
      else if (donem === 1) a1 = n; else a3 = n;
      sayilan++;
      const a = b || "ad:" + aramaSade(isim).replace(/\s+/g, " ").trim(), v = satis[a] || (satis[a] = [0, 0]);
      v[0] = uclu(v[0] + a1); v[1] = uclu(v[1] + a3);
      if (isim) ad[a] = isim;
    }
  });
  return { bas: son ? (ilk > uc ? ilk : uc) : 0, son, satis, ad, satir, sayilan };
}

/* ---------- SATIŞ ADETLERİNİ SAKLAMA ---------- */
let satisOzet = null, satisOkundu = false;   // {t, bas, son, dosya, satis, ad}
const SATIS_PARCA = 300000;
async function satisYaz(o) {
  const metin = JSON.stringify(o), w = db.batch(), n = Math.ceil(metin.length / SATIS_PARCA);
  for (let i = 0; i < n; i++) w.set(db.collection("fiyatKovalari").doc("satis_" + i), { veri: metin.slice(i * SATIS_PARCA, (i + 1) * SATIS_PARCA), n, t: o.t });
  await w.commit();
  satisOzet = o; satisOkundu = true;
}
async function satisOku(yeniden) {
  if (satisOkundu && !yeniden) return satisOzet;
  const oku = i => db.collection("fiyatKovalari").doc("satis_" + i).get().then(d => d.exists ? d.data() : null), ilk = await oku(0);
  let l = [ilk];
  if (ilk && ilk.n > 1) l = l.concat(await Promise.all(Array.from({ length: ilk.n - 1 }, (_, i) => oku(i + 1))));
  satisOzet = ilk && l.every(x => x && x.t === ilk.t) ? JSON.parse(l.map(x => x.veri).join("")) : null;
  satisOkundu = true;
  return satisOzet;
}
function satisSifirla() { satisOzet = null; satisOkundu = false; hareketKapat(); }   // oturum değişince
function hareketBilgisiCiz() {
  const k = $("anaListeKarti");
  if (!k) return;
  const ac = !!aktifKullanici && aktifKullanici.rol === "admin" && eksikFiltre === "ana";
  k.style.display = ac ? "" : "none";
  if (!ac) return;
  if (!satisOkundu) { $("hareketBilgi").innerText = "Hareket listesi bilgisi yükleniyor…"; satisOku().then(hareketBilgisiCiz, e => { $("hareketBilgi").innerText = "Hareket listesi okunamadı: " + bolumHatasi(e); }); return; }
  $("hareketBilgi").innerText = satisOzet ? "Son yüklenen hareket listesi: " + kisaZaman(satisOzet.t) + (satisOzet.son ? " · satışlar " + gunYaz(satisOzet.bas) + " – " + gunYaz(satisOzet.son) : "") : "Henüz hareket listesi yüklenmedi. Yüklenmeden inen listede satış adetleri boş kalır.";
}

/* ---------- YÜKLEME PENCERESİ ---------- */
let hareketYuk = null;   // {dosyalar: [{ad, satirlar, k, donem}], turler: [...], sonuc}
function hareketMetni(tampon) {   // CSV: UTF-8 değilse Windows Türkçesi
  try { return new TextDecoder("utf-8", { fatal: true }).decode(tampon).replace(/^\uFEFF/, ""); } catch (e) { return new TextDecoder("windows-1254").decode(tampon); }
}
async function hareketDosyaSecildi(input) {
  const l = Array.from(input.files || []);
  if (!l.length || !aktifKullanici || aktifKullanici.rol !== "admin") { input.value = ""; return; }
  if (!window.XLSX) { input.value = ""; alert("Excel kütüphanesi yüklenemedi. İnterneti kontrol edip sayfayı yenileyin."); return; }
  $("hareketBilgi").innerText = "⏳ Dosya okunuyor, büyük dosyada biraz sürebilir…";
  await new Promise(r => setTimeout(r, 60));   // yazı ekrana gelsin
  try {
    const dosyalar = [];
    for (const f of l) {
      const tampon = await f.arrayBuffer(), wb = /\.(xlsx|xlsm|xlsb|xls)$/i.test(f.name) ? XLSX.read(tampon, { type: "array" }) : XLSX.read(hareketMetni(tampon), { type: "string", raw: true });
      wb.SheetNames.forEach(s => {
        const satirlar = XLSX.utils.sheet_to_json(wb.Sheets[s], { header: 1, raw: true, defval: "" });
        if (satirlar.length > 1) dosyalar.push({ ad: f.name + (wb.SheetNames.length > 1 ? " / " + s : ""), satirlar, k: hareketSutunlari(satirlar), donem: 3 });
      });
    }
    if (!dosyalar.length) { alert("Dosyada satır bulunamadı."); return; }
    hareketYuk = { dosyalar, turler: hareketTurleri(dosyalar) };
    hareketCiz();
    $("hareketModal").style.display = "flex";
  } catch (e) { alert("Dosya okunamadı: " + hataMetni(e)); }
  finally { input.value = ""; hareketBilgisiCiz(); }
}
function hareketKapat() { hareketYuk = null; $("hareketModal").style.display = "none"; }
function hareketSutunSec(i, alan, v) {
  const d = hareketYuk.dosyalar[i];
  d.k[alan] = +v;
  hareketYuk.turler = hareketTurleri(hareketYuk.dosyalar).map(t => { const e = hareketYuk.turler.find(x => x.ad === t.ad); return e ? Object.assign(t, { isaret: e.isaret }) : t; });
  hareketCiz();
}
function hareketDonemSec(i, v) { hareketYuk.dosyalar[i].donem = +v; hareketCiz(); }
function hareketTurSec(i, acik) { const t = hareketYuk.turler[i]; t.isaret = acik ? hareketTuru(t.ad) || (/iade/.test(hareketBaslik(t.ad)) ? -1 : 1) : 0; hareketCiz(); }
function hareketCiz() {
  const { dosyalar, turler } = hareketYuk, eksik = dosyalar.some(d => d.k.m < 0 || (d.k.b < 0 && d.k.ad < 0));
  const sec = (i, k, alan, ad) => '<label class="hareket-sutun">' + ad + '<select onchange="hareketSutunSec(' + i + ',\'' + alan + '\',this.value)"><option value="-1">' + (alan === "tur" || alan === "t" ? "Yok" : "Seçin") + '</option>' +
    k.basliklar.map((b, n) => b ? '<option value="' + n + '"' + (k[alan] === n ? " selected" : "") + '>' + esc(b) + '</option>' : "").join("") + '</select></label>';
  const r = hareketYuk.sonuc = eksik ? null : hareketTopla(dosyalar, new Map(turler.map(t => [t.ad, t.isaret])), gunNo(new Date()));
  const ozet = r ? Object.entries(r.satis).filter(([, v]) => v[0] || v[1]).sort((a, b) => b[1][1] - a[1][1]) : [];
  $("hareketIcerik").innerHTML = dosyalar.map((d, i) => '<div class="hareket-dosya"><b>' + esc(d.ad) + '</b> <small>' + sayiYaz(d.satirlar.length - d.k.bas - 1) + ' satır</small><div class="hareket-sutunlar">' +
      sec(i, d.k, "b", "Barkod") + sec(i, d.k, "ad", "Ürün adı") + sec(i, d.k, "t", "Tarih") + sec(i, d.k, "tur", "İşlem türü") + sec(i, d.k, "m", "Miktar") + '</div>' +
      (d.k.t < 0 ? '<label class="hareket-sutun">Bu dosyada tarih yok. Hangi dönemin satışı?<select onchange="hareketDonemSec(' + i + ',this.value)"><option value="1"' + (d.donem === 1 ? " selected" : "") + '>Son 1 ay</option><option value="3"' + (d.donem === 3 ? " selected" : "") + '>Son 3 ay</option></select></label>' : "") + '</div>').join("") +
    (turler.length ? '<h3>Satış sayılacak işlemler</h3>' + turler.slice(0, 30).map((t, i) => '<label class="hareket-tur"><input type="checkbox"' + (t.isaret ? " checked" : "") + ' onchange="hareketTurSec(' + i + ',this.checked)"> <span>' + esc(t.ad || "(boş)") + ' <small>' + sayiYaz(t.satir) + ' satır' + (t.isaret < 0 ? " · satıştan düşülür" : "") + '</small></span></label>').join("") :
      r && !dosyalar.every(d => hareketTek(d.k)) ? '<div class="bolum-hata" style="display:block">Dosyada satış ile alışı ayıran sütun yok. Bütün satırlar satış sayılıyor.</div>' : "") +
    (eksik ? '<div class="bolum-hata" style="display:block">Sütunlar bulunamadı. Yukarıdan ürün (barkod ya da ad) ve miktar sütunlarını seçin.</div>' :
      '<h3>Sonuç</h3><div class="hareket-sonuc">' + (r.son ? "Dönem: <b>" + gunYaz(r.bas) + " – " + gunYaz(r.son) + "</b><br>" : "") + "Satışı olan ürün: <b>" + sayiYaz(ozet.length) + "</b>" +
      (ozet.length ? '<table><tr><th>En çok satanlar</th><th>1 ay</th><th>3 ay</th></tr>' + ozet.slice(0, 5).map(([a, v]) => '<tr><td>' + esc(r.ad[a] || urunAdi(a) || a) + '</td><td>' + sayiYaz(v[0]) + '</td><td>' + sayiYaz(v[1]) + '</td></tr>').join("") + '</table>' : "") + '</div>' +
      (r.son && r.bas > ayGeri(r.son, 3) + 3 ? '<div class="bolum-hata" style="display:block">Dosya 3 aydan kısa: ilk hareket ' + gunYaz(r.bas) + '. 3 aylık satış eksik görünür.</div>' : ""));
  $("btnHareketKaydet").disabled = !ozet.length;
}
async function hareketKaydet() {
  const r = hareketYuk && hareketYuk.sonuc;
  if (!r || eksikGidiyor) return;
  // Adıyla gelen satırlar listedeki tek ürünle eşleşiyorsa onun barkoduna yazılır
  const adla = new Map();
  tumUrunListeleri().forEach(l => { for (const b in l) { const a = adAnahtari(l[b]); adla.set(a, adla.has(a) && adla.get(a) !== b ? "" : b); } });
  const satis = {}, ad = {};
  for (const a in r.satis) {
    const v = r.satis[a], b = a.startsWith("ad:") ? adla.get(adAnahtari(r.ad[a] || a.slice(3))) || a : a;
    if (!v[0] && !v[1]) continue;
    satis[b] = satis[b] ? [uclu(satis[b][0] + v[0]), uclu(satis[b][1] + v[1])] : v;
    if (r.ad[a] && !listedekiAd(b)) ad[b] = r.ad[a];
  }
  const o = { t: Date.now(), bas: r.bas, son: r.son, dosya: hareketYuk.dosyalar.map(d => d.ad).join(", ").slice(0, 200), satis, ad };
  $("btnHareketKaydet").disabled = eksikGidiyor = true;
  try {
    await satisYaz(o);
    hareketKapat();
    uyari("📊 Hareket listesi yüklendi: " + sayiYaz(Object.keys(satis).length) + " ürünün satışı", false, 3000);
  } catch (e) { alert("Kaydedilemedi: " + bolumHatasi(e)); $("btnHareketKaydet").disabled = false; }
  eksikGidiyor = false;
  hareketBilgisiCiz();
}

/* ---------- LİSTEYİ HAZIRLAMA ---------- */
const tumUrunListeleri = () => [urunler].concat(Object.keys(listeBellek).map(id => listeBellek[id].urunler)).filter(Boolean);
function listedekiAd(b) { for (const l of tumUrunListeleri()) if (l[b]) return l[b]; return ""; }
/* "Çeşit" anlamına gelen yazılar: çeşit(leri), renk(leri), model(leri), muhtelif, karışık, asorti, tür(leri) ve çoğul ürün adı (boyaları, şampuanlar) */
const CESIT_SOZ = /^(cesit\w*|cesid\w*|cest\w{0,3}|renk\w*|reng\w*|model\w*|muhtelif|karisik|asorti|turler\w*|turleri|hepsi|butun|tum)$/;
const COGUL_SOZ = /^\w{3,}(lar|ler|lari|leri)$/;
const sozler = t => aramaSade(t).replace(/[^a-z0-9.,%]+/g, " ").trim().split(" ").filter(Boolean);
const kok = s => { const k = s.replace(/(lari|leri|lar|ler)$/, "").replace(/(si|su|i|u)$/, ""); return k.length >= 3 && /^[a-z]+$/.test(s) ? k : s; };
function cesitAyir(ad) {   // → {cesit: çoğul mu, kelime: aranacak kökler}
  const s = sozler(ad), c = s.filter(x => CESIT_SOZ.test(x)), kalan = s.filter(x => !CESIT_SOZ.test(x) && !/^(adet|koli|paket)$/.test(x));
  return { cesit: !!c.length || kalan.some(x => COGUL_SOZ.test(x)), kelime: kalan.length ? kalan.map(kok) : s.map(kok) };
}
/* AD EŞLEŞTİRME: elle yazılan ad ile listedeki ad aynı yazılmaz ("SÜT 1 LT" / "SUT 1000ML", "BİSKÜVİ" / "BISK.").
   Ad, sözcüklere ve ölçülere ayrılır; ölçüler g ve ml'ye çevrilip sayı olarak karşılaştırılır (1, 10'un içinde bulunmaz). */
const OLCU = { g: ["g", 1], gr: ["g", 1], gram: ["g", 1], kg: ["g", 1000], kilo: ["g", 1000], ml: ["ml", 1], cl: ["ml", 10], l: ["ml", 1000], lt: ["ml", 1000], litre: ["ml", 1000], li: ["li", 1], lu: ["li", 1], cm: ["cm", 1], mm: ["cm", 0.1] };
function adParcala(ad) {   // → {soz: [sözcük], sayi: [{n, u, d}]}: n yazılan sayı, u ölçü türü, d çevrilmiş değer
  const soz = [], sayi = [], t = aramaSade(ad).replace(/(\d),(?=\d)/g, "$1."), re = /(\d+(?:\.\d+)?)|([a-z]+)/g;
  let m, son = null, sonYer = 0;
  while ((m = re.exec(t))) {
    if (m[1]) sayi.push(son = { n: +m[1], u: "", d: +m[1] });
    else {
      const o = son && /^[\s.']*$/.test(t.slice(sonYer, m.index)) ? OLCU[m[2]] : null;
      if (o) { son.u = o[0]; son.d = Math.round(son.n * o[1] * 1000) / 1000; } else soz.push(m[2]);
      son = null;
    }
    sonYer = re.lastIndex;
  }
  return { soz, sayi };
}
const sayiAyni = (q, p) => q.u && p.u ? q.u === p.u && q.d === p.d : q.n === p.n;
const sayilarUyar = (q, p) => q.every(x => p.some(y => sayiAyni(x, y)));
const adAnahtari = ad => { const p = adParcala(ad); return p.soz.concat(p.sayi.map(x => x.d + x.u)).sort().join(" "); };
const dizinAdi = u => u.p || (u.p = adParcala(u.ad));
function harfFarki(a, b, sinir) {   // sınırı aşınca durur; yer değiştiren iki harf tek hata sayılır
  if (Math.abs(a.length - b.length) > sinir) return sinir + 1;
  let o2 = null, o = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const y = [i]; let en = i;
    for (let j = 1; j <= b.length; j++) {
      y[j] = Math.min(o[j] + 1, y[j - 1] + 1, o[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (o2 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) y[j] = Math.min(y[j], o2[j - 2] + 1);
      if (y[j] < en) en = y[j];
    }
    if (en > sinir) return sinir + 1;
    o2 = o; o = y;
  }
  return o[b.length];
}
function sozBenzer(q, p) {   // kısaltma ya da harf hatası
  if (p.length >= 3 && q.startsWith(p)) return true;
  if (q.length < 5 || p.length < 4 || q[0] !== p[0]) return false;
  const s = q.length >= 9 ? 2 : 1;
  return harfFarki(q, p, s) <= s;
}
/* Yazılan adın listedeki karşılığı → {u: [ürün], tam, not}. tam: yazım farkı dışında aynı.
   Değilse sırayla: kısaltma / harf hatası, bir sözcüğü eksik, boyu farklı olanlar; hepsi PDF'te "benzer" diye yazılır ki yanlış ürün sanılmasın. */
const BENZER_SINIR = 8;
function listedeBul(ad, dizin) {
  const { cesit } = cesitAyir(ad), q = adParcala(ad), anahtar = adAnahtari(ad), bos = { u: [], tam: false, not: "Ürün listesinde bulunamadı" };
  if (!cesit) { const ayni = dizin.filter(u => (u.a === undefined ? (u.a = adAnahtari(u.ad)) : u.a) === anahtar); if (ayni.length) return { u: ayni, tam: true, not: "" }; }
  const adla = cesitUrunleri(ad, dizin), uyan = adla.filter(u => sayilarUyar(q.sayi, dizinAdi(u).sayi));
  if (uyan.length) return { u: uyan, tam: true, not: "" };
  const kelime = q.soz.filter(x => x.length > 1 && !CESIT_SOZ.test(x) && !/^(adet|koli|paket)$/.test(x));
  if (!kelime.length) return bos;
  const bellek = kelime.map(() => new Map()), varMi = (i, p) => { let v = bellek[i].get(p); if (v === undefined) bellek[i].set(p, v = p.includes(kok(kelime[i])) || sozBenzer(kelime[i], p) || sozBenzer(kok(kelime[i]), kok(p))); return v; };
  const benzer = [], eksik = [], boy = [];
  for (const u of dizin) {
    const p = dizinAdi(u); let yok = 0, ilk = true;
    for (let i = 0; i < kelime.length && yok < 2; i++) if (!p.soz.some(x => varMi(i, x)) && !(kelime[i].length >= 5 && (u.k || (u.k = p.soz.join(""))).includes(kelime[i]))) { yok++; if (!i) ilk = false; }
    if (yok > 1 || (yok && (kelime.length < 3 || !ilk))) continue;   // ilk sözcük (marka) hep tutmalı
    const s = sayilarUyar(q.sayi, p.sayi);
    if (!yok) (s ? benzer : boy).push(u); else if (s && q.sayi.length) eksik.push(u);
  }
  const sec = l => l.sort((a, b) => dizinAdi(a).soz.length - dizinAdi(b).soz.length).slice(0, BENZER_SINIR);
  if (benzer.length) return { u: sec(benzer), tam: false, not: "Benzer adlı ürün" };
  if (eksik.length) return { u: sec(eksik), tam: false, not: "Benzer adlı ürün" };
  if (boy.length) return { u: sec(boy), tam: false, not: "Bu boyu listede yok, öteki boyları" };
  return bos;
}
// Adı verilen çeşidin ürünleri: [{b, ad}]. Grup sözcüğü (saç boyası) adda geçmese de grubu aynıysa sayılır ("SEA COLOR 7.1 KUMRAL").
function cesitUrunleri(ad, dizin) {
  const harfli = adParcala(ad).soz.map(kok), hepsi = cesitAyir(ad).kelime, yazi = hepsi.filter(k => harfli.includes(k)), kelime = yazi.length ? yazi : hepsi, grup = excelBilgisi(ad, {}, "").grup, gk = new Set(sozler(grup).map(kok)), asil = kelime.filter(k => !gk.has(k)), l = [];
  if (!kelime.length) return l;
  for (const u of dizin) {
    if (!(asil.length ? asil : kelime).every(k => u.s.includes(k))) continue;
    if (kelime.every(k => u.s.includes(k)) || (asil.length && excelBilgisi(u.ad, {}, u.b).grup === grup)) l.push(u);
  }
  return l;
}
function urunDizini(satis) {   // bütün listelerdeki ve hareket listesindeki ürünler, aramaya hazır
  const m = new Map();
  tumUrunListeleri().forEach(l => { for (const b in l) if (!m.has(b)) m.set(b, l[b]); });
  if (satis) for (const b in satis.ad) if (!m.has(b)) m.set(b, satis.ad[b]);
  return [...m].map(([b, ad]) => { const t = altAd(b), tam = t && !aramaSade(ad).includes(aramaSade((altKat[b] || {}).renk || "")) ? ad + " " + altKat[b].renk : ad; return { b, ad: tam, s: " " + aramaSade(tam) }; });
}
const CESIT_SINIR = 40;
/* l: Ana Eksik'teki açık kayıtlar; fiyat: barkod, şube → son alış; satis: satisOzet ya da null.
   → [{grup, satirlar: [{ad, alt, alis, a1, a3, cesit: [{ad, alis, a1, a3}], not}]}] */
function anaListeHazirla(l, fiyat, satis) {
  const dizin = urunDizini(satis), adla = new Map(), sifirsiz = new Map(), sade = b => /^\d+$/.test(b) ? b.replace(/^0+/, "") : b, gruplar = new Map(), buyuk = t => String(t || "").toLocaleUpperCase("tr-TR").trim();
  dizin.forEach(u => { const a = u.a = adAnahtari(u.ad); adla.has(a) ? adla.get(a).push(u) : adla.set(a, [u]); });
  if (satis) for (const b in satis.satis) sifirsiz.set(sade(b), satis.satis[b]);   // dosyada baştaki sıfırlar düşmüş olabilir
  const sat = b => { if (!satis) return [null, null]; return satis.satis[b] || satis.satis[barkodCoz(b)] || sifirsiz.get(sade(b)) || [0, 0]; };
  anaGruplari(l).filter(g => !g.every(x => x.alindi)).forEach(g => {
    const x = g[0], subeler_ = [...new Set(g.map(y => y.subeId))], b = (g.find(y => y.barkod) || {}).barkod || "", bilgi = excelBilgisi(x.ad, {}, b);
    const istenen = [];
    g.forEach(y => (y.istenen || []).forEach(k => { const v = istenen.find(q => kalemAnahtari(q) === kalemAnahtari(k)); v ? v.adet = uclu(v.adet + k.adet) : istenen.push(Object.assign({}, k)); }));
    const s = { ad: buyuk(x.ad), alt: [subeler_.map(subeAdi).join(" + ")].concat([...new Set(g.map(y => y.not).filter(Boolean))]).join(" · "), cesit: [], not: "" };
    const tek = (q, isim) => {   // fiyatı ya da satışı bu barkodda yoksa tamamen aynı adlı öteki barkodlarına bakılır
      const oteki = (adla.get(adAnahtari(listedekiAd(q) || isim || "")) || []).filter(u => u.b !== q);
      s.alis = fiyat(q, subeler_); [s.a1, s.a3] = sat(q);
      for (let i = 0; s.alis === null && i < oteki.length; i++) s.alis = fiyat(oteki[i].b, subeler_);
      if (satis && !s.a1 && !s.a3) oteki.forEach(u => { const [p, r] = sat(u.b); s.a1 = uclu(s.a1 + p); s.a3 = uclu(s.a3 + r); });
    }, topla = (u, tamAd) => {
      const c = u.map(k => { const [a1, a3] = sat(k.b); return { ad: k.ad, b: k.b, istenen: k.istenen, alis: fiyat(k.b, subeler_), a1, a3 }; }).sort((p, q) => (q.a3 || 0) - (p.a3 || 0) || (q.a1 || 0) - (p.a1 || 0) || p.ad.localeCompare(q.ad, "tr"));
      const satan = satis && !u[0].istenen ? c.filter(k => k.a1 || k.a3) : c, goster = (satan.length ? satan : c).slice(0, CESIT_SINIR), kalan = c.length - goster.length;
      const t = i => satis ? uclu(c.reduce((n, k) => n + (k[i] || 0), 0)) : null;
      // Çeşidin adından başlıkta zaten yazan sözcükler atılır; geriye bir şey kalmazsa barkodu yazılır
      const bas = new Set(tamAd ? [] : cesitAyir(x.ad).kelime);   // benzer üründe ad kısaltılmaz: hangi ürün olduğu görünsün
      s.cesit = goster.map(k => { const kisa = buyuk(k.ad).split(/\s+/).filter(w => !bas.has(kok(sozler(w).join(" ")))).join(" "); return Object.assign(k, { ad: (kisa || (k.b && !/^(BZ-|ad:)/.test(k.b) ? "Barkod " + k.b : buyuk(k.ad))) + (k.istenen ? "  (" + k.istenen + ")" : "") }); });
      s.a1 = t("a1"); s.a3 = t("a3");
      s.not = kalan ? (satan.length && satan.length <= CESIT_SINIR ? "Satışı olmayan " + kalan + " çeşit daha var" : kalan + " çeşit daha var") : "";
    };
    if (b) tek(b, x.ad);
    if (b && (listedekiAd(b) || s.alis !== null || s.a1 || s.a3)) { /* barkodundan bulundu */ }
    else if (istenen.length) topla(istenen.map(k => { const r = k.b ? null : listedeBul(k.ad, dizin); return { b: k.b || (r.tam && r.u.length === 1 ? r.u[0].b : ""), ad: k.ad, istenen: adetYaz(k) }; }));
    else if (x.ad !== FOTOLU_AD) {
      const r = listedeBul(x.ad, dizin), u = r.u;
      if (u.length === 1) tek(u[0].b, u[0].ad); else if (u.length) topla(u, !r.tam);
      if (!r.tam) s.not = u.length === 1 ? r.not + ": " + buyuk(u[0].ad) : [r.not, s.not].filter(Boolean).join(" · ");
    }
    if (x.ad === FOTOLU_AD) s.not = "Fotoğrafı portalda";
    const grup = bilgi.grup || "DİĞER";
    gruplar.has(grup) ? gruplar.get(grup).push(s) : gruplar.set(grup, [s]);
  });
  const sira = (a, b) => (a === "DIGER" || a === "DİĞER") - (b === "DIGER" || b === "DİĞER") || a.localeCompare(b, "tr");
  return [...gruplar].sort((a, b) => sira(a[0], b[0])).map(([grup, satirlar]) => ({ grup, satirlar: satirlar.sort((a, b) => a.ad.localeCompare(b.ad, "tr")) }));
}

/* ---------- PDF ---------- */
const A4 = { en: 595.28, boy: 841.89 };
// Listeyi iki sütunlu A4'e dizer. → {sayfalar: [[çizim komutu]], boyut}. yazi: PDF_YAZI
function pdfDiz(gruplar, baslik, altBaslik, yazi, boyut) {
  const KEN = 22, ORTA = 16, SUT = (A4.en - 2 * KEN - ORTA) / 2, UST = 50, DIP = 24;
  const en = (t, k, p) => { let n = 0; for (const c of t) n += (yazi[k].harf[c] || yazi[k].harf["?"])[1]; return n * p / 1000; };
  const temiz = t => Array.from(String(t).normalize("NFC")).map(c => yazi.n.harf[c] ? c : /\s/.test(c) ? " " : aramaSade(c).toUpperCase()).filter(c => c.length === 1 && yazi.n.harf[c]).join("");
  const kir = (t, k, p, w) => {   // satırlara böler; sığmayan uzun sözcük harf harf bölünür
    const l = []; let s = "";
    for (let q of temiz(t).split(/ +/).filter(Boolean)) {
      while (en(q, k, p) > w) { let n = q.length - 1; while (n > 1 && en(q.slice(0, n), k, p) > w) n--; if (s) { l.push(s); s = ""; } l.push(q.slice(0, n)); q = q.slice(n); }
      if (s && en(s + " " + q, k, p) > w) { l.push(s); s = q; } else s = s ? s + " " + q : q;
    }
    if (s) l.push(s);
    return l.length ? l : [""];
  };
  const P = boyut, KP = P * 0.84, SAT = P * 1.2, W3 = Math.max(en("99.999", "k", P), en("3 AY", "k", KP)) + 5, W1 = W3, WA = Math.max(en("9.999,99", "n", P), en("SON ALIŞ", "k", KP)) + 6, KUT = P * 0.82, ADX = KUT + 4, WAD = SUT - ADX - WA - W1 - W3 - 3;
  const para = v => v === null || v === undefined || v === "" ? "–" : (+v).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), adet = v => v === null || v === undefined ? "–" : (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString("tr-TR");
  const bloklar = [];   // {h, ciz(x, y), yapisik: sonrakiyle aynı sütunda kalsın}
  const satir = (s, ic) => {
    const p = ic ? P * 0.94 : P, sh = p * 1.2, k = ic ? "n" : "k", x0 = ic ? 9 : 0, ad = kir(s.ad, k, p, WAD - x0), ekYazi = ic ? "" : [s.alt, s.not].filter(Boolean).join(" · "), sonEn = en(ad[ad.length - 1], k, p) + 5,
      yanda = !!ekYazi && sonEn + en(temiz(ekYazi), "n", KP) <= WAD + (s.cesit.length ? WA : 0), alt = ekYazi && !yanda ? kir(ekYazi, "n", KP, WAD + (s.cesit.length ? WA : 0)) : [], h = ad.length * sh + alt.length * KP * 1.18 + (ic ? 1.6 : 3.4);
    return { h, ciz: (x, y, c) => {
      const t = y - (ic ? 0.8 : 1.7) - p * 0.92;
      c.push(["kutu", x + x0, t - KUT * 0.12, KUT * (ic ? 0.86 : 1)]);
      ad.forEach((a, i) => c.push(["yazi", x + x0 + ADX, t - i * sh, a, k, p, 0]));
      if (yanda) c.push(["yazi", x + ADX + sonEn, t - (ad.length - 1) * sh, temiz(ekYazi), "n", KP, 0.38]);
      alt.forEach((a, i) => c.push(["yazi", x + ADX, t - (ad.length - 1) * sh - KP * 1.16 * (i + 1), a, "n", KP, 0.38]));
      const sag = (v, r, kk) => c.push(["yazi", x + r - en(v, kk, p), t, v, kk, p, 0]);
      if (ic || !s.cesit.length) sag(para(s.alis), SUT - W3 - W1, "n");
      sag(adet(s.a1), SUT - W3, ic ? "n" : "k"); sag(adet(s.a3), SUT, ic ? "n" : "k");
      if (!s.son) c.push(["cizgi", x, y - h, x + SUT, y - h, ic ? 0.25 : 0.35, 0.82]);
    } };
  };
  gruplar.forEach(g => {
    const n = g.satirlar.length, ad = temiz(g.grup);
    bloklar.push({ h: P * 1.75 + 3, yapisik: true, ciz: (x, y, c) => { c.push(["dolgu", x, y - 3 - P * 1.5, SUT, P * 1.5, 0.88]); c.push(["yazi", x + 4, y - 3 - P * 1.1, ad, "k", P * 1.06, 0]); const t = n > 1 ? n + " ürün" : ""; if (t) c.push(["yazi", x + SUT - 4 - en(t, "n", KP), y - 3 - P * 1.08, t, "n", KP, 0.35]); } });
    g.satirlar.forEach(s => { bloklar.push(Object.assign(satir(s, false), { yapisik: s.cesit.length > 0 })); s.cesit.forEach(c => bloklar.push(satir(c, true))); });
  });
  const sayfalar = [], BY = P * 1.5, TAM = A4.boy - UST - DIP - BY;
  let c = null, sut = 1, y = 0, alt = 0;
  const yeni = () => {
    if (sut === 1) { sut = 0; c = []; sayfalar.push(c); } else sut = 1;
    const x = KEN + sut * (SUT + ORTA);
    y = A4.boy - UST; alt = DIP;
    [["ÜRÜN", 0], ["SON ALIŞ", SUT - W3 - W1], ["1 AY", SUT - W3], ["3 AY", SUT]].forEach(([t, r], i) => c.push(["yazi", x + (i ? r - en(t, "k", KP) : ADX), y - KP, t, "k", KP, 0.3]));
    c.push(["cizgi", x, y - BY + 2, x + SUT, y - BY + 2, 0.8, 0.2]);
    y -= BY;
  };
  yeni();
  bloklar.forEach((b, i) => {
    let gerek = b.h;   // başlık tek başına sütun sonunda kalmasın
    for (let j = i; bloklar[j].yapisik && j + 1 < bloklar.length; j++) gerek += bloklar[j + 1].h;
    if (y - Math.min(gerek, TAM) < alt) yeni();
    b.ciz(KEN + sut * (SUT + ORTA), y, c);
    y -= b.h;
  });
  sayfalar.forEach((s, i) => {
    s.unshift(["cizgi", A4.en / 2, DIP - 4, A4.en / 2, A4.boy - UST + 4, 0.6, 0.6]);
    s.push(["yazi", KEN, A4.boy - 33, temiz(baslik), "k", 15, 0]);
    const t = temiz(altBaslik), no = "Sayfa " + (i + 1) + " / " + sayfalar.length;
    s.push(["yazi", A4.en - KEN - en(t, "n", 8.5), A4.boy - 32, t, "n", 8.5, 0.3]);
    s.push(["yazi", A4.en - KEN - en(no, "n", 7.5), 11, no, "n", 7.5, 0.4]);
  });
  return { sayfalar, boyut };
}
// En az sayfaya sığan en büyük yazı seçilir (yazı 7 puntonun altına inmez).
function pdfSigdir(gruplar, baslik, altBaslik, yazi) {
  const az = pdfDiz(gruplar, baslik, altBaslik, yazi, 7);
  for (let p = 10; p > 7; p -= 0.25) { const d = pdfDiz(gruplar, baslik, altBaslik, yazi, p); if (d.sayfalar.length === az.sayfalar.length) return d; }
  return az;
}
function pdfYaz(sayfalar, yazi, baslik) {   // çizim komutları → PDF dosyası (Uint8Array)
  const n2 = v => (Math.round(v * 100) / 100).toString(), onalti = (n, u) => n.toString(16).padStart(u, "0"), nesne = [null];   // nesne[i]: i. nesnenin gövdesi
  const ekle = g => nesne.push(g) - 1, akis = (s, ek) => "<<" + (ek || "") + "/Length " + s.length + ">>\nstream\n" + s + "\nendstream";
  const katalog = ekle(""), agac = ekle(""), tipler = {};
  for (const k of ["n", "k"]) {
    const y = yazi[k], h = Object.entries(y.harf).sort((a, b) => a[1][0] - b[1][0]), ham = atob(y.veri), ad = "/ZGYAZI+" + (k === "k" ? "Kalin" : "Normal");
    const dosya = ekle(akis(ham, "/Length1 " + ham.length)), tanim = ekle("<</Type/FontDescriptor/FontName" + ad + "/Flags 32/FontBBox[" + y.kutu.join(" ") + "]/ItalicAngle 0/Ascent " + y.ust + "/Descent " + y.alt + "/CapHeight 640/StemV " + (k === "k" ? 120 : 80) + "/FontFile2 " + dosya + " 0 R>>");
    const alt = ekle("<</Type/Font/Subtype/CIDFontType2/BaseFont" + ad + "/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/FontDescriptor " + tanim + " 0 R/CIDToGIDMap/Identity/DW 500/W[" + h.map(([, [g, w]]) => g + "[" + w + "]").join("") + "]>>");
    const parca = []; for (let i = 0; i < h.length; i += 90) { const p = h.slice(i, i + 90); parca.push(p.length + " beginbfchar\n" + p.map(([c, [g]]) => "<" + onalti(g, 4) + "><" + onalti(c.charCodeAt(0), 4) + ">").join("\n") + "\nendbfchar"); }
    const uni = ekle(akis("/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo<</Registry(Adobe)/Ordering(UCS)/Supplement 0>>def\n/CMapName/Adobe-Identity-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000><FFFF>\nendcodespacerange\n" + parca.join("\n") + "\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend"));
    tipler[k] = ekle("<</Type/Font/Subtype/Type0/BaseFont" + ad + "/Encoding/Identity-H/DescendantFonts[" + alt + " 0 R]/ToUnicode " + uni + " 0 R>>");
  }
  const yazHex = (t, k) => { let s = ""; for (const c of t) s += onalti((yazi[k].harf[c] || yazi[k].harf["?"])[0], 4); return s; };
  const no = sayfalar.map(s => {
    const o = s.map(q => q[0] === "yazi" ? n2(q[6]) + " g BT/" + (q[4] === "k" ? "K" : "N") + " " + n2(q[5]) + " Tf " + n2(q[1]) + " " + n2(q[2]) + " Td<" + yazHex(q[3], q[4]) + ">Tj ET" :
      q[0] === "dolgu" ? n2(q[5]) + " g " + n2(q[1]) + " " + n2(q[2]) + " " + n2(q[3]) + " " + n2(q[4]) + " re f" :
      q[0] === "kutu" ? "0.45 G 0.6 w " + n2(q[1]) + " " + n2(q[2]) + " " + n2(q[3]) + " " + n2(q[3]) + " re S" :
      n2(q[6]) + " G " + n2(q[5]) + " w " + n2(q[1]) + " " + n2(q[2]) + " m " + n2(q[3]) + " " + n2(q[4]) + " l S").join("\n");
    const ic = ekle(akis(o));
    return ekle("<</Type/Page/Parent " + agac + " 0 R/MediaBox[0 0 " + A4.en + " " + A4.boy + "]/Resources<</Font<</N " + tipler.n + " 0 R/K " + tipler.k + " 0 R>>>>/Contents " + ic + " 0 R>>");
  });
  nesne[agac] = "<</Type/Pages/Count " + no.length + "/Kids[" + no.map(i => i + " 0 R").join(" ") + "]>>";
  nesne[katalog] = "<</Type/Catalog/Pages " + agac + " 0 R/Lang(tr-TR)>>";
  const bilgi = ekle("<</Title<feff" + Array.from(baslik, c => onalti(c.charCodeAt(0), 4)).join("") + ">>>");
  let s = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n"; const yer = [0];
  for (let i = 1; i < nesne.length; i++) { yer[i] = s.length; s += i + " 0 obj\n" + nesne[i] + "\nendobj\n"; }
  const x = s.length;
  s += "xref\n0 " + nesne.length + "\n0000000000 65535 f \n" + yer.slice(1).map(v => String(v).padStart(10, "0") + " 00000 n \n").join("") + "trailer\n<</Size " + nesne.length + "/Root " + katalog + " 0 R/Info " + bilgi + " 0 R>>\nstartxref\n" + x + "\n%%EOF\n";
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255;
  return b;
}

/* ---------- İNDİRME ---------- */
function pdfYazisiYukle() {
  if (window.PDF_YAZI) return Promise.resolve(window.PDF_YAZI);
  return new Promise((tamam, hata) => {
    const s = document.createElement("script"), v = /\?v=[^"]*/.exec((document.querySelector('script[src^="pdf-liste.js"]') || {}).src || "");
    s.src = "pdf-yazi.js" + (v ? v[0] : "");
    s.onload = () => window.PDF_YAZI ? tamam(window.PDF_YAZI) : hata(new Error("Yazı tipi yüklenemedi"));
    s.onerror = () => { s.remove(); hata(new Error("Yazı tipi yüklenemedi. İnterneti kontrol edin.")); };
    document.head.append(s);
  });
}
let anaPdfHazirlaniyor = false;
async function anaListePdf() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin" || anaPdfHazirlaniyor) return;
  const l = eksikler.filter(x => x.durum === "acik" && x.ana);
  if (!anaGruplari(l).some(g => !g.every(x => x.alindi))) { alert("Ana Eksik listesinde alınacak ürün yok."); return; }
  anaPdfHazirlaniyor = $("btnAnaPdf").disabled = true;
  try {
    const satis = await satisOku(true);
    hareketBilgisiCiz();
    const gun = satis ? Math.floor((Date.now() - satis.t) / 864e5) : 0;
    if (!satis && !confirm("Hareket listesi yüklenmemiş. Satış adetleri boş inecek. Yine de indirilsin mi?")) return;
    if (gun >= 2 && !confirm("Hareket listesi " + gun + " gün önce yüklenmiş. Satış adetleri o güne ait olacak. Yine de indirilsin mi?")) return;
    await digerListeleriYukle();
    const kimlikler = [...new Set(SUBE_IDLERI.map(subeListeId))], fiyatlar = {};
    for (const id of kimlikler) fiyatlar[id] = await fiyatlariOku(id);
    const fiyat = (b, subeler_) => { for (const id of new Set(subeler_.map(subeListeId).concat(kimlikler))) { const f = fiyatlar[id][b] || fiyatlar[id][barkodCoz(b)]; if (f && f.a) return f.a; } return null; };
    const yazi = await pdfYazisiYukle(), t = new Date(), iki = n => String(n).padStart(2, "0");
    const gruplar = anaListeHazirla(l, fiyat, satis), ad = "ANA EKSİK LİSTESİ", alt = gunYaz(gunNo(t)) + " " + iki(t.getHours()) + ":" + iki(t.getMinutes()) + (satis && satis.son ? "  ·  Satışlar " + gunYaz(satis.bas) + " – " + gunYaz(satis.son) : "");
    const d = pdfSigdir(gruplar, ad, alt, yazi), dosya = pdfYaz(d.sayfalar, yazi, "Ana Eksik Listesi " + gunYaz(gunNo(t)));
    dosyaIndir(new Blob([dosya], { type: "application/pdf" }), "Ana_Eksik_" + tarihYmd(t) + ".pdf");
    uyari("📄 PDF indirildi: " + d.sayfalar.length + " sayfa");
  } catch (e) { alert("PDF hazırlanamadı: " + bolumHatasi(e)); }
  finally { anaPdfHazirlaniyor = $("btnAnaPdf").disabled = false; }
}
function dosyaIndir(blob, ad) {
  const a = document.createElement("a"), u = URL.createObjectURL(blob);
  a.href = u; a.download = ad;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}
if (typeof module !== "undefined") module.exports = { hareketSutunlari, hareketTopla, hareketTurleri, hareketGun, hareketSayi, hareketTuru, ayGeri, cesitAyir, cesitUrunleri, urunDizini, adParcala, listedeBul, anaListeHazirla, pdfDiz, pdfSigdir, pdfYaz };
