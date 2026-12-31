/* ALIŞ FİYATI (yalnız yönetici): tedarikçi faturasındaki koli ya da adet fiyatı ve iskonto yazılır, adet başı net alış (KDV hariç) burada hesaplanır.
   Excel'e yalnız sonuç, düz rakam olarak gider: stok programı formüllü hücreyi okumuyor.
   Firestore: fiyatKovalari/alis_<fatura> → {alis: {barkod: [fiyat, kolideki adet (0: fiyat bir adedin), "5-5", eski alış (null: yoktu), yeni satış (0: yazılmadı), o andaki satış]}}; fiyatKovalari/alis_koli → {koli: {barkod: adet}} son girilen koli içi adetler.
   Personel bu koleksiyonu okuyamaz. */
const alisBelge = id => db.collection("fiyatKovalari").doc("alis_" + id);
const alisBellek = new Map();   // fatura → {barkod: [fiyat, koli, iskonto]}
let alisKoli = null, alisAcik = null;   // alisAcik: {id, l: [{b, ad, adet, kg, kdv, eski, f, k, n, i}], ilk}

function iskontoCoz(v) {   // "5-5", "1,5-4,5", "%8" → [5, 5]; anlaşılmazsa null
  const t = String(v == null ? "" : v).replace(/[%\s]+/g, " ").trim();
  if (!t) return [];
  if (/[^\d.,+\-\/ ]/.test(t)) return null;
  const l = t.split(/[^\d.,]+/).filter(Boolean).map(x => Number(x.replace(",", ".")));
  return l.length <= 5 && l.every(x => x >= 0 && x < 100) ? l : null;
}
// Türkçe yazılış: 2.394,60 · 760,38 · 2.394 (iki bin üç yüz doksan dört) · 760.38
const alisSayi = v => { const t = String(v == null ? "" : v).trim(); return fiyatCoz(/^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t); };
function netAlis(fiyat, koli, iskonto) {   // yuvarlanmamış adet fiyatı; hesaplanamazsa null
  const i = iskontoCoz(iskonto);
  return !(fiyat > 0) || !i || !(koli >= 0) ? null : i.reduce((n, x) => n * (1 - x / 100), fiyat / (koli || 1));
}
// Fiyat yazıldığı andaki eski alış saklanır: sonradan yeni stok listesi yüklenince eski fiyat kaybolmasın. Önceden yazılmış kayıtta listedeki fiyat.
const eskiAlis = (g, fy) => g && g.length > 3 ? (g[3] === null ? undefined : g[3]) : fy ? fy.a : undefined;
// Faturada satış fiyatı değiştirildi mi. Yeni fiyat fiyat listesine de yazılır, Excel'deki satış oradan gelir.
const satisDegisti = g => !!g && g[4] > 0 && g[4] !== g[5];
const dortHane = n => Math.round(n * 1e4 + 1e-6) / 1e4;

async function alisOku(id) {   // faturaya girilmiş fiyatlar
  if (!alisBellek.has(id)) { const d = await alisBelge(id).get(); alisBellek.set(id, (d.exists && d.data().alis) || {}); }
  return alisBellek.get(id);
}
async function alislariOku(kimlikler) {   // → {fatura: girilenler}
  if (kimlikler.length > 40) {   // çok faturada tek tek sormak yerine yalnız fiyat yazılmış olanlar okunur
    const o = {}, k = firebase.firestore.FieldPath.documentId();
    (await db.collection("fiyatKovalari").where(k, ">=", "alis_").where(k, "<", "alis_~").get()).forEach(d => { o[d.id.slice(5)] = d.data().alis || {}; });
    return o;
  }
  return Object.fromEntries(await Promise.all(kimlikler.map(async id => { alisBellek.delete(id); return [id, await alisOku(id)]; })));
}
/* Faturanın fiyat haritası: listedeki fiyatlar + bu faturaya girilen net alışlar */
function alisUygula(fiyatlar, giris) {
  if (!giris || !Object.keys(giris).length) return fiyatlar;
  const o = Object.create(fiyatlar);
  for (const b in giris) {
    const n = netAlis(...giris[b]), fy = fiyatlar[b] || fiyatlar[barkodCoz(b)], e = eskiAlis(giris[b], fy);
    if (n !== null) o[b] = Object.assign({}, fy, { a: dortHane(n), eskiA: e === undefined ? "" : e });   // eskiA: Excel'deki "Eski Alış" (f.e başka: etiket günü)
    if (satisDegisti(giris[b])) o[b] = Object.assign({}, o[b], { etiket: true });   // Excel'de Özelkod-1 = ETIKET
  }
  return o;
}

