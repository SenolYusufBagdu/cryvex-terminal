# Bilinen Sorunlar

## #1 — Grafik bazen boş açılıyor / son muma gitmiyor (Aşama 3, kullanıcı bildirdi)

- **Tarih:** 2026-11-22
- **Ortam:** Windows, Electron, gerçek Coinbase verisi. Örnek: Coinbase BTC-USD, 12H, açık tema.
- **Belirti:** Watchlist fiyatları ve durum çubuğu ("gerçek zamanlı akış") çalışıyor, ancak grafikte mum görünmüyor veya grafik son muma kaydırılmıyor.
- **Ekran görüntüsünden gözlem:** Fiyat ekseni 4300–5900 aralığında (BTC ≈ 59.886 olmalı), son fiyat etiketi yok, zaman ekseni geleceğe taşıyor. Yani veri var ama görünür aralık verinin üzerinde değil.
- **Hipotez (doğrulanmadı):** Görünür aralık, `setData` ile aynı anda ve grafik boyutu henüz ölçülmeden (`autoSize`) ayarlanıyor olabilir; ya da geçmiş sayfa yükleme (`onNeedOlder`) görünümü kaydırıyor olabilir.
- **Yapılacak:** Aşama 4'e başlamadan önce düzeltilecek. Düzeltme: veri geldikten sonra boyut hazır olunca "son muma git" (aralığı sonda sabitle), "Sığdır"a ek olarak "Son muma git" düğmesi, regresyon testi.
- **Uygulanan düzeltme (0.3.1):** sıfırlamada fiyat ekseni zorla otomatik ölçeğe döner (ekran görüntüsündeki 4300–5900 ekseni elle/eski ölçekten kalmış olabilir); son muma gitme `scrollToPosition` + sabit `barSpacing` ile yapılır, boyut ölçümü bitmeden uygulanmışsa sonraki karede ve ResizeObserver ile yeniden uygulanır; soket dinleyici hataları artık birbirini durdurmaz ve yanlış "geçersiz mesaj" diye raporlanmaz; grafiğe "Son muma git" düğmesi eklendi.
- **Sınama:** sahte borsa ile `tests/e2e/chart_visible.py` (soğuk açılış, hızlı değişim, yeniden boyutlandırma, elle ölçeklenmiş eksen) hepsi geçiyor. Muhtemel kök neden bulundu: zaman dilimi değişirken grafik henüz eski zaman diliminin mumlarını gösterirken yeni zaman diliminin canlı mumu geliyor, `updateCandle` istisna fırlatıyor ve bu istisna soket dinleyicisinde yutulup sonraki dinleyicileri/yeniden yayını bozuyordu (indikatör testinde konsolda yakalandı). Artık `updateCandle` false döner ve veri katmanı tam yeniden yayın yapar.
- **Durum:** Düzeltme uygulandı, gerçek Coinbase verisinde kullanıcı doğrulaması bekleniyor. Sürerse DevTools (Ctrl+Shift+I) Console çıktısı istenir.


## #2 — Çerçevesiz Electron penceresi (Part A) Windows'ta doğrulanmadı

- **Durum:** `frame:false` ile kendi küçült/büyüt/kapat düğmeleri eklendi (IPC beyaz listesi, `contextIsolation` açık). Sandbox'ta ekran olmadığı için yalnızca sözdizimi ve tarayıcı modu test edildi.
- **Beklenen:** başlık çubuğu sürükleyerek taşır (`-webkit-app-region`), menü/düğmeler tıklanır, çift tıkla büyütme. Çalışmazsa Windows sürümü ve davranış bildirilmelidir.

## #3 — Part A'da yapılmayan istekler

Order Flow / Multi Chart çalışma alanları, Fırça/Ölçüm/Crosshair-modu araçları, çoklu Watchlist: Part A veya Part B kapsamında ve yukarıdaki README bölümünde açıklandığı gibi bilerek ertelendi.

