/* FİYAT KONTROL ve FİYAT GÖR (yalnız yönetici). zam.js'ten sonra yüklenir.
   Fiyat Kontrol: şube seçilir, barkod okutulur; şubenin o anki satış fiyatı "eski", yanına yazılan "yeni" fiyattır. "Ekle" denenler birikir, "Atla" denen listeye girmez.
   Excel fatura Excel'iyle aynı düzendedir (Eski Satış ve Mismar Fiyatı sütunları eklenir). İndirilince yeni fiyatlar şubenin fiyat listesine de yazılır.
   Fiyat Gör: barkodu okutulan ürünün alış ve satış fiyatı gösterilir, hiçbir şey kaydedilmez.
   Fiyat her okutmada sunucudan, şubenin o an yüklü listesinden okunur.
   Firestore: fiyatKovalari/fiyatkontrol_<şube> → {l: {barkod: {ad, e: eski satış (0: yoktu), y: yeni satış, m: Mismar'ın fiyatı (0: yazılmadı), t: eklendiği an, w: fiyat listesine yazılan (0: Excel inmedi)}}}
   Mismar'ın fiyatı otomatik çekilmez: sitesi aramayı otomatik araçlara kapatıyor (robots.txt). Düğme ürünü kendi sitesinde açar, fiyatı yönetici yazar. */
const fkBelge = sube => db.collection("fiyatKovalari").doc("fiyatkontrol_" + sube);
const mismarAdres = b => "https://www.mismarsanalmarket.com/arama?Keyword=" + encodeURIComponent(b);
const fkYonetici = () => !!aktifKullanici && aktifKullanici.rol === "admin";
let fkSekme = "kontrol", fkSube = "", fkHazir = false, fkListe = {}, fkAcik = null, fkBirak = null, fkSira = 0, fkIniyor = false;
// fkAcik: karttaki ürün {b, ad, f: listedeki fiyatları, e: eski satış, once: listedeki kaydı} | {b, bekle} | {b, yok}

function fiyatAc(sekme) {
  if (!fkYonetici()) return;
  fkSekme = sekme === "gor" ? "gor" : "kontrol"; fkAcik = null;
  fkSubeSec(tumSube() ? "" : aktifKullanici.subeId);   // şube her girişte sorulur: yanlış şubenin fiyatı değişmesin
}
function fiyatKapat() { if (fkBirak) { fkBirak(); fkBirak = null; } fkSube = ""; fkListe = {}; fkAcik = null; fkHazir = false; fkSira++; }
function fiyatSifirla() { fiyatKapat(); fkSekme = "kontrol"; if ($("fkKart")) { $("fkKart").innerHTML = $("fkListe").innerHTML = ""; } }
function fkSekmeSec(s) { fkSekme = s; fkAcik = null; fkSira++; fkCiz(); }
async function fkSubeSec(id) {
  if (fkBirak) { fkBirak(); fkBirak = null; }
  bolumKameraKapat();
  fkSube = id; fkListe = {}; fkAcik = null; fkHazir = false;
  const sira = ++fkSira;
  fkCiz();
  if (!id) return;
  fkBirak = fkBelge(id).onSnapshot(d => { if (fkSube !== id) return; fkListe = (d.exists && d.data().l) || {}; fkListeCiz(); }, e => { if (fkSube === id) alert("Biriken liste okunamadı: " + hataMetni(e)); });
  let acildi = false;
  try { acildi = await urunSubesiAyarla(id); } catch (e) {}
  if (sira !== fkSira) return;
  fkHazir = acildi;
  if (!acildi) alert(subeAdi(id) + " ürün listesi açılamadı. İnterneti kontrol edip şubeyi yeniden seçin.");
  fkCiz();
  fkOdak();
}
const fkOdak = () => { if (matchMedia("(pointer: fine)").matches && $("fkBarkod").offsetHeight) $("fkBarkod").focus(); };   // bilgisayarda okuyucu hep hazır; telefonda klavye açılmaz