/* ---------- SEÇİLEN FATURALARA SIRAYLA FİYAT ---------- */
let alisSira = null;   // {ids: [fatura], i: açık olan}
async function alisSiraBaslat(ids) { alisSira = { ids, i: 0 }; await alisSiraAc(); }
async function alisSiraAc() {
  const s = alisSira;
  while (s && s.i < s.ids.length && !(tumFaturalar[s.ids[s.i]] || {}).kalemler) s.i++;   // bu arada silinmiş fatura
  if (!s || s.i >= s.ids.length) { alisSira = null; return; }
  await alisGirAc(s.ids[s.i], true);
}
function alisDugmeleri() {
  const s = alisSira, son = !s || s.i === s.ids.length - 1;
  $("btnAlisExcel").innerText = !s ? "📊 Kaydet ve Excel indir" : "📊 Kaydet, seçilen " + s.ids.length + " faturayı Excel indir";
  $("btnAlisKaydet").innerText = !s || son ? "💾 Yalnız kaydet" : "💾 Kaydet, sıradaki fatura ➜";
}

/* ---------- GİRİŞ PENCERESİ ---------- */
async function alisGirAc(ozelId, siradan) {
  if (!siradan) alisSira = null;
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  const id = ozelId || $("faturaSecici").value, f = tumFaturalar[id];
  if (!f || !(f.kalemler || []).length) { alert("Önce faturayı seçin."); return; }
  uyari("⏳ Fiyatlar getiriliyor…", false, 15000);
  try {
    alisBellek.delete(id);
    const [giris, liste] = await Promise.all([alisOku(id), fiyatlariOku(subeListeId(faturaSubeId(f))).catch(() => ({})),
      alisKoli || alisBelge("koli").get().then(d => { alisKoli = (d.exists && d.data().koli) || {}; }, () => { alisKoli = {}; })]);
    $("okunduUyari").style.display = "none";
    alisAcik = { id, liste, l: f.kalemler.map(k => {
      const g = giris[k.barkod], fy = liste[k.barkod] || liste[barkodCoz(k.barkod)] || {}, ad = kalemAdi(k, faturaSubeId(f)), kg = kalemKg(k), koli = kg ? 0 : alisKoli[k.barkod] || 0;
      return { b: k.barkod, sira: k.sira, ad: ad || "Adsız ürün", adet: +k.adet || 0, kg, kdv: excelBilgisi(ad, fy, k.barkod).kdv, eski: eskiAlis(g, fy), liste: fy.a, f: g ? sayiYaz4(g[0]) : "", k: g ? g[1] > 0 : koli > 0, n: g ? g[1] || koli || "" : koli || "", i: g ? g[2] : "", satis: fy.s, yeniS: "" };
    }) };
    alisAcik.ilk = alisIz();
    $("alisBaslik").innerText = "💰 " + (f.baslik || "Fatura") + (alisSira ? " (" + (alisSira.i + 1) + " / " + alisSira.ids.length + ")" : "");
    alisDugmeleri();
    $("alisListe").innerHTML = alisAcik.l.map((x, i) => '<div class="alis-satir" id="alis' + i + '"><div class="alis-ad">' + alisAdHtml(x, i) + '</div>' +
      '<label>Fatura fiyatı<input data-i="' + i + '" data-a="f" inputmode="decimal" autocomplete="off" placeholder="0,00" value="' + esc(x.f) + '" oninput="alisYaz(this)" onkeydown="alisTus(event)"></label>' +
      '<div class="alis-birim" role="group" aria-label="Fiyat birimi">' + (x.kg ? '<span class="not">KG fiyatı</span>' : '<button type="button" onclick="alisBirim(' + i + ',false)">Adet</button><button type="button" onclick="alisBirim(' + i + ',true)">Koli</button>') + '</div>' +
      '<label class="alis-koli">Kolide kaç adet<input data-i="' + i + '" data-a="n" inputmode="numeric" autocomplete="off" placeholder="12" value="' + esc(x.n) + '" oninput="alisYaz(this)" onkeydown="alisTus(event)"></label>' +
      '<label>İskonto %<input data-i="' + i + '" data-a="i" inputmode="text" autocomplete="off" placeholder="5 ya da 5-5" value="' + esc(x.i) + '" oninput="alisYaz(this)" onkeydown="alisTus(event)"></label>' +
      '<label>Satış fiyatı<input data-i="' + i + '" data-a="yeniS" inputmode="decimal" autocomplete="off" placeholder="' + (x.satis > 0 ? sayiYaz4(x.satis) : "yok") + '" value="" oninput="alisYaz(this)" onkeydown="alisTus(event)"></label>' +
      '<div class="alis-net" role="status"></div></div>').join("");
    alisAcik.l.forEach((_, i) => alisSatirCiz(i));
    alisToplamCiz();
    $("alisModal").style.display = "flex";
    $("alisModal").scrollTop = 0;
  } catch (e) { $("okunduUyari").style.display = "none"; alisAcik = null; alert("Fiyatlar getirilemedi: " + hataMetni(e)); }
}
const alisAdHtml = (x, i) => '<b>' + esc(x.sira || i + 1) + ". " + esc(x.ad) + '</b><span>' + esc(barkodGoster(x.b)) + " · " + sayiYaz(x.adet) + (x.kg ? " KG" : " adet") + '</span><button type="button" class="alis-duzelt" onclick="alisDuzeltAc(' + i + ')">✏️ Ad / barkod düzelt</button>';

