/* ALIŞ FİYATI (yalnız yönetici): tedarikçi faturasındaki koli ya da adet fiyatı ve iskonto yazılır, adet başı net alış (KDV hariç) burada hesaplanır.
   Excel'e yalnız sonuç, düz rakam olarak gider: stok programı formüllü hücreyi okumuyor.
   Firestore: fiyatKovalari/alis_<fatura> → {alis: {barkod: [fiyat, kolideki adet (0: fiyat bir adedin), "5-5", eski alış (null: yoktu), yeni satış (0: yazılmadı), o andaki satış, KDV dahil yazıldıysa yazılan fiyat, ayrılan oran]}} (ilk sayı hep KDV hariçtir); fiyatKovalari/alis_koli → {koli: {barkod: adet}} son girilen koli içi adetler.
   KDV: seçilen oran şubenin fiyat listesine yazılır (fiyatKovalari/<şube>_kNN → fiyat.<barkod>.kd), ürünün bütün Excel ve XML'lerinde o kullanılır.
   Personel bu koleksiyonu okuyamaz. */
const alisBelge = id => db.collection("fiyatKovalari").doc("alis_" + id);
const alisBellek = new Map();   // fatura → {barkod: [fiyat, koli, iskonto]}
let alisKoli = null, alisAcik = null;   // alisAcik: {idler: [açık faturalar], l: [{fid: fatura, lid: ürün listesi, ls: listedeki fiyatlar, b, ad, adet, kg, kdv, eski, f, k, n, i, iz: açılıştaki yazılanlar, cop: çöpe atıldıysa kaydı, d: fiyat KDV dahil yazıldı (KDV ayrılır), f0: açılıştaki fiyat}]}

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

/* ---------- GİRİŞ PENCERESİ ----------
   Tek fatura ya da işaretlenen bütün faturalar aynı pencerede; her faturanın kendi başlığı ve toplamı vardır, hepsi birlikte kaydedilir. */
