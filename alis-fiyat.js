/* ALIŞ FİYATI (yalnız yönetici): tedarikçi faturasındaki koli ya da adet fiyatı ve iskonto yazılır, adet başı net alış (KDV hariç) burada hesaplanır.
   Excel'e yalnız sonuç, düz rakam olarak gider: stok programı formüllü hücreyi okumuyor.
   Firestore: fiyatKovalari/alis_<fatura> → {alis: {barkod: [fiyat, kolideki adet (0: fiyat bir adedin), "5-5", eski alış (null: yoktu)]}}; fiyatKovalari/alis_koli → {koli: {barkod: adet}} son girilen koli içi adetler.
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
    if (n !== null) o[b] = Object.assign({}, fy, { a: dortHane(n), e: e === undefined ? "" : e });   // e: Excel'deki "Eski Alış"
  }
  return o;
}

/* ---------- GİRİŞ PENCERESİ ---------- */
async function alisGirAc(ozelId) {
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
      return { b: k.barkod, sira: k.sira, ad: ad || "Adsız ürün", adet: +k.adet || 0, kg, kdv: excelBilgisi(ad, fy, k.barkod).kdv, eski: eskiAlis(g, fy), liste: fy.a, f: g ? sayiYaz4(g[0]) : "", k: g ? g[1] > 0 : koli > 0, n: g ? g[1] || koli || "" : koli || "", i: g ? g[2] : "" };
    }) };
    alisAcik.ilk = alisIz();
    $("alisBaslik").innerText = "💰 " + (f.baslik || "Fatura");
    $("alisListe").innerHTML = alisAcik.l.map((x, i) => '<div class="alis-satir" id="alis' + i + '"><div class="alis-ad"><b>' + esc(x.sira || i + 1) + ". " + esc(x.ad) + '</b><span>' + esc(barkodGoster(x.b)) + " · " + sayiYaz(x.adet) + (x.kg ? " KG" : " adet") + '</span></div>' +
      '<label>Fatura fiyatı<input data-i="' + i + '" data-a="f" inputmode="decimal" autocomplete="off" placeholder="0,00" value="' + esc(x.f) + '" oninput="alisYaz(this)" onkeydown="alisTus(event)"></label>' +
      '<div class="alis-birim" role="group" aria-label="Fiyat birimi">' + (x.kg ? '<span class="not">KG fiyatı</span>' : '<button type="button" onclick="alisBirim(' + i + ',false)">Adet</button><button type="button" onclick="alisBirim(' + i + ',true)">Koli</button>') + '</div>' +
      '<label class="alis-koli">Kolide kaç adet<input data-i="' + i + '" data-a="n" inputmode="numeric" autocomplete="off" placeholder="12" value="' + esc(x.n) + '" oninput="alisYaz(this)" onkeydown="alisTus(event)"></label>' +
      '<label>İskonto %<input data-i="' + i + '" data-a="i" inputmode="text" autocomplete="off" placeholder="5 ya da 5-5" value="' + esc(x.i) + '" oninput="alisYaz(this)" onkeydown="alisTus(event)"></label>' +
      '<div class="alis-net" role="status"></div></div>').join("");
    alisAcik.l.forEach((_, i) => alisSatirCiz(i));
    alisToplamCiz();
    $("alisModal").style.display = "flex";
    $("alisModal").scrollTop = 0;
  } catch (e) { $("okunduUyari").style.display = "none"; alisAcik = null; alert("Fiyatlar getirilemedi: " + hataMetni(e)); }
}
const sayiYaz4 = n => (+n).toLocaleString("tr-TR", { maximumFractionDigits: 4, useGrouping: false });
const paraYaz = n => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const alisIz = () => JSON.stringify(alisAcik.l.map(x => [x.f, x.k ? x.n : 0, x.i]).filter(x => String(x[0]).trim()));
function alisSonuc(x) {   // → {bos} | {hata} | {fiyat, koli, net}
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
  const l = Array.from($("alisListe").querySelectorAll("input")).filter(x => x.offsetHeight), s = l[l.indexOf(e) + 1];
  if (s) { s.focus(); s.select(); } else $("btnAlisExcel").focus();
}
function alisKapat(zorla) {
  if (alisAcik && !zorla && alisIz() !== alisAcik.ilk && !confirm("Yazdığınız fiyatlar kaydedilmedi. Kapatılsın mı?")) return;
  alisAcik = null; $("alisModal").style.display = "none"; $("alisListe").innerHTML = "";
}
let alisKaydediliyor = false;
async function alisKaydet(excel) {
  if (!alisAcik || alisKaydediliyor) return;
  const { id, l, liste } = alisAcik, hata = l.findIndex(x => alisSonuc(x).hata);
  if (hata >= 0) { const k = $("alis" + hata); k.scrollIntoView({ block: "center" }); alert((l[hata].sira || hata + 1) + ". satır: " + alisSonuc(l[hata]).hata); return; }
  const alis = {}, koli = {};
  l.forEach(x => { const r = alisSonuc(x); if (r.net) { alis[x.b] = [r.fiyat, r.koli, String(x.i).trim(), x.eski === undefined ? null : x.eski]; if (!x.kg && (alisKoli[x.b] || 0) !== r.koli) koli[x.b] = r.koli; } });
  alisKaydediliyor = $("btnAlisKaydet").disabled = $("btnAlisExcel").disabled = true;
  try {
    if (alisIz() !== alisAcik.ilk) {
      const w = db.batch();
      w.set(alisBelge(id), { alis, t: Date.now() });
      if (Object.keys(koli).length) w.set(alisBelge("koli"), { koli }, { merge: true });
      await w.commit();
      alisBellek.set(id, alis); Object.assign(alisKoli, koli);
    }
    alisKapat(true);
    uyari("💾 " + Object.keys(alis).length + " ürünün alış fiyatı kaydedildi", false, 3000);
    if (excel) await excelIndir(id, liste);
  } catch (e) { alert("Kaydedilemedi: " + hataMetni(e) + "\nYazdıklarınız ekranda duruyor."); }
  finally { alisKaydediliyor = $("btnAlisKaydet").disabled = $("btnAlisExcel").disabled = false; }
}
function alisSifirla() { alisBellek.clear(); alisKoli = alisAcik = null; if ($("alisModal")) { $("alisModal").style.display = "none"; $("alisListe").innerHTML = ""; } }   // oturum değişince
