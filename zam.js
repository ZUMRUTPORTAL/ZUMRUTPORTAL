/* ZAM LİSTESİ (yalnız yönetici): toptancının PDF ya da Excel fiyat listesi okunur, barkoddan şubenin ürün listesiyle karşılaştırılır.
   Yalnız şubede kayıtlı ürünler gösterilir. Etikete: satış fiyatı artan ve son 3 ayda satılmış ürünler girer.
   Hiçbir şey sunucuya yazılmaz: yüklenen liste, silinen satırlar ve yazılan fiyatlar bu cihazda durur (IndexedDB: zamListesi).
   Başlığında "dahil" yazmayan alış KDV hariç, raf fiyatı KDV dahil kabul edilir. Seçilen sütunlar firmanın başlıklarıyla hatırlanır (IndexedDB: zamDuzen).
   Barkodu olmayan ürün adından aranır; birebir aynı değilse yönetici onaylamadan etikete girmez. */
const PDFJS_YOL = "vendor/pdfjs-6.2.108/";

/* ---------- DOSYA OKUMA ---------- */
// Satır: [{t: yazı, x0, x1}] soldan sağa. Sayfa ve satır sırası korunur.
function zamKod(t) {   // barkod mu? 12-14 hane, kontrol hanesi tutan (Türkiye önekliyse tutmasa da). 8 hane ürün koduyla karışır, başlığa bakılır
  if (!/^(\d{8}|\d{12,14})$/.test(t)) return false;
  const h = [...t].map(Number), son = h.pop(), top = h.reverse().reduce((n, x, i) => n + x * (i % 2 ? 1 : 3), 0);
  return (10 - top % 10) % 10 === son || /^86[89]\d{10}$/.test(t);
}
const zamTutar = t => /^(\d{1,3}(\.\d{3})+|\d+)(,\d{1,4})?$/.test(t) || /^\d+\.\d{1,4}$/.test(t) ? alisSayi(t) : null;
const zamTemiz = t => String(t).replace(/\s*(TL|₺)$/i, "").replace(/^₺\s*/, "").trim();

// pdf.js öğeleri → satırlar. Aynı yükseklikteki yazılar satır, aralarında boşluk olanlar ayrı hücredir.
function zamPdfSatirlari(ogeler) {
  const l = ogeler.filter(o => o.t.trim()).sort((a, b) => b.y - a.y), satirlar = [];
  l.forEach(o => {
    const s = satirlar[satirlar.length - 1];
    if (s && Math.abs(s.y - o.y) <= Math.max(1.5, 0.45 * o.h)) s.l.push(o); else satirlar.push({ y: o.y, l: [o] });
  });
  return satirlar.map(s => s.l.sort((a, b) => a.x - b.x).reduce((c, o) => {
    const k = c[c.length - 1], bosluk = k ? o.x - k.x1 : 0;
    if (k && bosluk < 0.55 * o.h && !zamKod(k.t) && !zamKod(o.t.trim()) && !(zamTutar(zamTemiz(k.t)) !== null && zamTutar(zamTemiz(o.t.trim())) !== null)) { k.t += (bosluk > 0.12 * o.h && !/\s$/.test(k.t) ? " " : "") + o.t; k.x1 = o.x + o.w; }
    else c.push({ t: o.t, x0: o.x, x1: o.x + o.w });
    return c;
  }, []).map(c => Object.assign(c, { t: c.t.replace(/\s+/g, " ").trim() })));
}
const zamExcelSatirlari = tablo => tablo.map(r => (r || []).map((v, i) => ({ t: typeof v === "number" ? (Number.isInteger(v) ? String(v) : String(Math.round(v * 1e4) / 1e4).replace(".", ",")) : String(v == null ? "" : v).replace(/\s+/g, " ").trim(), x0: i, x1: i + 0.9 })).filter(c => c.t));

const zamFiyatMi = t => { const v = zamTemiz(t); return !(zamKod(v) && v.length > 8) && zamTutar(v) !== null; }, zamKurus = t => /[.,]\d{2}$/.test(zamTemiz(t));
// Hücredeki barkodlar: "869 0120 083971", ="8690120083971", iki barkod alt alta
function zamKodlar(t) {
  const l = (String(t).match(/\d{8,14}/g) || []).filter(zamKod), tek = String(t).replace(/[\s.-]/g, "");
  return l.length ? l : zamKod(tek) ? [tek] : [];
}
/* Her firmanın listesi başka düzendedir: sütunlar yerlerinden ayrılır, hangisinin ne olduğu başlığından ve içindekilerden tahmin edilir. Yanlışsa yönetici ekrandan seçer.
   → {kolonlar: [{ad, ornek}], tablo: [[hücre yazıları, ..., artan yazı]], es, gecerli, imza} ya da null
   es: {b: barkod, ad, aK: alış, sK: satış, kK: koli içi adet (sütun sırası, yoksa -1), koliF: alış bir kolinin fiyatı, kdvli: alış KDV dahil} */
