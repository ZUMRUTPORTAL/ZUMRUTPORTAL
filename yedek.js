/* YEDEK ve ESKİ KAYIT TEMİZLİĞİ (yalnız "Tüm Şubeler" yöneticisi). tahsilat.js'ten sonra yüklenir.
   Yedek tek ZIP dosyasıdır: şube şube fatura Excel'i ve XML'i, tahsilat fotoğrafları ve gün gün PDF'leri, bütün kayıtların ham hali (veriler.json).
   Temizlik: 15 günü geçen faturalar (alış fiyatları ve çöp kutusundakilerle) ve tahsilat fotoğrafları. YALNIZ az önce indirilen yedeğin içindeki, o andan beri değişmemiş kayıtlar silinir.
   Eksik listesi, Ana Eksik, transferler, ürün listesi, fiyatlar, personel ve ayarlar hiçbir zaman silinmez. */
const YEDEK_GUN = 15;
const YEDEK_KOLEKSIYON = ["invoices", "tahsilat", "eksikler", "unlisted", "profiles", "meta", "productBuckets", "fiyatKovalari", "altKat", "sigaraDepo", "sigaraHareket", "mesajlar", "drafts"];
let yedekSon = 0, yedekSuruyor = false, yedekZamanlayici = null, yedekEskiler = null;   // yedekEskiler: {eski, ad, t} son inen yedeğin içindeki silinebilecek kayıtlar
const yedekAlabilir = () => !!aktifKullanici && aktifKullanici.rol === "admin" && tumSube();

const yedekDuz = v => v && typeof v.toMillis === "function" ? { __zaman: v.toMillis() } : Array.isArray(v) ? v.map(yedekDuz) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, yedekDuz(x)])) : v;
const yedekSurum = f => zamanMs(f.updatedAt) || zamanMs(f.createdAt);
/* Silinmesi gereken eski kayıtlar. Tarihi okunamayan kayıt silinmez. */
function eskiKayitlar(faturalar, tahsilat, simdi) {
  const sinir = simdi - YEDEK_GUN * 864e5, eski = t => t > 0 && t < sinir;
  return { fatura: faturalar.filter(f => eski(faturaTarihi(f).getTime())), tahsilat: tahsilat.filter(x => eski(zamanMs(x.createdAt))) };
}
function yedekFaturaExcel(l, fiyatlar) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, kalemSayfasi(l.flatMap(f => satirlariHazirla(f, fiyatlar))), "Tüm Kalemler");
  XLSX.utils.book_append_sheet(wb, faturaOzetSayfasi(l), "Fatura Özeti");
  return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
}