const ALIS_COK = 40;   // bir pencerede en fazla fatura
async function alisGirAc(ozel) {   // ozel: fatura ya da faturaların listesi; verilmezse kutuda seçili olan
  if (!aktifKullanici || aktifKullanici.rol !== "admin") return;
  const fl = [].concat(ozel || $("faturaSecici").value).map(id => [id, tumFaturalar[id]]).filter(([, f]) => f && (f.kalemler || []).length), cok = fl.length > 1;
  if (!fl.length) { alert("Önce faturayı seçin."); return; }
  if (fl.length > ALIS_COK) { alert("Bir seferde en fazla " + ALIS_COK + " faturaya fiyat girilir. " + fl.length + " fatura işaretli, kalanını sonra seçin."); return; }
  uyari("⏳ Fiyatlar getiriliyor…", false, 15000);
  try {
    fl.forEach(([id]) => alisBellek.delete(id));
    const lidler = [...new Set(fl.map(([, f]) => subeListeId(faturaSubeId(f))))];
    const [girisler, listeler] = await Promise.all([Promise.all(fl.map(([id]) => alisOku(id))), Promise.all(lidler.map(lid => fiyatlariOku(lid).catch(() => ({})))),
      alisKoli || alisBelge("koli").get().then(d => { alisKoli = (d.exists && d.data().koli) || {}; }, () => { alisKoli = {}; })]);
    $("okunduUyari").style.display = "none";
    alisAcik = { idler: fl.map(([id]) => id), l: fl.flatMap(([id, f], n) => {
      const giris = girisler[n], lid = subeListeId(faturaSubeId(f)), liste = listeler[lidler.indexOf(lid)];
      return f.kalemler.map(k => {
        const g = giris[k.barkod], fy = liste[k.barkod] || liste[barkodCoz(k.barkod)] || {}, ad = kalemAdi(k, faturaSubeId(f)), kg = kalemKg(k), koli = kg ? 0 : alisKoli[k.barkod] || 0, kdv = kdvBilgisi(ad, fy, k.barkod);
        const d = !!g && g[6] > 0 && g[7] === kdv.kdv, yazilan = g ? sayiYaz4(d ? g[6] : g[0]) : "";   // ürünün KDV oranı sonradan değiştiyse kayıtlı KDV hariç fiyat gösterilir
        return { fid: id, lid, ls: liste, b: k.barkod, sira: k.sira, ad: ad || "Adsız ürün", adet: +k.adet || 0, kg, ...kdv, eski: eskiAlis(g, fy), liste: fy.a, f: yazilan, f0: yazilan, d, k: g ? g[1] > 0 : koli > 0, n: g ? g[1] || koli || "" : koli || "", i: g ? g[2] : "", satis: fy.s, yeniS: "" };
      });
    }) };
    alisAcik.l.forEach(x => { x.iz = alisIz(x); });
    alisBaslikYaz();
    $("btnAlisExcel").innerText = cok ? "📊 Kaydet, " + fl.length + " faturayı Excel indir" : "📊 Kaydet ve Excel indir";
    $("alisListe").innerHTML = alisAcik.l.map((x, i) => (cok && (!i || alisAcik.l[i - 1].fid !== x.fid) ? alisFaturaHtml(x.fid) : "") + '<div class="alis-satir" id="alis' + i + '"><div class="alis-ad">' + alisAdHtml(x, i) + '</div>' +
      '<label><span class="alis-fiyat-ad"></span><input data-i="' + i + '" data-a="f" inputmode="decimal" autocomplete="off" placeholder="0,00" value="' + esc(x.f) + '" oninput="alisYaz(this)" onkeydown="alisTus(event)"></label>' +
      '<div class="alis-eski">Eski alış (adet)<output></output></div>' +
      '<div class="alis-birim" role="group" aria-label="Fiyat birimi">' + (x.kg ? '<span class="not">KG fiyatı</span>' : '<button type="button" onclick="alisBirim(' + i + ',false)">Adet</button><button type="button" onclick="alisBirim(' + i + ',true)">Koli</button>') + '</div>' +
      '<label class="alis-koli">Kolide kaç adet<input data-i="' + i + '" data-a="n" inputmode="numeric" autocomplete="off" placeholder="12" value="' + esc(x.n) + '" oninput="alisYaz(this)" onkeydown="alisTus(event)"></label>' +
      '<label>İskonto %<input data-i="' + i + '" data-a="i" inputmode="text" autocomplete="off" placeholder="5 ya da 5-5" value="' + esc(x.i) + '" oninput="alisYaz(this)" onkeydown="alisTus(event)"></label>' +
      '<label>Satış fiyatı<input data-i="' + i + '" data-a="yeniS" inputmode="decimal" autocomplete="off" placeholder="' + (x.satis > 0 ? sayiYaz4(x.satis) : "yok") + '" value="" oninput="alisYaz(this)" onkeydown="alisTus(event)"></label>' +
      '<div class="alis-kdv"><label>KDV<select data-i="' + i + '" onchange="alisKdv(this)">' + kdvSecenekleri(x) + '</select></label><button type="button" class="alis-ayir" onclick="alisAyir(' + i + ')"></button></div>' +
      '<div class="alis-net" role="status"></div></div>').join("");
    alisAcik.l.forEach((_, i) => alisSatirCiz(i));
    alisToplamCiz();
    $("alisHepsiAyir").checked = alisAcik.l.every(x => x.d);
    $("alisModal").style.display = "flex";
    $("alisModal").scrollTop = $("alisListe").scrollTop = 0;
  } catch (e) { $("okunduUyari").style.display = "none"; alisAcik = null; alert("Fiyatlar getirilemedi: " + hataMetni(e)); }
}
/* KDV: portal oranı ürünün cinsinden bulur; yanlışsa burada değiştirilir. Aynı ürün açık olan öteki faturalarda da değişir. */
const KDV_ORANLARI = [0, 1, 10, 20];
const kdvBilgisi = (ad, fy, b) => { const kdv = excelBilgisi(ad, fy, b).kdv; return { kdv, kdvIlk: kdv, kdvOto: excelBilgisi(ad, Object.assign({}, fy, { kd: undefined }), b).kdv }; };
const kdvSecenekleri = x => (typeof x.kdv === "number" ? "" : '<option value="" selected>Seçin</option>') + [...new Set(KDV_ORANLARI.concat(typeof x.kdv === "number" ? x.kdv : []))].sort((a, b) => a - b).map(o => '<option value="' + o + '"' + (x.kdv === o ? " selected" : "") + '>%' + sayiYaz(o) + '</option>').join("");
const listeBarkodu = x => x.ls[x.b] ? x.b : barkodCoz(x.b);
function alisKdv(e) {
  const x = alisAcik.l[+e.dataset.i], b = listeBarkodu(x);
  if (e.value === "") return;
  alisAcik.l.forEach((y, i) => {
    if (y.lid !== x.lid || listeBarkodu(y) !== b) return;
    y.kdv = +e.value; $("alis" + i).querySelector(".alis-kdv select").innerHTML = kdvSecenekleri(y); alisSatirCiz(i);
  });
  alisToplamCiz();
}
/* KDV ayırma: kâğıttaki fiyat KDV dahilse kutuya olduğu gibi yazılır, seçili orandan KDV hariç alış hesaplanır. Kutudaki sayı değişmez, oran değişince yeniden ayrılır. */
function alisAyir(i) { const x = alisAcik.l[i]; x.d = !x.d; alisSatirCiz(i); alisToplamCiz(x.fid); $("alisHepsiAyir").checked = alisCanli().every(y => y.d); }
function alisHepsiAyir(ac) {   // önceden kaydedilmiş ve bu açılışta değiştirilmemiş fiyatlara dokunulmaz
  alisAcik.l.forEach((x, i) => { if (x.cop || (x.f0 && x.f === x.f0)) return; x.d = ac; alisSatirCiz(i); });
  alisToplamCiz();
}
const alisKdvDegisen = () => alisCanli().filter(x => x.kdv !== x.kdvIlk);
const alisFaturaHtml = id => { const f = tumFaturalar[id]; return '<div class="alis-fatura" data-id="' + esc(id) + '"><b>🧾 ' + esc(f.baslik || "Fatura") + '</b><span>' + esc(subeAdi(faturaSubeId(f))) + " · " + esc(f.personel || "-") + " · " + esc(f.tarih || "") + '</span><div class="alis-fatura-toplam"></div></div>'; };
const alisAdHtml = (x, i) => '<b>' + esc(x.sira || i + 1) + ". " + esc(x.ad) + '</b><span>' + esc(barkodGoster(x.b)) + " · " + sayiYaz(x.adet) + (x.kg ? " KG" : " adet") + '</span><button type="button" class="alis-duzelt" onclick="alisDuzeltAc(' + i + ')">✏️ Ad / barkod düzelt</button><button type="button" class="alis-duzelt alis-cope" onclick="alisCopeAt(' + i + ')" title="Çöpe at" aria-label="Çöpe at">🗑️<span> Çöpe at</span></button>';
function alisBaslikYaz() {
  const n = new Set(alisCanli().map(x => x.fid)).size;
  $("alisBaslik").innerText = "💰 " + (alisAcik.idler.length > 1 ? n + " fatura, " + alisCanli().length + " ürün" : (tumFaturalar[alisAcik.idler[0]] || {}).baslik || "Fatura");
}

