# Test raporu (0.14.1)

## A) SİMÜLASYON / otomatik testler (sahte sağlayıcı yanıtları)  — geçti
| Takım | Sonuç |
|---|---|
| Backend pytest (borsa adaptörleri, FX, köprü sözleşmesi, sağlayıcı yöneticisi, sır sızıntısı, loopback koruması) | 507 geçti |
| Frontend birim (`npm test`) | 192 geçti |
| e2e (fake_stack): FX 35 parite, FXCM/Dukascopy kaynak seçici, sağlayıcı ayarları/sızıntı, grafik/alarm/çizim regresyonu | geçti |

Bu testler sağlayıcılara **bağlanmaz**; yalnızca kodun sözleşmeye uyduğunu gösterir.

## B) GERÇEK bağlantı testleri — ÇALIŞTIRILMADI
Geliştirme ortamında sağlayıcı sunucularına/SDK'lara erişim yok. Hiçbir sağlayıcı için gerçek canlı veri alınmadı.

| Sağlayıcı | Gerçek test durumu | Nasıl çalıştırılır |
|---|---|---|
| OANDA | çalıştırılmadı | token'ı Ayarlar'a girin → `python -m tools.verify_provider oanda --seconds 60` |
| Tiingo | çalıştırılmadı | `... tiingo` |
| FXCM | çalıştırılmadı (köprü + SDK gerekir) | `bridges/README.md`, sonra `... fxcm` |
| Dukascopy | çalıştırılmadı (köprü + JDK gerekir) | `bridges/README.md`, sonra `... dukascopy` |

Araç: 35 pariteyi kota ile sınar, 1H/1D geçmiş mumu (UTC hizası, OHLC tutarlılığı), canlı akışı (`--seconds 3600` ile uzun süreli) denetler ve `data/live_verification_<id>.md` yazar. Çıktı yoksa test geçmiş sayılmaz.

## 0.15.0 (Aşama 8)
- Backend 516 test geçti (yeni: `test_candle_cache.py` — kapanmış mum filtresi, borsa izolasyonu, prune, geçmişte önbellek yedeği / güncel istekte bayat veri yok). Borsa yanıtları SİMÜLASYON.
- Birim (npm test) geçti; frontend üretim derlemesi başarılı.
- electron-builder yapılandırması Linux'ta NSIS betiği aşamasına kadar doğrulandı; son adım wine istediği için durdu. **Gerçek .exe üretimi ve Windows testi: YAPILMADI.**

## 0.15.1 (Apache-2.0, lisans denetimi)
- Başlangıç (geliştirme öncesi): birim 192/192, backend 516/516. Sonrası (SPDX başlıkları eklendikten sonra): birim 192/192, backend 516/516, `tsc --noEmit` temiz, arayüz derlemesi başarılı.
- Lisans denetimi: 147 paket tarandı; GPL/AGPL/LGPL yok. MPL-2.0 (zayıf copyleft, dosya düzeyi): `certifi` (arka uç paketine girer, değiştirilmedi) ve `lightningcss` (yalnızca derleme zamanı). Detay: docs/THIRD_PARTY_LICENSES.md.

## 0.16.0 (Aşama 1: çalışma alanı + çizim kalıcılığı)
Başlangıç: birim 192, backend 516 → Sonra: **birim 212, backend 521** (hepsi geçti).
- Yeni backend testleri (`test_userdata.py`, gerçek SQLite): migration tekrar çalışmaz/veri korunur, çalışma alanı CRUD + benzersiz ad, varsayılan, çizim kapsamı değiştirme + doğrulama, API akışı, **uygulama yeniden başlatınca verinin durması**, loopback koruması.
- Yeni birim testleri (`stage1.*.test.mjs`): eşitleme motoru (açılışta geri yükleme, çizim göçü, hata/çevrimdışı, otomatik kayıt, çalışma alanı bağımsızlığı, **boş depo kaydı ezmez**), çizim görünürlüğü/önizleme/birleştir/değiştir/gidiş-dönüş.
- Yeni uçtan uca test (`stage1_workspace.py`, gerçek Chromium + gerçek backend/SQLite; borsa verisi fake_stack): 41 kontrol — çizim veritabanına yazılır, aynı çizim 1H/4H/1D'de **piksel olarak** görünür, 1H-kısıtlı çizim 4H'de görünmez, iki çalışma alanı bağımsız, geçiş/yeniden adlandırma/kopyalama/varsayılan/onaylı silme, **yerel depo silinince çalışma alanı ve çizim geri gelir**, JSON önizleme/birleştir/değiştir/geçersiz dosya.
- Test sırasında bulunan hata: yerel depo silinirken eşitleyici backend'deki sağlam oturum kaydını boşla eziyordu → düzeltildi, birim testi eklendi.
- Gerileme: tüm uçtan uca paketler (alerts, chart, drawings, indicators, partA–G, FX, sağlayıcılar, pan, Telegram, stage1) **24/24 çıkış kodu 0**; her test taze backend verisiyle çalıştırıldı (çalışma alanı/çizim artık veritabanında kalıcı olduğundan testler arası sızıntı olmasın diye).
- Gerileme sırasında bulunan hata: yeni çalışma alanı yönetimi eski "Grafik düzenleri → Mevcut düzeni kaydet…" ve özel düzen silme menüsünü kaldırmıştı → geri konuldu (partA yakaladı).

