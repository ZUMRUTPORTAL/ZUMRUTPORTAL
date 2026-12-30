/* FATURA EXCEL'İ: alış fiyatı hesaplayan .xlsx dosyası.
   Kullanılan tablo kitaplığının ücretsiz sürümü renk, açılır liste ve sabit sütun yazamadığından dosya burada kurulur.
   Sondaki sarı kutulara tedarikçi faturasındaki fiyat yazılır; adet başı net alış (KDV hariç) "Alış Kdv"nin yanında çıkar ve
   "A.Birim Fiyat-1" sütununa geçer. Kutu boşsa oradaki kayıtlı fiyat kalır. */
const FIYAT_BASLIK = ["Fatura Fiyatı", "Fiyat Birimi", "Kutu İçi Adet", "İskonto-1 %", "İskonto-2 %", "İskonto-3 %", "Net Tutar"], NET_BASLIK = "Net Alış (Adet)";
const SUTUN_ALIS = 5, SUTUN_ADET = 3, SUTUN_NET = 7, SUTUN_GIRIS = 21;   // F, D, H ve V sütunları
const excelYeri = k => k < SUTUN_NET ? k : k + 1;   // BASLIKLAR'daki sıra → dosyadaki sütun: H'ye net alış girdiği için sonrakiler bir kayar