function zamTablo(satirlar, excel) {
  const harf = t => /\p{L}{3}/u.test(t), kodlu = s => s.some(c => zamKodlar(c.t).some(k => k.length > 8)), nk = satirlar.filter(kodlu).length;
  const veriMi = s => kodlu(s) || (s.some(c => harf(c.t)) && s.some(c => zamFiyatMi(c.t) && (!nk || zamKurus(c.t))));
  const baslikSozu = /barkod|ean|gtin|urun|malzeme|stok|aciklama|cinsi|tanim|fiyat|alis|satis|raf|psf|perakende|koli|adet|kdv|liste|net|marka/;
  let hi = -1, enCok = 1;
  satirlar.slice(0, 60).forEach((s, i) => { const n = s.filter(c => c.t.length < 60 && zamTutar(zamTemiz(c.t)) === null && baslikSozu.test(aramaSade(c.t))).length; if (n > enCok && !kodlu(s)) { enCok = n; hi = i; } });
  const ilk = satirlar.findIndex((s, i) => i > hi && veriMi(s));
  if (ilk < 0) return null;
  const veri = satirlar.slice(ilk).filter(veriMi);
  // Sütunlar: Excel'de hücrenin sırası; PDF'te yazıların hiç üstüne gelmediği dikey boşluklar arası
  let kol = [];
  if (excel) kol = [...new Set(veri.flatMap(s => s.map(c => c.x0)))].sort((a, b) => a - b).map(x => ({ x0: x, x1: x + 0.9 }));
  else {
    const enSol = Math.min(...veri.map(s => s[0].x0)); satirlar.forEach(s => s.forEach(c => { c.x0 -= enSol; c.x1 -= enSol; }));   // yan çevrilmiş sayfada x eksi olabilir
    const dolu = [], esik = Math.floor(veri.length * 0.03);
    veri.forEach(s => s.forEach(c => { for (let x = Math.max(0, Math.round(c.x0)); x < Math.round(c.x1); x++) dolu[x] = (dolu[x] || 0) + 1; }));
    for (let x = 0; x < dolu.length; x++) if (dolu[x] > esik) { const k = kol[kol.length - 1]; if (k && k.x1 === x) k.x1 = x + 1; else kol.push({ x0: x, x1: x + 1 }); }
  }
  const ortusme = (c, k) => Math.min(c.x1, k.x1) - Math.max(c.x0, k.x0), yeri = c => { let y = -1, en = 0; kol.forEach((k, i) => { const o = ortusme(c, k); if (o > en) { en = o; y = i; } }); return y; };
  const tablo = veri.map(s => { const r = kol.map(() => ""), artan = []; s.forEach(c => { const y = yeri(c); y < 0 ? artan.push(c.t) : r[y] = r[y] ? r[y] + " " + c.t : c.t; }); return r.concat(artan.join(" · ")); });
  const baslik = satirlar.slice(hi >= 0 ? Math.max(0, hi - 3) : Math.max(0, ilk - 4), ilk), n = kol.length;
  const K = kol.map((k, i) => {
    const ad = baslik.flatMap(s => s.filter(c => ortusme(c, k) > 0 && zamTutar(zamTemiz(c.t)) === null && !/listesi|tarih|ltd|a\.s\.?$|sayfa|\d[./]\d{1,2}[./]\d/.test(aramaSade(c.t))).map(c => c.t)).join(" ").replace(/\s+/g, " ").trim(), h = tablo.map(r => r[i]).filter(Boolean);
    const say = f => h.filter(f).length / (h.length || 1);
    return { i, ad, s: aramaSade(ad), dolu: h.length, ornek: (h[0] || "").slice(0, 24), kod: say(t => zamKodlar(t).some(k => k.length > 8 && k.length < 14)), kod8: say(t => zamKodlar(t).length > 0), tutar: say(zamFiyatMi), kurus: say(zamKurus), harf: h.reduce((a, t) => a + Math.min(60, t.replace(/[^\p{L}]/gu, "").length), 0) / (h.length || 1) };
  });
  const enIyi = (l, puan) => l.map(k => [puan(k), k.i]).filter(x => x[0] > 0).sort((a, b) => b[0] - a[0] || a[1] - b[1])[0], P = (k, kural) => kural.reduce((a, [r, p]) => a + (r.test(k.s) ? p : 0), 0);
  const ean = /bark|ean|gtin/, b = enIyi(K.filter(k => k.kod > 0 || (ean.test(k.s) && k.kod8 > 0.3)), k => 4 + P(k, [[ean, 3], [/adet|tuketici|urun|birim/, 2], [/koli|kutu|paket|palet/, -6]]) + 2 * k.kod * k.dolu / veri.length);
  const ad = enIyi(K.filter(k => k.harf >= 3 && k.kod < 0.3 && k.tutar < 0.5), k => k.harf * k.dolu / veri.length + P(k, [[/(urun|stok|malzeme|mal).{0,3}(ad|tanim|aciklama|cinsi)|aciklama|tanim|cinsi|^urun/, 15], [/marka|kategori|grup|not|birim/, -12]]));
  const degil = /gramaj|agirlik|omru|iskonto|isk\b|palet ustu|kdv ?oran|%|^kdv$|koli ici|adedi|adet$|miktar|stok|sira|desi|hacim|\bkg\b|litre|zam|artis|fark/, olur = /fiyat|alis|satis|raf|perakende|psf|net|tutar|haric|dahil|liste|bayi|toptan/;
  let F = K.filter(k => k.tutar > 0.3 && k.kod < 0.3 && olur.test(k.s) && (/fiyat/.test(k.s) || !degil.test(k.s)));
  if (!F.length) F = K.filter(k => k.tutar > 0.3 && k.kod < 0.3 && !degil.test(k.s) && k.kurus > 0.3);
  const alisGibi = /alis|haric|liste|net|bayi|toptan/, r = enIyi(F, k => P(k, [[/raf|perakende|psf|tuketici|etiket/, 6], [/satis/, 3], [/oneri|tavsiye/, 1], [/yeni/, 2], [/eski/, -8], [/koli|kutu|palet/, -6], [alisGibi, -4]]));
  let sK = r ? r[1] : -1;
  if (sK >= 0 && !/raf|perakende|psf|tuketici|etiket|oneri|tavsiye/.test(K[sK].s) && !F.some(k => k.i !== sK && !/eski/.test(k.s))) sK = -1;   // tek fiyat sütunu "Satış Fiyatı" ise toptancının bize satışıdır: alış
  const a = enIyi(F.filter(k => k.i !== sK), k => 20 + P(k, [[/net/, 5], [/haric/, 4], [/yeni/, 3], [/alis|liste|birim|bayi|toptan|fiyat/, 2], [/satis/, 1], [/dahil/, -2], [/koli|kutu|palet/, -3], [/eski/, -8]]));
  const aK = a ? a[1] : -1;
  if (sK < 0 && aK >= 0) {   // başlıksız: son fiyat sütunu hep daha yüksekse raf fiyatıdır
    const son = F.filter(k => k.i !== aK && !k.s && !/eski|dahil/.test(k.s)).pop();
    if (son) { const c = tablo.map(x => [alisSayi(zamTemiz(x[aK])), alisSayi(zamTemiz(x[son.i]))]).filter(x => x[0] > 0 && x[1] > 0); if (c.length && c.filter(x => x[1] > x[0]).length > c.length * 0.9) sK = son.i; }
  }
  const kk = K.find(k => k.tutar > 0.3 && !/fiyat/.test(k.s) && /koli ?(ici|adet|adedi|mikt)|ici adet|adet ?\/ ?koli|paket ici/.test(k.s)), kK = kk ? kk.i : -1, as = aK >= 0 ? K[aK].s : "";
  const gec = /(gecerlilik|gecerli)[^\d]*(\d{1,4}[./-]\d{1,2}[./-]\d{1,4})/.exec(aramaSade(satirlar.slice(0, ilk).map(s => s.map(c => c.t).join(" ")).join(" ")));
  return { kolonlar: K.map(k => ({ ad: k.ad || "Sütun " + (k.i + 1), ornek: k.ornek })), tablo, es: { b: b ? b[1] : -1, ad: ad ? ad[1] : -1, aK, sK, kK, koliF: /koli|kutu/.test(as) && !/adet|birim/.test(as), kdvli: /dahil|kdv.?li\b/.test(as) && !/haric/.test(as) }, gecerli: gec ? gec[2] : "", imza: K.filter(k => k.ad).length >= 2 ? K.map(k => k.s).join("|") : "" };
}
const zamTamam = d => (d.es.b >= 0 || d.es.ad >= 0) && (d.es.aK >= 0 || d.es.sK >= 0);
const zamAdTemiz = ad => ad.replace(/\(\s*\d+\s*(['’]?l[iıuü])?\s*\)/gi, " ").replace(/\s+/g, " ").trim();   // sondaki koli adedi: "TEREYAĞI 500G (16)"
// Seçili sütunlara göre ürünler: [{id, b, diger, ad, liste: bir adedin alışı, raf, not}]
function zamListeUrunleri(d) {
  const e = d.es, sayi = (r, k) => { const v = k >= 0 && r[k] ? zamTutar(zamTemiz(r[k])) : null; return v > 0 ? v : null; }, sonFiyat = Math.max(e.aK, e.sK);
  return d.tablo.map(r => {
    const kodlar = r.flatMap(zamKodlar).filter(k => k.length > 8), b = (e.b >= 0 && zamKodlar(r[e.b])[0]) || "", ad = e.ad >= 0 ? r[e.ad] : "", koli = sayi(r, e.kK), a = sayi(r, e.aK);
    return { id: b || "ad:" + aramaSade(ad), b, diger: kodlar.filter(k => k !== b), ad: ad || b, liste: a && e.koliF ? (koli ? a / koli : null) : a, raf: sayi(r, e.sK), not: r.filter((t, i) => t && i > sonFiyat && i !== e.ad && i !== e.b && /\p{L}{3}/u.test(t)).join(" · ") };
  }).filter(x => (x.b || x.ad) && (x.liste || x.raf));
}
// Yazının yönüne göre koordinat: yan çevrilmiş sayfa da düz okunur (sayfadaki harflerin çoğunun yönü esas alınır)
function zamDuzCevir(l) {
  const yon = new Map();
  l.forEach(i => { const a = Math.round(Math.atan2(i.m[1], i.m[0]) / (Math.PI / 2)); yon.set(a, (yon.get(a) || 0) + i.t.trim().length); });
  const a = ([...yon].sort((p, q) => q[1] - p[1])[0] || [0])[0] * Math.PI / 2, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a));
  return l.map(({ t, m, w }) => ({ t, x: m[4] * c + m[5] * s, y: m[5] * c - m[4] * s, w, h: Math.hypot(m[2], m[3]) || 8 }));
}
async function zamPdfOku(tampon) {
  const kok = new URL(PDFJS_YOL, document.baseURI).href, pdfjs = await import(kok + "pdf.min.js");
  pdfjs.GlobalWorkerOptions.workerSrc = kok + "pdf.worker.min.js";
  const is = pdfjs.getDocument({ data: new Uint8Array(tampon), isEvalSupported: false }), d = await is.promise;
  let l = [];
  try {
    for (let n = 1; n <= Math.min(d.numPages, 200); n++) {
      const s = await d.getPage(n), o = [], r = s.streamTextContent().getReader();   // getTextContent Safari'de çalışmayabiliyor
      for (let x = await r.read(); !x.done; x = await r.read()) x.value.items.forEach(i => { if (i.str === undefined) return; o.push({ t: i.str, m: i.transform, w: i.width }); });
      l = l.concat(zamPdfSatirlari(zamDuzCevir(o)));
    }
  } finally { is.destroy(); }
  return l;
}

/* ---------- KARŞILAŞTIRMA ---------- */
// zam: {dosyalar: [zamTablo sonucu + ad], silinen: [[id]] (son silinen sonda), fiyat: {id: elle yazılan satış}, sec: {"şube|id": etikete girsin mi}, adlar: {"liste|id": onaylanan barkod, "-": değil}, isk: "5-3", alisYaz}. id: barkod ya da "ad:..."
let zamDuzen = {}, zamDizin = {};   // zamDizin: {liste kimliği: {U, D: adDizini, bulunan: Map}}
let zam = null, zamSube = "", zamVeri = null, zamYukleniyor = false, zamCokluSil = null, zamAcikGrup = new Set(["etiket", "benzer"]), zamDuzenAcik = new Set();   // zamCokluSil: toplu silmede işaretlenen barkodlar
const zamBos = () => ({ dosyalar: [], silinen: [], fiyat: {}, sec: {}, adlar: {}, isk: "", alisYaz: false });
const zamYaz = () => idbYaz("zamListesi", zam);
const zamSubeUrunleri = id => id === urunListeId ? urunler : (listeBellek[id] || {}).urunler || {};
const zamPara = v => v > 0 ? (+v).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "–";
const zamYuzde = (yeni, eski) => yeni > 0 && eski > 0 ? Math.round((yeni / eski - 1) * 1000) / 10 : null;
const zamYuvarla = v => { const t = Math.floor(v); return v <= t + 0.5 ? t + 0.5 : v <= t + 0.95 ? t + 0.95 : t + 1.5; };   // raf fiyatı yazmayan listede: eski kârı koruyan fiyat, ,50 ya da ,95'e

function zamSatisOkuyucu(o) {   // → barkod, ad → [1 ay, 3 ay]; hareket listesi yoksa null
  if (!o) return null;
  const sifirsiz = new Map();
  for (const k in o.satis) if (/^\d+$/.test(k)) sifirsiz.set(barkodSade(k), k);
  return (b, ad) => {   // stok kodu biliniyorsa kodun toplamı (Ana Eksik PDF'iyle aynı)
    const kod = o.bkod && o.bkod[barkodSade(b)];
    if (kod && o.kodSatis) return [].concat(kod).reduce((n, c) => { const v = o.kodSatis[c] || [0, 0]; return [n[0] + v[0], n[1] + v[1]]; }, [0, 0]);
    return o.satis[b] || o.satis[sifirsiz.get(barkodSade(b))] || o.satis["#" + adParcala(ad).a] || [0, 0];
  };
}
function zamAdAra(ad, id, U) {   // → adEslestir sonucu
  let z = zamDizin[id];
  if (!z || z.U !== U) z = zamDizin[id] = { U, D: adDizini([U]), bulunan: new Map() };
  if (!z.bulunan.has(ad)) { const r = adEslestir(ad, z.D), t = zamAdTemiz(ad), r2 = r.tur === "K" || t === ad ? r : adEslestir(t, z.D); z.bulunan.set(ad, r2.tur === "K" || (r2.puan || 0) > (r.puan || 0) ? r2 : r); }
  return z.bulunan.get(ad);
}
/* Seçili şube için: kayıtlı ürünler, adı benzeyenler (onay bekler), listede olup şubede olmayanlar. Aynı ürün birkaç dosyadaysa son yüklenen geçerlidir. */
function zamHesapla() {
  const id = subeListeId(zamSube), U = zamSubeUrunleri(id), F = (zamVeri && zamVeri.fiyat[id]) || {}, ozet = zamVeri && (zamVeri.satis[zamSube] || zamVeri.satis[""]), satis = zamSatisOkuyucu(ozet);
  const sade = new Map(), silinen = new Set(zam.silinen.flat()), satirlar = new Map();
  for (const b in U) if (/^\d+$/.test(b) && !sade.has(barkodSade(b))) sade.set(barkodSade(b), b);
  const bul = b => U[b] ? b : sade.get(barkodSade(b)) || "";
  zam.dosyalar.forEach(d => zamListeUrunleri(d).forEach(x => { satirlar.delete(x.id); satirlar.set(x.id, [x, d]); }));
  const l = [], yok = [], benzer = [];
  satirlar.forEach(([x, d]) => {
    let k = x.b ? bul(x.b) : "";
    if (!x.b) {
      const secilen = zam.adlar[id + "|" + x.id], r = secilen ? null : zamAdAra(x.ad, id, U);
      if (secilen && U[secilen]) k = secilen;
      else if (r && r.tur === "K") k = r.k.b.find(b => F[b]) || r.k.b[0];
      else if (r && r.k && r.puan >= 0.5) { if (!silinen.has(x.id)) benzer.push({ id: x.id, ad: x.ad, k: r.k.b.find(b => F[b]) || r.k.b[0], aday: r.k.ad, raf: x.raf, liste: x.liste }); return; }
    }
    if (!k) { yok.push({ ad: x.ad, b: x.b, kutu: x.diger.some(bul) }); return; }
    if (silinen.has(x.id)) return;
    const f = F[k] || {}, kdv = excelBilgisi(U[k], f, k).kdv, eskiS = f.s > 0 ? f.s : null, eskiA = f.a > 0 ? f.a : null;
    let liste = x.liste;
    if (liste > 0 && d.es.kdvli) liste = typeof kdv === "number" ? liste / (1 + kdv / 100) : null;
    const yeniA = liste > 0 ? netAlis(liste, 0, zam.isk) : null, koruyan = eskiS && eskiA && yeniA ? eskiS * yeniA / eskiA : null, raf = x.raf;
    const elle = zam.fiyat[x.id], yeniS = elle > 0 ? elle : raf || (koruyan ? zamYuvarla(koruyan) : null), s = satis ? satis(k, U[k]) : null;
    const degisti = yeniS > 0 && (!eskiS || (elle > 0 ? Math.abs(yeniS - eskiS) > 0.004 : yeniS > eskiS + 0.004)), grup = !degisti ? "ayni" : !s || s[0] > 0 || s[1] > 0 ? "etiket" : "satilmamis", sec = zam.sec[zamSube + "|" + x.id];
    const kar = (a, sf) => a && sf ? karHesapla({ a, s: sf }, kdv)[1] : "";
    l.push({ id: x.id, b: x.b || k, k, ad: U[k], listedeki: x.b ? "" : x.ad, f, kdv, not: x.not, liste, raf, eskiS, eskiA, yeniS, yeniA, koruyan, s, grup, sec: yeniS > 0 && (sec === undefined ? grup === "etiket" : sec), kar: [kar(eskiA, eskiS), kar(yeniA, eskiS), kar(yeniA, yeniS)] });
  });
  l.sort((a, b) => (b.s ? b.s[1] : 0) - (a.s ? a.s[1] : 0) || a.ad.localeCompare(b.ad, "tr"));
  // Raf fiyatı değişmeyen ürünlerin liste fiyatı da değişmemiştir: alış listeden hep aynı oranda düşükse o oran iskontodur
  const o = l.filter(x => x.raf && x.eskiS && Math.abs(x.raf - x.eskiS) < 0.01 && x.eskiA && x.liste).map(x => (1 - x.eskiA / x.liste) * 100).sort((a, b) => a - b), orta = o[Math.floor(o.length / 2)];
  return { l, yok, benzer, toplam: satirlar.size, silinen: silinen.size, ozet, tahmin: o.length >= 3 && orta >= 1 && orta <= 60 && o[Math.floor(o.length * 0.8)] - o[Math.floor(o.length * 0.2)] < 3 ? Math.round(orta * 10) / 10 : null };
}

/* ---------- EKRAN ---------- */
async function zamAc() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  zamDizin = {};   // ürün listesi değişmiş olabilir
  if (!zamSube || (!tumSube() && zamSube !== aktifKullanici.subeId)) zamSube = tumSube() ? SUBE_IDLERI[0] : aktifKullanici.subeId;
  if (!zam) { const o = await idbOku("zamListesi"); zamDuzen = (await idbOku("zamDuzen")) || {}; zam = zam || (o && Array.isArray(o.dosyalar) ? Object.assign(zamBos(), o) : zamBos()); }
  zamCiz();
  if (zam.dosyalar.length) await zamVeriOku();
}
async function zamVeriOku(yeniden) {   // kayıtlı fiyatlar ve satış adetleri; 5 dakikadan eskiyse yeniden okunur
  if (!yeniden && zamVeri && Date.now() - zamVeri.t < 3e5) return;
  try {
    await digerListeleriYukle();
    const fiyat = {};
    for (const id of new Set((tumSube() ? SUBE_IDLERI : [zamSube]).map(subeListeId))) fiyat[id] = await fiyatlariOku(id);
    const satis = await satisOku(true).catch(() => ({}));
    if (!aktifKullanici) return;
    zamVeri = { fiyat, satis, t: Date.now() };
  } catch (e) { alert("Kayıtlı fiyatlar okunamadı: " + hataMetni(e)); return; }
  zamCiz();
}
async function zamDosyaSecildi(girdi) {
  const dosyalar = [...girdi.files]; girdi.value = "";
  if (!dosyalar.length || zamYukleniyor || !zam) return;
  zamYukleniyor = true; uyari("⏳ Liste okunuyor…", false, 60000);
  const hatalar = []; let eklenen = 0;
  try {
    for (const f of dosyalar) {
      try {
        const tampon = await f.arrayBuffer(), pdf = /\.pdf$/i.test(f.name) || f.type === "application/pdf", ad = f.name.replace(/\.(pdf|xlsx|xlsm|xls|csv)$/i, "");
        let tablolar = [];
        if (pdf) {
          const l = await zamPdfOku(tampon);
          if (!l.length) throw new Error("Bu PDF fotoğraftan oluşuyor, içindeki yazı okunamıyor. Toptancıdan Excel'ini ya da asıl PDF'ini isteyin.");
          tablolar = [[ad, zamTablo(l)]];
        } else {
          if (!window.XLSX) throw new Error("Excel kütüphanesi yüklenemedi. Sayfayı yenileyin.");
          const wb = excelOku(tampon); tablolar = wb.SheetNames.map(s => [wb.SheetNames.length > 1 ? ad + " · " + s : ad, zamTablo(zamExcelSatirlari(XLSX.utils.sheet_to_json(wb.Sheets[s], { header: 1, raw: true })), true)]);
        }
        tablolar = tablolar.filter(x => x[1]);
        if (!tablolar.length) throw new Error("İçinde ürün ve fiyat satırı bulunamadı.");
        tablolar.forEach(([a, t]) => { if (t.imza && zamDuzen[t.imza]) t.es = Object.assign({}, zamDuzen[t.imza]); zam.dosyalar = zam.dosyalar.filter(d => d.ad !== a).concat(Object.assign({ ad: a }, t)); eklenen++; });
      } catch (e) { hatalar.push(f.name + ": " + (/import|module/i.test(e.message || "") ? "PDF okuyucu açılamadı. İnterneti kontrol edin ya da bilgisayardan yükleyin." : e.message || e)); }
    }
  } finally { zamYukleniyor = false; $("okunduUyari").style.display = "none"; }
  if (eklenen) { zamYaz(); zamCiz(); await zamVeriOku(); }
  if (hatalar.length) alert(hatalar.join("\n\n"));
}
const zamOran = (v, ok) => v === null ? "" : ' <em class="' + (v > 0 ? "art" : v < 0 ? "az" : "") + '">' + (v > 0 ? "▲" : v < 0 ? "▼" : "=") + " %" + sayiYaz(Math.abs(v)) + "</em>";
// Dosyadan gelen yazı onclick içine konmaz: satırın kimliği data-b'den okunur
const zamKimlik = e => e.closest("[data-b]").dataset.b;
function zamSatirHtml(x) {
  const sil = !!zamCokluSil, kar = x.kar.map(v => v === "" ? "?" : "%" + sayiYaz(Math.round(v * 10) / 10));
  return '<div class="zam-satir' + (sil ? (zamCokluSil.has(x.id) ? " silinecek" : "") : x.sec ? " secili" : "") + '" data-b="' + esc(x.id) + '"><div class="zam-ust"><label><input type="checkbox"' + ((sil ? zamCokluSil.has(x.id) : x.sec) ? " checked" : "") + (!sil && !(x.yeniS > 0) ? " disabled" : "") + ' onchange="zamSec(zamKimlik(this),this.checked)"> <b>' + esc(x.ad) + '</b></label>' +
    (sil ? "" : '<button type="button" class="btn-del" onclick="zamSil([zamKimlik(this)])">Sil</button>') + '</div>' +
    '<small>' + esc(x.b) + (x.s ? " · son 1 ay <b>" + sayiYaz(x.s[0]) + "</b>, 3 ay <b>" + sayiYaz(x.s[1]) + "</b> satış" : "") + (x.listedeki ? "<br>🔎 Adından bulundu: " + esc(x.listedeki) : "") + (x.not ? '<br>📌 ' + esc(x.not) : "") + '</small>' +
    '<div class="zam-fiyat"><span>Eski satış<strong>' + zamPara(x.eskiS) + '</strong></span><label>Yeni satış<input type="text" inputmode="decimal" autocomplete="off" value="' + (x.yeniS > 0 ? zamPara(x.yeniS) : "") + '" placeholder="Yazın" onchange="zamFiyatYaz(zamKimlik(this),this)"></label><span>Fark<strong>' + (zamOran(zamYuzde(x.yeniS, x.eskiS)) || "–") + '</strong></span></div>' +
    '<small>Alış ' + zamPara(x.eskiA) + " → <b>" + zamPara(x.yeniA) + "</b>" + zamOran(zamYuzde(x.yeniA, x.eskiA)) + " KDV hariç" + (x.yeniA ? "<br>Kâr: şimdi " + kar[0] + " · satış değişmezse " + kar[1] + " · yeni fiyatla <b>" + kar[2] + "</b>" : "") + (x.koruyan && x.koruyan > x.eskiS ? "<br>Eski kârın için satış: " + zamPara(x.koruyan) : "") + '</small></div>';
}
const zamBenzerHtml = x => '<div class="zam-satir" data-b="' + esc(x.id) + '" data-k="' + esc(x.k) + '"><div><small>Listede</small><b>' + esc(x.ad) + '</b><small>Sende</small><b>' + esc(x.aday) + '</b></div><div class="row"><button type="button" class="btn btn-success" onclick="zamAdOnay(this,true)">✅ Aynı ürün</button><button type="button" class="btn btn-gray" onclick="zamAdOnay(this,false)">✖️ Değil</button></div></div>';
function zamAdOnay(e, ayni) { const d = e.closest("[data-b]").dataset; zam.adlar[subeListeId(zamSube) + "|" + d.b] = ayni ? d.k : "-"; zamYaz(); zamCiz(); }
const ZAM_GRUP = [["etiket", "🏷️ Etiket basılacak"], ["satilmamis", "😴 Kayıtlı ama 3 aydır satılmamış"], ["ayni", "✅ Satış fiyatın zaten aynı ya da daha yüksek"]];
/* Fiyat yazıp hemen düğmeye basınca ekran o anda yeniden çizilirse parmağın altındaki düğme yok olur, basış boşa gider.
   Bu yüzden yazı kutusundan gelen çizim, süren basış bitip düğme işini yapana kadar bekler. */
let zamBasis = 0, zamCizSaat = 0;   // zamBasis: bu ana kadar süren bir basış var
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", () => { zamBasis = Date.now() + 3000; }, true);
  ["pointerup", "pointercancel"].forEach(t => document.addEventListener(t, () => { zamBasis = Date.now() + 500; }, true));
  document.addEventListener("click", () => { zamBasis = zamCizSaat ? Date.now() + 60 : 0; }, true);
}
function zamCizSonra() {
  clearTimeout(zamCizSaat); zamCizSaat = 0;
  if (Date.now() < zamBasis) zamCizSaat = setTimeout(zamCizSonra, 40); else zamCiz();
}
function zamCiz() {
  clearTimeout(zamCizSaat); zamCizSaat = 0;
  if (!zam || !$("zamIcerik")) return;
  const kutuda = document.activeElement, yazilan = kutuda && kutuda.matches("#zamIcerik input[type=text]") ? (kutuda.id ? "#" + kutuda.id : '#zamIcerik [data-b="' + CSS.escape(zamKimlik(kutuda)) + '"] .zam-fiyat input') : "";
  const subeler_ = tumSube() ? '<div class="tabs iki-sekme">' + SUBE_IDLERI.map(id => '<button type="button" class="' + (id === zamSube ? "active" : "") + '" onclick="zamSubeSec(\'' + id + '\')">' + esc(subeAdi(id)) + '</button>').join("") + '</div>' : "";
  const dosya = zam.dosyalar.map((d, i) => {
    const e = d.es, adi = k => d.kolonlar[k] ? d.kolonlar[k].ad : "yok", tamam = zamTamam(d), u = zamListeUrunleri(d), kodsuz = u.filter(x => !x.b).length;
    const sec = (k, ad) => '<label>' + ad + '<select onchange="zamKolon(' + i + ',\'' + k + '\',+this.value)"><option value="-1">Yok</option>' + d.kolonlar.map((c, j) => '<option value="' + j + '"' + (e[k] === j ? " selected" : "") + '>' + esc(c.ad.slice(0, 40)) + " · örnek: " + esc(c.ornek) + '</option>').join("") + '</select></label>';
    const kutu = (k, ad) => '<label class="izin-satir"><input type="checkbox"' + (e[k] ? " checked" : "") + ' onchange="zamKolon(' + i + ',\'' + k + '\',this.checked)"> ' + ad + '</label>';
    return '<div class="zam-dosya"><div><b>📄 ' + esc(d.ad) + '</b><small>' + u.length + " ürün" + (d.gecerli ? " · geçerlilik " + esc(d.gecerli) : "") + (kodsuz ? " · " + kodsuz + " üründe barkod yok, adından aranır" : "") + '</small></div><button type="button" class="btn-del" onclick="zamDosyaKaldir(' + i + ')">Kaldır</button><details' + (tamam && !zamDuzenAcik.has(d.ad) ? "" : " open") + ' ontoggle="this.open?zamDuzenAcik.add(zam.dosyalar[' + i + '].ad):zamDuzenAcik.delete(zam.dosyalar[' + i + '].ad)"><summary>' + (tamam ? "Sütunlar: alış “" + esc(adi(e.aK)) + "”" + (e.kdvli ? " (KDV dahil)" : "") + (e.koliF ? " (koli)" : "") + ", satış “" + esc(adi(e.sK)) + "”. Yanlışsa dokunup düzeltin" : "⚠️ Bu firmanın düzeni tanınmadı, sütunları siz seçin") + '</summary>' +
      sec("b", "Barkod") + sec("ad", "Ürün adı") + sec("aK", "Alış fiyatı") + kutu("kdvli", "Alış fiyatı KDV dahil") + kutu("koliF", "Alış fiyatı bir kolinin fiyatı") + (e.koliF ? sec("kK", "Koli içi adet") : "") + sec("sK", "Raf / satış fiyatı") + (d.imza ? '<div class="not">Seçiminiz bu firma için hatırlanır.</div>' : "") + '</details></div>'; }).join("");
  if (!zam.dosyalar.length) { $("zamIcerik").innerHTML = '<div class="not">Henüz liste yüklenmedi. Toptancının gönderdiği PDF ya da Excel fiyat listesini seçin; birden çok dosya seçebilirsiniz.</div>'; return; }
  if (!zamVeri) { $("zamIcerik").innerHTML = dosya + '<div class="not">⏳ Kayıtlı fiyatlar ve satışlar okunuyor…</div>'; return; }
  const h = zamHesapla(), secili = h.l.filter(x => x.sec).length, kutu = zamCokluSil;
  $("zamIcerik").innerHTML = dosya + subeler_ +
    '<div class="liste-durum kendi"><b>' + h.toplam + " üründen " + (h.l.length + h.silinen) + " tanesi " + esc(subeAdi(zamSube)) + " şubesinde kayıtlı</b><span>" + (h.ozet ? "Satışlar " + gunYaz(h.ozet.bas) + " – " + gunYaz(h.ozet.son) + " arası." + (satisEski(h.ozet) ? " ⚠️ Satışlar eski: satılan ürün satılmamış görünebilir, yeni hareket listesi yükleyin." : "") : "⚠️ Bu şubenin hareket listesi yüklenmemiş: satılmayan ürünler ayrılamadı, hepsi etiket bölümünde.") + '</span></div>' +
    '<div class="zam-ayar"><label>Toptancı iskonton (%)<input type="text" id="zamIsk" inputmode="text" autocomplete="off" placeholder="Örn: 10 ya da 5-3" value="' + esc(zam.isk) + '" onchange="zamIskonto(this)"></label>' + (h.tahmin && !zam.isk ? '<button type="button" class="btn-inline btn-gray" onclick="zamIskonto({value:\'' + String(h.tahmin).replace(".", ",") + '\'})">Alışların listeden %' + sayiYaz(h.tahmin) + ' düşük. İskonto olarak kullan</button>' : "") + '</div>' +
    '<div class="row zam-islem">' + (kutu ? '<button type="button" class="btn btn-danger" id="zamTopluSil"' + (kutu.size ? "" : " disabled") + ' onclick="zamTopluSilOnayla()">🗑️ Seçilen ' + kutu.size + ' satırı sil</button><button type="button" class="btn btn-gray" onclick="zamCokluSec()">Vazgeç</button>' : '<button type="button" class="btn btn-gray" onclick="zamCokluSec()">☑️ Çoklu sil</button>' + (zam.silinen.length ? '<button type="button" class="btn btn-gray" onclick="zamGeriAl()">↩️ Geri al (' + h.silinen + ' silindi)</button>' : "")) + '</div>' +
    (h.benzer.length ? '<details class="zam-grup" data-g="benzer"' + (zamAcikGrup.has("benzer") ? " open" : "") + '><summary>🔎 Adı benziyor, siz onaylayın <b>' + h.benzer.length + '</b></summary>' + (zamAcikGrup.has("benzer") ? h.benzer.slice(0, 200).map(zamBenzerHtml).join("") : "") + '</details>' : "") +
    ZAM_GRUP.map(([g, ad]) => { const l = h.l.filter(x => x.grup === g), acik = zamAcikGrup.has(g); return '<details class="zam-grup" data-g="' + g + '"' + (acik ? " open" : "") + '><summary>' + ad + ' <b>' + l.length + '</b></summary>' + (acik ? l.map(zamSatirHtml).join("") || '<div class="not">Bu bölümde ürün yok.</div>' : "") + '</details>'; }).join("") +
    (h.yok.length ? '<details class="zam-grup" data-g="yok"' + (zamAcikGrup.has("yok") ? " open" : "") + '><summary>🚫 ' + esc(subeAdi(zamSube)) + " şubesinde kaydı yok, etikete girmez <b>" + h.yok.length + '</b></summary><div class="zam-yok">' + h.yok.map(x => esc(x.ad) + ' <small>' + esc(x.b) + (x.kutu ? " · kutu/koli barkodu kayıtlı" : "") + '</small>').join("<br>") + '</div></details>' : "") +
    '<div class="zam-alt"><button type="button" class="btn btn-success" id="btnZamEtiket" onclick="zamEtiketIndir()">🏷️ ' + esc(subeAdi(zamSube)) + ": " + secili + ' ürünün etiket Excel\'i</button></div>' +
    '<button type="button" class="btn btn-info" onclick="zamAnalizIndir()">📊 Analiz Excel\'i</button><label class="izin-satir"><input type="checkbox"' + (zam.alisYaz ? " checked" : "") + ' onchange="zam.alisYaz=this.checked;zamYaz()"> Etiket Excel\'ine yeni alış fiyatını da yaz (işaretlenmezse şimdiki alışın kalır)</label>';
  $("zamIcerik").querySelectorAll("details.zam-grup").forEach(d => d.addEventListener("toggle", () => { const g = d.dataset.g; if (d.open === zamAcikGrup.has(g)) return; d.open ? zamAcikGrup.add(g) : zamAcikGrup.delete(g); if (d.open && g !== "yok") zamCiz(); }));
  const ayniKutu = yazilan && document.querySelector(yazilan);
  if (ayniKutu) ayniKutu.focus({ preventScroll: true });   // sıradaki fiyat kutusuna geçilmişti, orada kalınır
}
function zamSubeSec(id) { zamSube = id; zamCokluSil = null; zamCiz(); }
function zamKolon(i, k, v) {
  const d = zam.dosyalar[i];
  d.es[k] = v; zamDuzenAcik.add(d.ad);
  if (k === "aK" && v >= 0) { const s = aramaSade(d.kolonlar[v].ad); d.es.kdvli = /dahil|kdv.?li\b/.test(s) && !/haric/.test(s); }
  if (d.imza) { zamDuzen[d.imza] = d.es; idbYaz("zamDuzen", zamDuzen); }
  zamYaz(); zamCiz();
}
function zamIskonto(e) {
  if (iskontoCoz(e.value) === null) { alert("İskonto anlaşılmadı. Örnek: 10 ya da 5-3"); zamCiz(); return; }
  zam.isk = String(e.value).trim(); zamYaz(); if (document.activeElement === e) e.blur(); zamCizSonra();
}
function zamFiyatYaz(b, e) {
  const v = alisSayi(e.value);
  if (e.value.trim() && !(v > 0)) { alert("Fiyat anlaşılmadı. Örnek: 99,95"); zamCiz(); return; }
  if (v > 0) { zam.fiyat[b] = v; zam.sec[zamSube + "|" + b] = true; } else { delete zam.fiyat[b]; delete zam.sec[zamSube + "|" + b]; }   // silinirse listedeki fiyata döner
  zamYaz(); if (document.activeElement === e) e.blur(); zamCizSonra();
}
function zamSec(b, secili) {
  if (zamCokluSil) secili ? zamCokluSil.add(b) : zamCokluSil.delete(b); else { zam.sec[zamSube + "|" + b] = secili; zamYaz(); }
  zamCiz();
}
function zamSil(l) { if (!l.length) return; zam.silinen.push(l); zamYaz(); zamCiz(); uyari("🗑️ " + l.length + " satır silindi", false, 2000); }
function zamGeriAl() { const l = zam.silinen.pop(); if (!l) return; zamYaz(); zamCiz(); uyari("↩️ " + l.length + " satır geri geldi", false, 2000); }
function zamCokluSec() { zamCokluSil = zamCokluSil ? null : new Set(); zamCiz(); }
function zamTopluSilOnayla() { const l = [...zamCokluSil]; zamCokluSil = null; zamSil(l); }
function zamDosyaKaldir(i) {
  if (!confirm(zam.dosyalar[i].ad + " kaldırılsın mı?")) return;
  zam.dosyalar.splice(i, 1);
  if (!zam.dosyalar.length) zam = Object.assign(zamBos(), { isk: zam.isk, alisYaz: zam.alisYaz });
  zamYaz(); zamCiz();
}