## #4 — Part B: Electron/Windows'ta doğrulanmayanlar

- Sağ tık menüsü, Ctrl kısayolları ve kısayol değiştirme tarayıcıda (Playwright) test edildi. Electron'da varsayılan menü kaldırıldığı için F12/Ctrl+Shift+I, F5/Ctrl+R, F11 `before-input-event` ile elle tanımlandı; bunlar ve çerçevesiz pencere Windows'ta denenmelidir. Bir kısayol çalışmazsa Ayarlar > Klavye Kısayolları'ndan başka bir tuş atanabilir.

## #5 — Part B'de yapılmayanlar

Brush/Measure/Crosshair-modu araçları (dolayısıyla "Measurement" nesnesi), Order Flow ve Multi Chart çalışma alanları; alarm çizgisinin gövdesinden sürükleme (yalnızca tutamaç); "metni nesneye bağla" ayrı bağ olarak değil nesne etiketi olarak sunulur.

## #6 — Part C: doğrulanmayanlar ve yapılmayanlar

- Bid/Ask gerçek borsa verisiyle sandbox'ta karşılaştırılamadı (ağ kapalı); sahte akış + birim testlerle doğrulandı. Coinbase `ticker` yalnızca eşleşmelerde güncellenir; dolayısıyla Coinbase bid/ask Binance kadar sık değildir.
- Geri sayım e2e'de UTC hesabıyla karşılaştırıldı; gerçek akış gecikmesi Windows'ta denenmedi.
- Hızlı aralık düğmeleri yalnızca yüklü mumları kapsar (1Y/6A için yeterli geçmiş yüklenmemişse "geçmiş sınırlı" uyarısı çıkar).
- Eklenmeyen araçlar: Brush/Highlighter/Path (serbest çizim), Rotated Rectangle, Forecasting (Long/Short dışında Position forecast, Bars pattern, Ghost feed, Sector), Anchored VWAP, Fixed range/Anchored volume profile çizimleri, Regression trend, Flat/Disjoint/Parallel kanal varyantları, Disjoint angle. Açık renkli tema ve yüzen araç çubuğu da yapılmadı.
- Order Flow / Multi Chart hâlâ yok; Electron/Windows davranışları (menü, F tuşları, kısayollar) Windows'ta doğrulanmadı.

## #7 — FX (0.12.0): doğrulanmayanlar

- OANDA/Tiingo'ya sandbox'tan erişilemedi; adaptörler sağlayıcı belgelerindeki yanıt biçimleriyle yazılmış sahte fixture'larla test edildi. Gerçek anahtarla ilk çalıştırmada yanıt biçimi farkı çıkabilir (hata gizlenmez, arayüzde görünür).
- Tiingo: abonelik iptali yerel süzülür; ücretsiz plan WebSocket/`thresholdLevel` izni ve günlük mum derinliği doğrulanmadı. Günlük mumlar saatlikten UTC'de birleştirilir.
- OANDA canlı akışı ~1 sn REST yoklamasıdır (gerçek stream değil); tick hacmi yoklamada eksik sayılabilir, mum kapanınca REST ile düzeltilir.
- Hafta sonu piyasa kapalıyken yeni kote gelmez; son değerler eski zaman damgasıyla kalır ("delayed" olarak işaretlenir).
- Hiçbir ücretsiz kaynağın verisi çok kullanıcılı dağıtım için lisanslı kabul edilmez; üretimde lisans onayı olmadan FX kapalıdır.

## #8 — FXCM / Dukascopy (0.13.0)