/* ---------- AD VE BARKOD DÜZELTME (fiyat penceresinde) ----------
   Hemen faturaya yazılır; miktar, tarih ve yazılmış fiyatlar aynı kalır. İstenirse şubenin ürün listesi de düzeltilir. */
function alisDuzeltAc(i) {
  const x = alisAcik.l[i], f = tumFaturalar[alisAcik.id], var_ = !!subeUrunAdi(x.b, faturaSubeId(f)), bz = String(x.b).startsWith("BZ-");
  $("alis" + i).querySelector(".alis-ad").innerHTML = '<label>Ürün adı<input data-d="ad" maxlength="120" autocomplete="off" value="' + esc(x.ad === "Adsız ürün" ? "" : x.ad) + '"></label>' +
    '<label>Barkod<input data-d="b" inputmode="numeric" maxlength="64" autocomplete="off" placeholder="' + (bz ? "Barkodsuz" : "") + '" value="' + esc(bz ? "" : x.b) + '"></label>' +
    '<label class="izin-satir"><input type="checkbox" data-d="liste"> ' + esc(subeAdi(faturaSubeId(f))) + (var_ ? " ürün listesinde adını da düzelt" : " ürün listesine de ekle") + '</label>' +
    '<div class="alis-duzelt-dugme"><button type="button" class="btn-inline btn-success" onclick="alisDuzeltKaydet(' + i + ')">✅ Düzelt</button><button type="button" class="btn-inline btn-gray" onclick="alisDuzeltKapat(' + i + ')">Vazgeç</button></div>';
  const g = $("alis" + i).querySelector('[data-d="ad"]'); g.focus(); g.select();
}
function alisDuzeltKapat(i) { $("alis" + i).querySelector(".alis-ad").innerHTML = alisAdHtml(alisAcik.l[i], i); }
let alisDuzeltiliyor = false;
async function alisDuzeltKaydet(i) {
  if (!alisAcik || alisDuzeltiliyor || alisKaydediliyor) return;
  const pencere = alisAcik, { id, l, liste } = pencere, x = l[i], f = tumFaturalar[id], sube = faturaSubeId(f), k = $("alis" + i), al = d => k.querySelector('[data-d="' + d + '"]');
  const yazilan = barkodTemizle(al("b").value), eskiB = x.b, b = !yazilan ? eskiB : subeListeId(sube) === urunListeId ? barkodCoz(yazilan) : yazilan, listedeki = subeUrunAdi(b, sube), listeye = al("liste").checked;
  let ad = urunAdiSade(al("ad").value);
  if (!gecerliBarkod(b)) { alert("Geçerli bir barkod girin (boşluk veya / içeremez, en fazla 64 karakter)."); al("b").focus(); return; }
  const cift = l.findIndex((y, j) => j !== i && y.b === b);
  if (cift >= 0) { alert(b + " barkodu bu faturada zaten #" + (l[cift].sira || cift + 1) + " sırada: " + l[cift].ad + "\nİki satırı birleştirmek için faturayı ✏️ Düzenle ile açın."); al("b").focus(); return; }
  if (b !== eskiB && listedeki && ad === urunAdiSade(x.ad)) ad = listedeki;   // yalnız barkod düzeltildi: adı yeni barkodun ürününden gelir
  if (ad.length < 2) { alert("Ürünün adını yazın."); al("ad").focus(); return; }
  if (b === eskiB && ad === x.ad && !listeye) { alisDuzeltKapat(i); return; }
  alisDuzeltiliyor = true;
  k.querySelectorAll(".alis-ad button").forEach(d => { d.disabled = true; });
  try {
    const ref = db.collection("invoices").doc(id), fRef = alisBelge(id), yeniF = liste[b] || liste[barkodCoz(b)] || {};
    let kalemler = null, giris = null;
    await db.runTransaction(async t => {
      const s = await t.get(ref), g = b === eskiB ? null : await t.get(fRef);
      kalemler = (s.exists && s.data().kalemler || []).map(y => Object.assign({}, y));
      const y = kalemler.find(q => q.barkod === eskiB && String(q.sira) === String(x.sira)) || kalemler.find(q => q.barkod === eskiB);
      if (!y || (b !== eskiB && kalemler.some(q => q.barkod === b))) throw new Error("Fatura bu arada değişmiş. Pencereyi kapatıp yeniden açın.");
      y.barkod = b; y.urun = ad;
      if (listedeki) delete y.kayitsiz; else y.kayitsiz = true;
      t.update(ref, { kalemler });
      giris = g && g.exists ? Object.assign({}, g.data().alis) : null;
      if (giris && giris[eskiB]) {   // kaydedilmiş alış fiyatı yeni barkoda taşınır; eski alış yeni ürününkidir
        const v = giris[eskiB]; delete giris[eskiB];
        giris[b] = [v[0], v[1], v[2], yeniF.a === undefined ? null : yeniF.a, 0, 0];
        t.set(fRef, { alis: giris, t: Date.now() });
      }
    });
    f.kalemler = kalemler;   // canlı dinleyici gelmeden indirilen Excel de düzeltilmiş olsun
    if (tumFaturalar[id]) tumFaturalar[id].kalemler = kalemler;
    if (giris) alisBellek.set(id, giris);
    islemKaydet("fatura_duzenle", "'" + (f.baslik || "") + "' — #" + x.sira + " " + x.ad + " (" + eskiB + ") → " + ad + " (" + b + ")", id, sube);
    if (b !== eskiB) Object.assign(x, { b, eski: yeniF.a, liste: yeniF.a, satis: yeniF.s });
    x.ad = ad; x.kdv = excelBilgisi(ad, yeniF, b).kdv;
    let not = "";
    if (listeye && listedeki !== ad) {
      try { if (!await urunSubesiAyarla(sube)) throw new Error("Ürün listesi açılamadı."); await urunleriBirlestir({ [b]: ad }, "urun_ekle", b + " — " + ad); not = " Ürün listesi de güncellendi."; }
      catch (e) { alert("Fatura düzeltildi ama ürün listesi güncellenemedi: " + hataMetni(e)); }
    }
    uyari("✅ Düzeltildi: " + ad + "." + not, false, 3000);
    if (alisAcik !== pencere) return;
    alisDuzeltKapat(i);
    k.querySelector('[data-a="yeniS"]').placeholder = x.satis > 0 ? sayiYaz4(x.satis) : "yok";
    alisSatirCiz(i); alisToplamCiz();
  } catch (e) { alert("Düzeltilemedi: " + hataMetni(e)); k.querySelectorAll(".alis-ad button").forEach(d => { d.disabled = false; }); }
  finally { alisDuzeltiliyor = false; }
}
const sayiYaz4 = n => (+n).toLocaleString("tr-TR", { maximumFractionDigits: 4, useGrouping: false });
const paraYaz = n => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const alisIz = () => JSON.stringify(alisAcik.l.map(x => [x.f, x.k ? x.n : 0, x.i, x.yeniS]).filter(x => String(x[0]).trim() || String(x[3]).trim()));
function yeniSatis(x) {   // yazılan satış fiyatı; boş ya da eskisiyle aynıysa 0, anlaşılmazsa null
  if (!String(x.yeniS).trim()) return 0;
  const n = alisSayi(x.yeniS);
  return !(n > 0) || /[^\d.,\s₺]/.test(x.yeniS) ? null : n === x.satis ? 0 : n;
}
function alisSonuc(x) {   // → {bos} | {hata} | {fiyat, koli, net}
  if (yeniSatis(x) === null) return { hata: "Satış fiyatı anlaşılmadı" };
  if (!String(x.f).trim()) return { bos: true };
  const fiyat = alisSayi(x.f), koli = x.k ? (/^\d{1,4}$/.test(String(x.n).trim()) ? +x.n : 0) : 0;
  if (!(fiyat > 0) || /[^\d.,\s₺]/.test(x.f)) return { hata: "Fiyat anlaşılmadı" };
  if (x.k && !koli) return { hata: "Kolide kaç adet olduğunu yazın" };
  if (!iskontoCoz(x.i)) return { hata: "İskonto anlaşılmadı. Örnek: 5-5" };
  return { fiyat, koli, net: netAlis(fiyat, koli, x.i) };
}
function alisSatirCiz(i) {
  const x = alisAcik.l[i], k = $("alis" + i), r = alisSonuc(x), n = k.querySelector(".alis-net");
  k.classList.toggle("koli", !!x.k); k.classList.toggle("tamam", !!r.net); k.classList.toggle("hatali", !!r.hata);
  k.querySelectorAll(".alis-birim button").forEach((b, j) => { b.classList.toggle("active", !!j === !!x.k); b.setAttribute("aria-pressed", !!j === !!x.k); });
  const fark = r.net && x.eski > 0 ? (r.net / x.eski - 1) * 100 : 0;
  n.innerHTML = r.hata ? "⚠️ " + r.hata : r.net ? "Net alış <b>" + paraYaz(r.net) + " TL</b> · " + sayiYaz(x.adet) + (x.kg ? " KG" : " adet") + " = " + paraYaz(r.net * x.adet) + " TL" +
    (x.eski > 0 ? '<span class="' + (fark >= 0.5 ? "artti" : fark <= -0.5 ? "dustu" : "") + '">Eski alış ' + paraYaz(x.eski) + (Math.abs(fark) >= 0.5 ? (fark > 0 ? " · ▲ %" : " · ▼ %") + sayiYaz(Math.round(Math.abs(fark) * 10) / 10) : "") + '</span>' : "") :
    (x.liste > 0 ? "Yazılmazsa eski alış kalır: " + paraYaz(x.liste) + " TL" : "Listede alış fiyatı yok");
  if (!r.hata) n.innerHTML += karYazisi(x, r);
}
// "Kâr %18,81 · satış 120 → 125 TL, etiketlenecek"
function karYazisi(x, r) {
  const s = yeniSatis(x), kar = r.hata ? "" : karHesapla({ a: r.net || x.liste, s: s || x.satis }, x.kdv)[1];
  return (kar === "" ? "" : '<span class="' + (kar < 0 ? "artti" : "") + '">Kâr %' + sayiYaz(kar) + " (KDV dahil)</span>") + (s ? '<span>🏷️ Satış ' + (x.satis > 0 ? paraYaz(x.satis) + " → " : "") + paraYaz(s) + " TL, etiketlenecek</span>" : "");
}
function alisToplamCiz() {   // kâğıttaki "Net Tutar" ve "Toplam Tutar" ile karşılaştırmak için
  const l = alisAcik.l.map(x => [x, alisSonuc(x)]), dolu = l.filter(([, r]) => r.net), net = dolu.reduce((n, [x, r]) => n + r.net * x.adet, 0), hata = l.filter(([, r]) => r.hata).length;
  const kdvli = dolu.every(([x]) => typeof x.kdv === "number") ? dolu.reduce((n, [x, r]) => n + r.net * x.adet * (1 + x.kdv / 100), 0) : null;
  $("alisToplam").innerHTML = '<div><b>' + dolu.length + " / " + l.length + '</b> ürünün fiyatı yazıldı' + (hata ? ' · <span class="artti">' + hata + " satırda eksik var</span>" : "") + '</div>' + (dolu.length ? '<div>Net tutar <b>' + paraYaz(net) + ' TL</b>' + (kdvli !== null ? ' · KDV dahil <b>' + paraYaz(kdvli) + ' TL</b>' : "") + '</div>' : "");
}
function alisYaz(e) { const i = +e.dataset.i; alisAcik.l[i][e.dataset.a] = e.value; alisSatirCiz(i); alisToplamCiz(); }
function alisBirim(i, koli) { alisAcik.l[i].k = koli; alisSatirCiz(i); alisToplamCiz(); if (koli && !alisAcik.l[i].n) $("alis" + i).querySelector('[data-a="n"]').focus(); }
function alisTus(ev) {   // Enter: sıradaki kutu; K: koli, A: adet (fiyat ve adet kutularında)
  const e = ev.target, i = +e.dataset.i;
  if (/^[ka]$/i.test(ev.key) && e.dataset.a !== "i" && !ev.ctrlKey && !ev.metaKey && !alisAcik.l[i].kg) { ev.preventDefault(); alisBirim(i, /k/i.test(ev.key)); return; }
  if (ev.key !== "Enter") return;
  ev.preventDefault();
  const l = Array.from($("alisListe").querySelectorAll("input")).filter(x => x.offsetHeight && x.dataset.a), s = l[l.indexOf(e) + 1];
  if (s) { s.focus(); s.select(); } else $("btnAlisExcel").focus();
}
function alisKapat(zorla) {
  if (alisAcik && !zorla && alisIz() !== alisAcik.ilk && !confirm("Yazdığınız fiyatlar kaydedilmedi. Kapatılsın mı?")) return;
  if (!zorla) alisSira = null;
  alisAcik = null; $("alisModal").style.display = "none"; $("alisListe").innerHTML = "";
}
let alisKaydediliyor = false;
async function alisKaydet(excel) {
  if (!alisAcik || alisKaydediliyor) return;
  if (alisDuzeltiliyor || $("alisListe").querySelector("[data-d]")) { alert("Önce ad / barkod düzeltmesini bitirin: ✅ Düzelt ya da Vazgeç."); const a = $("alisListe").querySelector("[data-d]"); if (a) a.scrollIntoView({ block: "center" }); return; }
  const { id, l, liste } = alisAcik, hata = l.findIndex(x => alisSonuc(x).hata);
  if (hata >= 0) { const k = $("alis" + hata); k.scrollIntoView({ block: "center" }); alert((l[hata].sira || hata + 1) + ". satır: " + alisSonuc(l[hata]).hata); return; }
  const alis = {}, koli = {}, satis = {}, onceki = alisBellek.get(id) || {}, f = tumFaturalar[id], listeId = subeListeId(faturaSubeId(f || {}));
  l.forEach(x => { const r = alisSonuc(x), s = yeniSatis(x), g = onceki[x.b] || [];
    const sat = s ? [s, g[5] > 0 ? g[5] : x.satis || 0] : [g[4] || 0, g[5] || 0];   // önceki değişiklik etiketli kalır
    if (s) satis[liste[x.b] ? x.b : barkodCoz(x.b)] = s;
    if (r.net || sat[0]) alis[x.b] = [r.net ? r.fiyat : 0, r.net ? r.koli : 0, r.net ? String(x.i).trim() : "", x.eski === undefined ? null : x.eski].concat(sat);
    if (r.net) { if (!x.kg && (alisKoli[x.b] || 0) !== r.koli) koli[x.b] = r.koli; } });
  let sonra = null;
  alisKaydediliyor = $("btnAlisKaydet").disabled = $("btnAlisExcel").disabled = true;
  try {
    if (alisIz() !== alisAcik.ilk) {
      const w = db.batch();
      w.set(alisBelge(id), { alis, t: Date.now() });
      if (Object.keys(koli).length) w.set(alisBelge("koli"), { koli }, { merge: true });
      // Yeni satış fiyatı şubenin fiyat listesine de yazılır: sonraki Excel'ler eski fiyatı geri getirmesin
      const kova = {}, gun = tarihYmd(new Date());
      for (const b in satis) { const k = urunKovaId(b); (kova[k] = kova[k] || {})[b] = { s: satis[b], e: gun }; }
      for (const k in kova) w.set(db.collection("fiyatKovalari").doc(listeBelgeId(k, listeId)), { fiyat: kova[k], updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
      await w.commit();
      alisBellek.set(id, alis); Object.assign(alisKoli, koli);
      for (const b in satis) liste[b] = Object.assign({}, liste[b], { s: satis[b], e: gun });   // Excel az önce okunan listeyle hazırlanır
    }
    alisKapat(true);
    uyari("💾 " + Object.values(alis).filter(g => g[0]).length + " ürünün alış fiyatı kaydedildi" + (Object.keys(satis).length ? "\n🏷️ " + Object.keys(satis).length + " ürünün satış fiyatı değişti" : ""), false, 3500);
    const s = alisSira;
    if (s && excel) { alisSira = null; await seciliExcelIndir(s.ids); }
    else if (s) { s.i++; if (s.i < s.ids.length) sonra = alisSiraAc; else alisSira = null; }
    else if (excel) await excelIndir(id, liste);
  } catch (e) { alert("Kaydedilemedi: " + hataMetni(e) + "\nYazdıklarınız ekranda duruyor."); }
  finally { alisKaydediliyor = $("btnAlisKaydet").disabled = $("btnAlisExcel").disabled = false; }
  if (sonra) await sonra();
}
function alisSifirla() { alisBellek.clear(); alisKoli = alisAcik = alisSira = null; if ($("alisModal")) { $("alisModal").style.display = "none"; $("alisListe").innerHTML = ""; } }   // oturum değişince