/* ---------- OKUTMA ---------- */
function fkKamera() { bolumKameraDegistir("fiyatReader", fkOkundu, () => (fkSekme === "kontrol" && !!fkAcik) || $("excelHazirModal").style.display === "flex"); }
function fkYazildi() {
  const b = barkodCoz($("fkBarkod").value);
  $("fkBarkod").value = "";
  if (b) fkOkundu(b);
}
async function fkFiyatOku(b) {   // ürünün o anki kaydı; barkodun başka yazılışı da denenir
  const lid = subeListeId(fkSube);
  const d = await db.collection("fiyatKovalari").doc(listeBelgeId(urunKovaId(b), lid)).get();
  return ((d.exists && d.data().fiyat) || {})[b] || {};
}
async function fkOkundu(ham) {
  if (!fkYonetici() || !fkSube || !fkHazir) return;
  const b = barkodCoz(ham), ad = urunAdi(b), sira = ++fkSira;
  fkAcik = { b, bekle: true }; fkKartCiz();
  let f = {};
  try { if (ad) f = await fkFiyatOku(b); }
  catch (e) { if (sira === fkSira) { fkAcik = null; fkKartCiz(); alert("Fiyat okunamadı: " + hataMetni(e)); } return; }
  if (sira !== fkSira) return;   // bu arada başka ürün okutuldu
  const once = fkListe[b];
  fkAcik = ad ? { b, ad, f, once, e: once && !once.w ? once.e : f.s > 0 ? f.s : 0 } : { b, yok: true };
  fkKartCiz();
  $("fkKart").scrollIntoView({ block: "center" });
  const k = $("fkYeni"); if (k) { k.focus({ preventScroll: true }); k.select(); }
}
const fkKar = (s, f, ad, b) => karHesapla({ a: f.a, s }, excelBilgisi(ad, f, b).kdv)[1];
function fkKartCiz() {
  const x = fkAcik, el = $("fkKart");
  el.style.display = x ? "block" : "none";
  if (!x) { el.innerHTML = ""; return; }
  if (x.bekle) { el.innerHTML = '<div class="not">⏳ Fiyat okunuyor…</div>'; return; }
  const kapat = '<button type="button" class="btn btn-gray" onclick="fkAtla()">' + (fkSekme === "gor" ? "✕ Kapat" : "⏭️ Atla") + '</button>';
  if (x.yok) { el.innerHTML = '<h3>⚠️ Ürün bulunamadı</h3><div>' + esc(barkodGoster(x.b)) + " barkodu " + esc(subeAdi(fkSube)) + " ürün listesinde yok.</div>" + kapat; return; }
  const bas = '<h3 class="fk-ad">' + esc(x.ad) + '</h3><div class="not">' + esc(barkodGoster(x.b)) + " · 🏬 " + esc(subeAdi(fkSube)) + '</div>', satis = x.f.s > 0 ? x.f.s : 0, alis = x.f.a > 0 ? x.f.a : 0, kdv = excelBilgisi(x.ad, x.f, x.b).kdv, kar = fkKar(satis, x.f, x.ad, x.b);
  if (fkSekme === "gor") {
    el.innerHTML = bas + '<div class="fk-iki"><div class="fk-kutu satis">Satış fiyatı<b>' + (satis ? paraYaz(satis) + " TL" : "yok") + '</b><span>KDV dahil</span></div><div class="fk-kutu">Alış fiyatı<b>' + (alis ? paraYaz(alis) + " TL" : "yok") + '</b><span>KDV hariç</span></div></div>' +
      '<div class="not">' + [alis && typeof kdv === "number" ? "KDV dahil alış " + paraYaz(alis * (1 + kdv / 100)) + " TL" : "", typeof kdv === "number" ? "KDV %" + sayiYaz(kdv) : "KDV oranı bilinmiyor", kar !== "" ? "Kâr %" + sayiYaz(kar) : "", x.f.e ? "Son fiyat değişikliği " + String(x.f.e).split("-").reverse().join(".") : ""].filter(Boolean).join(" · ") + '</div>' + kapat;
    return;
  }
  const o = x.once;
  el.innerHTML = bas + (o ? '<div class="edit-banner" style="display:flex"><span>Bu ürün listede: <b>' + (o.e ? paraYaz(o.e) : "yok") + " → " + paraYaz(o.y) + " TL</b>" + (o.w ? " (Excel'i indi)" : "") + '</span></div>' : "") +
    '<div class="fk-iki"><div class="fk-kutu">Eski fiyat (şu anki)<b>' + (x.e ? paraYaz(x.e) + " TL" : "yok") + '</b></div><label class="fk-kutu satis">Yeni fiyat<input id="fkYeni" inputmode="decimal" autocomplete="off" placeholder="0,00" value="' + (o && !o.w ? esc(sayiYaz4(o.y)) : "") + '" oninput="fkHesap()" onkeydown="if(event.key===\'Enter\'){event.preventDefault();fkEkle();}"></label></div>' +
    '<div id="fkHesap" class="not" role="status"></div>' +
    '<div class="fk-mismar"><a class="btn-inline btn-gray" href="' + esc(mismarAdres(x.b)) + '" target="_blank" rel="noopener noreferrer">🔎 Mismar\'da gör</a><label>Mismar fiyatı<input id="fkMismar" inputmode="decimal" autocomplete="off" placeholder="isterseniz" value="' + (o && o.m ? esc(sayiYaz4(o.m)) : "") + '" onkeydown="if(event.key===\'Enter\'){event.preventDefault();fkEkle();}"></label></div>' +
    '<div class="row ikili"><button type="button" class="btn btn-success" onclick="fkEkle()">✅ ' + (o ? "Güncelle" : "Ekle") + '</button>' + kapat + '</div>';
  fkHesap();
}
const fkSayi = id => { const t = String($(id).value).trim(); if (!t) return 0; const n = alisSayi(t); return n > 0 && !/[^\d.,\s₺]/.test(t) ? n : null; };   // 0: boş, null: anlaşılmadı
function fkHesap() {   // yazarken fark ve kâr
  const x = fkAcik, y = fkSayi("fkYeni"), once = fkKar(x.e, x.f, x.ad, x.b), kar = y ? fkKar(y, x.f, x.ad, x.b) : "", alis = x.f.a > 0 ? "Alış " + paraYaz(x.f.a) + " TL KDV hariç" : "Alış fiyatı yok";
  $("fkHesap").innerText = y === null ? "⚠️ Fiyat anlaşılmadı" : [alis, y && x.e ? (y >= x.e ? "▲ %" : "▼ %") + sayiYaz(Math.round(Math.abs(y / x.e - 1) * 1000) / 10) : "", kar !== "" ? "Kâr %" + sayiYaz(once === "" ? 0 : once) + " → %" + sayiYaz(kar) : once !== "" ? "Kâr %" + sayiYaz(once) : ""].filter(Boolean).join(" · ");
}
function fkAtla() { fkAcik = null; fkSira++; fkKartCiz(); fkOdak(); }
function fkEkle() {
  const x = fkAcik;
  if (!fkYonetici() || !x || x.bekle || x.yok) return;
  const y = fkSayi("fkYeni"), m = fkSayi("fkMismar");
  if (!y) { alert(y === null ? "Yeni fiyat anlaşılmadı. Örnek: 125,50" : "Yeni fiyatı yazın. Değişmeyecekse Atla'ya basın."); $("fkYeni").focus(); return; }
  if (m === null) { alert("Mismar fiyatı anlaşılmadı. Örnek: 119,90"); $("fkMismar").focus(); return; }
  if (y === x.e) { alert("Yeni fiyat eskisiyle aynı. Değişmeyecekse Atla'ya basın."); $("fkYeni").focus(); return; }
  const kayit = { ad: x.ad, e: x.e, y, m, t: Date.now(), w: 0 };
  // İnternet yavaşken de sıradaki ürün okutulabilsin: kayıt beklenmez, olmazsa söylenir
  fkBelge(fkSube).set({ l: { [x.b]: kayit } }, { merge: true }).catch(e => alert(x.ad + " listeye yazılamadı: " + hataMetni(e)));
  uyari("✅ " + x.ad + ": " + (x.e ? paraYaz(x.e) + " → " : "") + paraYaz(y) + " TL", false, 1500);
  fkAtla();
}