- Köprüler (`bridges/fxcm/bridge.py`, `bridges/dukascopy`) hiç çalıştırılmadı/derlenmedi; ForexConnect `get_history` alan adları ve JForex API çağrıları belgelerden/örneklerden hatırlanarak yazıldı. İlk gerçek denemede düzeltme gerekebilir.
- ForexConnect Python paketi 1.6.43 (2021) yalnızca Python 3.5–3.7 destekler; FXCM'in kamuya açık API'yi sürdürdüğü doğrulanamadı (üçüncü taraf kaynak kapatıldığını bildiriyor). FXCM hesabı/kanalı kapalıysa bu kaynak çalışmaz.
- Dukascopy JForex Maven sürümleri `pom.xml`'de boş (`SET_ME`); Dukascopy'nin güncel SDK sayfasından doldurulmalı.
- Desteklenen pariteler köprünün `/symbols` yanıtına göre belirlenir; hangi pariteleri sağlayıcının verdiği gerçek hesapla doğrulanmadı.
- PostgreSQL kullanılmıyor (bilinçli): alarmlar ve mum önbelleği SQLite. Masaüstü modelinde veritabanı sunucusu kurdurmamak için.
- Lisans: iki kaynak da çok kullanıcılı dağıtım için lisanslı değildir.

## #9 — Paketleme (0.14.0)
- `npm run dist` (electron-builder + PyInstaller) Windows'ta çalıştırılmadı. Yalnızca backend'in PyInstaller paketi Linux'ta derlenip çalıştırıldı (API yanıt verdi). Electron'un backend'i otomatik başlatması (`electron/main.cjs`) yazım denetiminden geçti, çalıştırılmadı.
- Kod imzası yok: Windows SmartScreen "bilinmeyen yayıncı" uyarısı verebilir.

## #10 Windows .exe bu ortamda üretilemedi (Aşama 8)
Linux sandbox'ta electron-builder, NSIS ve arka uç paketleme adımlarını (win-unpacked, NSIS betiği) çalıştırdı; son kurulum adımı `wine` gerektirdiği için durdu ve arka uç .exe'si (PyInstaller) Windows'ta derlenmelidir. Yani **gerçek .exe henüz üretilmedi ve Windows'ta çalıştırılıp denenmedi.** `build-windows.cmd` veya GitHub Actions ile üretilir. Kod imzası yok: Windows SmartScreen "bilinmeyen yayıncı" uyarısı verir.

## #11 Telif sahibi adı
NOTICE'te telif satırı genel ("CRYVEX TERMINAL contributors"). Yayından önce kendi adınızla/kuruluşunuzla değiştirin.

## #12 Çalışma alanı kapsamı (Aşama 1)
- Çizimler çalışma alanına özel değil, sembole bağlı ve ortaktır (bilinçli).
- "Farklı kaydet" (Ctrl+Shift+S) kısayolu ve çoklu grafik/bağlantı grupları sonraki aşamalardadır.
- Çalışma alanı geçişi sayfayı yeniler (ayarlar açılışta okunduğu için); geçiş birkaç yüz ms sürer.
- Backend kapalıyken yapılan değişiklikler yerelde tutulur ve backend dönünce eşitlenir; iki cihaz arası senkron yoktur.

## #13 Alarm bildirimleri (Aşama 2)
- Uygulama kapalıyken alarm kontrolü ve bildirim yoktur (arka plan hizmeti/sistem tepsisi yok). Pencere küçültülmüşken çalışır.
- Masaüstü bildirimi ve ses, Chromium/Electron API'leriyle yapılır; Windows "Rahatsız etme/Odak yardımı" bildirimi gizleyebilir. Gerçek Windows'ta denenmedi; testler sahte Notification/AudioContext ile yapılmıştır.
- Mum kapanışı modu yalnızca fiyat seviyesi alarmlarında vardır (diğer indikatör alarmları zaten mum kapanışında çalışır).