/* ---------- EXCEL ---------- */
function zamExcel(tablo, genislik, sayfa, ad, yazi) {
  try { zamExcelYaz(tablo, genislik, sayfa, ad, yazi); } catch (e) { alert("Excel hazırlanamadı: " + hataMetni(e)); }   // sessiz kalmasın
}
function zamExcelYaz(tablo, genislik, sayfa, ad, yazi) {
  const ws = XLSX.utils.aoa_to_sheet(tablo), wb = XLSX.utils.book_new();
  ws["!cols"] = genislik.map(wch => ({ wch }));
  XLSX.utils.book_append_sheet(wb, ws, sayfa);
  const blob = new Blob([XLSX.write(wb, { type: "array", bookType: "xlsx" })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  excelHazirAc(blob, ad, yazi);
  dosyaIndir(blob, ad);
}
const zamDosyaAdi = ad => ad + "_" + dosyaAdiSade(subeAdi(zamSube)).replace(/ /g, "_") + "_" + tarihYmd(new Date()) + ".xlsx", zamIki = v => v > 0 ? Math.round(v * 100) / 100 : "";
function zamEtiketIndir() {   // sütunlar Ürün Listesi'nden inen Excel'le aynı: etiket programı ve stok programı aynı düzeni okur
  if (!window.XLSX) { alert("Excel kütüphanesi yüklenemedi."); return; }
  const l = zamHesapla().l.filter(x => x.sec);
  if (!l.length) { alert(subeAdi(zamSube) + " şubesinde etikete girecek işaretli ürün yok.\n\nListedeki raf fiyatı sizin satış fiyatınızla aynı ya da daha düşükse ürün kendiliğinden işaretlenmez. İstediğiniz ürünün kutusunu işaretleyin ya da yeni satış fiyatını yazın.\n\nBütün ürünleri görmek için Analiz Excel'ini indirin."); return; }
  zamExcel([STOK_BASLIKLARI].concat(l.map(x => stokSatiri(x.k, x.ad, Object.assign({}, x.f, { s: zamIki(x.yeniS) }, zam.alisYaz && x.yeniA ? { a: zamIki(x.yeniA) } : {}), true))), STOK_GENISLIK, "Etiket", zamDosyaAdi("Zam_Etiket"), l.length + " ürün, hepsi ETİKET işaretli. Satış fiyatları yeni, alış fiyatları " + (zam.alisYaz ? "yeni liste fiyatı (KDV hariç)." : "şimdiki alışın."));
}
function zamAnalizIndir() {
  if (!window.XLSX) { alert("Excel kütüphanesi yüklenemedi."); return; }
  const l = zamHesapla().l;
  if (!l.length) { alert("Bu listedeki ürünlerin hiçbiri " + subeAdi(zamSube) + " şubesinde kayıtlı değil, analiz edilecek ürün yok."); return; }
  const ad = Object.fromEntries(ZAM_GRUP.map(([g, a]) => [g, a.replace(/^\S+ /, "")])), y = v => v === null ? "" : v;
  zamExcel([["Barkod", "Ürün Adı", "Durum", "Etiket", "Eski Satış", "Yeni Satış", "Satış Farkı %", "Eski Alış", "Yeni Alış", "Alış Farkı %", "Kar % Şimdi", "Kar % Satış Değişmezse", "Kar % Yeni Fiyatla", "Eski Kar İçin Satış", "1 Ay Satış", "3 Ay Satış", "Not"]].concat(l.map(x => [x.k, buyukAd(x.ad), ad[x.grup], x.sec ? "EVET" : "", y(x.eskiS), zamIki(x.yeniS), y(zamYuzde(x.yeniS, x.eskiS)), y(x.eskiA), zamIki(x.yeniA), y(zamYuzde(x.yeniA, x.eskiA)), ...x.kar, zamIki(x.koruyan), x.s ? x.s[0] : "", x.s ? x.s[1] : "", x.not])),
    [16, 40, 34, 8, 11, 11, 12, 11, 11, 12, 12, 20, 17, 18, 10, 10, 40], "Zam Analizi", zamDosyaAdi("Zam_Analizi"), l.length + " kayıtlı ürünün eski ve yeni fiyatı, kârı ve satışı. Alışlar KDV hariç.");
}
function zamSifirla() { zam = zamVeri = zamCokluSil = null; zamDizin = {}; zamSube = ""; if ($("zamIcerik")) $("zamIcerik").innerHTML = ""; }
if (typeof module !== "undefined") module.exports = { zamKod, zamKodlar, zamTutar, zamPdfSatirlari, zamExcelSatirlari, zamTablo, zamListeUrunleri };