## 0.17.0 (Aşama 2: alarmlar)
Başlangıç (aşama öncesi): birim 212, backend 521 → Sonra: **birim 217, backend 527**.
- Yeni backend testleri (`test_alert_stage2.py`, gerçek motor + SQLite): mum kapanışı alarmı mum içi sıçramada tetiklenmez / kapanış mumunda tetiklenir / aynı kapanış yinelenmez, yüklemede geçmiş mumlarla tetiklenmez, her temasta asgari 5 sn bekleme, kanal bayrakları ve geçmiş alanları, doğrulama kuralları, **v1→v2 migration (alarm ve geçmiş korunur, ikinci açılışta sorunsuz)**. Eski 2 test "ses de kanaldır" davranışına göre güncellendi.
- Yeni birim testleri (`stage2.alerts.test.mjs`): bildirim tercihleri, ses planı ve (sahte AudioContext ile) çalma, geçmiş filtreleri, sürükleyerek düzenlemenin yeni alanları koruması.
- Yeni uçtan uca test (`stage2_alerts.py`, gerçek Chromium + backend; borsa/Telegram simüle, Notification/AudioContext sahte ve sayılıyor): alarm penceresi seçenekleri, API'de doğru kayıt, düzenlemede korunma, kanal bazlı bildirim (masaüstü yalnız A,B; ses yalnız A,C), genel ayar kapalıyken bildirim yok ama geçmiş var, ayarların yeniden açılışta korunması, geçmiş filtre/arama, geçmişin kalıcılığı. 26 kontrol.
- Testte bulunan hata: Bildirim ayarları penceresi üst bileşen yeniden çizilince mesaj/ayarlarını sıfırlıyordu → düzeltildi.
- Gerileme: 25 uçtan uca paketin tamamı geçti (24 önceki + stage2). Tek sorun `partB4_alert_drag` idi: sahte BTC fiyatı duvar saatine bağlı olduğundan günün saatine göre alarm sürükleme testi gerçekten tetiklenebiliyordu (ürün hatası değil, test düzeneği). `fake_stack.py` artık `BGD_FAKE_OFFSET` ile fiyat eğrisini sabit bölgeye çekebiliyor (`pick_offset.py`), test yeniden geçti.