## 14. Bağlantı paneli sınırları (0.18.0)
- Gecikme, uygulamanın kendi REST çağrılarından ölçülür (aktif ping yok); henüz REST çağrısı yapılmamış sağlayıcıda "—" görünür.
- "Bayat veri" eşiği kripto için 60 sn, FX için 180 sn'dir; FX hafta sonu piyasa kapalıyken bayat görünebilir (panel bunu belirtir).
- Panel 2 sn'de bir yenilenir; çok kısa kesintiler "yeniden bağlanma sayısı" ile görülür.
- Önbellek yalnızca 1h/1d kapanmış mumları saklar; ilk açılışta (önbellek boşken) hızlanma yoktur.
- Gerçek sağlayıcılarla (OANDA/Tiingo/FXCM/Dukascopy) doğrulama yapılmadı; testler simülasyondur.

## 15. Ekran görüntüsü / palet sınırları (0.19.0)
- Görüntü yalnızca grafik alanıdır. Sağ/sol panelleri dahil etme ve çoklu grafik düzeninin tamamını kaydetme YOK (çoklu grafik Aşama 5'te gelecek). Üstteki OHLC ve gösterge yazıları (HTML katmanı) görüntüye girmez; istenirse bilgi şeridi eklenir.
- "Çözünürlük" seçeneği yalnızca küçültmedir (%100 = ekran çözünürlüğü); yüksek DPI ekranda daha keskin çıktı verir. Yapay büyütme sunulmaz.
- Dosya kaydetme penceresi Electron/Windows'ta denenmedi; desteklenmezse tarayıcı indirmesine düşülür (Electron'da indirme klasörü).
- Alt+1/2/4 henüz yok (çoklu grafik gerektirir).
- Palette, çalışma alanına geçiş sayfayı yeniden yükler (mevcut davranış).

## 16. Çoklu grafik / sekme sınırları (0.20.0)
- İmleç (crosshair) ve zaman ekseni senkronizasyonu YOK (grafikler arası kaydırma/zoom bağımsızdır).
- Çizimler sembole bağlıdır: aynı sembolü gösteren iki grafikte aynı çizimler görünür (Aşama 1 tasarımı); grafik başına ayrı çizim seti yoktur.
- Farklı sekmedeki grafikler yalnızca etkin sekme olunca çizilir/abone olur; sekme değişince grafik önbellekten hızlı açılır (Aşama 3) ama kaydırma/zoom durumu sıfırlanır.
- Sekme başlığı fiyatı 24 saatlik değişimdir (borsa/sağlayıcı bildirdiği gibi); sağlayıcı yanıt vermezse yalnızca sembol görünür.
- Alarm paneli, izleme listesi, istatistik ve sembol bilgisi etkin grafiğin sembol/borsasını izler.
- Ekran görüntüsü yalnızca etkin grafiği alır (tüm ızgara değil).
- Ctrl+Alt+N/W gibi kısayollar bazı işletim sistemlerinde/klavye düzenlerinde başka işlevlerle çakışabilir; Ayarlar → Kısayollar'dan değiştirilebilir.
- Tarayıcı dışı ortam (Electron/Windows) denenmedi.