async function yedekAl(kendiliginden) {
  if (!yedekAlabilir() || yedekSuruyor) return;
  if (!window.XLSX) { alert("Excel kütüphanesi yüklenemedi. İnterneti kontrol edip sayfayı yenileyin."); return; }
  const durum = t => { $("yedekDurum").innerText = t; $("yedekDurum").style.display = "block"; };
  yedekSuruyor = $("btnYedekAl").disabled = $("yedekBant").disabled = true;
  yedekEskiler = null;
  uyari("⏳ Yedek hazırlanıyor, sayfayı kapatmayın…", false, 60000);
  try {
    const t = new Date(), veri = {}, ham = {}, dosyalar = [], kod = new TextEncoder(), metin = (ad, m) => dosyalar.push({ ad, veri: kod.encode(m) });
    // Sunucudan okunur: cihazda kalmış eski kopya yedek sayılmasın
    for (const k of YEDEK_KOLEKSIYON) {
      durum("Okunuyor: " + k);
      const s = await db.collection(k).get({ source: "server" });
      ham[k] = s.docs.map(d => Object.assign({ id: d.id }, d.data()));
      veri[k] = Object.fromEntries(s.docs.map(d => [d.id, yedekDuz(d.data())]));
    }
    const g = await db.collection("auditLog").where("ts", ">=", firebase.firestore.Timestamp.fromMillis(t.getTime() - YEDEK_GUN * 864e5)).get({ source: "server" });
    veri.auditLog = Object.fromEntries(g.docs.map(d => [d.id, yedekDuz(d.data())]));

    durum("Fatura Excel'leri hazırlanıyor");
    const faturalar = ham.invoices.filter(f => f.silindi !== true), fiyatlar = faturalar.length ? await faturaFiyatlari(faturalar) : null;
    for (const sube of SUBE_IDLERI) {
      const l = faturalar.filter(f => faturaSubeId(f) === sube).sort((a, b) => faturaTarihi(a) - faturaTarihi(b));
      if (!l.length) continue;
      dosyalar.push({ ad: "Faturalar/Faturalar " + dosyaAdiSade(subeAdi(sube)) + ".xlsx", veri: yedekFaturaExcel(l, fiyatlar) });
      l.forEach(f => metin("Faturalar/XML " + dosyaAdiSade(subeAdi(sube)) + "/" + xmlAdi(f), faturaXml(f, fiyatlar)));
    }
    const eksik = [], gunler = tahsilatDosyalari(ham.tahsilat), yazi = gunler.length ? await pdfYazisiYukle() : null, yedeklenen = new Set();
    for (const [i, d] of gunler.entries()) {
      durum("Tahsilat dosyaları: " + (i + 1) + " / " + gunler.length);
      const f = await tahsilatFotolariTopla(d.l, eksik);
      if (!f.length) continue;
      f.forEach(x => { dosyalar.push({ ad: "Tahsilat Dosyalari/" + tahsilatDosyaAdi(d) + "/" + x.ad, veri: x.veri }); yedeklenen.add(x.x.id); });
      dosyalar.push({ ad: "Tahsilat Dosyalari/" + tahsilatDosyaAdi(d) + ".pdf", veri: await tahsilatPdf(d, f, yazi) });
    }
    metin("veriler.json", JSON.stringify({ surum: SURUM, zaman: t.getTime(), veri }));
    metin("OKU.txt", "ZÜMRÜT PORTAL YEDEĞİ\r\n" + t.toLocaleString("tr-TR") + "\r\n\r\nFaturalar: şube şube Excel, her fatura ayrı XML (" + faturalar.length + " fatura)\r\nTahsilat Dosyalari: fotoğraflar ve gün gün PDF (" + yedeklenen.size + " fotoğraf)\r\nveriler.json: portaldaki bütün kayıtlar (geri yükleme için)\r\n\r\nEksik Takibi ve Aşağı Kat fotoğrafları bu dosyada yoktur; portaldan da silinmez.\r\nBu dosyada fiyatlar ve personel bilgileri vardır, başkasıyla paylaşmayın.\r\n");
    const zip = zipYaz(dosyalar), ad = "Zumrut_Yedek_" + tarihYmd(t) + "_" + String(t.getHours()).padStart(2, "0") + String(t.getMinutes()).padStart(2, "0") + ".zip", mb = sayiYaz(Math.max(0.1, Math.round(zip.size / 104857.6) / 10));
    excelHazirAc(zip, ad, faturalar.length + " fatura, " + yedeklenen.size + " tahsilat fotoğrafı, " + mb + " MB.\nDosyanın adı: " + ad + "\nTelefonda Dosyalar uygulamasında, bilgisayarda İndirilenler klasöründe." + (eksik.length ? "\n⚠️ " + eksik.length + " fotoğraf okunamadı, yedekte yok." : ""), "Yedek");
    $("excelHazirYer").style.display = typeof window.showSaveFilePicker === "function" ? "" : "none";
    dosyaIndir(zip, ad);
    yedekSon = t.getTime();
    Depo.yaz("zumrut_yedek_son", yedekSon);
    db.collection("meta").doc("yedek").set({ t: yedekSon, ad: aktifKullanici.ad || "" }).catch(() => { /* kurallar henüz yayınlanmadı: yalnız bu cihaz bilir */ });
    islemKaydet("yedek", ad + " (" + faturalar.length + " fatura, " + yedeklenen.size + " tahsilat fotoğrafı, " + mb + " MB)");
    durum("✅ " + ad + " indirildi (" + mb + " MB)." + (eksik.length ? " ⚠️ " + eksik.length + " fotoğraf okunamadı, yedekte yok." : ""));
    $("okunduUyari").style.display = "none";
    yedekCiz();
    const eski = eskiKayitlar(ham.invoices, ham.tahsilat.filter(x => yedeklenen.has(x.id)), Date.now());
    if (eski.fatura.length || eski.tahsilat.length) { yedekEskiler = { eski, ad, t: Date.now() }; $("excelHazirTemizle").style.display = ""; }   // silme ancak yönetici dosyayı kaydettiğini söyleyince sorulur
  } catch (e) {
    $("okunduUyari").style.display = "none";
    durum("❌ Yedek alınamadı: " + hataMetni(e) + " Hiçbir kayıt silinmedi.");
    if (!kendiliginden) alert("Yedek alınamadı: " + hataMetni(e) + "\nHiçbir kayıt silinmedi.");
  } finally { yedekSuruyor = $("btnYedekAl").disabled = $("yedekBant").disabled = false; }
}