/* ---------- ÜRÜNÜ ÇÖPE ATMA (fiyat penceresinde) ----------
   Ürün faturadan hemen çıkar, Excel'e, XML'e ve toplama girmez. Satırdan "Geri al" ya da Çöp Kutusu'ndan geri yüklenir. Sayfa yerinde kalsın diye satır silinmez, kapanır. */
const alisCanli = () => alisAcik.l.filter(x => !x.cop);
let alisKuyruk = Promise.resolve(), alisTasinan = 0;   // art arda basılan satırlar sırayla yazılır
function alisSira(is) { alisTasinan++; return alisKuyruk = alisKuyruk.then(is).finally(() => { alisTasinan--; }); }
function alisCopCiz(i) {
  const x = alisAcik.l[i], k = $("alis" + i);
  k.classList.toggle("copte", !!x.cop);
  k.querySelector(".alis-ad").innerHTML = !x.cop ? alisAdHtml(x, i) : '<div class="alis-copte"><span>🗑️ <b>' + esc(x.ad) + '</b> ' + (x.cop.bekle ? "çöpe atılıyor…" : x.cop.fatura ? "faturasıyla birlikte çöpe atıldı" : "çöpe atıldı, Excel'e girmez") + '</span>' +
    (x.cop.bekle || x.cop.fatura ? "" : '<button type="button" class="btn-inline btn-success" onclick="alisGeriAl(' + i + ')">♻️ Geri al</button>') + '</div>';
  alisBaslikYaz(); alisToplamCiz();
}
function alisCopeAt(i) {
  if (!alisAcik || alisDuzeltiliyor || alisKaydediliyor || alisAcik.l[i].cop) return;
  const pencere = alisAcik, x = pencere.l[i], id = x.fid, son = alisCanli().filter(y => y.fid === id).length < 2;
  if (son && !confirm("Bu faturada başka ürün yok. Fatura bütünüyle çöp kutusuna taşınsın mı?")) return;
  x.cop = { bekle: true }; alisCopCiz(i);
  return alisSira(async () => {
    try {
      if (son) { await faturalariCopeAt([id]); x.cop = { fatura: true }; }
      else x.cop = await faturaKalemTasi(id, "cop", { barkod: x.b, sira: x.sira, urun: x.ad });
    } catch (e) { x.cop = null; alert(x.ad + " çöpe atılamadı: " + hataMetni(e)); }
    if (alisAcik === pencere) alisCopCiz(i);
  });
}
function alisGeriAl(i) {
  if (!alisAcik || alisKaydediliyor || !alisAcik.l[i].cop) return;
  const pencere = alisAcik, x = pencere.l[i], eski = x.cop;
  return alisSira(async () => {
    if (x.cop !== eski || eski.bekle) return;
    try { await faturaKalemTasi(x.fid, "geri", eski); x.cop = null; }
    catch (e) { alert("Geri alınamadı: " + hataMetni(e)); }
    if (alisAcik === pencere) { alisCopCiz(i); alisSatirCiz(i); }
  });
}