## Aşama 3 (0.18.0) — önbellekli açılış + bağlantı paneli
- Birim: 220/220. Backend: 535/535 (yeni `test_stage3_connections.py`, 8 test). `tsc --noEmit` temiz.
- E2E (gerçek tarayıcı + gerçek backend/SQLite; borsa SİMÜLASYON): tüm paketler geçti; yeni `stage3_connections` 23 kontrol (önbellek taze veriyi beklemeden 0.9 sn'de göründü, taze veri hatasında önbellek bayat uyarısıyla kaldı, Binance kopunca yeniden bağlanma sayacı arttı, Coinbase etkilenmedi).
- Testin yakaladığı hata: taze veri hızlı hata verirse önbellek gösterilmiyordu (yarış durumu) → düzeltildi.
- Gerçek sağlayıcı bağlantıları test EDİLMEDİ.

## Aşama 4 (0.19.0) — komut paleti, kısayollar, ekran görüntüsü
- Birim 228/228 (8 yeni), backend 535/535, `tsc` temiz, tüm e2e paketleri geçti (yeni `stage4_palette_shot`: 33 kontrol, gerçek tarayıcı + backend; borsa SİMÜLASYON).
- Ekran görüntüsü dosyası PIL ile piksel düzeyinde doğrulandı: PNG/JPEG imzası, çizim rengi (yatay çizgi) var, mum yeşil/kırmızı var, şerit açık/kapalı yükseklik farkı, %50 ölçek yarı boyut, JPEG kalitesi dosya boyutunu değiştiriyor.
- Kaydetme penceresi yolu SAHTE `showSaveFilePicker` ile test edildi (çağrı, dosya adı, veri, iptal); gerçek işletim sistemi penceresi test EDİLMEDİ.
- Windows/Electron'da denenmedi.

## Aşama 5 (0.20.0) — sekmeler + çoklu grafik
- Birim 245/245 (17 yeni: pano modeli, sekme deposu, istek paylaşımı, çizim görünümleri), backend 535/535, `tsc` temiz.
- E2E: yeni `stage5_multichart` 53 kontrol (gerçek tarayıcı + backend, borsa SİMÜLASYON): düzenler ve geometri, bağlantı grupları (sembol/zaman dilimi/bağımsız), pano başına gösterge, çizim pikselleri (aynı sembolde görünür, farklı sembolde değil), boyutlandırma + kalıcılık, 1H+4H için tek ağ isteği, sekmeler (yeni/kapat/sürükle/kısayol), ekran görüntüsü yalnızca etkin grafik, dar pencere.
- Regresyon: önceki tüm paketler geçti. `stage1_workspace` test yardımcısı güncellendi (zaman dilimi artık `bgd.tabs.v1` üzerinden değişiyor; uygulama davranışı değil test düzeneği).
- Test sırasında yakalanan hatalar: pano içeriği 0 yükseklikte kalıyordu (flex), bağlantı rozeti grafik düğmelerinin üstüne biniyordu → düzeltildi.
- Windows/Electron'da denenmedi.

## Aşama 6 (0.21.0) — çoklu TF paneli + backtest
- Birim 269/269 (24 yeni): look-ahead testi (veri kesme + gelecek mumları bozma → geçmiş işlemler ve özsermaye aynı), elle hesaplı dolum/PnL, SL/TP/gap/aynı mum, short/ters sinyal, maliyetler (kripto/FX), metrikler, eksik veri raporu, FX hafta sonu, RSI, dışa aktarma, sayfalama; MTF satır/trend/bayat veri/doğrulama. Backend 535/535, `tsc` temiz.
- E2E `stage6_mtf_backtest`: 53 kontrol (gerçek tarayıcı + backend; borsa verisi SİMÜLASYON). Backtest işlemleri aynı mumlar üzerinde BAĞIMSIZ Python MA-kesişim hesabıyla zaman ve fiyat olarak birebir, final özsermaye bileşik hesapla aynı çıktı. Bayat veri, 34 sn'lik gerçek yenileme beklenerek test edildi.
- Test sırasında yakalanan: yok (yalnızca test ayrıştırıcı/ortam düzeltmeleri: kaydetme penceresi devre dışı, tabs deposu önceliği).
- Gerçek sağlayıcı verisi, Windows/Electron ile denenmedi.

## 0.22.0 — Aşama 7 öncesi düzeltmeler
- Birim 286+/hepsi geçti; backend 543/543 (8 yeni Pyth testi: sembol eşleme, ölçek/zaman, kimlik doğrulama, geçmiş/yedek, akış tekrar bastırma, kopma-yeniden bağlanma, sağlayıcı API akışı, anahtar sızıntısı yok); `tsc` temiz.
- E2E (tarayıcı + backend; borsa ve Pyth verisi SİMÜLASYON): fix1_drawings 36, fix3_visual 8, fix4_independent 21, stage5_multichart 54, pyth_e2e 24 kontrol + mevcut tüm suite'lerin regresyonu (bkz. sonuç).
- GERÇEK Pyth bağlantısı: DOĞRULANMADI (sandbox ağı kapalı) → `scripts/pyth_live_check.py` kullanıcı tarafından çalıştırılmalı.

## 0.22.1
- Birim 289/289 (3 yeni: kesirli indeks → piksel). E2E `fix5_crosstf`: 1H'de çizilen dikdörtgen 1H/2H/4H/12H/1D/1W'de görünür ve sol kenara yapışmaz (piksel testi). Hata, düzeltmeden önce aynı senaryoda yeniden üretildi (4H/1D/1W'de nesne yok, koordinat x=0).
- Logo/AppUserModelID Windows'ta denenmedi (yalnızca söz dizimi denetlendi).

## 0.23.0 (Aşama 7)
- Birim 294/294, backend 547/547, `tsc` temiz. Tam tarayıcı regresyonu: **36/36 suite başarılı** (borsa/FX/Pyth verisi simülasyon). Yeni: `stage7_logs` (10 kontrol), `stage7.electron.test.mjs` (4, sahte updater), `test_logs.py` (4).
- Doğrulanmayanlar: Windows installer/portable, gerçek GitHub güncelleme akışı, Electron günlüğü ve görev çubuğu logosu (Windows), gerçek Pyth/FX bağlantıları.