// Klasör seçtirebilen tarayıcıda (bilgisayar) yedeği istenen yere yazar
async function yedekYerSec() {
  if (!excelHazir) return;
  const dosya = excelHazir.dosya;
  try {
    const yer = await window.showSaveFilePicker({ suggestedName: dosya.name }), w = await yer.createWritable();
    await w.write(dosya); await w.close();
    uyari("✅ Kaydedildi: " + yer.name, false, 3500);
  } catch (e) { if (e.name !== "AbortError") alert("Kaydedilemedi: " + hataMetni(e)); }
}
async function yedekTemizle() {
  const y = yedekEskiler;
  if (!y || !yedekAlabilir() || yedekSuruyor) return;
  if (Date.now() - y.t > 36e5) { yedekEskiler = null; excelHazirKapat(); alert("Bu yedeğin üstünden 1 saatten çok geçti. Silmek için yeniden yedek alın."); return; }
  yedekSuruyor = $("btnYedekAl").disabled = $("yedekBant").disabled = $("excelHazirTemizle").disabled = true;
  try { if (await eskileriSil(y.eski, y.ad)) { yedekEskiler = null; excelHazirKapat(); } }
  catch (e) { $("okunduUyari").style.display = "none"; alert("Silme tamamlanamadı: " + hataMetni(e) + "\nSilinmeyen kayıtlar portalda duruyor, yedek dosyanızda hepsi var."); }
  finally { yedekSuruyor = $("btnYedekAl").disabled = $("yedekBant").disabled = $("excelHazirTemizle").disabled = false; }
}
/* Tarayıcı, dosyanın gerçekten kaydedildiğini bildirmez; silmeden önce yönetici dosyayı gördüğünü onaylar. → silindiyse true */
async function eskileriSil(eski, ad) {
  const nf = eski.fatura.length, nt = eski.tahsilat.length;
  const say = [nf ? nf + " fatura" : "", nt ? nt + " tahsilat fotoğrafı" : ""].filter(Boolean).join(" ve ");
  if (!confirm("💾 Yedek indirildi: " + ad + "\n\nÖnce indirilenlere bakın, dosya orada mı?\n\n" + YEDEK_GUN + " günü geçen " + say + " portaldan KALICI olarak silinecek. Geri alınamaz, yalnız bu yedekte kalır.\n\nEksik listesi ve Ana Eksik'e dokunulmaz.\n\nTamam: sil     İptal: portalda kalsın")) { uyari("Yedek alındı, hiçbir kayıt silinmedi", false, 3500); return false; }
  let silinen = 0, atlanan = 0;
  for (const f of eski.fatura) {
    const s = await db.collection("invoices").doc(f.id).get({ source: "server" });
    if (!s.exists) continue;
    if (yedekSurum(s.data()) !== yedekSurum(f)) { atlanan++; continue; }   // yedekten sonra değiştirilmiş: kalsın, sonraki yedeğe girer
    const w = db.batch();
    w.delete(db.collection("invoices").doc(f.id));
    w.delete(db.collection("fiyatKovalari").doc("alis_" + f.id));
    await w.commit();
    silinen++;
  }
  for (let i = 0; i < nt; i += 200) {
    const w = db.batch(), l = eski.tahsilat.slice(i, i + 200);
    l.forEach(x => { w.delete(db.collection("tahsilat").doc(x.id)); w.delete(db.collection("tahsilatFoto").doc(x.id)); });
    await w.commit();
    l.forEach(x => { tahsilatFotolar.delete(x.id); idbYaz("tahsilatFoto_" + x.id, ""); });
  }
  islemKaydet("temizlik", YEDEK_GUN + " günden eski " + silinen + " fatura ve " + nt + " tahsilat fotoğrafı silindi. Yedek: " + ad);
  $("yedekDurum").innerText += "\n🧹 " + silinen + " fatura ve " + nt + " tahsilat fotoğrafı portaldan silindi." + (atlanan ? " " + atlanan + " fatura yedekten sonra değiştiği için duruyor." : "");
  uyari("🧹 Eski kayıtlar silindi", false, 3500);
  yedekCiz();
  return true;
}