function sutunAdi(n) { let s = ""; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; }
const xmlYaz = s => String(s == null ? "" : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function hucreXml(adres, v, stil, formul) {
  const s = stil ? ' s="' + stil + '"' : "", f = formul ? "<f>" + xmlYaz(formul) + "</f>" : "";
  if (typeof v === "number" && isFinite(v)) return '<c r="' + adres + '"' + s + ">" + f + "<v>" + v + "</v></c>";
  if (!f && (v === "" || v == null)) return s ? '<c r="' + adres + '"' + s + "/>" : "";
  return '<c r="' + adres + '"' + s + ' t="str">' + f + "<v>" + xmlYaz(v) + "</v></c>";
}
const sayfaXml = (gorunum, genislik, satirlar, ek) => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews>' + gorunum + "</sheetViews><cols>" +
  genislik.map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join("") + "</cols><sheetData>" + satirlar.join("") + "</sheetData>" + (ek || "") + "</worksheet>";

/* Stil numaraları: 1 başlık, 2 giriş başlığı, 3 giriş kutusu, 4 sonuç başlığı, 5 sonuç, 6 para */
const EXCEL_STIL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00##"/></numFmts>' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>' +
  '<fills count="7"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' + ["E7E9EC", "FFD54F", "FFF8DC", "A5D6A7", "E8F5E9"].map(r => '<fill><patternFill patternType="solid"><fgColor rgb="FF' + r + '"/><bgColor indexed="64"/></patternFill></fill>').join("") + "</fills>" +
  '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>' + ["left", "right", "top", "bottom"].map(k => "<" + k + ' style="thin"><color rgb="FFC9B458"/></' + k + ">").join("") + "<diagonal/></border></borders>" +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  [[0, 1, 2, 0], [0, 1, 3, 1], [0, 0, 4, 1], [0, 1, 5, 0], [164, 1, 6, 0], [164, 0, 0, 0]].map(([n, f, d, k]) => '<xf numFmtId="' + n + '" fontId="' + f + '" fillId="' + d + '" borderId="' + k + '" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>').join("") +
  '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="1"><dxf><font><b/><color rgb="FFB91C1C"/></font><fill><patternFill><bgColor rgb="FFFEE2E2"/></patternFill></fill></dxf></dxfs></styleSheet>';

function kalemSayfaXml(satirlar, genislik) {
  const n = satirlar.length + 1, [U, V, W, X, Y, Z, TUTAR] = FIYAT_BASLIK.map((_, i) => sutunAdi(SUTUN_GIRIS + i)), NET = sutunAdi(SUTUN_NET), ad = sutunAdi(SUTUN_ADET);
  const araya = (l, x) => l.slice(0, SUTUN_NET).concat([x], l.slice(SUTUN_NET));
  const xml = ['<row r="1">' + araya(BASLIKLAR.map((b, i) => hucreXml(sutunAdi(excelYeri(i)) + 1, b, 1)), hucreXml(NET + 1, NET_BASLIK, 4)).join("") + FIYAT_BASLIK.map((b, i) => hucreXml(sutunAdi(SUTUN_GIRIS + i) + 1, b, i < 6 ? 2 : 4)).join("") + "</row>"];
  satirlar.forEach((s, i) => {
    const r = i + 2, kayitli = typeof s[SUTUN_ALIS] === "number" ? s[SUTUN_ALIS] : "";
    const net = hucreXml(NET + r, "", 5, "IF(N(" + U + r + ')<=0,"",IF(AND(LEFT(' + V + r + ',1)="K",N(' + W + r + ')<=0),"KUTU İÇİ ADET YAZIN",ROUND(' + U + r + "/IF(LEFT(" + V + r + ',1)="K",' + W + r + ",1)*" + [X, Y, Z].map(k => "(1-N(" + k + r + ")/100)").join("*") + ",4)))");
    xml.push('<row r="' + r + '">' + araya(s.map((v, k) => k === SUTUN_ALIS ? hucreXml("F" + r, kayitli, 0, "IF(ISNUMBER(" + NET + r + ")," + NET + r + "," + (kayitli === "" ? '""' : kayitli) + ")") : hucreXml(sutunAdi(excelYeri(k)) + r, v)), net).join("") +
      [U, V, W, X, Y, Z].map(k => hucreXml(k + r, k === V ? "ADET" : "", 3)).join("") +
      hucreXml(TUTAR + r, "", 5, "IF(ISNUMBER(" + NET + r + "),ROUND(" + NET + r + "*" + ad + r + ",2)," + NET + r + ")") + "</row>");   // eksik yazılınca uyarı burada da görünür
  });
  const kural = (tur, islem, alan, a, b, baslik, metin) => '<dataValidation type="' + tur + '"' + (islem ? ' operator="' + islem + '"' : "") + ' allowBlank="1" showErrorMessage="1" showInputMessage="1" errorTitle="' + baslik + '" error="' + metin + '" promptTitle="' + baslik + '" prompt="' + metin + '" sqref="' + alan + '"><formula1>' + a + "</formula1>" + (b === "" ? "" : "<formula2>" + b + "</formula2>") + "</dataValidation>";
  const alan = (a, b) => a + "2:" + (b || a) + n;
  return sayfaXml('<sheetView tabSelected="1" workbookViewId="0"><pane xSplit="4" ySplit="1" topLeftCell="' + U + '2" activePane="bottomRight" state="frozen"/><selection pane="topRight"/><selection pane="bottomLeft"/><selection pane="bottomRight" activeCell="' + U + '2" sqref="' + U + '2"/></sheetView>',
    araya(genislik.concat([10, 11].slice(0, BASLIKLAR.length - genislik.length)), 17).concat([14, 13, 14, 12, 12, 12, 22]), xml, !satirlar.length ? "" :
    '<conditionalFormatting sqref="' + alan(NET) + " " + alan(TUTAR) + '"><cfRule type="expression" dxfId="0" priority="1"><formula>LEFT($' + NET + '2,4)="KUTU"</formula></cfRule></conditionalFormatting><dataValidations count="4">' +
    kural("decimal", "greaterThanOrEqual", alan(U), 0, "", "Fatura fiyatı", "Faturadaki birim fiyat, KDV hariç, iskonto düşmeden. Örnek: 760,38") +
    kural("list", "", alan(V), '"ADET,KUTU"', "", "Fiyat birimi", "Fiyat bir adedinse ADET (AD), kolinin ya da kutunun ise KUTU (KL) seçin.") +
    kural("whole", "greaterThanOrEqual", alan(W), 1, "", "Kutu içi adet", "Yalnız KUTU seçince yazın: bir kolide kaç adet var? Örnek: 12") +
    kural("decimal", "between", alan(X, Z), 0, 100, "İskonto", "Yüzde olarak yazın. 5-5 iskontoda ilk kutuya 5, ikinciye 5.") + "</dataValidations>");
}
/* Fatura özeti; son sütun girilen fiyatlarla çıkan net tutardır, kâğıt faturadaki "Net Tutar" ile karşılaştırılır. */
function ozetSayfaXml(faturalar, satirSayisi) {
  const b = ["Fatura Başlığı", "Personel", "Fatura Tarihi", "Kalem Sayısı", "Toplam Adet", "Şube", "Toplam KG", "Girilen Net Tutar (KDV hariç)"], n = satirSayisi + 1, alan = k => "'Kalemler'!$" + k + "$2:$" + k + "$" + n, T = sutunAdi(SUTUN_GIRIS + FIYAT_BASLIK.length - 1), yer = ad => sutunAdi(excelYeri(BASLIKLAR.indexOf(ad)));
  return sayfaXml('<sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView>', [26, 20, 20, 14, 14, 12, 12, 30],
    ['<row r="1">' + b.map((x, i) => hucreXml(sutunAdi(i) + 1, x, 1)).join("") + "</row>"].concat(faturalar.map((f, i) => {
      const r = i + 2, t = miktarTopla(f.kalemler || []);
      return '<row r="' + r + '">' + [f.baslik || "", f.personel || "", f.tarih || "", (f.kalemler || []).length, t.adet, subeAdi(faturaSubeId(f)), t.kg].map((v, k) => hucreXml(sutunAdi(k) + r, v)).join("") +
        hucreXml("H" + r, 0, 6, "SUMPRODUCT((" + alan(yer("Fatura Başlığı")) + "=A" + r + ")*(" + alan(yer("Fatura Tarihi")) + "=C" + r + ")*(" + alan(yer("Personel")) + "=B" + r + ")," + alan(T) + ")") + "</row>";
    })));
}

let crcTablo = null;
function crc32(u) {
  if (!crcTablo) crcTablo = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
  let c = 0xffffffff;
  for (let i = 0; i < u.length; i++) c = crcTablo[(c ^ u[i]) & 255] ^ c >>> 8;
  return (c ^ 0xffffffff) >>> 0;
}
/* Sıkıştırmasız ZIP: [[ad, metin], …] → Uint8Array */
function zipYap(dosyalar) {
  const kod = new TextEncoder(), t = new Date(), saat = t.getHours() << 11 | t.getMinutes() << 5 | t.getSeconds() >> 1, gun = t.getFullYear() - 1980 << 9 | t.getMonth() + 1 << 5 | t.getDate(), govde = [], merkez = [];
  let yer = 0;
  for (const [ad, metin] of dosyalar) {
    const a = kod.encode(ad), v = kod.encode(metin), ortak = new DataView(new ArrayBuffer(26));
    [[0, 20], [2, 0x800], [4, 0], [6, saat], [8, gun]].forEach(([o, x]) => ortak.setUint16(o, x, true));
    [[10, crc32(v)], [14, v.length], [18, v.length]].forEach(([o, x]) => ortak.setUint32(o, x, true));
    ortak.setUint16(22, a.length, true);
    const o = new Uint8Array(ortak.buffer), son = new DataView(new ArrayBuffer(14));
    son.setUint32(10, yer, true);
    govde.push(Uint8Array.of(80, 75, 3, 4), o, a, v);
    merkez.push(Uint8Array.of(80, 75, 1, 2, 20, 0), o, new Uint8Array(son.buffer), a);
    yer += 30 + a.length + v.length;
  }
  const boy = merkez.reduce((n, x) => n + x.length, 0), bitis = new DataView(new ArrayBuffer(22));
  bitis.setUint32(0, 0x06054b50, true); bitis.setUint16(8, dosyalar.length, true); bitis.setUint16(10, dosyalar.length, true); bitis.setUint32(12, boy, true); bitis.setUint32(16, yer, true);
  const p = govde.concat(merkez, new Uint8Array(bitis.buffer)), son = new Uint8Array(yer + boy + 22);
  let i = 0;
  for (const x of p) { son.set(x, i); i += x.length; }
  return son;
}
function faturaExceli(faturalar, fiyatlar) {
  const satirlar = faturalar.flatMap(f => satirlariHazirla(f, fiyatlar)), bas = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', ns = "http://schemas.openxmlformats.org/", iliski = ns + "officeDocument/2006/relationships", paket = ns + "package/2006/", tur = "application/vnd.openxmlformats-officedocument.spreadsheetml.";
  return zipYap([
    ["[Content_Types].xml", bas + '<Types xmlns="' + paket + 'content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="' + tur + 'sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="' + tur + 'styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="' + tur + 'worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="' + tur + 'worksheet+xml"/></Types>'],
    ["_rels/.rels", bas + '<Relationships xmlns="' + paket + 'relationships"><Relationship Id="rId1" Type="' + iliski + '/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ["xl/workbook.xml", bas + '<workbook xmlns="' + ns + 'spreadsheetml/2006/main" xmlns:r="' + iliski + '"><bookViews><workbookView activeTab="0"/></bookViews><sheets><sheet name="Kalemler" sheetId="1" r:id="rId1"/><sheet name="Fatura Özeti" sheetId="2" r:id="rId2"/></sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>'],
    ["xl/_rels/workbook.xml.rels", bas + '<Relationships xmlns="' + paket + 'relationships"><Relationship Id="rId1" Type="' + iliski + '/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="' + iliski + '/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="' + iliski + '/styles" Target="styles.xml"/></Relationships>'],
    ["xl/styles.xml", EXCEL_STIL],
    ["xl/worksheets/sheet1.xml", kalemSayfaXml(satirlar, KALEM_GENISLIK)],
    ["xl/worksheets/sheet2.xml", ozetSayfaXml(faturalar, satirlar.length)]
  ]);
}
function excelDosyasiIndir(faturalar, fiyatlar, ad) {
  dosyaIndir(new Blob([faturaExceli(faturalar, fiyatlar)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), ad);
}
