/* ANA EKSİK LİSTESİ (yalnız yönetici): hareket listesinden satış adetleri + A4 PDF.
   bolumler.js'ten sonra yüklenir. Satış adetleri ve alış fiyatları yalnız yöneticinin okuyabildiği fiyatKovalari koleksiyonundadır (şube başına satis_<şube>_N belgeleri).
   PDF kitaplıksız yazılır; yazı tipi (pdf-yazi.js) yalnız PDF hazırlanırken yüklenir. */

/* ---------- HAREKET LİSTESİNİ OKUMA ---------- */
const hareketBaslik = v => aramaSade(v).replace(/\s+/g, " ").trim();
const HAREKET_ARA = {   // sütun → aranan başlıklar, önce gelen kazanır
  b: [/barkod/],
  kod: [/^(stok|urun|mal|malzeme) ?(kart ?)?(kodu?|no|numarasi)$/, /^(?!.*(grup|ozel|marka|birim|depo|cari|barkod)).*(stok|urun|mal|malzeme).*kod/, /^kodu?$/],
  ad: [/^(stok|urun|mal|malzeme) ?(hizmet )?(adi?|ismi?|cinsi?)$/, /(stok|urun|mal).*(adi?|isim|ismi|cinsi)\b/, /^(adi?|isim|cinsi?)$/],
  t: [/^(islem|hareket|fis|evrak|fatura|belge) ?tarihi?$/, /^tarihi?$/, /tarih(?!.*(vade|kayit|degis|sevk))/],
  m: [/(satis|satilan|cikan|cikis).*(miktar|ade[dt])|(miktar|ade[dt]).*(satis|satilan|cikan|cikis)/, /^(satis|satilan|cikis|cikan)$/, /^(net |toplam )?(miktari?|adedi?|adet)$/, /^(?!.*(giris|giren|alis|alinan|kalan|bakiye|mevcut|devir)).*(miktar|ade[dt])/],
  tur: [/(islem|hareket|fis|evrak|belge|fatura).*(tur|tip|cins)|^(tur|tip)u?i?$/, /giris.*cikis|^g ?\/? ?c$/, /^(islem|hareket)( adi)?$/, /^aciklama$/]
};
function hareketSutunlari(satirlar) {   // başlık satırını ve sütunları bulur; bulunamayan sütun -1
  let en = null, kart = null;   // kart: satış yazmayan, stok koduyla barkodu yan yana yazan liste
  for (let i = 0; i < Math.min(satirlar.length, 30); i++) {
    const h = Array.from(satirlar[i] || [], hareketBaslik), k = { bas: i, basliklar: Array.from(satirlar[i] || [], v => String(v == null ? "" : v).trim()) }, dolu = new Set();
    let puan = 0;
    for (const a of ["b", "t", "m", "kod", "ad", "tur"]) {
      k[a] = -1;
      for (const re of HAREKET_ARA[a]) { const n = h.findIndex((x, j) => x && !dolu.has(j) && re.test(x)); if (n >= 0) { k[a] = n; break; } }
      if (k[a] >= 0) { dolu.add(k[a]); puan += a === "tur" || a === "kod" ? 1 : 2; }
    }
    if ((k.b >= 0 || k.ad >= 0 || k.kod >= 0) && k.m >= 0 && (!en || puan > en.puan)) en = Object.assign(k, { puan });
    if (k.b >= 0 && k.kod >= 0 && !kart) kart = Object.assign({}, k, { puan });
  }
  if (en || kart) return en || kart;
  const i = satirlar.findIndex(s => (s || []).filter(v => String(v == null ? "" : v).trim()).length >= 3);
  return { bas: Math.max(0, i), basliklar: Array.from(satirlar[Math.max(0, i)] || [], v => String(v == null ? "" : v).trim()), b: -1, kod: -1, ad: -1, t: -1, m: -1, tur: -1, puan: 0 };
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
const gunGeri = (son, g) => son ? Math.round((gunSayisi(g) - gunSayisi(son)) / 864e5) : 0;   // son, g gününden kaç gün geride
const satisEski = o => !!o && o.son > 0 && gunGeri(o.son, gunNo(new Date())) > 7;   // listedeki son satış bir haftadan eski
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
   Dönem, dosyadaki en yeni günden geriye sayılır. Sonuç: {bas, son, satis: {anahtar: [1 ay, 3 ay]}, ad: {anahtar: ad}, satir, sayilan} — anahtar barkod, barkod yoksa "ad:" + ad, o da yoksa "kod:" + stok kodu.
   kodBul(stok kodu, ad) → barkod anahtarı ya da "" (stokKoduBul). barkodKodu(barkod) → stok kodu ya da "".
   kodSatis: {stok kodu: [1 ay, 3 ay]} — barkod ve ad nasıl yazılmış olursa olsun kodun kesin toplamı.
   atla: sayılmayan satırlar {neden: [satır, miktar]}; ustten: ürünü yazmayan, üstündeki ürüne sayılan satır. izle(satır bilgisi): bir ürünü satır satır görmek için */
function hareketTopla(dosyalar, isaretler, bugun, kodBul, barkodKodu, izle) {
  let son = 0, ilk = 0, satir = 0, sayilan = 0, ustten = 0;
  const kodSatis = {}, atla = {}, atlandi = (neden, m) => { const v = atla[neden] || (atla[neden] = [0, 0]); v[0]++; v[1] = uclu(v[1] + Math.abs(m)); };
  const tarihli = dosyalar.filter(d => d.k.t >= 0), satis = {}, ad = {};
  tarihli.forEach(({ satirlar, k }) => { for (let i = k.bas + 1; i < satirlar.length; i++) { const g = hareketGun((satirlar[i] || [])[k.t]); if (g && g <= bugun) { if (g > son) son = g; if (!ilk || g < ilk) ilk = g; } } });
  const bir = son ? ayGeri(son, 1) : 0, uc = son ? ayGeri(son, 3) : 0;
  dosyalar.forEach(({ satirlar, k, donem }) => {
    const tek = hareketTek(k);
    let onceki = null;
    for (let i = k.bas + 1; i < satirlar.length; i++) {
      const s = satirlar[i] || [], m = hareketSayi(s[k.m]), gun = k.t >= 0 ? hareketGun(s[k.t]) : 0;
      let isim = k.ad >= 0 ? String(s[k.ad] == null ? "" : s[k.ad]).trim() : "", b = k.b >= 0 ? String(s[k.b] == null ? "" : s[k.b]).replace(/\s/g, "") : "", kod = k.kod >= 0 ? stokKodu(s[k.kod]) : "";
      // Gruplu dökümde ürün yalnız ilk satırda yazar; altındaki tarihli satırlar da onundur. Tarihi olmayan satır toplamdır, sayılmaz.
      if (isim || b || kod) { if (gun || !m) onceki = { isim, b, kod }; }
      else if (m && gun && onceki) { ({ isim, b, kod } = onceki); ustten++; }
      if (!m || (!isim && !b && !kod)) continue;
      if (!kod && b && barkodKodu) kod = barkodKodu(b);
      satir++;
      const tur = k.tur >= 0 ? String(s[k.tur] == null ? "" : s[k.tur]).trim() : "", bak = (durum, n) => { if (izle) izle({ isim, b, kod, tur, gun, tarih: k.t >= 0 ? s[k.t] : "", m, n, durum }); };
      let n = m;
      if (k.tur >= 0 && !(tek && k.tur < 0)) { const y = isaretler.get(tur) || 0; if (!y) { atlandi("tur", m); bak("tur", 0); continue; } n = Math.abs(m) * y; }
      let a1 = 0, a3 = 0;
      if (k.t >= 0) {
        const neden = !gun ? "tarih" : gun > bugun ? "gelecek" : gun <= uc ? "eski" : "";
        if (neden) { atlandi(neden, m); bak(neden, 0); continue; }
        a3 = n; if (gun > bir) a1 = n;
      }
      else if (donem === 1) a1 = n; else a3 = n;
      sayilan++;
      bak(a1 ? "1" : "3", n);
      if (kod) { const t = kodSatis[kod] || (kodSatis[kod] = [0, 0]); t[0] = uclu(t[0] + a1); t[1] = uclu(t[1] + a3); }
      const a = b || (kod && k.kod >= 0 && kodBul && kodBul(kod, isim)) || (isim ? "ad:" + aramaSade(isim).replace(/\s+/g, " ").trim() : "kod:" + kod), v = satis[a] || (satis[a] = [0, 0]);
      v[0] = uclu(v[0] + a1); v[1] = uclu(v[1] + a3);
      if (isim) ad[a] = isim;
    }
  });
  return { bas: son ? (ilk > uc ? ilk : uc) : 0, son, satis, ad, satir, sayilan, kodSatis, atla, ustten };
}

/* ---------- STOK KODUNDAN EŞLEŞTİRME ----------
   Portalın ürün listesinde stok kodu yoktur. Kodun barkodu sırayla şuralardan bulunur: birlikte seçilen "stok kodu + barkod" listesi,
   önceki yüklemede öğrenilenler (satisOzetleri[şube].kod), kodun kendisi barkodsa ürün listesi. Bulunamazsa stok adına bakılır. */
const stokKodu = v => String(v == null ? "" : v).replace(/\s+/g, " ").trim().toUpperCase();
const kodSifirsiz = k => /^\d+$/.test(k) ? k.replace(/^0+(?=\d)/, "") : k;   // Excel 000123'ü 123 yapabilir
const stokKarti = (d, l) => d.k.b >= 0 && d.k.kod >= 0 && (d.k.m < 0 || (d.k.t < 0 && d.k.tur < 0 && !hareketTek(d.k) && l.some(x => x !== d && x.k.b < 0 && x.k.m >= 0)));
function kodHaritasi(kartlar) {   // → Map(stok kodu → [barkodlar])
  const m = new Map(), gevsek = new Map();
  kartlar.forEach(({ satirlar, k }) => { for (let i = k.bas + 1; i < satirlar.length; i++) {
    const s = satirlar[i] || [], kod = stokKodu(s[k.kod]), b = String(s[k.b] == null ? "" : s[k.b]).replace(/\s/g, "");
    if (!kod || !b) continue;
    const l = m.get(kod);
    if (!l) { m.set(kod, [b]); const g = kodSifirsiz(kod); gevsek.set(g, gevsek.has(g) ? "" : kod); } else if (!l.includes(b)) l.push(b);
  } });
  gevsek.forEach((kod, g) => { if (kod && !m.has(g)) m.set(g, m.get(kod)); });   // sıfırsız yazılışı tek bir koda uyuyorsa
  return m;
}
function stokKoduBul(harita, bilinen) {   // → (kod, ad) => barkod, aynı adlı ürünlerde "#ad", bulunamazsa ""
  const bellek = new Map(), anahtar = b => adParcala(listedekiAd(b)).a;
  const bul = (kod, ad) => {
    const l = harita.get(kod) || harita.get(kodSifirsiz(kod)) || [], v = l.filter(listedekiAd), adlar = [...new Set(v.map(anahtar))];
    if (v.length === 1) return v[0];
    if (v.length) {   // bir kodun birkaç barkodu: aynı ürünse ortak satış, ayrı ürünlerse adı tutan
      if (adlar.length === 1) return "#" + adlar[0];
      const a = adParcala(ad).a, x = v.filter(b => anahtar(b) === a);
      f.adla.add(kod);
      return x.length === 1 ? x[0] : x.length ? "#" + a : "";
    }
    if (l.length === 1) return l[0];   // barkodu belli, ürün listede yok
    const e = bilinen[kod];
    if (e && (e[0] === "#" || listedekiAd(e))) return e;
    // Kodun kendisi listede barkod: uzunsa barkodun ta kendisi; kısa kod başka ürünün kodu olabilir, adı da tutmalı
    if (!listedekiAd(kod)) return "";
    if (/^\d{8,14}$/.test(kod)) return kod;
    f.adla.add(kod);
    return anahtar(kod) === adParcala(ad).a ? kod : "";
  };
  const f = (kod, ad) => { const k = kod + "|" + ad; let x = bellek.get(k); if (x === undefined) { bellek.set(k, x = bul(kod, ad)); if (x) f.bulunan.set(kod, x); } return x; };
  f.bulunan = new Map(); f.adla = new Set();   // adla: karar ada da bağlı, hatırlanmaz
  return f;
}

/* ---------- STOK ADINDAN EŞLEŞTİRME (barkodsuz hareket listesi) ----------
   Ad, sözcük ve ölçü olarak ayrılır. Ölçü (gram, litre, adet, numara) farklıysa iki ad ne kadar benzerse benzesin eşleşmez. */
const OLCU_BIRIM = { kg: ["g", 1000], kilo: ["g", 1000], gr: ["g", 1], gram: ["g", 1], grm: ["g", 1], g: ["g", 1], lt: ["ml", 1000], litre: ["ml", 1000], l: ["ml", 1000], ml: ["ml", 1], cl: ["ml", 10], cc: ["ml", 1], li: ["li", 1], lu: ["li", 1], lik: ["li", 1], luk: ["li", 1], adet: ["li", 1], ad: ["li", 1], mt: ["m", 1], metre: ["m", 1], m: ["m", 1], cm: ["cm", 1], mm: ["mm", 1] };
const OLCU_RE = new RegExp("(\\d+(?:\\.\\d+)?) ?(" + Object.keys(OLCU_BIRIM).sort((a, b) => b.length - a.length).join("|") + ")(?![a-z])", "g");
function adParcala(ad) {   // → {s: sözcükler, o: ["400g", "6li", "n7.1"], a: sırasız anahtar, d: bitişik anahtar}
  const o = [];
  let t = aramaSade(ad).replace(/['’`´]/g, "").replace(/\s+/g, " ").replace(/(\d)[.](\d{3})(?= ?(g|gr|ml)(?![a-z]))/g, "$1$2").replace(/(\d),(\d)/g, "$1.$2");
  t = t.replace(OLCU_RE, (_, n, b) => { const [tip, kat] = OLCU_BIRIM[b]; o.push(Math.round(n * kat * 1000) / 1000 + tip); return " "; });
  t = t.replace(/(\d+(?:\.\d+)?)/g, (_, n) => { o.push("n" + +n); return " "; });
  const s = t.replace(/[^a-z]+/g, " ").trim().split(" ").filter(Boolean);
  o.sort();
  return { s, o, a: s.slice().sort().join(" ") + "|" + o.join(" "), d: s.join("") + "|" + o.join(" ") };
}
const adHam = v => aramaSade(v).replace(/\s+/g, " ").trim();
const olcuTipi = x => x[0] === "n" ? "n" : x.replace(/^[\d.]+/, "");
function olcuFarki(a, b) {   // -1: çelişiyor, 0: aynı, 1+: yalnız birinde yazan ölçü sayısı
  if (a.join() === b.join()) return 0;
  let eksik = 0;
  for (const t of new Set(a.concat(b).map(olcuTipi))) {
    const x = a.filter(v => olcuTipi(v) === t).join(), y = b.filter(v => olcuTipi(v) === t).join();
    if (x === y) continue;
    if (x && y) return -1;
    eksik++;
  }
  return eksik;
}
function harfFarki(a, b, sinir) {   // yazım farkı (harf ekleme, silme, değişme, yer değiştirme); sınırı aşınca sinir + 1
  if (Math.abs(a.length - b.length) > sinir) return sinir + 1;
  let p2 = [], p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const c = [i]; let en = i;
    for (let j = 1; j <= b.length; j++) {
      c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) c[j] = Math.min(c[j], p2[j - 2] + 1);
      if (c[j] < en) en = c[j];
    }
    if (en > sinir) return sinir + 1;
    p2 = p; p = c;
  }
  return p[b.length];
}
function adDizini(listeler) {   // listeler: [{barkod: ad}] → eşleştirme dizini; aynı adlı ürünler tek kayıtta
  const kayit = [], a = new Map(), d = new Map(), soz = new Map(), ham = new Map(), gorulen = new Set();
  listeler.forEach(l => { for (const b in l) {
    if (gorulen.has(b)) continue;
    gorulen.add(b);
    const p = adParcala(l[b]);
    if (p.a === "|") continue;
    let k = a.get(p.a);
    if (!k) { a.set(p.a, k = { ad: l[b], b: [], p, no: kayit.length }); kayit.push(k); if (!d.has(p.d)) d.set(p.d, k); new Set(p.s).forEach(w => soz.has(w) ? soz.get(w).push(k.no) : soz.set(w, [k.no])); }
    k.b.push(b);
    ham.set(adHam(l[b]), k);
  } });
  const harf = new Map();   // ilk harf → sözcükler
  for (const w of soz.keys()) harf.has(w[0]) ? harf.get(w[0]).push(w) : harf.set(w[0], [w]);
  return { kayit, a, d, soz, harf, ham: [...ham].sort((x, y) => x[0] < y[0] ? -1 : 1), yakin: new Map(), agirlik: w => Math.log(1 + kayit.length / (soz.has(w) ? soz.get(w).length : 1)) };
}
function yakinSozler(w, D) {   // w sözcüğünün listedeki karşılıkları: Map(sözcük → benzerlik)
  let m = D.yakin.get(w);
  if (m) return m;
  m = new Map();
  const bilinen = D.soz.has(w);
  if (bilinen) m.set(w, 1);
  if (w.length >= 3) for (const x of D.harf.get(w[0]) || []) {
    if (x === w || x.length < 3) continue;
    if (x.startsWith(w) || w.startsWith(x)) m.set(x, !bilinen || kok(w) === kok(x) ? 0.9 : 0.5);   // kısaltma ya da ek: CIK → CIKOLATALI, PEYNIRI → PEYNIR. İkisi de listede geçen ayrı sözcükse (KARE, KAREMELLI) yetmez
    else if (!bilinen && w.length >= 5 && x.length >= 5) { const s = Math.min(w.length, x.length) >= 9 ? 2 : 1, f = harfFarki(w, x, s); if (f <= s) m.set(x, f === 1 ? 0.88 : 0.8); }   // listede hiç geçmeyen sözcük: yazım yanlışı olabilir
  }
  D.yakin.set(w, m);
  return m;
}
// Rapor uzun adları aynı uzunlukta kesmişse o uzunluk, yoksa 0
function adKesimi(adlar) {
  const n = new Map();
  let en = 0;
  adlar.forEach(a => { const u = a.trim().length; n.set(u, (n.get(u) || 0) + 1); if (u > en) en = u; });
  return en >= 15 && n.get(en) >= 5 && n.get(en) >= 3 * (n.get(en - 1) || 0) ? en : 0;
}
function kesikAdlar(ad, D) {   // bu harflerle başlayan ürün kayıtları (en çok 4)
  const h = adHam(ad), l = new Set();
  let a = 0, b = D.ham.length;
  while (a < b) { const o = (a + b) >> 1; if (D.ham[o][0] < h) a = o + 1; else b = o; }
  for (; a < D.ham.length && l.size < 4 && D.ham[a][0].startsWith(h); a++) l.add(D.ham[a][1]);
  return [...l];
}
/* → {tur: "K" birebir, "Y" benzer, "O" öneri (kendiliğinden sayılmaz), "" yok; k: ürün kaydı, puan} */
function adEslestir(ad, D, kesim) {   // kesim: adKesimi
  const q = adParcala(ad), yok = { tur: "", k: null, puan: 0 };
  const tam = q.a !== "|" && (D.a.get(q.a) || D.d.get(q.d));
  if (tam) return { tur: "K", k: tam, puan: 1 };
  if (!q.s.length) return yok;
  if (kesim && ad.trim().length === kesim) { const l = kesikAdlar(ad, D); if (l.length) return { tur: l.length === 1 ? "Y" : "O", k: l[0], puan: 0.95 }; }
  const qs = [...new Set(q.s)], ps = new Map(), sirali = qs.map(w => { const y = yakinSozler(w, D); let n = 0; for (const x of y.keys()) n += D.soz.get(x).length; return { w, y, n }; }).sort((x, y) => x.n - y.n);
  let bakilan = 0;
  for (const { y, n } of sirali) {
    if (!n) continue;
    if (bakilan && bakilan + n > 6000) break;   // "ve", "mavi" gibi her yerde geçen sözcükler tek başına aday getirmez
    bakilan += n;
    const buSoz = new Map();
    for (const [x, b] of y) { const g = b * D.agirlik(x); for (const i of D.soz.get(x)) if (!(buSoz.get(i) >= g)) buSoz.set(i, g); }
    for (const [i, g] of buSoz) ps.set(i, (ps.get(i) || 0) + g);
  }
  const aday = [];
  for (const i of [...ps].sort((x, y) => y[1] - x[1]).slice(0, 60).map(x => x[0])) {
    const k = D.kayit[i], fark = olcuFarki(q.o, k.p.o);
    if (fark < 0) continue;
    const kalan = new Set(k.p.s);
    let ortak = 0, top = 0, bos = 0;
    for (const w of qs) {   // her sözcüğe üründeki en yakın sözcük
      const y = yakinSozler(w, D); let en = 0, x = "";
      for (const v of kalan) { const b = y.get(v) || 0; if (b > en) { en = b; x = v; } }
      const g = D.agirlik(x || w);
      top += g; if (en) { ortak += g * en; kalan.delete(x); } else bos++;
    }
    let pt = 0;
    for (const w of new Set(k.p.s)) pt += D.agirlik(w);
    aday.push({ k, puan: 2 * ortak / (top + pt) - 0.06 * fark, bos: bos + kalan.size, fark });
  }
  aday.sort((x, y) => y.puan - x.puan);
  const en = aday[0];
  if (!en || en.puan < 0.6) return yok;
  const ara = en.puan - (aday[1] ? aday[1].puan : 0);
  return { tur: en.puan >= 0.8 && !en.fark && !en.bos && ara >= 0.04 ? "Y" : "O", k: en.k, puan: en.puan, aday: aday.slice(0, 10) };
}

/* ---------- SATIŞ ADETLERİNİ SAKLAMA ---------- */
/* Her şubenin hareket listesi ayrıdır: {osmangazi: özet, hatip: özet}. "" anahtarı: şubelere ayrılmadan önce yüklenmiş ortak liste, yalnız iki şube de boşken kullanılır.
   özet: {t, bas, son, dosya, satis, ad, es, kod: {stok kodu: barkod}, grup: [[aynı stok kodundaki barkodlar]], kodSatis: {stok kodu: [1 ay, 3 ay]}, bkod: {barkod: stok kodu}, iz}; satis anahtarı barkod, "#ad" (aynı adlı ürünler) ya da "ad:…" (listede yok) */
let satisOzetleri = {}, satisOkundu = false;
const SATIS_PARCA = 300000;
const satisBelge = (sube, i) => db.collection("fiyatKovalari").doc("satis_" + (sube ? sube + "_" : "") + i);
async function satisYaz(sube, o) {
  const metin = JSON.stringify(o), w = db.batch(), n = Math.ceil(metin.length / SATIS_PARCA);
  for (let i = 0; i < n; i++) w.set(satisBelge(sube, i), { veri: metin.slice(i * SATIS_PARCA, (i + 1) * SATIS_PARCA), n, t: o.t });
  await w.commit();
  satisOzetleri[sube] = o; delete satisOzetleri[""];
}
async function satisOku(yeniden) {
  if (satisOkundu && !yeniden) return satisOzetleri;
  const oku = (sube, i) => satisBelge(sube, i).get().then(d => d.exists ? d.data() : null);
  const birini = async sube => {
    const ilk = await oku(sube, 0);
    if (!ilk) return null;
    const l = [ilk].concat(await Promise.all(Array.from({ length: ilk.n - 1 }, (_, i) => oku(sube, i + 1))));
    return l.every(x => x && x.t === ilk.t) ? JSON.parse(l.map(x => x.veri).join("")) : null;
  };
  const l = await Promise.all(SUBE_IDLERI.map(birini)), o = {};
  SUBE_IDLERI.forEach((id, i) => { if (l[i]) o[id] = l[i]; });
  if (!l.some(Boolean)) { const ortak = await birini(""); if (ortak) o[""] = ortak; }
  satisOzetleri = o; satisOkundu = true;
  return o;
}
let kodListesi = {};   // şube → "stok kodu + barkod" listesi, sayfa açık kaldıkça durur
function satisSifirla() { satisOzetleri = {}; satisOkundu = false; kodListesi = {}; hareketKapat(); }   // oturum değişince
function hareketBilgisiCiz() {
  const k = $("anaListeKarti");
  if (!k) return;
  const ac = !!aktifKullanici && aktifKullanici.rol === "admin" && eksikFiltre === "ana";
  k.style.display = ac ? "" : "none";
  if (!ac) return;
  const donem = o => kisaZaman(o.t) + " yüklendi" + (o.son ? " · satışlar " + gunYaz(o.bas) + " – " + gunYaz(o.son) : "") + (satisEski(o) ? ". Satışlar eski, yenisini yükleyin." : "");
  $("hareketSubeler").innerHTML = topluSubeleri().map(id => '<div><button type="button" class="btn sube-' + id + '" onclick="hareketDosyaSec(\'' + id + '\')">📊 ' + esc(subeAdi(id)) + ' hareket listesi yükle</button><div class="not">' +
    (!satisOkundu ? "Yükleniyor…" : satisOzetleri[id] ? (satisEski(satisOzetleri[id]) ? "⚠️ " : "✅ ") + donem(satisOzetleri[id]) : "Henüz yüklenmedi") + '</div></div>').join("");
  if (!satisOkundu) { $("hareketBilgi").innerText = ""; satisOku().then(hareketBilgisiCiz, e => { $("hareketBilgi").innerText = "Hareket listesi okunamadı: " + bolumHatasi(e); }); return; }
  $("hareketBilgi").innerText = satisOzetleri[""] ? "Şubelere ayrılmadan yüklenen ortak liste kullanılıyor (" + donem(satisOzetleri[""]) + "). Bir şubeninkini yükleyince yerine o geçer." : "";
}
function hareketDosyaSec(sube) { $("hareketDosya").dataset.sube = sube; $("hareketDosya").click(); }

/* ---------- YÜKLEME PENCERESİ ---------- */
let hareketYuk = null;   // {sube, dosyalar: [{ad, satirlar, k, donem}], turler: [...], sonuc, D: ad dizini, es: ad anahtarı → eşleşme}
/* Barkodu yazmayan satırların listedeki ürünü. e.sec: satışı o ürüne sayılsın mı. Yöneticinin önceki yüklemedeki kararı (özetin "es" alanı) hatırlanır. */
function hareketEsle(r) {
  const y = hareketYuk, l = Object.keys(r.satis).filter(a => a.startsWith("ad:") && (r.satis[a][0] || r.satis[a][1]));
  if (!l.length) return [];
  if (!y.D) { y.D = adDizini(tumUrunListeleri()); y.es = new Map(); y.kesim = adKesimi(l.map(a => r.ad[a])); }
  const eski = Object.assign({}, ...Object.values(satisOzetleri).map(o => o.es), (satisOzetleri[y.sube] || {}).es);   // ad kararı iki şubede de geçerli
  return l.map(a => {
    let e = y.es.get(a);
    if (!e) {
      const karar = eski[a], bilinen = karar && y.D.a.get(karar);
      e = Object.assign({ a, ad: r.ad[a] }, bilinen ? { tur: "Y", k: bilinen, puan: 1 } : adEslestir(r.ad[a], y.D, y.kesim));
      e.sec = karar === 0 ? false : !!bilinen || e.tur === "K" || e.tur === "Y"; e.oto = e.tur === "K" || (e.tur === "Y" && !bilinen);
      y.es.set(a, e);
    }
    e.v = r.satis[a];
    return e;
  }).sort((x, y) => y.v[1] - x.v[1] || y.v[0] - x.v[0]);
}
// Barkod ile stok kodunu birlikte yazan listelerden: kod → barkodlar
const hareketHaritasi = (sube, dosyalar) => kodHaritasi((kodListesi[sube] || []).concat(dosyalar.filter(d => d.k.b >= 0 && d.k.kod >= 0)));
/* Bir stok kodunun birkaç barkodu varsa satışı barkodlara bölünmüştür; Ana Eksik'te kodun toplamı yazılsın diye barkodları saklanır.
   50'den çok barkodlu kod (çeşitli ürünlerin toplandığı kart) alınmaz. Dosyada stok kodu yoksa önceki yüklemeden bilinenler kalır. */
function kodGruplari(harita, satis, eski) {
  const gor = new Set(), l = [];
  harita.forEach(b => { if (gor.has(b) || b.length < 2 || b.length > 50 || !b.some(x => satis[x])) return; gor.add(b); l.push(b); });
  return harita.size ? l : eski;   // hiç bilinmiyorsa alan yazılmaz
}
// Satışı olan stok kodlarının barkodları: {sıfırsız barkod: kod}. İki kodda geçen barkodda [kodlar]
const barkodSade = b => /^\d+$/.test(b) ? kodSifirsiz(b) : b;
function barkodKodlari(harita, kodSatis) {
  const o = {};
  harita.forEach((l, kod) => { if (kodSatis && !kodSatis[kod] || l.length > 50) return; l.forEach(b => { const a = barkodSade(b); o[a] = o[a] === undefined || o[a] === kod ? kod : [...new Set([].concat(o[a], kod))]; }); });
  return o;
}
function hareketEsSec(kutu) { const e = hareketYuk && hareketYuk.es.get(kutu.dataset.a); if (e) e.sec = kutu.checked; }
function hareketEsYaz(l) {
  const K = l.filter(e => e.tur === "K"), Y = l.filter(e => e.tur === "Y"), O = l.filter(e => e.tur === "O"), yok = l.length - K.length - Y.length - O.length, SINIR = 150;
  const kutu = (baslik, not, q) => q.length ? '<details class="hareket-es"><summary>' + baslik + ' <b>(' + sayiYaz(q.length) + ')</b></summary><p class="not">' + not + '</p>' + q.slice(0, SINIR).map(e => '<label class="hareket-tur"><input type="checkbox" data-a="' + esc(e.a) + '"' + (e.sec ? " checked" : "") + ' onchange="hareketEsSec(this)"> <span>' + esc(e.ad) + '<small>→ ' + esc(e.k.ad) + ' · 3 ay: ' + sayiYaz(e.v[1]) + '</small></span></label>').join("") + (q.length > SINIR ? '<p class="not">En çok satan ' + SINIR + ' tanesi gösteriliyor.</p>' : "") + '</details>' : "";
  return '<h3>Stok adından eşleşme</h3><div class="hareket-sonuc">✅ Adı aynı: <b>' + sayiYaz(K.length) + '</b><br>🔎 Adı benziyor, eşleşti: <b>' + sayiYaz(Y.length) + '</b><br>❔ Emin olamadım: <b>' + sayiYaz(O.length) + '</b><br>➖ Listede yok: <b>' + sayiYaz(yok) + '</b></div>' +
    kutu("🔎 Benzeyip eşleşenler", "Yanlış olanın işaretini kaldırın.", Y) + kutu("❔ Emin olamadıklarım", "Doğru olanı işaretleyin. İşaretlenmeyen ürüne sayılmaz.", O);
}
function hareketMetni(tampon) {   // CSV: UTF-8 değilse Windows Türkçesi
  try { return new TextDecoder("utf-8", { fatal: true }).decode(tampon).replace(/^\uFEFF/, ""); } catch (e) { return new TextDecoder("windows-1254").decode(tampon); }
}
async function hareketDosyaSecildi(input) {
  const l = Array.from(input.files || []), sube = input.dataset.sube;
  if (!l.length || !aktifKullanici || aktifKullanici.rol !== "admin" || !topluSubeleri().includes(sube)) { input.value = ""; return; }
  if (!window.XLSX) { input.value = ""; alert("Excel kütüphanesi yüklenemedi. İnterneti kontrol edip sayfayı yenileyin."); return; }
  $("hareketBilgi").innerText = "⏳ Dosya okunuyor, büyük dosyada biraz sürebilir…";
  await new Promise(r => setTimeout(r, 60));   // yazı ekrana gelsin
  try {
    const dosyalar = [];
    for (const f of l) {
      const tampon = await f.arrayBuffer(), wb = excelOku(tampon);
      let sonSayfa = null;
      wb.SheetNames.forEach(s => {
        const satirlar = XLSX.utils.sheet_to_json(wb.Sheets[s], { header: 1, raw: true, defval: "" });
        if (satirlar.length > 1) dosyalar.push(sonSayfa = { ad: f.name + (wb.SheetNames.length > 1 ? " / " + s : ""), dosya: f.name, satirlar, k: hareketSutunlari(satirlar), donem: 3 });
      });
      if (sonSayfa && sonSayfa.satirlar.length >= XLS_SATIR - 6 && sonSayfa.satirlar.length <= XLS_SATIR) sonSayfa.kesik = true;
    }
    if (!dosyalar.length) { alert("Dosyada satır bulunamadı."); return; }
    const kart = dosyalar.filter(d => stokKarti(d, dosyalar));
    if (kart.length) { kodListesi[sube] = kart; kart.forEach(d => dosyalar.splice(dosyalar.indexOf(d), 1)); }
    if (!dosyalar.length) { alert("🔑 " + subeAdi(sube) + " stok kodu listesi alındı: " + sayiYaz(kodHaritasi(kart).size) + " kod.\n\nŞimdi aynı düğmeden hareket listesini seçin."); return; }
    if (dosyalar.some(d => d.k.b < 0)) await digerListeleriYukle().catch(() => {});   // adla eşleşme iki şubenin listesinde de aranır
    if (dosyalar.some(d => d.k.b < 0) && !tumUrunListeleri().some(l => Object.keys(l).length)) { alert("Ürün listesi henüz yüklenmedi, stok adları eşleştirilemez. Biraz bekleyip yeniden deneyin."); return; }
    await satisOku().catch(() => {});
    hareketYuk = { sube, dosyalar, turler: hareketTurleri(dosyalar), harita: hareketHaritasi(sube, dosyalar) };
    $("hareketBaslik").innerText = "📊 " + subeAdi(sube) + " hareket listesi";
    $("btnHareketKaydet").innerText = "✅ Doğru, " + subeAdi(sube) + " için kaydet";
    hareketCiz();
    $("hareketModal").style.display = "flex";
  } catch (e) { alert("Dosya okunamadı: " + hataMetni(e)); }
  finally { input.value = ""; hareketBilgisiCiz(); }
}
function hareketKapat() { hareketYuk = null; $("hareketModal").style.display = "none"; }
function hareketSutunSec(i, alan, v) {
  const d = hareketYuk.dosyalar[i];
  d.k[alan] = +v;
  hareketYuk.harita = hareketHaritasi(hareketYuk.sube, hareketYuk.dosyalar);
  hareketYuk.turler = hareketTurleri(hareketYuk.dosyalar).map(t => { const e = hareketYuk.turler.find(x => x.ad === t.ad); return e ? Object.assign(t, { isaret: e.isaret }) : t; });
  hareketCiz();
}
function hareketDonemSec(i, v) { hareketYuk.dosyalar[i].donem = +v; hareketCiz(); }
function hareketTurSec(i, acik) { const t = hareketYuk.turler[i]; t.isaret = acik ? hareketTuru(t.ad) || (/iade/.test(hareketBaslik(t.ad)) ? -1 : 1) : 0; hareketCiz(); }
/* Dosya eksikse baştan söylenir: .xls dosyası 65.536 satırda kesilir, kesilen liste eski bir günde biter ve satışlar az görünür */
const XLS_SATIR = 65536;
function hareketEksikYaz(r) {
  const bugun = gunNo(new Date()), geri = gunGeri(r.son, bugun), l = [], kesik = hareketYuk.dosyalar.filter(d => d.kesik), gun = (g, n) => { const d = gunSayisi(g); return gunNo(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)); };
  const bas = ayGeri(bugun, 3), orta = gun(bas, Math.floor(gunGeri(bas, bugun) / 2)), nasil = "Programdan son 3 ayı iki parça alın: " + gunYaz(bas) + " – " + gunYaz(orta) + " ve " + gunYaz(gun(orta, 1)) + " – " + gunYaz(bugun) + ". Sonra iki dosyayı birlikte seçin.";
  if (kesik.length) l.push("✂️ " + kesik.map(d => esc(d.ad)).join(", ") + " 65.536 satırda kesilmiş. Bu Excel türü (.xls) daha fazla satır almaz, sonraki satışlar dosyada yok. " + nasil);
  if (geri > 3) l.push("⛔ Dosyadaki son satış " + gunYaz(r.son) + ", bugünden " + sayiYaz(geri) + " gün geride. Sonraki satışlar sayılmaz, 1 ay ve 3 ay adetleri eksik çıkar." + (kesik.length ? "" : " " + nasil));
  const a = hareketYuk.dosyalar.filter(d => d.k.t >= 0 && d.dosya).map(d => { let ilk = 0, son = 0; for (let i = d.k.bas + 1; i < d.satirlar.length; i++) { const g = hareketGun((d.satirlar[i] || [])[d.k.t]); if (g && g <= bugun) { if (g > son) son = g; if (!ilk || g < ilk) ilk = g; } } return { ad: d.dosya, ilk, son }; }).filter(x => x.son);
  const cakisan = a.find((x, i) => a.slice(i + 1).some(y => y.ad !== x.ad && x.ilk <= y.son && y.ilk <= x.son));
  if (cakisan) l.push("⚠️ Seçtiğiniz dosyaların tarihleri çakışıyor, aynı günün satışı iki kez sayılır. Biri öbürünün bittiği günün ertesinden başlasın.");
  return l.map(x => '<div class="bolum-hata" style="display:block">' + x + '</div>').join("");
}
function hareketCiz() {
  const { dosyalar, turler } = hareketYuk, eksik = dosyalar.some(d => d.k.m < 0 || (d.k.b < 0 && d.k.ad < 0 && d.k.kod < 0)), kodlu = dosyalar.some(d => d.k.b < 0 && d.k.kod >= 0);
  const sec = (i, k, alan, ad) => '<label class="hareket-sutun">' + ad + '<select onchange="hareketSutunSec(' + i + ',\'' + alan + '\',this.value)"><option value="-1">' + (alan === "tur" || alan === "t" || alan === "kod" ? "Yok" : "Seçin") + '</option>' +
    k.basliklar.map((b, n) => b ? '<option value="' + n + '"' + (k[alan] === n ? " selected" : "") + '>' + esc(b) + '</option>' : "").join("") + '</select></label>';
  const arama = $("hareketAra") ? $("hareketAra").value : "", r = hareketYuk.sonuc = eksik ? null : hareketTopla(dosyalar, new Map(turler.map(t => [t.ad, t.isaret])), gunNo(new Date()), hareketYuk.kodBul = stokKoduBul(hareketYuk.harita, (satisOzetleri[hareketYuk.sube] || {}).kod || {}), hareketBarkodKodu());
  const es = r ? hareketEsle(r) : [];
  const ozet = r ? Object.entries(r.satis).filter(([, v]) => v[0] || v[1]).sort((a, b) => b[1][1] - a[1][1]) : [];
  $("hareketIcerik").innerHTML = dosyalar.map((d, i) => '<div class="hareket-dosya"><b>' + esc(d.ad) + '</b> <small>' + sayiYaz(d.satirlar.length - d.k.bas - 1) + ' satır</small><div class="hareket-sutunlar">' +
      sec(i, d.k, "b", "Barkod") + sec(i, d.k, "kod", "Stok kodu") + sec(i, d.k, "ad", "Ürün adı") + sec(i, d.k, "t", "Tarih") + sec(i, d.k, "tur", "İşlem türü") + sec(i, d.k, "m", "Miktar") + '</div>' +
      (d.k.t < 0 ? '<label class="hareket-sutun">Bu dosyada tarih yok. Hangi dönemin satışı?<select onchange="hareketDonemSec(' + i + ',this.value)"><option value="1"' + (d.donem === 1 ? " selected" : "") + '>Son 1 ay</option><option value="3"' + (d.donem === 3 ? " selected" : "") + '>Son 3 ay</option></select></label>' : "") + '</div>').join("") +
    (turler.length ? '<h3>Satış sayılacak işlemler</h3>' + turler.slice(0, 30).map((t, i) => '<label class="hareket-tur"><input type="checkbox"' + (t.isaret ? " checked" : "") + ' onchange="hareketTurSec(' + i + ',this.checked)"> <span>' + esc(t.ad || "(boş)") + ' <small>' + sayiYaz(t.satir) + ' satır' + (t.isaret < 0 ? " · satıştan düşülür" : !t.isaret && !/alis|alim|giris|depo|transfer|sayim|fire|sarf|devir|uretim|virman|iade|iptal/.test(hareketBaslik(t.ad)) ? " · ⚠️ sayılmıyor, satışsa işaretleyin" : "") + '</small></span></label>').join("") :
      r && !dosyalar.every(d => hareketTek(d.k)) ? '<div class="bolum-hata" style="display:block">Dosyada satış ile alışı ayıran sütun yok. Bütün satırlar satış sayılıyor.</div>' : "") +
    (eksik ? '<div class="bolum-hata" style="display:block">Sütunlar bulunamadı. Yukarıdan ürün (barkod, stok kodu ya da ad) ve miktar sütunlarını seçin.</div>' :
      hareketEksikYaz(r) + '<h3>Sonuç</h3><div class="hareket-sonuc">' + (r.son ? "Dönem: <b>" + gunYaz(r.bas) + " – " + gunYaz(r.son) + "</b><br>" : "") + "Satışı olan ürün: <b>" + sayiYaz(ozet.length) + "</b>" +
      (ozet.length ? '<table><tr><th>En çok satanlar</th><th>1 ay</th><th>3 ay</th></tr>' + ozet.slice(0, 5).map(([a, v]) => '<tr><td>' + esc(r.ad[a] || urunAdi(a) || a) + '</td><td>' + sayiYaz(v[0]) + '</td><td>' + sayiYaz(v[1]) + '</td></tr>').join("") + '</table>' : "") + '</div>' +
      (r.son && r.bas > ayGeri(r.son, 3) + 3 ? '<div class="bolum-hata" style="display:block">Dosya 3 aydan kısa: ilk hareket ' + gunYaz(r.bas) + '. 3 aylık satış eksik görünür.</div>' : "") + hareketAtlaYaz(r) +
      '<label class="hareket-sutun" style="display:block;margin-top:14px;">🔎 Bir ürünü kontrol et (ad, barkod ya da stok kodu)<input type="search" id="hareketAra" autocomplete="off" placeholder="Örn: bebelac 800" oninput="clearTimeout(hareketUrunBak.t);hareketUrunBak.t=setTimeout(hareketUrunBak,350)"></label><div id="hareketAraSonuc"></div>' + (kodlu ? hareketKodYaz(r) : "") + (es.length ? hareketEsYaz(es) : ""));
  $("btnHareketKaydet").disabled = !ozet.length;
  if (arama && $("hareketAra")) { $("hareketAra").value = arama; hareketUrunBak(); }
}
function hareketBarkodKodu() { const o = barkodKodlari(hareketYuk.harita); return b => { const k = o[barkodSade(b)]; return typeof k === "string" ? k : ""; }; }
const ATLA_YAZI = { tur: "işlem türü işaretli değil", tarih: "tarihi okunamadı", gelecek: "tarihi bugünden sonra", eski: "3 aydan eski" };
function hareketAtlaYaz(r) {
  const l = Object.keys(ATLA_YAZI).filter(k => r.atla[k]);
  return (l.length ? '<div class="not">Sayılmayan satırlar: ' + l.map(k => (k === "tarih" || k === "gelecek" ? "⚠️ " : "") + sayiYaz(r.atla[k][0]) + " satır " + ATLA_YAZI[k] + " (" + sayiYaz(r.atla[k][1]) + " adet)").join(" · ") + '</div>' : "") +
    (r.ustten ? '<div class="not">' + sayiYaz(r.ustten) + ' satırda ürün yazmıyor, üstündeki ürüne sayıldı.</div>' : "");
}
/* Bir ürünü satır satır gösterir: hangi satış sayıldı, hangisi neden sayılmadı */
function hareketUrunBak() {
  const y = hareketYuk, ara = aramaSade($("hareketAra").value).replace(/\s+/g, " ").trim(), k = $("hareketAraSonuc");
  if (!y || !y.sonuc || ara.length < 3) { k.innerHTML = ""; return; }
  const soz = ara.split(" "), l = [], m = new Map(), kodBarkod = b => (y.harita.get(b) || []).join(" ");
  hareketTopla(y.dosyalar, new Map(y.turler.map(t => [t.ad, t.isaret])), gunNo(new Date()), y.kodBul, hareketBarkodKodu(), x => {
    const h = aramaSade(x.isim + " " + x.b + " " + x.kod + " " + kodBarkod(x.kod));
    if (!soz.every(w => h.includes(w))) return;
    l.push(x);
    const a = x.kod || x.b || x.isim, g = m.get(a) || { kod: x.kod, ad: x.isim, b: new Set(), a1: 0, a3: 0, yok: {} };
    if (x.b) g.b.add(x.b);
    if (x.durum === "1") g.a1 = uclu(g.a1 + x.n);
    if (x.durum === "1" || x.durum === "3") g.a3 = uclu(g.a3 + x.n); else g.yok[x.durum] = uclu((g.yok[x.durum] || 0) + Math.abs(x.m));
    m.set(a, g);
  });
  if (!l.length) { k.innerHTML = '<div class="not">Dosyada bulunamadı.</div>'; return; }
  k.innerHTML = [...m.values()].sort((a, b) => b.a3 - a.a3).slice(0, 10).map(g => '<div class="hareket-sonuc"><b>' + esc(g.ad || "Adsız") + '</b><br>' + (g.kod ? "Stok kodu " + esc(g.kod) + " · " : "") + (g.b.size ? g.b.size + " barkod: " + esc([...g.b].slice(0, 6).join(", ")) : "barkod yazmıyor") +
      "<br>✅ Sayılan: 1 ay <b>" + sayiYaz(g.a1) + "</b> · 3 ay <b>" + sayiYaz(g.a3) + "</b>" + Object.keys(g.yok).map(d => "<br>➖ Sayılmayan " + sayiYaz(g.yok[d]) + ": " + ATLA_YAZI[d]).join("") + '</div>').join("") +
    '<details class="hareket-es"><summary>Satırları göster <b>(' + sayiYaz(l.length) + ')</b></summary><table><tr><th>Tarih</th><th>İşlem</th><th>Miktar</th><th></th></tr>' +
    l.slice(0, 200).map(x => '<tr><td>' + esc(x.gun ? gunYaz(x.gun) : x.tarih || "–") + '</td><td>' + esc(x.tur || "–") + '</td><td>' + sayiYaz(x.m) + '</td><td>' + (x.durum === "1" || x.durum === "3" ? "✅" : "➖ " + ATLA_YAZI[x.durum]) + '</td></tr>').join("") + '</table></details>';
}
function hareketKodYaz(r) {
  const n = hareketYuk.kodBul.bulunan.size, kalan = Object.keys(r.satis).filter(a => /^(ad|kod):/.test(a) && (r.satis[a][0] || r.satis[a][1])).length;
  return '<h3>Stok kodundan eşleşme</h3><div class="hareket-sonuc">🔑 Kodundan bulundu: <b>' + sayiYaz(n) + '</b>' + (kalan ? '<br>Kodundan bulunamadı: <b>' + sayiYaz(kalan) + '</b>' + (hareketYuk.dosyalar.some(d => d.k.b < 0 && d.k.ad >= 0) ? " (stok adına bakıldı, aşağıda)" : "") : "") + '</div>' +
    (kalan && !kodListesi[hareketYuk.sube] ? '<p class="not">💡 Programınızdan stok koduyla barkodu birlikte yazan listeyi alın, bu dosyayla birlikte seçin. Ürünler kodundan kesin bulunur, kodlar hatırlanır.</p>' : "");
}
async function hareketKaydet() {
  const r = hareketYuk && hareketYuk.sonuc;
  if (!r || eksikGidiyor) return;
  const geri = gunGeri(r.son, gunNo(new Date()));
  if (geri > 7 && !confirm("Bu dosyadaki son satış " + gunYaz(r.son) + ", bugünden " + geri + " gün geride. 1 ay ve 3 ay adetleri yanlış çıkar.\n\nYine de kaydedilsin mi?")) return;
  // Adıyla gelen satır eşleştiği ürünün barkoduna, aynı adlı birkaç barkod varsa ortak "#ad" anahtarına yazılır
  const satis = {}, ad = {}, es = {}, sube = hareketYuk.sube, eski = satisOzetleri[sube] || {}, kod = Object.assign({}, eski.kod, Object.fromEntries([...hareketYuk.kodBul.bulunan].filter(x => !hareketYuk.kodBul.adla.has(x[0]))));
  for (const a in r.satis) {
    const v = r.satis[a], e = hareketYuk.es && hareketYuk.es.get(a);
    if (!v[0] && !v[1]) continue;
    const b = !e || !e.sec ? a : e.k.b.length === 1 ? e.k.b[0] : "#" + e.k.p.a;
    satis[b] = satis[b] ? [uclu(satis[b][0] + v[0]), uclu(satis[b][1] + v[1])] : v;
    if (e && e.sec !== e.oto && e.k) es[a] = e.sec ? e.k.p.a : 0;   // yöneticinin kararı: bir sonraki dosyada sorulmaz
    if (r.ad[a] && b[0] !== "#" && !listedekiAd(b)) ad[b] = r.ad[a];
  }
  const o = { t: Date.now(), bas: r.bas, son: r.son, dosya: hareketYuk.dosyalar.map(d => d.ad).join(", ").slice(0, 200), satis, ad, es: Object.assign({}, eski.es, es), kod, grup: kodGruplari(hareketYuk.harita, satis, eski.grup), kodSatis: r.kodSatis, bkod: barkodKodlari(hareketYuk.harita, r.kodSatis), iz: [r.satir, r.bas, r.son, uclu(Object.values(r.satis).reduce((n, v) => n + v[0] + v[1], 0))].join("|") };
  const ayni = SUBE_IDLERI.find(id => id !== sube && satisOzetleri[id] && satisOzetleri[id].iz === o.iz);
  if (ayni && !confirm("Bu dosya " + subeAdi(ayni) + " için yüklenenin aynısı. Yine de " + subeAdi(sube) + " için kaydedilsin mi?")) return;
  $("btnHareketKaydet").disabled = eksikGidiyor = true;
  try {
    await satisYaz(sube, o);
    hareketKapat();
    uyari("📊 " + subeAdi(sube) + " hareket listesi yüklendi: " + sayiYaz(Object.keys(satis).length) + " ürünün satışı", false, 3000);
  } catch (e) { alert("Kaydedilemedi: " + bolumHatasi(e)); $("btnHareketKaydet").disabled = false; }
  eksikGidiyor = false;
  hareketBilgisiCiz();
}