const yedekBugun = () => !!yedekSon && tarihYmd(new Date(yedekSon)) === tarihYmd(new Date());
function yedekCiz() {
  const acik = yedekAlabilir();
  $("yedekBant").style.display = acik && !yedekBugun() ? "block" : "none";
  if (!acik) return;
  $("yedekSonBilgi").innerText = yedekSon ? "Son yedek: " + new Date(yedekSon).toLocaleString("tr-TR", { dateStyle: "medium", timeStyle: "short" }) : "Henüz yedek alınmadı.";
  $("yedekOtomatik").checked = Depo.oku("zumrut_yedek_oto", false) === true;
  const e = eskiKayitlar(Object.values(tumFaturalar).concat(Object.values(copFaturalar)), tahsilatlar, Date.now());
  $("yedekEski").innerText = e.fatura.length || e.tahsilat.length ? "Şu an " + YEDEK_GUN + " günü geçen " + e.fatura.length + " fatura ve " + e.tahsilat.length + " tahsilat fotoğrafı var. Yedek inince silinmeleri için onayınız istenir." : YEDEK_GUN + " günü geçen kayıt yok.";
}
function yedekOtomatikDegis(kutu) { Depo.yaz("zumrut_yedek_oto", kutu.checked); if (kutu.checked && !yedekBugun()) yedekAl(true); }

function yedekSifirla() { clearTimeout(yedekZamanlayici); yedekSon = 0; yedekEskiler = null; if (excelHazir) excelHazirKapat(); if ($("yedekBant")) { $("yedekBant").style.display = "none"; $("yedekDurum").style.display = "none"; } }
function yedekBaslat() {
  $("btnTabYedek").style.display = yedekAlabilir() ? "" : "none";
  if (!yedekAlabilir()) return;
  yedekSon = +Depo.oku("zumrut_yedek_son", 0) || 0;
  const oto = () => { if (Depo.oku("zumrut_yedek_oto", false) === true && !yedekBugun()) yedekZamanlayici = setTimeout(() => { if (yedekAlabilir() && !yedekBugun()) yedekAl(true); }, 6000); };
  db.collection("meta").doc("yedek").get().then(d => { if (yedekAlabilir() && d.exists) yedekSon = Math.max(yedekSon, +d.data().t || 0); }, () => {}).then(() => { if (yedekAlabilir()) { yedekCiz(); oto(); } });
}