/* ---------- AD VE BARKOD DÜZELTME (fiyat penceresinde) ----------
   Hemen faturaya yazılır; miktar, tarih ve yazılmış fiyatlar aynı kalır. İstenirse şubenin ürün listesi de düzeltilir. */
function alisDuzeltAc(i) {
  const x = alisAcik.l[i], f = tumFaturalar[x.fid], var_ = !!subeUrunAdi(x.b, faturaSubeId(f)), bz = String(x.b).startsWith("BZ-");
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
  const pencere = alisAcik, l = pencere.l, x = l[i], id = x.fid, liste = x.ls, f = tumFaturalar[id], sube = faturaSubeId(f), k = $("alis" + i), al = d => k.querySelector('[data-d="' + d + '"]');
  const yazilan = barkodTemizle(al("b").value), eskiB = x.b, b = !yazilan ? eskiB : subeListeId(sube) === urunListeId ? barkodCoz(yazilan) : yazilan, listedeki = subeUrunAdi(b, sube), listeye = al("liste").checked;
  let ad = urunAdiSade(al("ad").value);
  if (!gecerliBarkod(b)) { alert("Geçerli bir barkod girin (boşluk veya / içeremez, en fazla 64 karakter)."); al("b").focus(); return; }
  const cift = l.findIndex((y, j) => j !== i && !y.cop && y.fid === id && y.b === b);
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
    const kdvSecilen = b === eskiB && x.kdv !== x.kdvIlk ? x.kdv : null;
    x.ad = ad; Object.assign(x, kdvBilgisi(ad, yeniF, b));
    if (kdvSecilen !== null) x.kdv = kdvSecilen;
    let not = "";
    if (listeye && listedeki !== ad) {
      try { if (!await urunSubesiAyarla(sube)) throw new Error("Ürün listesi açılamadı."); await urunleriBirlestir({ [b]: ad }, "urun_ekle", b + " — " + ad); not = " Ürün listesi de güncellendi."; }
      catch (e) { alert("Fatura düzeltildi ama ürün listesi güncellenemedi: " + hataMetni(e)); }
    }
    uyari("✅ Düzeltildi: " + ad + "." + not, false, 3000);
    if (alisAcik !== pencere) return;
    alisDuzeltKapat(i);
    k.querySelector('[data-a="yeniS"]').placeholder = x.satis > 0 ? sayiYaz4(x.satis) : "yok";
    k.querySelector(".alis-kdv select").innerHTML = kdvSecenekleri(x);
    alisSatirCiz(i); alisToplamCiz();
  } catch (e) { alert("Düzeltilemedi: " + hataMetni(e)); k.querySelectorAll(".alis-ad button").forEach(d => { d.disabled = false; }); }
  finally { alisDuzeltiliyor = false; }
}
const sayiYaz4 = n => (+n).toLocaleString("tr-TR", { maximumFractionDigits: 4, useGrouping: false });
const paraYaz = n => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const alisIz = x => String(x.f).trim() || String(x.yeniS).trim() ? JSON.stringify([x.f, x.k ? x.n : 0, x.i, x.yeniS].concat(x.d && String(x.f).trim() ? ["KDV", x.kdv] : [])) : "";
const alisDegisen = () => alisAcik.idler.filter(id => alisCanli().some(x => x.fid === id && alisIz(x) !== x.iz));   // fiyatı yazılıp kaydedilmemiş faturalar
function yeniSatis(x) {   // yazılan satış fiyatı; boş ya da eskisiyle aynıysa 0, anlaşılmazsa null
  if (!String(x.yeniS).trim()) return 0;
  const n = alisSayi(x.yeniS);
  return !(n > 0) || /[^\d.,\s₺]/.test(x.yeniS) ? null : n === x.satis ? 0 : n;
}
function alisSonuc(x) {   // → {bos} | {hata} | {fiyat (KDV hariç), koli, net, yazilan (kutudaki)}
  if (yeniSatis(x) === null) return { hata: "Satış fiyatı anlaşılmadı" };
  if (!String(x.f).trim()) return { bos: true };
  const fiyat = alisSayi(x.f), koli = x.k ? (/^\d{1,4}$/.test(String(x.n).trim()) ? +x.n : 0) : 0;
  if (!(fiyat > 0) || /[^\d.,\s₺]/.test(x.f)) return { hata: "Fiyat anlaşılmadı" };
  if (x.k && !koli) return { hata: "Kolide kaç adet olduğunu yazın" };
  if (!iskontoCoz(x.i)) return { hata: "İskonto anlaşılmadı. Örnek: 5-5" };
  if (x.d && typeof x.kdv !== "number") return { hata: "KDV'yi ayırmak için KDV oranını seçin" };
  const haric = x.d ? fiyat / (1 + x.kdv / 100) : fiyat;
  return { fiyat: haric, koli, net: netAlis(haric, koli, x.i), yazilan: fiyat };
}
function alisSatirCiz(i) {
  const x = alisAcik.l[i], k = $("alis" + i), r = alisSonuc(x), n = k.querySelector(".alis-net");
  k.classList.toggle("koli", !!x.k); k.classList.toggle("tamam", !!r.net); k.classList.toggle("hatali", !!r.hata);
  k.querySelectorAll(".alis-birim button").forEach((b, j) => { b.classList.toggle("active", !!j === !!x.k); b.setAttribute("aria-pressed", !!j === !!x.k); });
  k.querySelector(".alis-eski output").textContent = x.eski > 0 ? paraYaz(x.eski) : "yok";
  k.querySelector(".alis-fiyat-ad").textContent = x.d ? "Yeni alış (KDV dahil)" : "Yeni alış (KDV hariç)";
  const ayir = k.querySelector(".alis-ayir"); ayir.textContent = !x.d ? "KDV ayır" : r.net ? "✓ Ayrıldı" : "✓ Ayır"; ayir.classList.toggle("active", !!x.d); ayir.setAttribute("aria-pressed", !!x.d);
  const fark = r.net && x.eski > 0 ? (r.net / x.eski - 1) * 100 : 0;
  n.innerHTML = r.hata ? "⚠️ " + r.hata : r.net ? (x.d ? '<span class="alis-ayrim">' + paraYaz(r.yazilan) + " = " + paraYaz(r.fiyat) + " + KDV " + paraYaz(r.yazilan - r.fiyat) + "</span>" : "") + (x.eski > 0 ? "Eski " + paraYaz(x.eski) + " → Yeni" : "Alış") + " <b>" + paraYaz(r.net) + " TL</b>" + (Math.abs(fark) >= 0.5 ? ' <em class="' + (fark > 0 ? "artti" : "dustu") + '">' + (fark > 0 ? "▲ %" : "▼ %") + sayiYaz(Math.round(Math.abs(fark) * 10) / 10) + '</em>' : "") + " KDV hariç" + "<br>" + sayiYaz(x.adet) + (x.kg ? " KG" : " adet") + " = " + paraYaz(r.net * x.adet) + " TL + KDV" :
    (x.liste > 0 ? "Yazılmazsa eski alış kalır: " + paraYaz(x.liste) + " TL KDV hariç" : "Listede alış fiyatı yok");
  if (!r.hata) n.innerHTML += karYazisi(x, r);
}
// "Kâr %18,81 · satış 120 → 125 TL, etiketlenecek"
function karYazisi(x, r) {
  const s = yeniSatis(x), kar = r.hata ? "" : karHesapla({ a: r.net || x.liste, s: s || x.satis }, x.kdv)[1];
  return (kar === "" ? "" : '<span class="' + (kar < 0 ? "artti" : "") + '">Kâr %' + sayiYaz(kar) + " (KDV dahil)</span>") + (s ? '<span>🏷️ Satış ' + (x.satis > 0 ? paraYaz(x.satis) + " → " : "") + paraYaz(s) + " TL, etiketlenecek</span>" : "");
}
function alisToplamHtml(satirlar) {   // kâğıttaki "Net Tutar" ve "Toplam Tutar" ile karşılaştırmak için
  const l = satirlar.map(x => [x, alisSonuc(x)]), dolu = l.filter(([, r]) => r.net), net = dolu.reduce((n, [x, r]) => n + r.net * x.adet, 0), hata = l.filter(([, r]) => r.hata).length;
  const oran = new Map();   // KDV oranı → tutarı, kâğıttaki KDV dökümüyle karşılaştırılır
  dolu.forEach(([x, r]) => { if (typeof x.kdv === "number") oran.set(x.kdv, (oran.get(x.kdv) || 0) + r.net * x.adet * x.kdv / 100); });
  const belirsiz = satirlar.filter(x => typeof x.kdv !== "number").length, kdvli = dolu.every(([x]) => typeof x.kdv === "number") ? net + [...oran.values()].reduce((n, v) => n + v, 0) : null;
  return '<div><b>' + dolu.length + " / " + l.length + '</b> ürünün fiyatı yazıldı' + (hata ? ' · <span class="artti">' + hata + " satırda eksik var</span>" : "") + '</div>' + (dolu.length ? '<div>KDV hariç <b>' + paraYaz(net) + ' TL</b>' + (kdvli !== null ? ' · KDV dahil <b>' + paraYaz(kdvli) + ' TL</b>' : "") + '</div>' +
    (oran.size ? '<div>' + [...oran].sort((a, b) => a[0] - b[0]).map(([o, v]) => "KDV %" + sayiYaz(o) + ": " + paraYaz(v)).join(" · ") + '</div>' : "") : "") + (belirsiz ? '<div class="artti">' + belirsiz + " ürünün KDV oranı seçilmemiş</div>" : "");
}
function alisToplamCiz(fid) {   // fid: yalnız o faturanın başlığı ile en alttaki toplam yenilenir
  $("alisListe").querySelectorAll(".alis-fatura").forEach(d => { if (!fid || d.dataset.id === fid) d.querySelector(".alis-fatura-toplam").innerHTML = alisToplamHtml(alisCanli().filter(x => x.fid === d.dataset.id)); });
  $("alisToplam").innerHTML = alisToplamHtml(alisCanli());
}
function alisYaz(e) { const i = +e.dataset.i; alisAcik.l[i][e.dataset.a] = e.value; alisSatirCiz(i); alisToplamCiz(alisAcik.l[i].fid); }
function alisBirim(i, koli) { alisAcik.l[i].k = koli; alisSatirCiz(i); alisToplamCiz(alisAcik.l[i].fid); if (koli && !alisAcik.l[i].n) $("alis" + i).querySelector('[data-a="n"]').focus(); }
function alisTus(ev) {   // Enter: sıradaki kutu; K: koli, A: adet (fiyat ve adet kutularında)
  const e = ev.target, i = +e.dataset.i;
  if (/^[ka]$/i.test(ev.key) && e.dataset.a !== "i" && !ev.ctrlKey && !ev.metaKey && !alisAcik.l[i].kg) { ev.preventDefault(); alisBirim(i, /k/i.test(ev.key)); return; }
  if (ev.key !== "Enter") return;
  ev.preventDefault();
  const l = Array.from($("alisListe").querySelectorAll("input")).filter(x => x.offsetHeight && x.dataset.a), s = l[l.indexOf(e) + 1];
  if (s) { s.focus(); s.select(); } else $("btnAlisExcel").focus();
}
function alisKapat(zorla) {
  if (alisAcik && !zorla && (alisDegisen().length || alisKdvDegisen().length) && !confirm("Yazdığınız fiyatlar kaydedilmedi. Kapatılsın mı?")) return;
  alisAcik = null; $("alisModal").style.display = "none"; $("alisListe").innerHTML = "";
}
let alisKaydediliyor = false;
async function alisKaydet(excel) {
  if (!alisAcik || alisKaydediliyor) return;
  if (alisDuzeltiliyor || $("alisListe").querySelector("[data-d]")) { alert("Önce ad / barkod düzeltmesini bitirin: ✅ Düzelt ya da Vazgeç."); const a = $("alisListe").querySelector("[data-d]"); if (a) a.scrollIntoView({ block: "center" }); return; }
  if (alisTasinan) { uyari("⏳ Çöpe atılan ürünler kaydediliyor…", false, 3000); await alisKuyruk; if (!alisAcik || alisKaydediliyor) return; }
  const tum = alisAcik.l, l = alisCanli(), idler = alisAcik.idler.filter(id => l.some(x => x.fid === id));   // çöpe atılan ürünler kaydedilmez, Excel'e girmez
  if (!l.length) { alisKapat(true); return; }
  const cok = idler.length > 1, hata = tum.findIndex(x => !x.cop && alisSonuc(x).hata), nerede = x => (cok ? (tumFaturalar[x.fid] || {}).baslik + ", " : "") + (x.sira || tum.indexOf(x) + 1) + ". satır";
  if (hata >= 0) { const k = $("alis" + hata); k.scrollIntoView({ block: "center" }); alert(nerede(tum[hata]) + ": " + alisSonuc(tum[hata]).hata); return; }
  const alislar = {}, koli = {}, satis = {}, listeler = {}, kdvler = {};   // satis: {liste: {barkod: yeni satış fiyatı}}, kdvler: {liste: {barkod: oran; null: otomatik orana döndü}}
  alisKdvDegisen().forEach(x => { (kdvler[x.lid] = kdvler[x.lid] || {})[listeBarkodu(x)] = x.kdv === x.kdvOto ? null : x.kdv; listeler[x.lid] = x.ls; });
  idler.forEach(id => { alislar[id] = {}; });
  for (const x of l) {
    const r = alisSonuc(x), s = yeniSatis(x), g = (alisBellek.get(x.fid) || {})[x.b] || [];
    const sat = s ? [s, g[5] > 0 ? g[5] : x.satis || 0] : [g[4] || 0, g[5] || 0];   // önceki değişiklik etiketli kalır
    if (s) {
      const m = satis[x.lid] = satis[x.lid] || {}, b = listeBarkodu(x);
      if (m[b] && m[b] !== s) { $("alis" + tum.indexOf(x)).scrollIntoView({ block: "center" }); alert(x.ad + " için iki faturada farklı satış fiyatı yazdınız (" + paraYaz(m[b]) + " ve " + paraYaz(s) + "). Aynı fiyatı yazın ya da birini silin."); return; }
      m[b] = s; listeler[x.lid] = x.ls;
    }
    if (r.net || sat[0]) alislar[x.fid][x.b] = [r.net ? r.fiyat : 0, r.net ? r.koli : 0, r.net ? String(x.i).trim() : "", x.eski === undefined ? null : x.eski].concat(sat, r.net && x.d ? [r.yazilan, x.kdv] : []);
    if (r.net && !x.kg && (alisKoli[x.b] || 0) !== r.koli) koli[x.b] = r.koli;
  }
  const yazilan = Object.values(alislar).reduce((n, a) => n + Object.values(a).filter(g => g[0]).length, 0);
  // Çöpteki ürünün önceden kaydedilmiş fiyatı durur: geri yüklenirse yeniden yazılmasın
  idler.forEach(id => ((tumFaturalar[id] || {}).copKalemler || []).forEach(k => { const g = (alisBellek.get(id) || {})[k.barkod]; if (g && !alislar[id][k.barkod]) alislar[id][k.barkod] = g; }));
  alisKaydediliyor = $("btnAlisKaydet").disabled = $("btnAlisExcel").disabled = true;
  try {
    const degisen = alisDegisen(), say = o => Object.values(o).reduce((n, m) => n + Object.keys(m).length, 0), satisSay = say(satis), kdvSay = say(kdvler);
    if (degisen.length || kdvSay) {
      const w = db.batch(), gun = tarihYmd(new Date());
      degisen.forEach(id => w.set(alisBelge(id), { alis: alislar[id], t: Date.now() }));
      if (Object.keys(koli).length) w.set(alisBelge("koli"), { koli }, { merge: true });
      // Yeni satış fiyatı ve KDV şubenin fiyat listesine de yazılır: sonraki Excel'ler eskisini geri getirmesin
      for (const lid of new Set(Object.keys(satis).concat(Object.keys(kdvler)))) {
        const kova = {}, al = b => { const k = urunKovaId(b); return (kova[k] = kova[k] || {})[b] = kova[k][b] || {}; };
        for (const b in satis[lid]) Object.assign(al(b), { s: satis[lid][b], e: gun });
        for (const b in kdvler[lid]) al(b).kd = kdvler[lid][b] === null ? alanSil() : kdvler[lid][b];
        for (const k in kova) w.set(db.collection("fiyatKovalari").doc(listeBelgeId(k, lid)), { fiyat: kova[k], updatedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
      }
      await w.commit();
      degisen.forEach(id => alisBellek.set(id, alislar[id])); Object.assign(alisKoli, koli);
      for (const lid in satis) for (const b in satis[lid]) listeler[lid][b] = Object.assign({}, listeler[lid][b], { s: satis[lid][b], e: gun });   // Excel az önce okunan listeyle hazırlanır
      for (const lid in kdvler) for (const b in kdvler[lid]) { const y = listeler[lid][b] = Object.assign({}, listeler[lid][b]); if (kdvler[lid][b] === null) delete y.kd; else y.kd = kdvler[lid][b]; }
    }
    alisKapat(true);
    uyari("💾 " + (cok ? idler.length + " faturada " : "") + yazilan + " ürünün alış fiyatı kaydedildi" + (satisSay ? "\n🏷️ " + satisSay + " ürünün satış fiyatı değişti" : "") + (kdvSay ? "\n🧮 " + kdvSay + " ürünün KDV oranı değişti" : ""), false, 3500);
    if (excel) await (cok ? seciliExcelIndir(idler) : excelIndir(idler[0], l[0].ls));
  } catch (e) { alert("Kaydedilemedi: " + hataMetni(e) + "\nYazdıklarınız ekranda duruyor."); }
  finally { alisKaydediliyor = $("btnAlisKaydet").disabled = $("btnAlisExcel").disabled = false; }
}
function alisSifirla() { alisBellek.clear(); alisKoli = alisAcik = null; if ($("alisModal")) { $("alisModal").style.display = "none"; $("alisListe").innerHTML = ""; } }   // oturum değişince