/* ---------- BİRİKEN LİSTE ---------- */
const fkKayitlar = () => Object.keys(fkListe).map(b => Object.assign({ b }, fkListe[b])).sort((a, b) => b.t - a.t);   // son eklenen üstte
function fkListeCiz() {
  const l = fkKayitlar(), goster = fkSekme === "kontrol" && !!fkSube;
  $("fkListeKart").style.display = goster ? "block" : "none";
  if (!goster) return;
  $("fkSayac").innerText = l.length;
  $("fkListe").innerHTML = l.length ? l.slice(0, 300).map(x => '<div class="fk-satir" data-b="' + esc(x.b) + '"><div><b>' + esc(x.ad) + '</b><span>' + esc(barkodGoster(x.b)) + (x.m ? " · Mismar " + paraYaz(x.m) : "") + (x.w ? " · Excel'i indi" : "") + '</span></div>' +
    '<div class="fk-fiyat"><s>' + (x.e ? paraYaz(x.e) : "yok") + '</s> <b>' + paraYaz(x.y) + '</b></div>' +
    '<div class="action-group"><button type="button" class="btn-inline btn-gray" aria-label="Düzelt" onclick="fkOkundu(this.closest(\'[data-b]\').dataset.b)">✏️</button><button type="button" class="btn-del" aria-label="Listeden çıkar" onclick="fkSil(this.closest(\'[data-b]\').dataset.b)">🗑️</button></div></div>').join("") + (l.length > 300 ? '<div class="not">Son 300 ürün gösteriliyor, Excel\'e hepsi girer.</div>' : "") :
    '<div class="not">Henüz ürün yok. Barkodu okutup yeni fiyatı yazın.</div>';
  $("btnFkExcel").innerText = fkIniyor ? "⏳ Hazırlanıyor…" : "📊 Hepsini Excel indir (" + l.length + ")";
  $("btnFkExcel").disabled = fkIniyor || !l.length;
  $("btnFkTemizle").style.display = l.length ? "" : "none";
}
function fkSil(b) {
  const x = fkListe[b];
  if (!x || !confirm(x.ad + " listeden çıkarılsın mı?" + (x.w ? "\n\nExcel'i indiği için yeni fiyat portalda kalır." : ""))) return;
  fkBelge(fkSube).set({ l: { [b]: firebase.firestore.FieldValue.delete() } }, { merge: true }).catch(e => alert("Çıkarılamadı: " + hataMetni(e)));
}
function fkTemizle() {
  const l = fkKayitlar(), inmeyen = l.filter(x => !x.w).length;
  if (!l.length || !confirm(subeAdi(fkSube) + " listesindeki " + l.length + " ürün silinecek." + (inmeyen ? "\n\n⚠️ " + inmeyen + " ürünün Excel'i henüz inmedi." : "") + "\n\nDevam edilsin mi?")) return;
  fkBelge(fkSube).set({ l: {} }).then(() => uyari("🧹 Liste temizlendi"), e => alert("Temizlenemedi: " + hataMetni(e)));
}