## 17. Çoklu TF paneli ve backtest sınırları (0.21.0)
- Backtest YALNIZCA OHLC mumlarıyla simüle eder; tick verisi yoktur, mum içi hareket sırası bilinmez (SL/TP aynı mumdaysa SL önce varsayılır). Gerçek dolum, likidite, kayma ve swap/finansman maliyetleri modellenmez.
- Maliyet varsayılanları örnektir; kullanıcı kendi komisyon/spread/slipaj değerlerini girmelidir. Kaldıraç ve çoklu eşzamanlı pozisyon desteklenmez. K/Z işlem paritesinin karşı para birimindedir (USD'ye çevrilmez).
- Veri sağlayıcının sunduğu geçmişle sınırlıdır (en çok 80 sayfa × 1000 mum); eksikler raporlanır, doldurulmaz. FX hafta sonu kapanışı boşluk sayılmaz, resmî tatiller boşluk olarak raporlanır.
- Backtest sembolü/borsası etkin grafikten gelir (pencerede ayrı sembol seçilemez). Sonuçlar kalıcı saklanmaz; dışa aktarma ile alınır.
- Çoklu TF paneli REST ile 30 sn'de bir yenilenir (canlı WebSocket akışı değil); 1A için yüklü ~1000 günlük veri MA için yetmeyebilir ("Yetersiz veri"). Trend yöntemi basit MA kuralıdır, işlem tavsiyesi değildir.
- Windows/Electron'da denenmedi.

## 18. Pyth Network sınırları (0.22.0)
- **Gerçek Pyth bağlantısı geliştirme ortamında doğrulanamadı** (ağ erişimi kapalıydı). Adaptör Pyth belgelerindeki yanıt biçimlerine göre yazıldı ve simülasyonla test edildi; `scripts/pyth_live_check.py` kullanıcının makinesinde çalıştırılmalıdır. Varsayımlar: Hermes `/v2/price_feeds`, `/v2/updates/price/latest`, `Authorization: Bearer`; geçmiş uç noktası `https://pyth.dourolabs.app/v1/{kanal}/history` (kanal varsayılanı `fixed_rate@200ms`, ayarlanabilir) ve yanıtın TradingView biçiminde olması — gerçek yanıt farklıysa düzeltme gerekir.
- Hermes artık API anahtarı ister; Pyth duyurusuna göre anahtar ücretli plan (Starter/Pro) gerektirir, ücretsiz katman doğrulanmadı; veri şartları/yeniden dağıtım hakları doğrulanmadı — ticari kullanım ve veri dağıtımı için Pyth şartlarını okuyun. Apache-2.0 yalnızca yazılım lisansıdır.
- Canlı fiyat WebSocket/SSE değil 1 sn yoklamadır. Hacim yoktur; bid/ask türetilmez. 24 karakteri aşan Pyth sembolleri (ör. bazı hisse oturum feed'leri) desteklenmez ve sayısı durumda gösterilir. Hangi grupların (Forex/Metal/Equity/…) bulunduğu hesabın/anahtarın döndürdüğü feed listesine bağlıdır; varsayılan izleme listesindeki bir sembol feed'de yoksa dürüstçe "desteklenmiyor" gösterilir.
- Geçmiş OHLC erişimi yoksa mumlar yalnızca bağlandıktan sonra oluşur (yerel canlı); önceki dönem boş kalır.
- "Mavi renge dönüyor" hatası: veri kaybı olarak yeniden üretilemedi (tüm kalıcılık yolları testli); yeni dikdörtgenler her zaman yerleşik mavi varsayılanla başlıyordu — artık araç başına "Varsayılan yap" vardır. Hâlâ görülürse tam adımlar iletilmelidir.
- Yeni özellik isteğinde geçen "15M" zaman dilimi şartnamedeki izinli listede (1H…1A) olmadığı için eklenmedi.

## 19. Aşama 7 sınırları (0.23.0)
- Windows Installer/Portable **üretilmedi ve test edilmedi**; güncelleme, görev çubuğu logosu ve Electron günlüğü Windows'ta doğrulanmadı.
- Güncelleme: `electron/update.config.json` içinde `owner`/`repo` boşsa kapalıdır; `package.json › build.publish` içindeki `OWNER/REPO` da gerçek depoyla değiştirilmelidir (yayın dosyaları `latest.yml` ile GitHub Releases'a yüklenmeli). Portable sürümde otomatik güncelleme yoktur. İmzasız (code-signing yok) kurulumda Windows SmartScreen uyarısı çıkabilir.
- Günlük: dosya boyutu/yedek/saklama sınırlıdır; bir hata günlüğe yazılamazsa uygulama etkilenmez ama kayıt kaybolur. Arayüz hataları dakikada en çok 20 kayıtla sınırlıdır.
- Günlükte maskeleme kayıtlı sırlar + yaygın kalıplarla yapılır; bilinmeyen biçimdeki bir sır sızabilir — dışa aktarılan dosyayı paylaşmadan önce gözden geçirin.
