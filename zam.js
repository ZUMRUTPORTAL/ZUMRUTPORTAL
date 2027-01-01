/* ZAM LİSTESİ (yalnız yönetici): toptancının PDF ya da Excel fiyat listesi okunur, barkoddan şubenin ürün listesiyle karşılaştırılır.
   Yalnız şubede kayıtlı ürünler gösterilir. Etikete: satış fiyatı artan ve son 3 ayda satılmış ürünler girer.
   Hiçbir şey sunucuya yazılmaz: yüklenen liste, silinen satırlar ve yazılan fiyatlar bu cihazda durur (IndexedDB: zamListesi).
   Listedeki alış KDV hariç, raf fiyatı KDV dahil kabul edilir. Sütunu yanlış bulduysa yönetici ekrandan değiştirir. */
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
    if (k && bosluk < 0.55 * o.h && !zamKod(k.t) && !zamKod(o.t.trim())) { k.t += (bosluk > 0.12 * o.h && !/\s$/.test(k.t) ? " " : "") + o.t; k.x1 = o.x + o.w; }
    else c.push({ t: o.t, x0: o.x, x1: o.x + o.w });
    return c;
  }, []).map(c => Object.assign(c, { t: c.t.replace(/\s+/g, " ").trim() })));
}
const zamExcelSatirlari = tablo => tablo.map(r => (r || []).map((v, i) => ({ t: typeof v === "number" ? (Number.isInteger(v) ? String(v) : String(Math.round(v * 1e4) / 1e4).replace(".", ",")) : String(v == null ? "" : v).replace(/\s+/g, " ").trim(), x0: i, x1: i + 0.9 })).filter(c => c.t));

/* Satırlardan fiyat tablosu: sütunlar yerlerinden, adları üstlerindeki başlıktan bulunur.
   → {satirlar: [{b: adet barkodu, diger: [kutu/koli barkodları], ad, p: [fiyat sütunları], not}], kolonlar: [başlık], aK, sK, aKdvli, baslik, barkodsuz: [ad]} ya da null */