/* Barkodun satışı [son 1 ay, son 3 ay]: stok kodu biliniyorsa kodun toplamı. yalniz: kodun değil yalnız bu barkodun. Hareket listesi yoksa null */
const satisSifirsiz = new WeakMap();
const satisOzetiSec = subeler_ => Object.entries(satisOzetleri).filter(([id]) => !id || subeler_.includes(id)).map(x => x[1]);
const barkodKodu = (o, b) => (o.bkod || {})[barkodSade(b)] || (o.bkod || {})[barkodSade(barkodCoz(b))] || "";
function barkodSatisi(b, subeler_, yalniz) {
  const l = satisOzetiSec(subeler_);
  return !l.length ? null : l.reduce((n, o) => {
    if (!satisSifirsiz.has(o)) { const m = new Map(); for (const k in o.satis) if (/^\d+$/.test(k)) m.set(kodSifirsiz(k), k); satisSifirsiz.set(o, m); }
    const kod = yalniz ? "" : barkodKodu(o, b);
    const v = kod ? [].concat(kod).map(c => (o.kodSatis || {})[c]) : [o.satis[b] || o.satis[barkodCoz(b)] || (/^\d+$/.test(b) && o.satis[satisSifirsiz.get(o).get(kodSifirsiz(b))])];
    return v.filter(Boolean).reduce((m, x) => [uclu(m[0] + x[0]), uclu(m[1] + x[1])], n);
  }, [0, 0]);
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
/* Aynı ürünün öteki çeşitleri: [[barkod, ad]]. Markası (adın ilk sözcüğü) aynı ve ne olduğunu söyleyen bir sözcüğü ortak olanlar;
   ürün grubu bilinip ayrıysa iki sözcük aranır. Ölçüsü aynı olanlar üstte. adlar: satırın adı ve seçilen ürünler */
function cesitleriBul(adlar, sinir) {
  const olcu = p => p.o.filter(x => x[0] !== "n").join(), temel = adlar.map(ad => { const p = adParcala(ad); return { ad, marka: p.s[0] || "", s: new Set(p.s.slice(1).filter(w => w.length > 1).map(kok)), o: olcu(p) }; }).filter(t => t.marka.length > 1);
  const grupla = (ad, b) => { const g = excelBilgisi(ad, {}, b).grup; return !g || /^D[İI]ĞER$|^DIGER$/.test(g) ? "" : g; }, m = new Map();
  temel.forEach(t => { t.grup = grupla(t.ad, ""); });
  for (const l of tumUrunListeleri()) for (const b in l) {
    if (m.has(b)) continue;
    const sade = aramaSade(l[b]), uygun = temel.filter(t => sade.includes(t.marka));
    if (!uygun.length) continue;
    const p = adParcala(l[b]), o = olcu(p), kokler = new Set(p.s.slice(1).map(kok));
    let puan = 0, grup = null;
    for (const t of uygun) {
      if (p.s[0] !== t.marka) continue;
      const ortak = [...t.s].filter(w => kokler.has(w)).length, ayni = !!o && o === t.o;
      if (!ortak && !ayni && (t.s.size || t.o)) continue;
      if (grup === null) grup = grupla(l[b], b);
      if (!ortak && t.s.size && !(grup && grup === t.grup)) continue;
      if (grup && t.grup && grup !== t.grup && ortak < 2) continue;
      puan = Math.max(puan, 1 + ortak * 2 + (ayni ? 3 : !o || !t.o ? 1 : 0));
    }
    if (puan) m.set(b, [puan, l[b]]);
  }
  return [...m].sort((x, y) => y[1][0] - x[1][0] || x[1][1].localeCompare(y[1][1], "tr")).slice(0, sinir).map(([b, [, ad]]) => [b, ad]);
}
/* Elle yazılmış adın listedeki ürünleri: [{b, ad}]. "çağlak tereyağ" → Çağlak'ın bütün tereyağları, "torku şeker 5 kg" → 5000G yazanlar da.
   Grup sözcüğü (saç boyası) adda geçmese de grubu aynıysa sayılır ("SEA COLOR 7.1 KUMRAL"). Yazılan ölçü üründe yoksa ürün alınmaz. */
function sozVar(k, s, hepsi) {   // k sözcüğü ürün adında var mı: aynısı, başı ya da başka aranan sözcüğe bitişik (ARIELMATIK)
  return s.some(t => t.startsWith(k) || (t.length > k.length && t.includes(k) && hepsi.some(h => h !== k && t.startsWith(h))));
}
function olcuVar(m, o) {   // birimsiz yazılan 5: 5'li, 5 kg, 5 lt
  if (o.includes(m)) return true;
  if (m[0] !== "n") return false;
  const n = +m.slice(1);
  return o.some(x => { const v = parseFloat(x.replace(/^n/, "")), t = olcuTipi(x); return v === n || ((t === "g" || t === "ml") && v === n * 1000); });
}
function cesitUrunleri(ad, dizin, gevsek) {   // gevsek: hiç sonuç çıkmayınca listede geçen sözcüklerde de bir harf hatası sayılır (TERYAG)
  const temiz = aramaSade(ad).replace(/['’`´]/g, "").split(/\s+/).filter(w => !CESIT_SOZ.test(w.replace(/[^a-z]/g, "")) && !/^(koli|paket)$/.test(w)).join(" "), p = adParcala(temiz || ad);
  const kelime = [...new Set(p.s.map(kok))], grup = excelBilgisi(ad, {}, "").grup, gk = new Set(sozler(grup).map(kok)), asil = kelime.filter(k => !gk.has(k));
  if (!kelime.length && !p.o.length) return [];
  if (!dizin.soz) { dizin.soz = new Set(); dizin.forEach(u => { u.p = adParcala(u.ad); u.p.s.forEach(w => dizin.soz.add(w)); }); }
  // Harf hatası: uzun sözcüğün bir harf farklısı, listede hiç geçmeyen kısa sözcüğün de bir harf farklısı sayılır
  const bitisik = new Set();   // listede hiç geçmeyen uzun sözcük iki sözcüğün bitişiği olabilir: SEACOLOR
  const benzer = new Map(kelime.map(k => { const l = []; if (k.length >= 5) { const bilinen = [...dizin.soz].some(w => w.startsWith(k)); if (!bilinen && k.length >= 6) bitisik.add(k); if (k.length >= 7 || !bilinen || gevsek) for (const w of dizin.soz) if (w[0] === k[0] && !w.startsWith(k) && harfFarki(k, kok(w), 1) <= 1) l.push(w); } return [k, l]; }));
  const var_ = (k, u) => sozVar(k, u.p.s, kelime) || benzer.get(k).some(w => u.p.s.includes(w)) || (bitisik.has(k) && u.p.s.join("").includes(k));
  const l = dizin.filter(u => {
    if (!p.o.every(m => olcuVar(m, u.p.o)) || !(asil.length ? asil : kelime).every(k => var_(k, u))) return false;
    return kelime.every(k => var_(k, u)) || (asil.length && excelBilgisi(u.ad, {}, u.b).grup === grup);
  });
  return l.length || gevsek ? l : cesitUrunleri(ad, dizin, true);
}
function urunDizini(satislar) {   // bütün listelerdeki ve hareket listesindeki ürünler, aramaya hazır
  const m = new Map();
  tumUrunListeleri().forEach(l => { for (const b in l) if (!m.has(b)) m.set(b, l[b]); });
  Object.values(satislar || {}).forEach(o => { for (const b in o.ad) if (!m.has(b)) m.set(b, o.ad[b]); });
  return [...m].map(([b, ad]) => { const t = altAd(b), tam = t && !aramaSade(ad).includes(aramaSade((altKat[b] || {}).renk || "")) ? ad + " " + altKat[b].renk : ad; return { b, ad: tam, s: " " + aramaSade(tam) }; });
}
const CESIT_SINIR = 40, CESIT_HEPSI = 150;   // adında "çeşit" yazanda satışı olmayanlar da listelenir
/* l: Ana Eksik'teki açık kayıtlar; fiyat: barkod, şube → son alış (KDV dahil; oranı bilinmiyorsa {haric: KDV hariç alış}); satislar: satisOzetleri ya da null.
   Ürünün satışı, onu eksik yazan şubelerin satışıdır; ikisi de yazdıysa toplamı, şube şube dökümü adının altındadır.
   → [{grup, satirlar: [{ad, alt, alis, a1, a3, cesit: [{ad, alis, a1, a3}], not}]}] */
function anaListeHazirla(l, fiyat, satislar) {
  let adD = null;
  const dizin = urunDizini(satislar), adla = new Map(), gruplar = new Map(), buyuk = t => String(t || "").toLocaleUpperCase("tr-TR").trim();
  const anahtarla = new Map();   // ölçüsü ve sözcükleri aynı olan adlar (1 LT = 1000ML)
  dizin.forEach(u => { const k = adParcala(u.ad).a; if (k !== "|") anahtarla.has(k) ? anahtarla.get(k).push(u) : anahtarla.set(k, [u]); });
  dizin.forEach(u => { const a = u.s.trim().replace(/\s+/g, " "); adla.has(a) ? adla.get(a).push(u) : adla.set(a, [u]); });
  const ozetler = Object.entries(satislar || {}).map(([id, o]) => {
    const sifirsiz = new Map();   // dosyada barkodun başındaki sıfırlar düşmüş olabilir
    for (const k in o.satis) if (/^\d+$/.test(k)) sifirsiz.set(kodSifirsiz(k), k);
    return { id, satis: o.satis, kodSatis: o.kodSatis || {}, bkod: o.bkod || {}, anahtar: b => { if (!b) return ""; for (const k of [b, barkodCoz(b), /^\d+$/.test(b) ? sifirsiz.get(kodSifirsiz(b)) : "", "#" + adParcala(listedekiAd(b)).a]) if (k && o.satis[k]) return k; return ""; } };
  });
  // Aynı stok kodundaki barkodlar (hangi şubenin dosyasında yazıyorsa): barkod → [barkodlar]
  const sade = barkodSade, kodlu = new Map();
  Object.values(satislar || {}).forEach(o => (o.grup || []).forEach(q => q.forEach(b => kodlu.set(sade(b), [...new Set((kodlu.get(sade(b)) || []).concat(q))]))));
  const kodBilgisi = Object.values(satislar || {}).some(o => o.grup || (o.bkod && Object.keys(o.bkod).length));
  const kodunBarkodlari = b => kodlu.get(sade(b)) || kodlu.get(sade(barkodCoz(b))) || [];
  anaGruplari(l).filter(g => !g.every(x => x.alindi)).forEach(g => {
    const x = g[0], subeler_ = [...new Set(g.map(y => y.subeId))], b = (g.find(y => y.barkod) || {}).barkod || "";
    const secili = [];   // yöneticinin bu satıra seçtiği ürünler (bolumler.js anaDuzelt)
    if (g.some(y => y.barkodlar)) g.forEach(y => (y.barkodlar || []).concat(y.barkod ? [{ b: y.barkod, ad: y.ad }] : []).forEach(k => { if (!secili.some(q => barkodSade(q.b) === barkodSade(k.b))) secili.push({ b: k.b, ad: listedekiAd(k.b) || k.ad || k.b }); }));
    const bilgi = excelBilgisi(x.ad, {}, b || (secili[0] || {}).b || "");
    const S = ozetler.filter(o => !o.id || subeler_.includes(o.id)), satis = S.length > 0;   // bu ürünü eksik yazan şubelerin listeleri
    const satTek = (o, b) => o.satis[o.anahtar(b)] || [0, 0], ortakMi = b => S.some(o => o.anahtar(b)[0] === "#");
    const sat = b => satis ? S.reduce((n, o) => { const v = satTek(o, b); return [uclu(n[0] + v[0]), uclu(n[1] + v[1])]; }, [0, 0]) : [null, null];
    // Barkodların satışı: stok kodu biliniyorsa kodun kesin toplamı, bilinmiyorsa barkodun kaydı. Aynı kod ya da kayıt bir kez sayılır.
    const satTop = (o, l) => { const g = new Set(); return l.reduce((n, b) => { const kod = o.bkod[barkodSade(b)] || o.bkod[barkodSade(barkodCoz(b))], y = kod ? "" : o.anahtar(b); return (kod ? [].concat(kod).map(c => ["kod " + c, o.kodSatis[c]]) : y ? [[y, o.satis[y]]] : []).reduce((n, [a, v]) => { if (!v || g.has(a)) return n; g.add(a); return [uclu(n[0] + v[0]), uclu(n[1] + v[1])]; }, n); }, [0, 0]); };
    const satHep = l => S.reduce((n, o) => { const v = satTop(o, l); return [uclu(n[0] + v[0]), uclu(n[1] + v[1])]; }, [0, 0]);
    let sayilan = [];   // satışı yazılan barkodlar, şube dökümü için
    const istenen = [];
    g.forEach(y => (y.istenen || []).forEach(k => { const v = istenen.find(q => kalemAnahtari(q) === kalemAnahtari(k)); v ? v.adet = uclu(v.adet + k.adet) : istenen.push(Object.assign({}, k)); }));
    const s = { ad: buyuk(x.ad), alt: [subeler_.map(subeAdi).join(" + ")].concat([...new Set(g.map(y => y.not).filter(Boolean))]).join(" · "), cesit: [], not: "" };
    const tek = q => {   // fiyatı ya da satışı bu barkodda yoksa tamamen aynı adlı öteki barkodlarına bakılır
      const oteki = (anahtarla.get(adParcala(listedekiAd(q)).a) || []).filter(u => u.b !== q);
      s.alis = fiyat(q, subeler_); [s.a1, s.a3] = sat(q); sayilan = [q];
      // Aynı stok kodunun öteki barkodları: satış kodun toplamıdır, okutulan barkodunki notta yazılır
      const kod = kodunBarkodlari(q), kendi = [s.a1, s.a3], bu = () => kendi[0] || kendi[1] ? " · bu barkod " + sayiYaz(kendi[0]) + " / " + sayiYaz(kendi[1]) : "";
      for (let i = 0, f = kod.concat(oteki.map(u => u.b)); s.alis === null && i < f.length; i++) s.alis = fiyat(f[i], subeler_);
      if (satis && (kod.length || S.some(o => o.bkod[sade(q)]))) {
        const l = [q].concat(kod), t = satHep(l);
        if (t[0] !== s.a1 || t[1] !== s.a3) { [s.a1, s.a3] = t; sayilan = l; s.not = "Stok kodunun toplam satışı" + bu(); }
      }
      // Dosyalarda stok kodu hiç yoksa adı ve ölçüsü tıpatıp aynı barkodlar tek ürün sayılır
      else if (satis && !kodBilgisi && !ortakMi(q) && (s.a1 || s.a3) && adParcala(listedekiAd(q)).o.length) {
        const l = [q, "#" + adParcala(listedekiAd(q)).a].concat(oteki.map(u => u.b)), t = satHep(l);
        if (t[0] !== s.a1 || t[1] !== s.a3) { [s.a1, s.a3] = t; sayilan = l; s.not = "Aynı adlı ürünlerin toplam satışı" + bu(); }
      }
      if (ortakMi(q)) s.not = "Aynı adlı ürünlerin toplam satışı";
      else if (satis && !s.a1 && !s.a3) { oteki.forEach(u => { const [p, r] = sat(u.b); s.a1 = uclu(s.a1 + p); s.a3 = uclu(s.a3 + r); }); if (s.a1 || s.a3) { s.not = "Aynı adlı ürünlerin toplam satışı"; sayilan = oteki.map(u => u.b); } }
    }, topla = (u, hepsi, deger) => {   // deger: barkod → [son alış, 1 ay, 3 ay]
      const c = u.map(k => { const [alis, a1, a3] = deger ? deger(k.b) : [fiyat(k.b, subeler_), ...sat(k.b)]; return { ad: k.ad, b: k.b, istenen: k.istenen, alis, a1, a3 }; }).sort((p, q) => (q.a3 || 0) - (p.a3 || 0) || (q.a1 || 0) - (p.a1 || 0) || p.ad.localeCompare(q.ad, "tr"));
      const satan = satis && !u[0].istenen && !hepsi ? c.filter(k => k.a1 || k.a3) : c, goster = (satan.length ? satan : c).slice(0, hepsi ? CESIT_HEPSI : CESIT_SINIR), kalan = c.length - goster.length;
      sayilan = c.map(k => k.b);
      if (!u[0].istenen) sayilan = [...new Set(sayilan.concat(...sayilan.map(kodunBarkodlari)))];   // aynı stok kodunun portalda olmayan barkodu da toplama girer
      const toplam = satis ? satHep(sayilan) : [null, null];
      // Çeşidin adından başlıkta zaten yazan sözcükler atılır; geriye bir şey kalmazsa barkodu yazılır
      const bas = new Set(cesitAyir(x.ad).kelime);
      s.cesit = goster.map(k => { const kisa = buyuk(k.ad).split(/\s+/).filter(w => !bas.has(kok(sozler(w).join(" ")))).join(" "); return Object.assign(k, { ad: (kisa || (k.b && !/^(BZ-|ad:)/.test(k.b) ? "Barkod " + k.b : buyuk(k.ad))) + (k.istenen ? "  (" + k.istenen + ")" : "") }); });
      [s.a1, s.a3] = toplam;
      s.not = kalan ? (satan.length && satan.length <= CESIT_SINIR ? "Satışı olmayan " + kalan + " çeşit daha var" : kalan + " çeşit daha var") : "";
    };
    const ayniKod = (p, q) => sade(p) === sade(q) || kodunBarkodlari(p).some(k => sade(k) === sade(q)), alisBul = p => { for (const q of [p].concat(kodunBarkodlari(p))) { const v = fiyat(q, subeler_); if (v !== null) return v; } return null; };
    const seciliTopla = u => {   // adı aynı barkodlar tek satır; çeşitlerin her biri altında ayrı yazılır ki takviyesi unutulmasın. Satış her durumda hepsinin toplamıdır
      const adi = k => adParcala(k.ad).a;
      if (!u.every(k => adi(k) === adi(u[0]))) {
        // Satırda ürünün stok kodu toplamı yazar; aynı koddan iki barkod seçildiyse her satırda yalnız o barkodun satışı
        topla(u, true, p => [alisBul(p)].concat(!satis || u.some(k => sade(k.b) !== sade(p) && ayniKod(p, k.b)) ? sat(p) : satHep([p])));
        return;
      }
      sayilan = [...new Set(u.flatMap(k => [k.b].concat(kodunBarkodlari(k.b))))];
      [s.a1, s.a3] = satis ? satHep(sayilan) : [null, null];
      s.alis = u.reduce((v, k) => v === null ? alisBul(k.b) : v, null);
      s.not = u.length + " barkodun toplam satışı";
    };
    if (b && !secili.length) tek(b);
    if (secili.length) seciliTopla(secili);
    else if (b && (listedekiAd(b) || s.alis !== null || s.a1 || s.a3)) { /* barkodundan bulundu */ }
    else if (istenen.length) topla(istenen.map(k => { const r = k.b ? [] : anahtarla.get(adParcala(k.ad).a) || []; return { b: k.b || (r.length === 1 ? r[0].b : ""), ad: k.ad, istenen: adetYaz(k) }; }));
    else if (x.ad !== FOTOLU_AD) {
      const ayni = adla.get(aramaSade(x.ad).replace(/\s+/g, " ").trim()) || [], { cesit } = cesitAyir(x.ad);
      const ortak = new Set(), u = (!cesit && ayni.length && adParcala(x.ad).o.length ? ayni : [...new Set(ayni.concat(cesitUrunleri(x.ad, dizin)))]).filter(k => { if (!S.length || !S.every(o => o.anahtar(k.b)[0] === "#")) return true; const a = S.map(o => o.anahtar(k.b)).join(); if (ortak.has(a)) return false; ortak.add(a); return true; });   // aynı adlı ürünlerin ortak satışı bir kez yazılır
      if (u.length === 1) tek(u[0].b); else if (u.length) topla(u, sozler(x.ad).some(w => CESIT_SOZ.test(w)));
      else {   // hiçbiri tutmadı: ilk sözcüğü (markası) aynı, ölçüsü çelişmeyen en benzer ürün; adı notta yazılır
        adD = adD || adDizini([Object.fromEntries(dizin.map(q => [q.b, q.ad]))]);
        const ilk = adParcala(x.ad).s[0], e = ilk && (adEslestir(x.ad, adD).aday || []).find(q => q.puan >= 0.6 && q.k.p.s.some(w => yakinSozler(ilk, adD).get(w) >= 0.8));
        if (e) { tek(e.k.b[0]); s.not = "Benzeri: " + buyuk(e.k.ad); } else s.not = "Ürün listesinde bulunamadı";
      }
    }
    if (subeler_.length > 1 && ozetler.some(o => o.id) && sayilan.length) s.alt = SUBE_IDLERI.filter(id => subeler_.includes(id)).map(id => {   // "Osmangazi 12 / 40 · Hatıp 5 / 18" (1 ay / 3 ay)
      const o = S.find(q => q.id === id), v = o ? satTop(o, sayilan) : null;
      return subeAdi(id) + " " + (v ? sayiYaz(v[0]) + " / " + sayiYaz(v[1]) : "–");
    }).concat(s.alt.split(" · ").slice(1)).join(" · ");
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
  const ALIS_BASLIK = "KDV'Lİ ALIŞ", haricVar = gruplar.some(g => g.satirlar.some(s => [s].concat(s.cesit).some(x => x.alis && x.alis.haric !== undefined && (x !== s || !s.cesit.length))));
  const P = boyut, KP = P * 0.84, SAT = P * 1.2, W3 = Math.max(en("99.999", "k", P), en("3 AY", "k", KP)) + 5, W1 = W3, WA = Math.max(en("9.999,99", "n", P), en(ALIS_BASLIK, "k", KP)) + 6, KUT = P * 0.82, ADX = KUT + 4, WAD = SUT - ADX - WA - W1 - W3 - 3;
  const para = v => v === null || v === undefined || v === "" ? "–" : v.haric !== undefined ? "*" + para(v.haric) : (+v).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), adet = v => v === null || v === undefined ? "–" : (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10).toLocaleString("tr-TR");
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
    [["ÜRÜN", 0], [ALIS_BASLIK, SUT - W3 - W1], ["1 AY", SUT - W3], ["3 AY", SUT]].forEach(([t, r], i) => c.push(["yazi", x + (i ? r - en(t, "k", KP) : ADX), y - KP, t, "k", KP, 0.3]));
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
    if (haricVar) s.push(["yazi", KEN, 11, "* KDV oranı bilinmiyor, alış KDV hariç yazıldı", "n", 7.5, 0.4]);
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
    const fotolar = [], foto = q => { fotolar.push(ekle(akis(q[5], "/Type/XObject/Subtype/Image/Width " + q[6] + "/Height " + q[7] + "/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode"))); return fotolar[fotolar.length - 1]; };
    const o = s.map(q => q[0] === "yazi" ? n2(q[6]) + " g BT/" + (q[4] === "k" ? "K" : "N") + " " + n2(q[5]) + " Tf " + n2(q[1]) + " " + n2(q[2]) + " Td<" + yazHex(q[3], q[4]) + ">Tj ET" :
      q[0] === "foto" ? "q " + n2(q[3]) + " 0 0 " + n2(q[4]) + " " + n2(q[1]) + " " + n2(q[2]) + " cm /F" + foto(q) + " Do Q" :   // JPEG: [.., x, y, en, boy, ham bayt, piksel en, piksel boy]
      q[0] === "dolgu" ? n2(q[5]) + " g " + n2(q[1]) + " " + n2(q[2]) + " " + n2(q[3]) + " " + n2(q[4]) + " re f" :
      q[0] === "kutu" ? "0.45 G 0.6 w " + n2(q[1]) + " " + n2(q[2]) + " " + n2(q[3]) + " " + n2(q[3]) + " re S" :
      n2(q[6]) + " G " + n2(q[5]) + " w " + n2(q[1]) + " " + n2(q[2]) + " m " + n2(q[3]) + " " + n2(q[4]) + " l S").join("\n");
    const ic = ekle(akis(o));
    return ekle("<</Type/Page/Parent " + agac + " 0 R/MediaBox[0 0 " + A4.en + " " + A4.boy + "]/Resources<</Font<</N " + tipler.n + " 0 R/K " + tipler.k + " 0 R>>" + (fotolar.length ? "/XObject<<" + fotolar.map(i => "/F" + i + " " + i + " 0 R").join("") + ">>" : "") + ">>/Contents " + ic + " 0 R>>");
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
  uyari("⏳ PDF hazırlanıyor…", false, 20000);
  try {
    const satislar = await satisOku(true), bugun = Date.now(), gunluk = o => Math.floor((bugun - o.t) / 864e5);
    hareketBilgisiCiz();
    const isteyen = SUBE_IDLERI.filter(id => l.some(x => x.subeId === id && !x.alindi)), ortak = satislar[""];
    const yok = ortak ? [] : isteyen.filter(id => !satislar[id]), eski = ortak ? (gunluk(ortak) >= 2 && !satisEski(ortak) ? ["Hareket listesi " + gunluk(ortak) + " gün"] : []) : isteyen.filter(id => satislar[id] && !satisEski(satislar[id]) && gunluk(satislar[id]) >= 2).map(id => subeAdi(id) + " hareket listesi " + gunluk(satislar[id]) + " gün");
    // Soru sorulmaz (telefon soruyu engellerse PDF hiç inmiyordu): eksik ya da eski liste "PDF hazır" penceresinde yazar
    const notlar = [];
    if (yok.length) notlar.push("⚠️ " + yok.map(subeAdi).join(" ve ") + " hareket listesi yüklenmemiş, " + (yok.length < isteyen.length ? "o şubenin" : "bütün") + " satış adetleri boş.");
    const bitmis = (ortak ? [""] : isteyen).filter(id => satisEski(satislar[id]));
    if (bitmis.length) notlar.push("⚠️ " + bitmis.map(id => (id ? subeAdi(id) + " satışları " : "Satışlar ") + gunYaz(satislar[id].son) + " gününde bitiyor").join(", ") + ". Adetler eski, yeni hareket listesi yükleyin.");
    if (eski.length) notlar.push("⚠️ " + eski.join(", ") + " önce yüklenmiş, satış adetleri o güne ait.");
    await digerListeleriYukle();
    const kimlikler = [...new Set(SUBE_IDLERI.map(subeListeId))], fiyatlar = {};
    for (const id of kimlikler) fiyatlar[id] = await fiyatlariOku(id);
    const kdvliBellek = new Map();   // Alış kayıtta KDV hariçtir, listeye KDV eklenmiş yazılır. Oran Excel'dekiyle aynı yerden gelir
    const kdvli = (b, f) => { if (!kdvliBellek.has(f)) { const kdv = excelBilgisi(listedekiAd(b) || listedekiAd(barkodCoz(b)), f, b).kdv; kdvliBellek.set(f, typeof kdv === "number" ? f.a * (1 + kdv / 100) : { haric: f.a }); } return kdvliBellek.get(f); };
    const fiyat = (b, subeler_) => { for (const id of new Set(subeler_.map(subeListeId).concat(kimlikler))) { const f = fiyatlar[id][b] || fiyatlar[id][barkodCoz(b)]; if (f && f.a) return kdvli(b, f); } return null; };
    const yazi = await pdfYazisiYukle(), t = new Date(), iki = n => String(n).padStart(2, "0");
    const gruplar = anaListeHazirla(l, fiyat, satislar), ad = "ANA EKSİK LİSTESİ", donem = o => gunYaz(o.bas) + " – " + gunYaz(o.son), dolu = Object.entries(satislar).filter(([, o]) => o.son), tekDonem = new Set(dolu.map(([, o]) => donem(o))).size === 1, alt = gunYaz(gunNo(t)) + " " + iki(t.getHours()) + ":" + iki(t.getMinutes()) + (dolu.length ? "  ·  Satışlar " + (tekDonem ? donem(dolu[0][1]) : dolu.map(([id, o]) => subeAdi(id) + " " + donem(o)).join(", ")) : "");
    const d = pdfSigdir(gruplar, ad, alt, yazi), dosya = pdfYaz(d.sayfalar, yazi, "Ana Eksik Listesi " + gunYaz(gunNo(t)));
    const blob = new Blob([dosya], { type: "application/pdf" }), dosyaAdi = "Ana_Eksik_" + tarihYmd(t) + ".pdf";
    $("okunduUyari").style.display = "none";
    excelHazirAc(blob, dosyaAdi, ["Ana Eksik listesi, " + d.sayfalar.length + " sayfa."].concat(notlar).join("\n"), "PDF");
    dosyaIndir(blob, dosyaAdi);
  } catch (e) { uyari("PDF hazırlanamadı", true); alert("PDF hazırlanamadı: " + bolumHatasi(e)); }
  finally { anaPdfHazirlaniyor = $("btnAnaPdf").disabled = false; }
}
function dosyaIndir(blob, ad) {
  const a = document.createElement("a"), u = URL.createObjectURL(blob);
  a.href = u; a.download = ad;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}
if (typeof module !== "undefined") module.exports = { adParcala, adKesimi, adDizini, adEslestir, olcuFarki, hareketSutunlari, hareketTopla, hareketTurleri, hareketGun, hareketSayi, hareketTuru, ayGeri, cesitAyir, cesitUrunleri, urunDizini, anaListeHazirla, pdfDiz, pdfSigdir, pdfYaz };