/* ---------- EXCEL ---------- */
const FK_EK = [["Eski Satış", 12], ["Mismar Fiyatı", 14]];   // satış fiyatının hemen yanına girer
function fkTablo(l, fiyatlar, sube) {   // fatura Excel'inin sütunları + FK_EK; Adet boş kalır, stok değişmesin
  const f = { baslik: "Fiyat Kontrol", personel: aktifKullanici.ad || "", tarih: new Date().toLocaleDateString("tr-TR"), subeId: sube, kalemler: l.map((x, i) => ({ sira: i + 1, barkod: x.b, urun: x.ad, adet: "", birim: "Adet", saat: new Date(x.t).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" }) })) };
  const t = excelTablosu(satirlariHazirla(f, fiyatlar)), yer = t[0].indexOf("S.Birim Fiyat-1") + 1;
  return { tablo: t.map((r, i) => r.slice(0, yer).concat(i ? [l[i - 1].e || "", l[i - 1].m || ""] : FK_EK.map(x => x[0]), r.slice(yer))), genislik: EXCEL_SUTUNLARI.map(x => x[1]).slice(0, yer).concat(FK_EK.map(x => x[1]), EXCEL_SUTUNLARI.map(x => x[1]).slice(yer)) };
}
async function fkExcel() {
  if (!fkYonetici() || !fkSube || fkIniyor) return;
  if (!window.XLSX) { alert("Excel kütüphanesi yüklenemedi."); return; }
  if (!navigator.onLine) { alert("İnternet yok. Bağlanınca yeniden deneyin, listeniz duruyor."); return; }
  const sube = fkSube, lid = subeListeId(sube), l = fkKayitlar().reverse(), gun = tarihYmd(new Date());
  if (!l.length) return;
  fkIniyor = true; fkListeCiz();
  try {
    const kovalar = {}, fiyatlar = {}, FV = firebase.firestore.FieldValue;
    l.forEach(x => { (kovalar[urunKovaId(x.b)] = kovalar[urunKovaId(x.b)] || []).push(x); });
    await Promise.all(Object.keys(kovalar).map(async k => { const d = await db.collection("fiyatKovalari").doc(listeBelgeId(k, lid)).get(), m = (d.exists && d.data().fiyat) || {}; kovalar[k].forEach(x => { fiyatlar[x.b] = Object.assign({}, m[x.b], { s: x.y, etiket: true }); }); }));
    // Yeni fiyat şubenin listesine de yazılır: portal ve sonraki Excel'ler eskisini göstermesin. Bir kez yazılan yeniden yazılmaz.
    const w = db.batch(), isaret = {};
    for (const k in kovalar) {
      const o = {};
      kovalar[k].filter(x => x.w !== x.y).forEach(x => { o[x.b] = { s: x.y, e: gun }; isaret[x.b] = { w: x.y }; });
      if (Object.keys(o).length) w.set(db.collection("fiyatKovalari").doc(listeBelgeId(k, lid)), { fiyat: o, updatedAt: FV.serverTimestamp() }, { merge: true });
    }
    const n = Object.keys(isaret).length;
    if (n) { w.set(fkBelge(sube), { l: isaret }, { merge: true }); await w.commit(); islemKaydet("fiyat_kontrol", (n + " ürünün satış fiyatı değişti: " + l.filter(x => isaret[x.b]).map(x => x.ad + " " + (x.e || "-") + "→" + x.y).join(", ")).slice(0, 300), "", sube); }
    const { tablo, genislik } = fkTablo(l, fiyatlar, sube), mismar = l.filter(x => x.m).length;
    zamExcel(tablo, genislik, "Fiyat Kontrol", "Fiyat_Kontrol_" + dosyaAdiSade(subeAdi(sube)).replace(/ /g, "_") + "_" + gun + ".xlsx", l.length + " ürün, hepsi ETIKET işaretli." + (mismar ? " " + mismar + " üründe Mismar fiyatı var." : "") + " Yeni fiyatlar portalda da " + subeAdi(sube) + " listesine yazıldı.");
  } catch (e) { alert("Excel hazırlanamadı: " + hataMetni(e) + "\nListeniz duruyor."); }
  finally { fkIniyor = false; fkListeCiz(); }
}

/* ---------- EKRAN ---------- */
function fkCiz() {
  if (!fkYonetici()) return;
  $("fiyatBaslik").innerText = fkSekme === "gor" ? "🔍 Fiyat Gör" : "🏷️ Fiyat Kontrol";
  $("btnFkKontrol").className = fkSekme === "kontrol" ? "active" : ""; $("btnFkGor").className = fkSekme === "gor" ? "active" : "";
  $("fkSubeler").innerHTML = tumSube() ? SUBE_IDLERI.map(id => '<button type="button" class="btn ' + (id === fkSube ? "btn-primary" : "btn-gray") + '" aria-pressed="' + (id === fkSube) + '" onclick="fkSubeSec(\'' + id + '\')">' + (id === fkSube ? "✓ " : "") + esc(subeAdi(id)) + '</button>').join("") : '<b>' + esc(subeAdi(fkSube)) + '</b>';
  $("fkSubeNot").innerText = !fkSube ? "Önce şubeyi seçin." : !fkHazir ? "⏳ " + subeAdi(fkSube) + " ürün listesi açılıyor…" : subeAdi(fkSube) + " şubesinin sistemdeki son fiyatları kullanılıyor.";
  $("fkOkut").style.display = fkSube && fkHazir ? "block" : "none";
  fkKartCiz(); fkListeCiz();
}