function zamTablo(satirlar) {
  const ust = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0;
  const kodVar = s => s.some(c => zamKod(c.t) && c.t.length > 8), ilk = satirlar.findIndex(kodVar);
  if (ilk < 0) return null;
  const veri = satirlar.filter(kodVar);
  // Sütun: veri satırlarında üst üste gelen hücreler
  const kume = uygun => {
    const k = [];
    veri.forEach(s => s.filter(c => uygun(c.t)).forEach(c => { const v = k.find(q => ust(q, c)); if (v) { v.x0 = Math.min(v.x0, c.x0); v.x1 = Math.max(v.x1, c.x1); v.n++; } else k.push({ x0: c.x0, x1: c.x1, n: 1 }); }));
    return k.filter(q => q.n >= Math.max(1, veri.length * 0.05)).sort((a, b) => a.x0 - b.x0);
  };
  const baslikBol = satirlar.slice(Math.max(0, ilk - 8), ilk), adi = k => baslikBol.flatMap(s => s.filter(c => ust(c, k) && zamTutar(zamTemiz(c.t)) === null && !/listesi|tarih|ltd|a\.s\.?$|sayfa/.test(aramaSade(c.t)))).map(c => c.t).join(" ").replace(/\s+/g, " ").trim();
  const kodlar = kume(zamKod).map(k => {   // adet barkodu sütunu en yüksek puanlıdır; başlığı "barkod" demeyen 8 haneli sütun ürün kodudur
    const s = aramaSade(adi(k)), uzun = veri.filter(r => r.some(c => ust(c, k) && zamKod(c.t) && c.t.length > 8 && c.t.length < 14)).length;
    return Object.assign(k, { puan: (/bark|ean|gtin/.test(s) ? 3 : uzun ? 0 : -99) + (/adet|tuketici|urun|birim/.test(s) ? 2 : 0) - (/koli|kutu|paket|palet/.test(s) ? 6 : 0) + 2 * uzun / veri.length });
  }).filter(k => k.puan > -50);
  const fiyatMi = t => { const v = zamTemiz(t); return !zamKod(v) && zamTutar(v) !== null; };
  const sayilar = kume(fiyatMi).map(k => Object.assign(k, { ad: adi(k), s: aramaSade(adi(k)) }));
  const kurus = k => veri.filter(s => s.some(c => ust(c, k) && /[.,]\d{2}$/.test(zamTemiz(c.t)) && fiyatMi(c.t))).length;
  const degil = /gramaj|agirlik|omru|iskonto|isk\b|palet|kdv oran|kdv %|koli ici|adedi|miktar|stok|sira/, olur = /fiyat|alis|satis|raf|perakende|psf|net|tutar|haric|dahil/;
  let fiyatlar = sayilar.filter(k => olur.test(k.s) && !(degil.test(k.s) && !/fiyat/.test(k.s)));
  if (!fiyatlar.length) fiyatlar = sayilar.filter(k => !degil.test(k.s) && kurus(k) > veri.length * 0.3);
  if (!fiyatlar.length || !kodlar.length) return null;
  const adetKod = kodlar.reduce((a, k) => k.puan > a.puan ? k : a);
  const puan = (k, l) => l.reduce((n, [r, p]) => n + (r.test(k.s) ? p : 0), 0), enIyi = (l, kural) => l.map((k, i) => [puan(k, kural), i]).filter(x => x[0] > 0).sort((a, b) => b[0] - a[0] || a[1] - b[1])[0];
  const r = enIyi(fiyatlar, [[/raf|perakende|psf|tuketici|etiket/, 5], [/satis/, 3], [/koli|kutu|palet/, -6], [/alis|haric/, -3]]);
  let sK = r ? r[1] : -1;
  const a = enIyi(fiyatlar.map((k, i) => i === sK ? { s: "" } : k), [[/haric/, 4], [/net/, 3], [/alis|liste|birim|fiyat/, 2], [/koli|kutu|palet/, -6], [/dahil/, -1]]);
  let aK = a ? a[1] : fiyatlar.findIndex((k, i) => i !== sK);
  if (sK < 0 && fiyatlar.length > 1 && aK !== fiyatlar.length - 1) sK = fiyatlar.length - 1;
  if (aK === sK) aK = -1;
  const sagSinir = Math.max(...fiyatlar.map(k => k.x1)), sonuc = [], barkodsuz = [];
  const deger = (s, k) => { const c = s.find(c => ust(c, k) && fiyatMi(c.t)); return c ? zamTutar(zamTemiz(c.t)) : null; };
  veri.forEach(s => {
    const ad = s.filter(c => c.x0 < sagSinir && !zamKod(c.t) && /\p{L}{2}/u.test(c.t)).sort((p, q) => q.t.length - p.t.length)[0], kod = s.find(c => zamKod(c.t) && ust(c, adetKod)), p = fiyatlar.map(k => deger(s, k));
    if (p.every(x => !(x > 0))) return;
    if (!kod) { if (ad) barkodsuz.push(ad.t); return; }
    sonuc.push({ b: kod.t, diger: s.filter(c => c !== kod && zamKod(c.t) && c.t.length > 8).map(c => c.t), ad: ad ? ad.t : kod.t, p, not: s.filter(c => c.x0 >= sagSinir && /\p{L}{2}/u.test(c.t)).map(c => c.t).join(" · ") });
  });
  const baslik = satirlar.slice(0, ilk).map(s => s.map(c => c.t).join(" ")), gec = /(gecerlilik|gecerli)[^\d]*(\d{1,4}[./-]\d{1,2}[./-]\d{1,4})/.exec(aramaSade(baslik.join(" ")));
  return sonuc.length ? { satirlar: sonuc, kolonlar: fiyatlar.map((k, i) => k.ad || "Fiyat " + (i + 1)), aK, sK, aKdvli: aK >= 0 && /dahil|kdv li|kdvli/.test(fiyatlar[aK].s) && !/haric/.test(fiyatlar[aK].s), gecerli: gec ? gec[2] : "", barkodsuz } : null;
}
async function zamPdfOku(tampon) {
  const kok = new URL(PDFJS_YOL, document.baseURI).href, pdfjs = await import(kok + "pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = kok + "pdf.worker.min.mjs";
  const is = pdfjs.getDocument({ data: new Uint8Array(tampon), isEvalSupported: false }), d = await is.promise;
  let l = [];
  try {
    for (let n = 1; n <= Math.min(d.numPages, 200); n++) {
      const s = await d.getPage(n), o = [], r = s.streamTextContent().getReader();   // getTextContent Safari'de çalışmayabiliyor
      for (let x = await r.read(); !x.done; x = await r.read()) x.value.items.forEach(i => { if (i.str !== undefined) o.push({ t: i.str, x: i.transform[4], y: i.transform[5], w: i.width, h: Math.abs(i.transform[3]) || i.height || 8 }); });
      l = l.concat(zamPdfSatirlari(o));
    }
  } finally { is.destroy(); }
  return l;
}
/* ---------- KARŞILAŞTIRMA ---------- */
// zam: {dosyalar: [zamTablo sonucu + ad], silinen: [[barkodlar]] (son silinen sonda), fiyat: {barkod: elle yazılan satış}, sec: {"şube|barkod": etikete girsin mi}, isk: "5-3", alisYaz}
let zam = null, zamSube = "", zamVeri = null, zamYukleniyor = false, zamCokluSil = null, zamAcikGrup = new Set(["etiket"]);   // zamCokluSil: toplu silmede işaretlenen barkodlar
const zamBos = () => ({ dosyalar: [], silinen: [], fiyat: {}, sec: {}, isk: "", alisYaz: false });
const zamYaz = () => idbYaz("zamListesi", zam);
const zamUrunleri = id => id === urunListeId ? urunler : (listeBellek[id] || {}).urunler || {};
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
/* Seçili şube için: kayıtlı ürünler, listede olup şubede olmayanlar. Aynı barkod birkaç dosyadaysa son yüklenen geçerlidir. */
function zamHesapla() {
  const id = subeListeId(zamSube), U = zamUrunleri(id), F = (zamVeri && zamVeri.fiyat[id]) || {}, ozet = zamVeri && (zamVeri.satis[zamSube] || zamVeri.satis[""]), satis = zamSatisOkuyucu(ozet);
  const sade = new Map(), silinen = new Set(zam.silinen.flat()), satirlar = new Map();
  for (const b in U) if (/^\d+$/.test(b) && !sade.has(barkodSade(b))) sade.set(barkodSade(b), b);
  const bul = b => U[b] ? b : sade.get(barkodSade(b)) || "";
  zam.dosyalar.forEach(d => d.satirlar.forEach(x => { satirlar.delete(x.b); satirlar.set(x.b, [x, d]); }));
  const l = [], yok = [];
  satirlar.forEach(([x, d]) => {
    const k = bul(x.b);
    if (!k) { yok.push({ ad: x.ad, b: x.b, kutu: x.diger.some(bul) }); return; }
    if (silinen.has(x.b)) return;
    const f = F[k] || {}, kdv = excelBilgisi(U[k], f, k).kdv, eskiS = f.s > 0 ? f.s : null, eskiA = f.a > 0 ? f.a : null;
    let liste = d.aK >= 0 ? x.p[d.aK] : null;
    if (liste > 0 && d.aKdvli) liste = typeof kdv === "number" ? liste / (1 + kdv / 100) : null;
    const yeniA = liste > 0 ? netAlis(liste, 0, zam.isk) : null, koruyan = eskiS && eskiA && yeniA ? eskiS * yeniA / eskiA : null, raf = d.sK >= 0 && x.p[d.sK] > 0 ? x.p[d.sK] : null;
    const elle = zam.fiyat[x.b], yeniS = elle > 0 ? elle : raf || (koruyan ? zamYuvarla(koruyan) : null), s = satis ? satis(k, U[k]) : null;
    const degisti = yeniS > 0 && (!eskiS || (elle > 0 ? Math.abs(yeniS - eskiS) > 0.004 : yeniS > eskiS + 0.004)), grup = !degisti ? "ayni" : !s || s[0] > 0 || s[1] > 0 ? "etiket" : "satilmamis", sec = zam.sec[zamSube + "|" + x.b];
    const kar = (a, sf) => a && sf ? karHesapla({ a, s: sf }, kdv)[1] : "";
    l.push({ b: x.b, k, ad: U[k], f, kdv, not: x.not, liste, raf, eskiS, eskiA, yeniS, yeniA, koruyan, s, grup, sec: yeniS > 0 && (sec === undefined ? grup === "etiket" : sec), kar: [kar(eskiA, eskiS), kar(yeniA, eskiS), kar(yeniA, yeniS)] });
  });
  l.sort((a, b) => (b.s ? b.s[1] : 0) - (a.s ? a.s[1] : 0) || a.ad.localeCompare(b.ad, "tr"));
  // Raf fiyatı değişmeyen ürünlerin liste fiyatı da değişmemiştir: alış listeden hep aynı oranda düşükse o oran iskontodur
  const o = l.filter(x => x.raf && x.eskiS && Math.abs(x.raf - x.eskiS) < 0.01 && x.eskiA && x.liste).map(x => (1 - x.eskiA / x.liste) * 100).sort((a, b) => a - b), orta = o[Math.floor(o.length / 2)];
  return { l, yok, toplam: satirlar.size, silinen: silinen.size, ozet, tahmin: o.length >= 3 && orta >= 1 && orta <= 60 && o[Math.floor(o.length * 0.8)] - o[Math.floor(o.length * 0.2)] < 3 ? Math.round(orta * 10) / 10 : null };
}

/* ---------- EKRAN ---------- */
async function zamAc() {
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  if (!zamSube || (!tumSube() && zamSube !== aktifKullanici.subeId)) zamSube = tumSube() ? SUBE_IDLERI[0] : aktifKullanici.subeId;
  if (!zam) { const o = await idbOku("zamListesi"); zam = zam || (o && Array.isArray(o.dosyalar) ? Object.assign(zamBos(), o) : zamBos()); }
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
          const wb = excelOku(tampon); tablolar = wb.SheetNames.map(s => [wb.SheetNames.length > 1 ? ad + " · " + s : ad, zamTablo(zamExcelSatirlari(XLSX.utils.sheet_to_json(wb.Sheets[s], { header: 1, raw: true })))]);
        }
        tablolar = tablolar.filter(x => x[1]);
        if (!tablolar.length) throw new Error("Barkod ve fiyat sütunu bulunamadı.");
        tablolar.forEach(([a, t]) => { zam.dosyalar = zam.dosyalar.filter(d => d.ad !== a).concat(Object.assign({ ad: a }, t)); eklenen++; });
      } catch (e) { hatalar.push(f.name + ": " + (/import|module/i.test(e.message || "") ? "PDF okuyucu açılamadı. İnterneti kontrol edin ya da bilgisayardan yükleyin." : e.message || e)); }
    }
  } finally { zamYukleniyor = false; $("okunduUyari").style.display = "none"; }
  if (eklenen) { zamYaz(); zamCiz(); await zamVeriOku(); }
  if (hatalar.length) alert(hatalar.join("\n\n"));
}
const zamOran = (v, ok) => v === null ? "" : ' <em class="' + (v > 0 ? "art" : v < 0 ? "az" : "") + '">' + (v > 0 ? "▲" : v < 0 ? "▼" : "=") + " %" + sayiYaz(Math.abs(v)) + "</em>";
function zamSatirHtml(x) {
  const sil = !!zamCokluSil, b = esc(x.b), kar = x.kar.map(v => v === "" ? "?" : "%" + sayiYaz(Math.round(v * 10) / 10));
  return '<div class="zam-satir' + (sil ? (zamCokluSil.has(x.b) ? " silinecek" : "") : x.sec ? " secili" : "") + '" data-b="' + b + '"><div class="zam-ust"><label><input type="checkbox"' + ((sil ? zamCokluSil.has(x.b) : x.sec) ? " checked" : "") + (!sil && !(x.yeniS > 0) ? " disabled" : "") + ' onchange="zamSec(\'' + b + '\',this.checked)"> <b>' + esc(x.ad) + '</b></label>' +
    (sil ? "" : '<button type="button" class="btn-del" onclick="zamSil([\'' + b + '\'])">Sil</button>') + '</div>' +
    '<small>' + b + (x.s ? " · son 1 ay <b>" + sayiYaz(x.s[0]) + "</b>, 3 ay <b>" + sayiYaz(x.s[1]) + "</b> satış" : "") + (x.not ? '<br>📌 ' + esc(x.not) : "") + '</small>' +
    '<div class="zam-fiyat"><span>Eski satış<strong>' + zamPara(x.eskiS) + '</strong></span><label>Yeni satış<input type="text" inputmode="decimal" autocomplete="off" value="' + (x.yeniS > 0 ? zamPara(x.yeniS) : "") + '" placeholder="Yazın" onchange="zamFiyatYaz(\'' + b + '\',this)"></label><span>Fark<strong>' + (zamOran(zamYuzde(x.yeniS, x.eskiS)) || "–") + '</strong></span></div>' +
    '<small>Alış ' + zamPara(x.eskiA) + " → <b>" + zamPara(x.yeniA) + "</b>" + zamOran(zamYuzde(x.yeniA, x.eskiA)) + " KDV hariç" + (x.yeniA ? "<br>Kâr: şimdi " + kar[0] + " · satış değişmezse " + kar[1] + " · yeni fiyatla <b>" + kar[2] + "</b>" : "") + (x.koruyan && x.koruyan > x.eskiS ? "<br>Eski kârın için satış: " + zamPara(x.koruyan) : "") + '</small></div>';
}
const ZAM_GRUP = [["etiket", "🏷️ Etiket basılacak"], ["satilmamis", "😴 Kayıtlı ama 3 aydır satılmamış"], ["ayni", "✅ Satış fiyatın zaten aynı ya da daha yüksek"]];
function zamCiz() {
  if (!zam || !$("zamIcerik")) return;
  const subeler_ = tumSube() ? '<div class="tabs iki-sekme">' + SUBE_IDLERI.map(id => '<button type="button" class="' + (id === zamSube ? "active" : "") + '" onclick="zamSubeSec(\'' + id + '\')">' + esc(subeAdi(id)) + '</button>').join("") + '</div>' : "";
  const dosya = zam.dosyalar.map((d, i) => { const sec = (k, ad) => '<label>' + ad + '<select onchange="zamKolon(' + i + ',\'' + k + '\',+this.value)"><option value="-1">Yok</option>' + d.kolonlar.map((c, j) => '<option value="' + j + '"' + (d[k] === j ? " selected" : "") + '>' + esc(c) + '</option>').join("") + '</select></label>';
    return '<div class="zam-dosya"><div><b>📄 ' + esc(d.ad) + '</b><small>' + d.satirlar.length + " ürün" + (d.gecerli ? " · geçerlilik " + esc(d.gecerli) : "") + (d.barkodsuz.length ? " · barkodu yazılmamış " + d.barkodsuz.length + " ürün alınmadı: " + esc(d.barkodsuz.slice(0, 3).join(", ")) : "") + '</small></div><button type="button" class="btn-del" onclick="zamDosyaKaldir(' + i + ')">Kaldır</button><details><summary>Fiyat sütunları: alış “' + esc(d.kolonlar[d.aK] || "yok") + '”, satış “' + esc(d.kolonlar[d.sK] || "yok") + '”</summary>' + sec("aK", "Alış fiyatı sütunu (KDV hariç)") + sec("sK", "Raf / satış fiyatı sütunu") + '</details></div>'; }).join("");
  if (!zam.dosyalar.length) { $("zamIcerik").innerHTML = '<div class="not">Henüz liste yüklenmedi. Toptancının gönderdiği PDF ya da Excel fiyat listesini seçin; birden çok dosya seçebilirsiniz.</div>'; return; }
  if (!zamVeri) { $("zamIcerik").innerHTML = dosya + '<div class="not">⏳ Kayıtlı fiyatlar ve satışlar okunuyor…</div>'; return; }
  const h = zamHesapla(), secili = h.l.filter(x => x.sec).length, kutu = zamCokluSil;
  $("zamIcerik").innerHTML = dosya + subeler_ +
    '<div class="liste-durum kendi"><b>' + h.toplam + " üründen " + (h.l.length + h.silinen) + " tanesi " + esc(subeAdi(zamSube)) + " şubesinde kayıtlı</b><span>" + (h.ozet ? "Satışlar " + gunYaz(h.ozet.bas) + " – " + gunYaz(h.ozet.son) + " arası." : "⚠️ Bu şubenin hareket listesi yüklenmemiş: satılmayan ürünler ayrılamadı, hepsi etiket bölümünde.") + '</span></div>' +
    '<div class="zam-ayar"><label>Toptancı iskonton (%)<input type="text" id="zamIsk" inputmode="text" autocomplete="off" placeholder="Örn: 10 ya da 5-3" value="' + esc(zam.isk) + '" onchange="zamIskonto(this)"></label>' + (h.tahmin && !zam.isk ? '<button type="button" class="btn-inline btn-gray" onclick="zamIskonto({value:\'' + String(h.tahmin).replace(".", ",") + '\'})">Alışların listeden %' + sayiYaz(h.tahmin) + ' düşük. İskonto olarak kullan</button>' : "") + '</div>' +
    '<div class="row zam-islem">' + (kutu ? '<button type="button" class="btn btn-danger" id="zamTopluSil"' + (kutu.size ? "" : " disabled") + ' onclick="zamTopluSilOnayla()">🗑️ Seçilen ' + kutu.size + ' satırı sil</button><button type="button" class="btn btn-gray" onclick="zamCokluSec()">Vazgeç</button>' : '<button type="button" class="btn btn-gray" onclick="zamCokluSec()">☑️ Çoklu sil</button>' + (zam.silinen.length ? '<button type="button" class="btn btn-gray" onclick="zamGeriAl()">↩️ Geri al (' + h.silinen + ' silindi)</button>' : "")) + '</div>' +
    ZAM_GRUP.map(([g, ad]) => { const l = h.l.filter(x => x.grup === g), acik = zamAcikGrup.has(g); return '<details class="zam-grup" data-g="' + g + '"' + (acik ? " open" : "") + '><summary>' + ad + ' <b>' + l.length + '</b></summary>' + (acik ? l.map(zamSatirHtml).join("") || '<div class="not">Bu bölümde ürün yok.</div>' : "") + '</details>'; }).join("") +
    (h.yok.length ? '<details class="zam-grup" data-g="yok"' + (zamAcikGrup.has("yok") ? " open" : "") + '><summary>🚫 ' + esc(subeAdi(zamSube)) + " şubesinde kaydı yok, etikete girmez <b>" + h.yok.length + '</b></summary><div class="zam-yok">' + h.yok.map(x => esc(x.ad) + ' <small>' + esc(x.b) + (x.kutu ? " · kutu/koli barkodu kayıtlı" : "") + '</small>').join("<br>") + '</div></details>' : "") +
    '<div class="zam-alt"><button type="button" class="btn btn-success" id="btnZamEtiket" onclick="zamEtiketIndir()"' + (secili ? "" : " disabled") + '>🏷️ ' + esc(subeAdi(zamSube)) + ": " + secili + ' ürünün etiket Excel\'i</button></div>' +
    '<button type="button" class="btn btn-info" onclick="zamAnalizIndir()">📊 Analiz Excel\'i</button><label class="izin-satir"><input type="checkbox"' + (zam.alisYaz ? " checked" : "") + ' onchange="zam.alisYaz=this.checked;zamYaz()"> Etiket Excel\'ine yeni alış fiyatını da yaz (işaretlenmezse şimdiki alışın kalır)</label>';
  $("zamIcerik").querySelectorAll("details.zam-grup").forEach(d => d.addEventListener("toggle", () => { const g = d.dataset.g; if (d.open === zamAcikGrup.has(g)) return; d.open ? zamAcikGrup.add(g) : zamAcikGrup.delete(g); if (d.open && g !== "yok") zamCiz(); }));
}
function zamSubeSec(id) { zamSube = id; zamCokluSil = null; zamCiz(); }
function zamKolon(i, k, v) { const d = zam.dosyalar[i]; d[k] = v; if (k === "aK") d.aKdvli = v >= 0 && /dahil|kdv li|kdvli/.test(aramaSade(d.kolonlar[v])) && !/haric/.test(aramaSade(d.kolonlar[v])); zamYaz(); zamCiz(); }
function zamIskonto(e) {
  if (iskontoCoz(e.value) === null) { alert("İskonto anlaşılmadı. Örnek: 10 ya da 5-3"); zamCiz(); return; }
  zam.isk = String(e.value).trim(); zamYaz(); zamCiz();
}
function zamFiyatYaz(b, e) {
  const v = alisSayi(e.value);
  if (e.value.trim() && !(v > 0)) { alert("Fiyat anlaşılmadı. Örnek: 99,95"); zamCiz(); return; }
  if (v > 0) { zam.fiyat[b] = v; zam.sec[zamSube + "|" + b] = true; } else { delete zam.fiyat[b]; delete zam.sec[zamSube + "|" + b]; }   // silinirse listedeki fiyata döner
  zamYaz(); zamCiz();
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
  if (!l.length) { alert("Etikete girecek ürün işaretlenmemiş."); return; }
  zamExcel([STOK_BASLIKLARI].concat(l.map(x => stokSatiri(x.k, x.ad, Object.assign({}, x.f, { s: zamIki(x.yeniS) }, zam.alisYaz && x.yeniA ? { a: zamIki(x.yeniA) } : {}), true))), STOK_GENISLIK, "Etiket", zamDosyaAdi("Zam_Etiket"), l.length + " ürün, hepsi ETİKET işaretli. Satış fiyatları yeni, alış fiyatları " + (zam.alisYaz ? "yeni liste fiyatı (KDV hariç)." : "şimdiki alışın."));
}
function zamAnalizIndir() {
  if (!window.XLSX) { alert("Excel kütüphanesi yüklenemedi."); return; }
  const l = zamHesapla().l, ad = Object.fromEntries(ZAM_GRUP.map(([g, a]) => [g, a.replace(/^\S+ /, "")])), y = v => v === null ? "" : v;
  zamExcel([["Barkod", "Ürün Adı", "Durum", "Etiket", "Eski Satış", "Yeni Satış", "Satış Farkı %", "Eski Alış", "Yeni Alış", "Alış Farkı %", "Kar % Şimdi", "Kar % Satış Değişmezse", "Kar % Yeni Fiyatla", "Eski Kar İçin Satış", "1 Ay Satış", "3 Ay Satış", "Not"]].concat(l.map(x => [x.k, buyukAd(x.ad), ad[x.grup], x.sec ? "EVET" : "", y(x.eskiS), zamIki(x.yeniS), y(zamYuzde(x.yeniS, x.eskiS)), y(x.eskiA), zamIki(x.yeniA), y(zamYuzde(x.yeniA, x.eskiA)), ...x.kar, zamIki(x.koruyan), x.s ? x.s[0] : "", x.s ? x.s[1] : "", x.not])),
    [16, 40, 34, 8, 11, 11, 12, 11, 11, 12, 12, 20, 17, 18, 10, 10, 40], "Zam Analizi", zamDosyaAdi("Zam_Analizi"), l.length + " kayıtlı ürünün eski ve yeni fiyatı, kârı ve satışı. Alışlar KDV hariç.");
}
function zamSifirla() { zam = zamVeri = zamCokluSil = null; zamSube = ""; if ($("zamIcerik")) $("zamIcerik").innerHTML = ""; }
if (typeof module !== "undefined") module.exports = { zamKod, zamTutar, zamPdfSatirlari, zamExcelSatirlari, zamTablo };
