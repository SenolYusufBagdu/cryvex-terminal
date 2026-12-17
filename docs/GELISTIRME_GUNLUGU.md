# CRYVEX TERMINAL

> Eski adı BGD TERMINAL. Dahili anahtarlar (`bgd.*` yerel depolama, `BGD_*` ortam değişkenleri) uyumluluk için değişmedi.

Ücretsiz, bağımsız kripto analiz terminali (Coinbase + Binance, Electron masaüstü).
Geliştirme şartnamedeki aşamalarla ilerler.

## Durum

| Aşama | İçerik | Durum |
|---|---|---|
| 1 | Temel uygulama, Electron, koyu tema arayüz | Tamamlandı |
| 2 | Grafik sistemi (Lightweight Charts) | Tamamlandı (veri Aşama 3'te) |
| 3 | Coinbase/Binance bağlantıları, watchlist | Kodlandı; gerçek borsada doğrulanmadı (aşağıya bakın) |
| 4 | Teknik indikatörler + Volume Profile motoru | Tamamlandı (gerçek borsada kullanıcı doğrulaması bekleniyor) |
| 5 | Volume Profile (Fixed/Anchored/Pivot Anchored) + %R Trend Exhaustion + 7H düzeltmesi | Tamamlandı (gerçek borsada kullanıcı doğrulaması bekleniyor) |
| 6 | Çizim araçları | Tamamlandı (kullanıcı doğrulaması bekliyor) |
| 7 | Alarm sistemi, Telegram | Tamamlandı |
| A | Arayüz yeniden tasarımı (SelChart esinli yerleşim) | Kodlandı ve test edildi; Electron pencere kontrolleri sandbox'ta denenemedi |
| B | Gelişmiş etkileşim ve özelleştirme (sağ tık, kısayollar, saat dilimi, bid/ask, metin aracı…) | Sırada |
| 8 | Test, optimizasyon, Windows kurulum dosyası | Bekliyor |

## Aşama 1 — neler çalışıyor

- Vite + React + TypeScript + Tailwind arayüzü (koyu tema varsayılan).
- Üst menü: borsa, sembol, zaman dilimleri (1H, 2H, 3H, 4H, 7H, 12H, 1D, 1W, 1A), grafik türü.
- Sol / alt / sağ paneller: sürükleyerek yeniden boyutlandırma, gizleme, boyut ve seçimlerin kalıcı saklanması.
- Kısayollar: `Ctrl+B` sol panel, `Ctrl+J` alt panel, `Ctrl+Alt+B` sağ panel.
- Electron: `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, üretimde sıkı CSP.

Henüz uygulanmayan alanlar arayüzde "Aşama N'de eklenecek" olarak işaretlidir; sahte fiyat veya sahte veri gösterilmez.

## Aşama 2 — neler çalışıyor

- Lightweight Charts v5 entegrasyonu (`frontend/src/charts/`): Candlestick, Hollow Candles, Heikin Ashi, Line, Area, Bar.
- Zoom (+/−/Sığdır), fare ile kaydırma, crosshair, otomatik ölçekleme, sağ fiyat ekseni, son fiyat çizgisi, tam ekran.
- Grafik teması (koyu/açık) ve yükselen/düşen mum renkleri; seçimler kalıcıdır.
- Zaman dilimi motoru (`timeframes.ts`): 2H/3H/4H/7H/12H saatlik mumlardan, 1W/1A günlük mumlardan UTC kovalarıyla birleştirilir. Boşluklar doldurulmaz. Saatlik kovalar her UTC gününün 00:00'ından başlar (TradingView'in 7/24 kripto davranışı): 7H = 00-07, 07-14, 14-21 ve 21-24 (3 saatlik kısa son kova), ertesi gün yeniden 00:00; haftalık kova pazartesi 00:00 UTC, aylık kova ayın 1'i 00:00 UTC'dir.
- Canlı güncelleme: `ChartHandle.updateCandle()` yalnızca son mumu günceller veya yeni mum ekler; grafik baştan çizilmez.
- Veri kaynağı bağlanana kadar (Aşama 3) grafik boş kalır ve bunu açıkça yazar; sahte mum üretilmez.

**Lisans notu:** Grafik kütüphanesi TradingView Lightweight Charts™ (Apache-2.0). Kullanıcının isteğiyle grafik köşesindeki TradingView logosu kapatıldı (`attributionLogo: false`); Apache-2.0 gereği atıf ve lisans bildirimi `NOTICE` dosyasında ve durum çubuğundaki "Grafik: Lightweight Charts™" ifadesinde (tooltip: tradingview.com) korunur. Bu dosyaları kaldırmayın. TradingView adı/logosu TradingView Inc.'e aittir; CRYVEX TradingView ile bağlantılı değildir.

## Aşama 3 — piyasa bağlantıları

**Mimari:** Arayüz (React) ⇄ yerel backend (FastAPI, yalnızca `127.0.0.1`) ⇄ borsalar. Backend iki borsayı ayrı adaptörlerle yönetir; fiyatlar hiçbir zaman birleştirilmez.

- **REST:** `GET /api/{binance|coinbase}/symbols | candles | tickers` (yalnızca herkese açık uç noktalar, API anahtarı yok). Hız sınırı: Binance'te istek ağırlığına göre (50/sn, limitin yarısı), Coinbase'te 8 istek/sn. HTTP 429/418 sonrası `Retry-After` süresince ağa gidilmez. Borsa hataları gizlenmez (502/429 + açıklama).
- **WebSocket:** Binance `kline` + `24hrTicker`; Coinbase `matches` (canlı mum işlemlerden üretilir) + `ticker` + `heartbeat`. Kopma → üstel geri çekilme (1→30 sn, jitter) ile otomatik yeniden bağlanma ve abonelikleri yeniden gönderme; 45 sn veri gelmezse bağlantı bayat sayılıp yenilenir. Yeniden bağlanınca arayüz kaçırılan mumları REST ile tamamlar.
- **Zaman dilimleri:** Backend yalnızca `1h` ve `1d` verir; 2H/3H/4H/7H/12H saatlikten, 1W/1A günlükten istemcide birleştirilir. Daha eski veri varken baştaki eksik kova gösterilmez.
- **Geçmiş:** Grafik sol kenara yaklaşınca eski mumlar 1000'lik sayfalarla yüklenir; görünüm sıçramaz.
- **Watchlist:** başlangıç sembolleri, sembol arama (borsanın tüm işlem gören pariteleri), ekleme/silme, favoriler, değişime göre sıralama, son fiyat / 24s değişim / 24s hacim. Borsada listelenmeyen sembol (ör. Coinbase'de BNB) "Bu borsada yok" diye işaretlenir. Liste tarayıcı depolamasında saklanır.
- **Durum çubuğu:** backend bağlantısı, borsa akışı (gerçek zamanlı / yeniden bağlanıyor), son hata ve veri kaynağı açıkça gösterilir.
- **Güvenlik:** backend yalnızca loopback'e bağlanır; WebSocket origin kontrolü; sembol/aralık/limit girdileri doğrulanır.

**Bilinen sınırlar (dürüst not)**
- Coinbase'in kline akışı yoktur; canlı mum `matches` işlemlerinden üretilir. Mumun hacmi, REST anlık görüntüsü ile ilk işlem arasında yaklaşıktır; mum kapanınca REST'ten gelen yetkili değerlerle düzeltilir.
- Coinbase 24 saatlik istatistik uç noktası (`/stats`) kullanılır; pencere tanımı doğrulanmadı.
- **Gerçek borsa bağlantısı bu geliştirme ortamında sınanamadı** (ağ erişimi engelli). Ayrıştırma, hız sınırı, yeniden bağlanma ve arayüz; resmî dokümandaki biçimleri taklit eden sahte sunucularla sınandı (`tests/e2e/fake_stack.py`). Resmî dokümanda doğrulanmayanlar: Coinbase `start/end` ISO-8601 biçimi, Binance `/stream` üzerinde `SUBSCRIBE` ile gelen `{"stream","data"}` sarmalayıcısı (kod ikisini de kabul eder).
- Mum geçmişi önbelleği SQLite'tır (`data/history.sqlite3`, kurulum gerektirmez). PostgreSQL bilerek eklenmedi: masaüstü dağıtımda kullanıcıya veritabanı sunucusu kurdurmamak için; gerekirse `CandleCache` arayüzüyle (`put`/`before`/`prune`) eklenebilir.
- Özel liste oluşturma (birden çok watchlist) ve Electron'un backend'i kendisinin başlatması sonraki aşamalara kaldı; backend şimdilik elle başlatılır.

## Aşama 4 — indikatörler

Üst menüden **İndikatörler** → arama + kategoriler. Eklenenler grafiğin sol üstündeki listede görünür (değerler crosshair'i izler; göz = gizle, dişli = ayarlar/renk, ✕ = kaldır). Ayarlar `bgd.indicators.v1` anahtarıyla tarayıcıda saklanır.

- **Hacim tabanlı:** Anchored VWAP, Fixed Range Volume Profile, Anchored Volume Profile (eklerken grafikte mum seçilir; Esc iptal), VWAP (UTC gün/hafta/ay sıfırlama).
- **Trend:** Supertrend, Ichimoku Cloud. **Volatilite:** Bollinger, Keltner, Donchian, ATR. **Momentum:** Stochastic, CCI, Williams %R, ROC. **Hacim:** Volume, Volume MA, OBV, Volume Oscillator, Cumulative Volume.
- Alt panel indikatörleri grafiğin içinde ayrı pane olarak açılır (TradingView gibi). Alt bölme yalnızca alarm geçmişine ayrıldı.
- EMA, SMA, WMA, RSI, MACD kullanıcı isteğiyle listeden çıkarıldı (iç yardımcı olarak duruyor; Aşama 7 alarm türleri için gerekebilir).
- **Doğrulama:** her indikatör, bağımsız Python referansıyla (`tests/fixtures/reference.py` → `indicators.json`) 1e-9 toleransla karşılaştırılır; ayrıca "repaint yok" testi (i. değer yalnızca 0..i mumlarına bağlı).
- **Dürüst notlar:** Volume Profile **yaklaşıktır** — borsadan fiyat-seviyesi hacmi gelmez, mum hacmi mum aralığına eşit dağıtılır; yukarı/aşağı hacim mum rengine göredir, gerçek alış/satış hacmi değildir (arayüzde "~yaklaşık" etiketi var). Ichimoku'nun ötelenmiş çizgileri (Senkou +26, Chikou −26) belgeli istisnadır; öteleme son iki mum aralığıyla projelendirilir. Hacim indikatörleri borsanın verdiği hacmi kullanır (Coinbase/Binance birleştirilmez). Canlı akışta indikatörler en fazla saniyede 4 kez yeniden hesaplanır.

## Aşama 5 — Volume Profile, %R Trend Exhaustion, 7H düzeltmesi

- **7H düzeltmesi:** Önceden 7H kovaları Unix epoch'una sabitti; TradingView ise 7/24 kripto seansında her UTC günü 00:00'dan dilimler (00-07, 07-14, 14-21, 21-24). Kullanıcının ekran görüntüsündeki geri sayım (14:43 UTC'de kapanışa 06:17) bunu doğruladı; artık aynı. 2H/3H/4H/12H zaten 24'e bölündüğünden değişmedi (12H = 00-12 ve 12-24 UTC, birim testi var). Not: arayüz saatleri UTC gösterir; TradingView yerel saat (UTC+3) gösterdiğinden 12H mumları orada 03:00 / 15:00 görünür — aynı mumlardır.
- **%R Trend Exhaustion [upslidedown]:** Pine v6 kodunun portu. Hızlı (21/7) ve yavaş (112/3) Williams %R, ta.ma yumuşatma türlerinin tümü (sma, ema, hma, rma, wma, vwma, swma, highlow, linreg, median, mom, percentrank), Standard ve Average formülleri, aşırı alım/satım eşiği, trend başlangıcı (daire) ve kırılma (ok) işaretleri, ana grafikte aşırı alım/satım kutuları. Python referansıyla 24 yumuşatma×formül kombinasyonu doğrulandı.
- **Volume Profile, Pivot Anchored (PAVP) [dgtrd]:** Pivotlar arası profiller + son pivottan gelişen profil; POC, VAH/VAL, Value Area dolgusu, arka plan, sol/sağ yerleşim, genişlik, pivot etiketleri. Python referansıyla eşleşir; önek (repaint) testi var.
- **Dürüst notlar:** (1) %R için kullanılan `HeWhoMustNotBeNamed/ta` kütüphanesinin kaynağı elimizde olmadığından yumuşatma türleri Pine'ın standart `ta.*` tanımlarıyla yazıldı; varsayılan `ema` (Pine tohumlama biçimiyle) birebir aynıdır, diğer türlerde küçük farklar olabilir. (2) PAVP Pine'daki hesap sırasını bilerek aynen korur (hacim paylaşımı `satır yüksekliği / mum aralığı` oranıyla — gerçek kesişim oranı değil; pivot mumu hacme dahil değil); bu yüzden değerler **yaklaşıktır**. Pivot eşitlikleri pivot sayılmaz. (3) PAVP'taki "Volume Weighted Colored Bars" (mum renklendirme), POC uzatma seçenekleri ve uyarılar (alert) henüz yok; uyarılar Aşama 7'de alarm sistemiyle gelecek.

## Aşama 6 — çizim araçları

13 araç: Trend Line, Horizontal Line, Vertical Line, Ray, Extended Line, Rectangle, Parallel Channel, Fibonacci Retracement, Fibonacci Extension, Text, Arrow, Long Position, Short Position.

- Her çizim (zaman UTC, fiyat) noktalarıyla saklanır; zaman dilimi veya grafik türü değişince aynı zaman/fiyatta kalır.
- Sürükleme, tutamaçlarla boyutlandırma, silme, renk, kalınlık, çizgi stili, dolgu, kilitleme, gizleme, çoğaltma, ayar penceresi (koordinatlar dahil), geri al / yinele.
- Kısayollar: Esc, Delete/Backspace, Ctrl+Z, Ctrl+Y / Ctrl+Shift+Z, Ctrl+D. Mıknatıs (OHLC'ye yapışma) varsayılan açık.
- Kayıt: tarayıcı localStorage (`bgd.drawings.v1`), borsa|sembol bazında; uygulama yeniden açılınca korunur. JSON dışa/içe aktarma var. PostgreSQL `drawings` tablosu Aşama 7–8'de.
- Notlar: Fib Extension seviyeleri C noktasından hesaplanır (C + (B−A)×seviye; TradingView belgelendirmiyor, ders kitabı yöntemi). Fib için log ölçek seçeneği yok. Çizimler yalnızca ana panelde (indikatör panellerinde değil). Long/Short tek tıkla varsayılan şablon (hedef +%2, stop −%1, 20 mum) oluşturur; sürükleyerek ayarlanır.

## Aşama 7 — alarm sistemi

**Mimari.** Alarm motoru (`backend/app/alerts/`) arayüzden ve grafikten bağımsızdır: yalnızca borsa verisi (Hub) ve depo ile konuşur. Arayüz kapansa bile backend çalıştığı sürece alarmlar izlenir ve Telegram'a gönderilir. Alarmlar, geçmiş ve ayarlar SQLite dosyasında (`data/bgd.sqlite3`, `BGD_DATA_DIR` ile değişir; Git'e girmez) tutulur.

**Koşullar (13).** Fiyat: üzerine çıkma, altına inme, seviyeye ulaşma, yüzdesel değişim (alarm anındaki fiyata veya 24 saatlik değişime göre). İndikatör: RSI seviyesi, EMA kesişimi, SMA kesişimi, MACD kesişimi, VWAP kesişimi, Supertrend yön değişimi. Hacim: Volume artışı, Volume MA üzerinde kapanış, POC/VAH/VAL seviyesine ulaşma.

**Yönetim.** Oluşturma, düzenleme, silme, aktif/pasif, tek seferlik veya sürekli (iki tetiklenme arası en az süre seçilir), Telegram ve/veya masaüstü bildirimi, alarm geçmişi (UTC; Telegram gönderim durumu ve hatası dahil), grafikte aktif fiyat alarmlarının çizgisi. Kısayol: Alt+A.

**Telegram.** Token yalnızca `.env` içindeki `TELEGRAM_BOT_TOKEN` değerinden okunur; arayüzden girilmez, hata mesajlarından ve günlüklerden ayıklanır. Chat ID `.env`'den (`TELEGRAM_CHAT_ID`) veya arayüzdeki Telegram penceresinden ayarlanır; pencere ayrıca "Chat ID bul" ve "Test mesajı gönder" sunar. Mesaj: sembol, borsa, zaman dilimi, koşul, tetiklenme fiyatı ve UTC zamanı. Başarısız gönderim (3 deneme, 429'da bekleme) gizlenmez: geçmişte "Telegram ✗" ve hata metniyle görünür.

**Telegram'ı kurma (bir kez).** 1) Telegram'da @BotFather ile `/newbot` yapıp token'ı alın. 2) Proje kökünde `.env` dosyasını (`.env.example`'dan kopyalayın) açıp `TELEGRAM_BOT_TOKEN=...` yazın. 3) Backend'i yeniden başlatın. 4) Telegram'da botunuza "merhaba" yazın. 5) Uygulamada sağ panel → Telegram → "Chat ID bul" → sohbeti seçip Kaydet → "Test mesajı gönder".

**Doğruluk kuralları.**
- İndikatör ve hacim alarmları yalnızca KAPANMIŞ zaman dilimi mumuyla değerlendirilir (yeniden boyama yok); 7H gibi dilimler grafikle aynı UTC kovalarını kullanır.
- Geçişler kenar tetiklidir: durum sürdüğü için tekrar tetiklenmez. Alarm kurulduğunda fiyat zaten seviyenin üstündeyse "üzerine çıktığında" alarmı, önce altına inip tekrar çıkmasını bekler. Yeniden başlatmada ilk gözlem tetiklemez.
- Fiyat alarmları canlı fiyatın yanında 1 saatlik mumun yeni tepe/dip değerlerini de izler (iki gözlem arasındaki iğne kaçmasın diye).
- Bağlantı kopup geri gelirse eksik mumlar REST ile tamamlanır; kaçırılan mumlarda oluşan tetiklenmeler (en fazla 5) "geç tespit edildi" etiketiyle gönderilir.
- Aynı (alarm, mum/an) için ikinci kayıt yazılmaz (veritabanı UNIQUE kısıtı).
- Python indikatörleri bağımsız referansa ve arayüzdeki TypeScript motoruna karşı testlidir (Supertrend, VWAP, Volume Profile, zaman dilimi kovaları birebir; RSI/EMA/MACD ayrıca saf döngülü referansla).

**Notlar / sınırlar.**
- RSI, EMA, SMA, MACD grafikte indikatör olarak YOKTUR (siz çıkarttırdınız); yalnızca alarm hesabında kullanılır.
- VWAP alarmı 1A'da desteklenmez; VWAP UTC gününde (1D için hafta, 1W için ay) sıfırlanır.
- POC/VAH/VAL yaklaşıktır (mum hacmi mum aralığına eşit dağıtılır).
- Fiyat alarmlarında zaman dilimi hesabı etkilemez.
- Depo SQLite'tır; şartname PostgreSQL öngörüyor. Depo arayüzü (`AlertStore`) küçüktür, PostgreSQL uyarlaması Aşama 8'de aynı arayüzle eklenebilir. SQLite kurulum gerektirmez ve ücretsiz sunucularda çalışır.
- Masaüstü bildirimi uygulama (backend + arayüz) açıkken çalışır; kapalıyken yalnızca Telegram + sunucu kurulumu işe yarar.
- Backend yalnızca loopback'te dinler; değiştiren isteklerde (POST/PUT/DELETE) yabancı Origin reddedilir.

### Bulut uyumluluğu ve "bilgisayar kapalıyken alarm"

**Yerelde çalışan sistem bilgisayar kapalıyken alarm GÖNDEREMEZ.** Bunun için aynı motorun bir sunucuda çalışması gerekir. Motor buna hazırdır: arayüzsüz işçi `python -m app.alerts.worker` (backend klasöründe) alarmları aynı SQLite dosyasından okur, borsalara bağlanır ve Telegram'a gönderir; `.env` değişkenleri aynıdır (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `BGD_DATA_DIR`). İşçi depoyu 30 sn'de bir yeniden okur. Şu an sunucuya alarm taşımanın yolu `data/bgd.sqlite3` dosyasını sunucuya kopyalamaktır (otomatik senkron yok; tam bulut sürümü Aşama 8 kapsamında değerlendirilecek).

Ücretsiz seçenekler (limitler sık değişir; kurmadan önce sağlayıcının güncel sayfasını kontrol edin; aşağıdakiler 23 Kasım 2026'da [flaviocopes.com karşılaştırması](https://flaviocopes.com/hosting-free-tiers/)ndan alındı, kurulumu burada denenmedi):
- **Fly.io:** Ücretsiz plan var; kartla ayda 5$ kullanım, en fazla 3 paylaşımlı makine. Küçük bir makine (≈2,19$/ay) sürekli açık kalabilir. Kart gerekir, 5$ aşılırsa ücretlenir.
- **Render:** Ücretsiz web servisleri 15 dk trafiksiz kalınca uyur; bu "arka plan işçisi" için uygun değildir ve dosya sistemi kalıcı değildir (SQLite sıfırlanır).
- **Railway:** Deneme sonrası ayda 1$ kredi; sürekli işçi için fiilen ücretli plan gerekir.
- **Google Cloud e2-micro:** "Always free" bir VM (belirli ABD bölgeleri); kart gerekir. Kalıcı disk ve 7/24 çalışma için en uygun adaylardan biri.
- **Oracle Cloud Always Free:** Sık anılan seçenek; bu araştırmada doğrulanamadı.
Kalıcı disk (SQLite için) ve uyumayan süreç, seçimde belirleyicidir.

## Arayüz yenileme (Part A)

Yerleşim: başlık çubuğu + menü, grafik araç çubuğu, sol çizim araçları, grafik, sağ sekmeli panel, alt sekmeli panel, durum çubuğu.

- **Başlık:** BGD logosu, Dosya/Görünüm/Grafik/Yardım menüleri, veri bağlantısı rozeti, bildirim merkezi (okunmamış sayacı), tema menüsü, ayarlar; Electron'da kendi pencere düğmeleri (çerçevesiz pencere).
- **Grafik araç çubuğu:** borsa, sembol arama, 9 zaman dilimi, grafik türü, indikatörler, çizim araçları aç/kapa, grafik düzenleri (çalışma alanları), ayarlar, tam ekran. Grafikte OHLC bilgisi (crosshair altındaki gerçek mum; dışındayken son mum).
- **Sol araç çubuğu:** Lucide ikonlar, gruplu açılır araçlar (ok düğmesi veya sağ tık), İmleç, Mıknatıs, Çizim modunda kal, Tümünü kilitle, Tümünü gizle, Geri al/Yinele, Seçiliyi sil, Tüm çizimleri sil, JSON dışa/içe aktarma.
- **Sağ panel:** Watchlist, Nesne Listesi (seç/yeniden adlandır/gizle/kilitle/sırala/çoğalt/sil/ayarlar; grafikle iki yönlü seçim), Sembol Bilgisi, Alarm, İstatistik (yalnızca yüklü mumlardan hesaplanır).
- **Alt panel:** Alarm Geçmişi, Aktif Alarmlar, Bildirimler, Veri Günlükleri (yalnızca gerçekleşen bağlantı/akış/alarm olayları), Sistem Durumu (backend gidiş-dönüş süresi, WebSocket/akış durumu, alarm çalışma özeti). Alt panel kapanınca grafik otomatik genişler.
- **Boyutlar:** sağ panel genişliği ve alt panel yüksekliği sürüklenir; açık/kapalı durum ve sekmeler kaydedilir (`bgd.ui.v2`). Kısayollar: Ctrl+B (çizim araçları), Ctrl+Alt+B (sağ panel), Ctrl+J (alt panel), Alt+A (yeni alarm).
- **Tema:** BGD Dark, BGD Light, Midnight, Graphite + özel temalar (kopyala/yeniden adlandır/sil/varsayılan yap; 25 renk, canlı uygulanır; hazır temaya dokunulursa otomatik özel kopya). Tüm arayüz ve grafik CSS değişkenlerinden beslenir (`theme/`). Yazı tipi Inter, ikonlar Lucide.
- **Çalışma alanları:** Default, Minimal, Technical Analysis + kullanıcının kaydettikleri (panel yerleşimi, tema, zaman dilimi, grafik türü).

**Bilerek yapılmayanlar (dürüst kapsam):**
- *Order Flow* ve *Multi Chart* çalışma alanları yok: Order Flow, v1 kuralıyla (Footprint/DOM/Heatmap/Order book yok) çelişir; Multi Chart (çoklu grafik) ayrı bir mimari iş.
- Fırça (Brush), Ölçüm (Measure) ve Crosshair-modu araçları henüz yok; menüde işlevsiz düğme olarak gösterilmez.
- Çalışma alanı indikatör ve çizimleri içermez: çizimler sembol başına, indikatörler kendi depolarında zaten kalıcıdır.
- (Part B ile tamamlandı: çoklu watchlist, sürükle-sırala, gruplar, sütun seçimi ve Ayarlar sekmeleri — aşağıya bakın.)
- Çerçevesiz Electron penceresinin küçült/büyüt/kapat düğmeleri bu ortamda (ekransız) denenemedi: Windows'ta doğrulanmalıdır.

## Etkileşim ve özelleştirme (Part B, 0.9.0)

- **Ayarlar (sekmeli):** Görünüm, Grafik (ızgara, crosshair, son fiyat çizgisi/etiketi), Mumlar (Candlestick/Hollow/Heikin Ashi/Bar/Line/Area türleri; yükseliş/düşüş gövde-fitil-kenarlık renkleri; canlı önizleme), Fiyat Skalası (normal/log/yüzde, ters çevir), Zaman Skalası, Bid/Ask, Nesneler, Magnet, Klavye Kısayolları, Saat Dilimi, Şablonlar (grafik şablonu: tür + mum renkleri + ayarlar; kaydet/yeniden adlandır/sil/uygula). Hepsi kalıcıdır (`bgd.chart.v1`, `bgd.chartTemplates.v1`).
- **Bid/Ask çizgileri:** yalnızca borsanın bildirdiği en iyi alış/satış (Binance 24hr ticker `b`/`a`, Coinbase WS ticker `best_bid`/`best_ask`) ile çizilir; veri yoksa çizgi çizilmez ve grafikte "Bid/Ask verisi yok (<borsa>)" uyarısı görünür (uydurma değer yok). Renk, kalınlık, stil ve fiyat etiketi Ayarlar > Bid/Ask'tan.
- **Saat dilimi:** UTC, Europe/Istanbul, America/New_York, America/Chicago, Europe/London, Asia/Tokyo. Yalnızca gösterimi etkiler (eksen, mum etiketi, crosshair, OHLC bilgisi, alarm/bildirim/log saatleri); veri her yerde UTC kalır, yaz saati IANA veritabanıyla doğru işlenir. 1D/1W/1A etiketleri UTC gününe sabittir.
- **Sağ tık menüsü (grafik):** imleç konumunda açılır, ekran dışına taşmaz (sağ/alt kenarda imlecin soluna/üstüne döner), tarayıcı/Electron menüsü grafikte engellenir. 16 madde: Alarm ekle (tıklanan fiyatla dolu), Çizim araçları (alt menü), Nesne ayarları, Metin/Yatay/Dikey çizgi ekle (tıklanan nokta), Trend çizgisi, Fibonacci, Fiyatı/Zamanı kopyala (saat dilimine uygun), Grafiği sıfırla, Görünümü kaydet, Nesneleri gizle/kilitle, Seçili nesneyi sil, Tüm nesneleri sil (onaylı). Bir çizime sağ tıklayınca nesneye özel menü: ayarlar, yeniden adlandır, çoğalt, kopyala, kes, öne/arkaya, gizle, kilitle, (yatay çizgide) bu seviyeye alarm ekle, sil.
- **Kısayollar:** Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) / Ctrl+C / Ctrl+V / Ctrl+X / Ctrl+A / Delete (Backspace) / Escape / Ctrl+D / Ctrl+S (düzeni kaydet) + Ctrl+B, Ctrl+Alt+B, Ctrl+J, Alt+A. Ayarlar > Klavye Kısayolları'ndan değiştirilir (tuşa basarak kaydet; çakışma ve tarayıcı/Electron'a ayrılmış tuşlar — Ctrl+W/T/N/R, F5, F11, F12… — reddedilir), kalıcıdır (`bgd.shortcuts.v1`). Yazı alanındayken ve bir pencere açıkken kısayollar devreye girmez. Electron'un varsayılan menüsü kaldırıldı (hızlandırıcıları çakışıyordu); F12/Ctrl+Shift+I, F5/Ctrl+R, F11 elle tanımlıdır. Electron'da `window.prompt` desteklenmediği için tüm ad girişleri uygulama içi pencereyle yapılır.
- **Çoklu seçim ve pano:** Ctrl+A tümünü seçer; kopyala/kes/yapıştır/çoğalt; toplu silme tek geri alma adımıdır, kilitli nesneler korunur.
- **Nesne stilleri:** renk, opaklık, kalınlık, çizgi türü, dolgu rengi/opaklığı, yazı rengi/boyutu/kalın/italik, nesneye bağlı etiket (her çizimde). **Metin aracı:** çok satırlı, hizalama, arka plan rengi/opaklığı, kenarlık, sağ-alt tutamaçla yeniden boyutlandırma; (zaman, fiyat) koordinatına bağlıdır, zoom/pan'da yerinde kalır.
- **Stil şablonları:** yerleşik BGD Support, Resistance, Trendline, Fibonacci, Supply, Demand + kullanıcı şablonları (nesneden oluştur, yeniden adlandır, sil). Seçili nesneye veya grafikteki aynı türdeki tüm nesnelere uygulanır (tek geri alma adımı). Ayarlar > Nesneler ve nesne ayar penceresinden.
- **Magnet:** Kapalı / Zayıf (10 px) / Güçlü (36 px; zaman her zaman en yakın muma oturur). Mum OHLC değerlerine ve diğer nesnelerin noktalarına yapışır; yalnızca çizim ve köşe sürükleme sırasında çalışır. Yarıçap piksel cinsindendir (zoom/ölçekten bağımsız).
- **Sürüklenebilir alarm çizgileri:** fiyat alarmları grafikte tutamaçla gösterilir (koşul işareti ▲/▼/◆, seviye); tutamak sürüklenip bırakılınca alarm backend'de `PUT /api/alerts/{id}` ile gerçekten güncellenir (hata olursa çizgi eski yerinde kalır; Esc iptal eder). Tutamakta düzenle / duraklat-etkinleştir / sil. Alarm motoruna dokunulmadı.
- **Watchlist:** borsa başına çoklu liste (oluştur/yeniden adlandır/sil), gruplar (daralt, yeniden adlandır, sil — semboller kalır), sürükle-bırak sıralama (grup başlığına bırakınca gruba taşır), sütunlar (fiyat/değişim/hacim), sıralama (elle/ad/fiyat/hacim/değişim, artan-azalan; bilinmeyenler sonda), favoriler. Kalıcı (`bgd.watchlists.v2`; eski `bgd.watchlist.v1` otomatik taşınır). Coinbase ve Binance listeleri ayrıdır.
- **Nesne Listesi:** satır içi renk/kalınlık/stil, çoğalt, sırala, gizle, kilitle, sil + bu sembolün fiyat alarmları (düzenle/duraklat/sil).

**Bilerek yapılmayanlar / sınırlar (dürüst kapsam):**
- Alarm çizgisi yalnızca tutamaçtan sürüklenir (çizginin kendisi değil): çizginin üstüne iğne alanı koymak grafikte kaydırma/tekerleği engellerdi.
- Fırça (Brush), Ölçüm (Measure) ve Crosshair-modu araçları ile Order Flow / Multi Chart çalışma alanları yok (Part A notu geçerli); bu yüzden Nesne Listesi'nde "Measurement" nesnesi yoktur.
- Metne "nesneye bağla" ayrı bir bağ değil, nesnenin kendi etiketidir (nesneyle birlikte taşınır).
- Sağ tık menüsü ve kısayollar tarayıcıda (Playwright) test edildi; Electron/Windows'ta (özellikle F-tuşları, kısayol çakışmaları ve çerçevesiz pencere) elle doğrulanmalıdır.

## Bid/Ask, mum geri sayımı, metin hizalama ve arayüz cilası (Part C, 0.10.0)

**Bid/Ask (gerçek best bid/ask).** Yeni `quote` akışı: Binance `<sembol>@bookTicker`, Coinbase `ticker` kanalındaki `best_bid/best_ask`. Bid ve Ask bağımsız güncellenir; Spread = gerçek Ask − Bid (yüzde orta fiyata göre). Son işlem fiyatı **asla** bid/ask yerine kullanılmaz; veri yoksa "Bid/Ask verisi bekleniyor" yazar, bağlantı kopunca çizgiler ve spread gizlenir ("Bağlantı yok — Bid/Ask güncel değil"). Sembol/borsa değişince eski değer taşınmaz. Çizgi rengi/kalınlığı/stili ve Bid/Ask açma-kapama ayrı ayarlardır.
**Mum geri sayımı.** Grafik başlığında `Mum kapanışına: MM:SS` (≥1 saat HH:MM:SS, ≥1 gün "Ng HH:MM:SS") ve fiyat ekseninde son fiyat etiketinin altında. UTC mum sınırlarına göre (7H: 00-07-14-21-24, 1W: pazartesi 00:00 UTC, 1A: ay başı); yerel saat dilimi etkilemez. Bağlantı yoksa "≈", mum zamanında gelmediyse "yeni mum bekleniyor" — kesinmiş gibi davranmaz.
**Metin hizalama.** Nesne ayarlarında "Metin Hizalama: Sol / Orta / Sağ" (ikonlu); her nesnede bağımsız, nesneyle kaydedilir. Eski nesneler (alan yok) önceki yerleşimini aynen korur.
**Arayüz.** Yazı boyutları büyütüldü (ana 13–14 px, ikincil 12 px; 1920×1080, 2560×1440, 1366×768 test edildi), watchlist satırları yükseltildi, seçili satır belirginleşti, alarm çizgisi her yerinden tutulup sürüklenir (tekerlek grafiğe iletilir), alt-solda hızlı aralık düğmeleri (1G 5G 1A 3A 6A YB 1Y Tümü; yalnızca **yüklü** geçmiş üzerinden), araç tooltip'lerinde kısayol, araç menülerinde kısayol + ★ favori.
**Yeni çizim araçları (10).** Horizontal Ray (Alt+J), Cross Line (Alt+C), Info Line, Trend Angle, Circle, Arrow Mark Up/Down, Price Range, Date Range, Date and Price Range. Ayrıca Alt+T / Alt+H / Alt+V / Alt+Shift+R kısayolları (ayarlardan değiştirilebilir).

### Referans terminal karşılaştırması (kopyalamadan uyarlananlar)
Uyarlandı: geri sayım etiketi eksende, hızlı aralık çubuğu, gruplu araç menüleri + favoriler, daha okunaklı tipografi ve watchlist yoğunluğu. Korundu: koyu BGD teması, mevcut panel mimarisi, alarm motoru, sağlayıcılar. Yapılmadı: açık renkli grafik teması (mevcut tema ayarlarından seçilebilir), yüzen/yeniden konumlanan araç çubuğu.

## Çalıştırma ve kurulum dosyası (.exe)
- **Geliştirme/kaynaktan:** `npm start` (arayüzü derler, Electron'u açar; **backend'i uygulama kendisi başlatır** — `backend/.venv` varsa onu, yoksa sistem Python'unu kullanır; zaten çalışan bir backend varsa ona bağlanır).
- **Kurulum dosyası (Windows .exe):** Windows'ta bir kez `cd backend && python -m venv .venv && .venv\Scripts\pip install -r requirements.txt pyinstaller`, sonra proje kökünde `npm install` ve `npm run dist`. Çıktı: `release\CRYVEX TERMINAL Setup <sürüm>.exe` (backend PyInstaller ile paketlenir; Python kurulumu gerekmez; veriler kullanıcı profilinde `…\AppData\Roaming\CRYVEX TERMINAL\data` altında saklanır). Windows `.exe` Linux'ta üretilemez; backend paketi Linux'ta doğrulandı, Windows derlemesi sizin makinenizde denenmelidir.

## Dağıtım modeli (0.14.0)
Açık kaynak **masaüstü** yazılımı; merkezi veri sunucusu yok. Her kullanıcı kendi hesabıyla seçtiği sağlayıcıya **kendi bilgisayarından** bağlanır; anahtarlar yalnızca yerelde saklanır (Dosya → Veri sağlayıcıları…). Kod lisansı veri lisansı değildir. Ayrıntı: `docs/DISTRIBUTION_AND_DATA_LICENSES.md`, test durumu: `TEST_REPORT.md`.

## FX (Forex) entegrasyonu (0.12.0)

Borsa seçicide **FX**: 35 parite (7 majör, 20 minör/çapraz, 8 egzotik). Tek borsa kimliği `fx`; sağlayıcı `.env` ile seçilir.

| Sağlayıcı | Anahtar | Canlı veri | Not |
|---|---|---|---|
| OANDA v20 | `OANDA_API_TOKEN` (practice yeterli; hesap no otomatik bulunur) | REST kote yoklaması (~1 sn) | Önerilen |
| Tiingo FX | `TIINGO_API_KEY` | WebSocket (`wss://api.tiingo.com/fx`) | Plan/izin sınırları doğrulanmadı |

- Bid/Ask yalnızca sağlayıcının bildirdiği gerçek kotadır; "Son fiyat" = (Bid+Ask)/2 orta fiyat; mumlar orta fiyatla, hacim **tick hacmi**dir. Veri yoksa değer uydurulmaz, açık hata gösterilir.
- Pip: JPY kotalı 0.01 (3 ondalık), diğerleri 0.0001 (5 ondalık). Spread grafikte ve izleme listesinde pip olarak gösterilir. Seans: Pzr ~22:00 – Cum ~22:00 UTC.
- İzleme listeleri: Majör / Minör-Çapraz / Egzotik (yeni liste, favori, arama, gruplar çalışır).
- `GET /api/fx/status`: sağlayıcı, etkin mi, lisans durumu (anahtar asla dönmez).
- **Lisans kapısı:** `BGD_ENV=production` iken sağlayıcıdan yeniden-dağıtım lisansı alınıp `BGD_FX_LICENSE_ACK=1` verilmeden FX kapalıdır. Ücretsiz/kişisel hesap anahtarı, uygulamayı başkalarına dağıtmak için izin sayılmaz; OANDA/Tiingo ile ticari lisans gerekir.
- Test: `tests/backend/test_fx.py` (sahte HTTP/WS fixture), `tests/partD.fx.test.mjs`, `tests/e2e/partD_fx.py` (35 parite, zaman dilimleri, kopma/yeniden bağlanma). Gerçek sağlayıcıya sandbox'tan erişilemedi: canlı davranış Windows'ta anahtarla doğrulanmalıdır.

## FXCM ve Dukascopy kaynakları (0.13.0) — DOĞRULANMADI

Borsa seçicide **FX · FXCM** ve **FX · Dukascopy** (ayrı adapter/borsa kimlikleri; veriler asla birleştirilmez; her grafikte/rozette kaynak adı yazar). Yalnızca **fiyat, mum (canlı + geçmiş)** ve **son güncelleme** gerekir; bid/ask ve spread zorunlu değildir (köprü bildirirse gösterilir, yoksa "—").

- Resmî SDK'lar yerel süreçlerdir (FXCM ForexConnect, Dukascopy JForex/Java); bu yüzden `bridges/` altındaki küçük köprü süreçleri loopback HTTP ile backend'e bağlanır. Kurulum ve doğrulama adımları: `bridges/README.md`.
- Bağlantı kesilirse: `/health` `connected:false` → backend hata verir, akış "yeniden bağlanıyor" durumuna geçer, eski fiyat canlıymış gibi akmaz; köprü düzelince otomatik devam eder.
- **Durum: köprüler çalıştırılamadı** (SDK/ağ yok). Backend tarafı yalnızca **sahte köprü yanıtlarıyla** test edildi; gerçek FXCM/Dukascopy verisi alınmadı.
- Lisans: FXCM ForexConnect EULA'sı kişisel kullanım; Dukascopy Şartları §2.2 veri/API erişiminin üçüncü kişilere verilmesini yasaklar. Üretimde (`BGD_ENV=production`) `BGD_FXCM_LICENSE_ACK=1` / `BGD_DUKASCOPY_LICENSE_ACK=1` (yazılı lisanstan sonra) olmadan kapalıdır.

## Backend'i çalıştırma

```bash
cd backend
python -m venv .venv
.venv\Scripts\activate          # Windows (macOS/Linux: source .venv/bin/activate)
pip install -r requirements.txt
python run.py                    # http://127.0.0.1:8000
```

Ardından başka bir terminalde kök klasörden `npm run dev` (veya `npm start`).

## Gereksinimler

- Node.js 20+ (Windows 10/11 için de geçerli)
- Python 3.11+ ve PostgreSQL (Aşama 3'ten itibaren)

## Kurulum ve çalıştırma

```bash
npm install                    # kök: Electron ve geliştirme araçları
npm --prefix frontend install  # arayüz bağımlılıkları

npm run dev      # Vite + Electron (geliştirme, HMR)
npm start        # arayüzü derler ve Electron'da açar
```

Tarayıcıda yalnızca arayüzü görmek için: `npm run frontend:dev` ve `http://127.0.0.1:5173`.

## Test

```bash
npm run frontend:build
npm test                 # arayüz çekirdeği (Node)
npm run test:backend     # backend (pytest; backend venv etkin olmalı)
```

## Gizli bilgiler

`.env.example` dosyasını `.env` olarak kopyalayın. `.env` Git'e yüklenmez; token ve parolalar kaynak koda yazılmaz.

## Klasör yapısı

`frontend/` (React arayüz), `backend/` (FastAPI, Aşama 3+), `electron/` (ana süreç ve preload),
`database/migrations/`, `tests/`.

## Değişiklik günlüğü

- **0.9.0 (Part B):** sekmeli Ayarlar, mum özelleştirme + grafik şablonları, Bid/Ask çizgileri (gerçek veri, backend Ticker'a `bid`/`ask`), saat dilimi, özel sağ tık menüsü, kısayol sistemi (değiştirilebilir), çoklu seçim/pano, nesne stilleri + stil şablonları, metin kutusu, Magnet (Kapalı/Zayıf/Güçlü, nesnelere yapışma), sürüklenebilir alarm çizgileri, çoklu watchlist, nesne listesinde stil ve alarmlar. Düzeltme: Electron'da `window.prompt` çalışmadığı için uygulama içi giriş penceresi; Electron varsayılan menüsü kaldırıldı.
- **0.8.0 (Part A):** arayüz yeniden tasarımı: başlık/menü, grafik araç çubuğu, sol araç çubuğu (gruplu), sağ/alt sekmeli paneller (boyutlandırılır, kalıcı), nesne listesi, istatistik, sistem durumu, olay günlüğü, bildirim merkezi, 4 hazır + özel tema (merkezî tema deposu), çalışma alanları, OHLC bilgisi, Inter + Lucide. `TopBar` kaldırıldı (yerine `TitleBar` + `ChartToolbar`); grafik üstündeki renk seçiciler/tema düğmesi Ayarlar > Görünüm'e taşındı. Düzeltme: çizim ayarları penceresi Escape ile kapanmıyordu (çizim katmanının Escape işleyicisi engelliyordu).
- **0.7.0 (Aşama 7):** Bağımsız alarm motoru (13 koşul), SQLite deposu, Telegram bildirimi, masaüstü bildirimi, alarm geçmişi, alarm paneli/oluşturucu, başsız işçi (`app.alerts.worker`), Origin koruması.
- **0.6.0 (Aşama 6):** 13 çizim aracı, özellikler, kalıcılık, geri al/yinele, JSON dışa/içe aktarma.
- **0.5.0 (Aşama 5):** 7H TradingView hizası, %R Trend Exhaustion, Volume Profile Pivot Anchored, indikatör ayarlarında açılır listeler.
- **0.4.0 (Aşama 4):** 17 indikatör + Fixed/Anchored Volume Profile, pane'ler, bant/bulut dolguları, legend/ayar/çapa yerleştirme, Python referanslı testler; Aşama 3 grafik hatası düzeltmesi (fiyat ekseni sıfırlama, "Son muma git", canlı mum yarış durumu).
- **0.3.0 (Aşama 3):** FastAPI backend, Binance/Coinbase adaptörleri, otomatik yeniden bağlanan WebSocket, geçmiş sayfalama, watchlist, durum çubuğu, sahte-borsa uçtan uca test yığını.
- **0.2.0 (Aşama 2):** grafik motoru, 6 grafik türü, zaman dilimi birleştirme, canlı mum güncelleme, tema/renk ayarları, 13 birim testi.
- **0.1.0 (Aşama 1):** proje iskeleti, arayüz, Electron entegrasyonu, duman testleri.
- **0.10.0** — Part C: gerçek Bid/Ask (bookTicker / ticker best_bid-ask), mum kapanış geri sayımı, metin hizalama, tipografi/watchlist/alarm sürükleme, hızlı aralık, 10 yeni çizim aracı, araç kısayolları ve favoriler.
- **0.10.1** — Watchlist yeniden tasarımı (yeşil/kırmızı değişim hapı, başlık satırı, katlanabilir 'Sembol bilgisi'), satır içi metin düzenleyici, Info Line 3 satırlı bilgi kutusu (değişim %, mum · süre, açı), yüzen/sürüklenebilir favori araç çubuğu, çakışan nesnelerde imlece en yakın olanı seçme.
- **0.11.0** — CRYVEX TERMINAL yeniden markalama (logo, simge, başlık), TradingView logosu grafikten kaldırıldı (atıf NOTICE'te), anlık yeşil/kırmızı fiyat tikleri, 'Vurgulu metin' tema rengi, çok satırlı grafik metni.
- **0.14.1** — Telegram token'ı artık `.env`'siz, arayüzden (Dosya → Telegram ayarları…) girilir; yerelde güvenli saklanır.
- **0.14.0** — Açık kaynak masaüstü dağıtım modeli: ayarlardan sağlayıcı seçimi/anahtar girişi (yerel anahtar zinciri/0600 dosya), log/hata maskeleme, bağımsız sağlayıcılar, gerçek bağlantı doğrulama aracı, lisans belgeleri.
- **0.13.0** — FXCM ve Dukascopy kaynakları (ayrı adapter + köprü süreçleri, doğrulanmadı), kaynak seçici, kaynak/lisans rozeti.
- **0.12.0** — FX (Forex) entegrasyonu: 35 parite, OANDA/Tiingo adaptörleri, pip/spread, FX izleme listeleri, lisans kapısı.
- **0.11.1** — Grafik üstü yazı/düğme renkleri (Grafik üstü yazı, ikincil yazı, düğme zemini) ayrı tema rengi; eski temalarda grafik zemininden otomatik türetilir (açık zeminde beyaz yazı görünmez kalmaz).


## Sürüm 0.15.0 — Aşama 8 (paketleme ve geçmiş önbelleği)
- **Mum geçmişi önbelleği:** başarılı mum yanıtlarındaki *kapanmış* mumlar yerelde saklanır. Yalnızca geçmişe kaydırma (`end` parametreli) isteklerinde ve yalnızca borsa/sağlayıcı hata verirse önbellekten yanıtlanır (`X-BGD-Source: cache` başlığı). En güncel mumlar bayat veriyle asla yanıtlanmaz; borsalar birbirine karışmaz. Boyut sınırı 3 milyon satır.
- **Kurulum:** tek örnek kilidi (ikinci kopya 8000 portunu çakıştırmaz), masaüstü/başlat menüsü kısayolu, kaldırınca kullanıcı verisi (anahtarlar, alarmlar) silinmez, çıktı adı `CRYVEX-TERMINAL-Setup-<sürüm>.exe`.
- **.exe üretimi (Windows'ta):** `build-windows.cmd` (Node 22+ ve Python 3.11+ gerekir) → `release\CRYVEX-TERMINAL-Setup-0.15.0.exe`. Alternatif: GitHub → Actions → *build-windows* → Run workflow; çıktı "Artifacts" altında iner. Hiçbir sır gerekmez.


## Lisans
Yazılım **Apache License 2.0** altındadır (`LICENSE`, `NOTICE`). Bu, piyasa verisi yeniden dağıtım izni veya marka
kullanım hakkı vermez: bkz. `docs/TRADEMARK_AND_DATA.md` ve `docs/DISTRIBUTION_AND_DATA_LICENSES.md`.
Üçüncü taraf lisans denetimi: `docs/THIRD_PARTY_LICENSES.md`. Yeniden üretmek için: `backend/.venv/bin/python tools/audit_licenses.py`.


## Sürüm 0.16.0 — Aşama 1: çalışma alanları ve kalıcı çizimler
- **Çalışma alanları** (Dosya → *Çalışma alanlarını yönet…*, `Ctrl+S` ile kaydet): oluştur, adını değiştir, kopyala, sil (onaylı), varsayılan yap, geç. Bir çalışma alanı sembol/zaman dilimi, panel yerleşimi ve boyutları, göstergeler ve parametreleri, izleme listeleri, tema ve grafik görünüm ayarlarını saklar. Etkin çalışma alanı **otomatik kaydedilir** (kapatılabilir). Son çalışma alanı uygulama açılınca yüklenir; etkin yoksa varsayılan kullanılır.
- **Kalıcılık:** veriler backend'in yerel SQLite dosyasında (`data/userdata.sqlite3`, sürümlü migration'larla) saklanır; tarayıcı deposu yalnızca hızlı önbellektir. Tarayıcı deposu silinse/yeni profilde açılsa bile çalışma alanı ve çizimler veritabanından geri yüklenir. Backend'e ulaşılamazsa uygulama yerel kayıtla çalışır ve pencerede uyarı gösterir.
- **Çizimler:** sembole bağlıdır (zaman dilimine değil), bu yüzden bir sembolde çizilen çizim tüm zaman dilimlerinde görünür; istenirse çizim ayarlarından yalnızca seçili zaman dilimlerinde görünür yapılır. Oluşturulma/değiştirilme zamanı saklanır. Çizimler tüm çalışma alanlarında **ortaktır** (çalışma alanına özel değildir).
- **JSON içe aktarma:** dosya doğrulanır, önizleme gösterilir (yeni / yinelenen kimlik / geçersiz, sembol eşleşmesi), sonra *Birleştir* (mevcutlar korunur) veya *Değiştir* (geri alınabilir) seçilir.
- Bilinçli sınırlama: bu sürümde tek grafik vardır; çoklu grafik düzenleri ve "bağlantı grupları" Aşama 5'te eklenecek (çalışma alanı paketi o zaman genişletilecek).


## Sürüm 0.17.0 — Aşama 2: gelişmiş alarmlar
- **Alarm geçmişi** (Alarm → Geçmiş): kalıcıdır (SQLite). Sütunlar: zaman, alarm, sembol, borsa, zaman dilimi, tür (koşul + tek sefer/sürekli + mum kapanışı), koşul, seviye, **gerçekleşen fiyat**, kanal, durum. Arama ve sembol/tür/durum/kanal filtreleri vardır.
- **Tekrar modları:** tek seferlik; sürekli (*her temasta*, en az 5 sn arayla; hazır aralıklar; **özel aralık** dakika olarak); **mum kapanışında kontrol** (fiyat seviyesi alarmlarında: seçili zaman diliminin *kapanmış* mumunun kapanış fiyatına göre; mum içi dalgalanma tetiklemez, gelecek mum bilgisi kullanılmaz). Sürekli alarmlarda aynı alarm 5 saniyeden sık bildirim gönderemez.
- **Bildirim kanalları:** Telegram (mevcut), masaüstü, **ses**; her alarm için ayrı açılıp kapanır. Genel tercihler: Dosya → *Bildirim ayarları…* (masaüstü açık/kapalı, ses açık/kapalı, 4 ses, ses düzeyi, deneme düğmeleri). Bir kanalın bildirim vermesi için hem genel tercih hem alarmın kendi ayarı açık olmalıdır. Uygulama açıkken (küçültülmüş/arka plandayken de) çalışır; **uygulama kapalıyken alarm kontrolü yapılmaz.**
- Veritabanı: `alerts.sqlite3` şeması v2'ye taşınır (yalnızca sütun ekler; mevcut alarm ve geçmiş korunur).

## 0.18.0 — Aşama 3: hızlı grafik açılışı + bağlantı durumu paneli

- **Önbellek-önce açılış:** grafik açılırken yerel SQLite önbelleğindeki kapanmış mumlar hemen çizilir, taze veri aynı anda arka planda çekilip birleştirilir (aynı zaman damgası tekrar etmez, UTC, sağlayıcılar ayrı). Önbellek gösterilirken grafikte "Önbellek · X önce güncellendi" rozeti çıkar; taze veri alınamazsa rozet "güncelleniyor" demez, hata açıkça yazılır. Yeni uç nokta: `GET /api/{borsa}/candles/cached`.
- **Açılış süresi ölçümü:** önbellekten ilk çizim ve taze veri süresi (ms) bellekte tutulur, panelde gösterilir; hiçbir yere gönderilmez.
- **Bağlantı durumu:** Dosya → "Bağlantı durumu…". Sağlayıcı başına durum (Bağlı, Bağlanıyor, Bağlı değil, Yeniden bağlanıyor, Kimlik doğrulama hatası, Hız sınırı, Bayat veri), son başarılı veri, son fiyat, REST gecikmesi, abonelik sayısı, yeniden bağlanma sayısı ve son hata. `GET /api/connections`.
- Binance/Coinbase adaptörlerine dokunulmadı; izleyici yalnızca Hub olaylarını ve REST sonuçlarını gözlemler.

## 0.19.0 — Aşama 4: komut paleti, kısayollar, ekran görüntüsü

- **Komut paleti (Ctrl+K):** yazdıkça dinamik filtre (Türkçe/aksan duyarlı), ↑/↓ gezinme, Enter seçim, Esc kapatma. Komutlar: sembol ara/değiştir, zaman dilimi, grafik düzeni, çizim aracı, gösterge ekle, çalışma alanı geç/kaydet/yönet, izleme listesi, alarm paneli, yeni alarm, ayarlar, ekran görüntüsü, bağlantı durumu.
- **Kısayollar:** Ctrl+S çalışma alanını kaydet, **Ctrl+Shift+S farklı kaydet** (yeni ad), Ctrl+K palet, Alt+S ekran görüntüsü. Hepsi Ayarlar → Kısayollar'dan değiştirilebilir; yazı alanlarında ve açık pencerelerde tetiklenmez. Alt+1/2/4 (tek/ikili/2x2 grafik) çoklu grafik gelince (Aşama 5) eklenecek.
- **Ekran görüntüsü:** Araç çubuğundaki kamera düğmesi, Alt+S veya palet. Görüntü grafik motorunun (Lightweight Charts) gerçek çıktısıdır: mumlar, çizimler, göstergeler, arka plan. PNG/JPEG, JPEG kalitesi, boyut (%100/%75/%50), isteğe bağlı sembol/zaman dilimi/borsa/UTC şeridi, önizleme, panoya kopyalama. Dosya kaydetme penceresi (destekleniyorsa) veya indirme; varsayılan ad `BGD_EURUSD_1H_2026-12-12.png`.

## 0.20.0 — Aşama 5: grafik sekmeleri + çoklu grafik

- **Üst sekmeler (başlık çubuğu):** her sekme kendi grafik düzenini taşır; sekmede sembol, canlı fiyat, % değişim, kapatma ×, "+" yeni sekme, sol uçta sekme listesi, sürükleyerek sıralama, orta tuşla kapatma. Kısayollar: Ctrl+Alt+N yeni, Ctrl+Alt+W kapat, Ctrl+Alt+←/→ gez. En fazla 12 sekme; son sekme kapatılamaz. Sekmelerde logo kullanılmaz (sembolden renkli harf rozeti).
- **Düzenler** (SÜTUNxSATIR): Tek, 2×1 yan yana, 1×2 alt alta, 2×2, 3×1, 4×1, 3×2. Grafik menüsü, komut paleti ve Alt+1 (tek) / Alt+2 (2×1) / Alt+4 (2×2). Grafikler arası sınırlar sürüklenerek boyutlanır (çift tıkla eşitlenir); dar ekranda grafikler en az 220×150 px kalır, ızgara kaydırılır.
- **Bağlantı grupları (A–D):** her grafikte rozetten sembol ve/veya zaman dilimi bağlantısı açılır; bir grafikte sembol/zaman dilimi değişince yalnızca aynı gruptaki ve ilgili bağlantısı açık grafikler güncellenir. Yeni grafikler etkin grafiğin sembolüyle (bağlı), farklı zaman diliminde açılır (aynı sembolün çoklu zaman dilimi görünümü).
- **Pano başına durum:** göstergeler her grafikte ayrı saklanır (`bgd.paneInd.v1`); çizimler sembole bağlıdır (aynı sembolü gösteren grafiklerde ortak, farklı sembolde ayrı), her grafiğin kendi seçim/araç/geri al durumu vardır. Etkin grafik (tıklanan) çizim araç çubuğu, nesne listesi, kısayollar ve ekran görüntüsünü alır.
- **Performans:** aynı kaynak mum isteği (ör. 1H ve 4H grafiği) tek ağ isteğine birleşir; WebSocket abonelikleri sayaçlıdır (aynı sembol/zaman dilimi tek akış); yalnızca etkin sekme çizilir (diğer sekmeler yalnızca başlık fiyatını izler).
- Sekmeler/düzenler çalışma alanına dahildir (`bgd.tabs.v1`); eski kullanıcılar mevcut tercihlerinden tek sekmeyle başlar.

## 0.21.0 — Aşama 6: çoklu zaman dilimi paneli + backtest
- **Çoklu TF** (sağ panel sekmesi; Ctrl+K → "Çoklu zaman dilimi"): seçili sembol için 1H…1A; fiyat, mum yönü, mum %, önceki kapanışa göre fark, MA yönü, trend. Trend yöntemi (SMA/EMA, periyot, eğim, yatay eşik) panelde yazılıdır ve değiştirilebilir; yalnızca KAPANMIŞ mumlarla hesaplanır, mum rengine dayanmaz. Satıra tıklamak grafiği o zaman dilimine geçirir. 30 sn'de bir REST ile yenilenir; veri alınamazsa/eskiyse satır "eski" etiketlenir, canlı gösterilmez.
- **Backtest** (Dosya → Backtest…, Ctrl+K → "Backtest"): MA kesişimi, RSI seviyeleri, seviye kırılımı ve özel koşullar (VE ile birleşen karşılaştırmalar); sermaye, pozisyon büyüklüğü, komisyon/spread/slipaj (kripto ve FX ayrı model), Long/Short, SL/TP, tarih aralığı; net/brüt kâr-zarar, kazanma oranı, profit factor, maks. drawdown, ort. R, beklenti, özsermaye eğrisi, işlem listesi; JSON/CSV dışa aktarma.
- Doğruluk: sinyal mum kapanışında, dolum sonraki açılışta; SL/TP High/Low ile (aynı mumda ikisi de → SL önce); gap'te açılış fiyatı; kapanmamış son mum kullanılmaz; eksik/geç başlayan/sınırlı veri açıkça raporlanır. OHLC simülasyonudur, gerçek performans garantisi değildir.

## 0.22.0 — Aşama 7 öncesi zorunlu düzeltmeler
- **Çizim nesneleri:** tür başına yalnızca ilgili ayarları gösteren sekmeli pencere (Stil / Metin / Koordinatlar / Görünürlük). Metin: yazı tipi ailesi, boyut, kalın/italik, hizalama, metin ve arka plan rengi (bağımsız), arka plan saydamlığı, kenarlık, dolgu, iç boşluk, **yeniden boyutlanabilir kutu + otomatik satır kaydırma**, taşınabilir.
- **Otomatik kayıt / varsayılanlar:** her ayar anında nesne örneğine yazılır (yeniden seçim, zaman dilimi, sembol, yeniden başlatma, backend geri yükleme). Şablonlar ve "Varsayılan yap" (araç başına, YALNIZCA yeni nesneler için) örneklerden bağımsızdır.
- **Görsel kalite:** piksele oturan çizgiler, profesyonel kontrol noktaları, hover/seçili halka, yoğun görünümde mum kenarlığı otomatik kapanır, zaman dilimi/genişliğe göre başlangıç mum aralığı.
- **Çoklu grafik:** her pencere varsayılan olarak **bağımsız** (sembol/zaman dilimi/çizim/gösterge/zoom). Bağlantılar (Sembol, Zaman dilimi, İmleç, Görünür aralık) yalnızca grafik başlığındaki rozetten açılırsa çalışır. Eski "sembol bağlantısı açık" kayıtları taşınırken sıfırlanır.
- **Pyth Network (yeni, bağımsız sağlayıcı):** Hermes ile canlı fiyat (yoklama, 1 sn), feed keşfi ve sembol eşleme (`Crypto.BTC/USD` → `CRYPTO.BTCUSD`), geçmiş OHLC için Pyth REST; geçmiş yoksa **uydurulmaz**, yalnızca bağlandıktan sonra gözlenen fiyatlardan yerel canlı mum kurulur (hacim yok). Dosya → Veri sağlayıcıları'ndan kendi API anahtarınızı girin (yalnızca yerelde saklanır). Veri kaynağı/tazelik grafikte rozetle gösterilir; Bağlantı Merkezi'nde ayrı satırdır. Binance/Coinbase koduna dokunulmadı.
  - **Gerçek bağlantı denemesi:** `PYTH_API_KEY=… python scripts/pyth_live_check.py` (7 kontrol).

## 0.22.1 — zaman dilimleri arası çizim konumu + logo
- **Kritik düzeltme:** Lightweight Charts 5.3 `logicalToCoordinate` kesirli indekste 0 döndürüyordu; bir nesnenin zamanı mumların arasına düşünce (ör. 1H'de çizilen nesne 2H/4H/1D/1W'de) nesne sol kenara yapışıp kayboluyordu. Artık komşu tam indeksler arasında doğrusal ara değerle çevriliyor (`drawings/timeMap.ts › logicalToX`), metin düzenleyici dahil.
- (Geri alındı) Sıkışık görünümde mum kenarlığı/fitil rengi değiştirme KALDIRILDI: mumlar her yakınlıkta kullanıcının ayarladığı stille çizilir.
- Windows görev çubuğu: `AppUserModelID` (`com.cryvex.terminal`) ve pencere simgesi `nativeImage` ile ayarlandı; Electron varsayılan simgesi yerine CRYVEX logosu kullanılır. (Geliştirme modunda `electron .` ile çalışırken görev çubuğuna sabitlenmiş eski kısayol Electron simgesini tutabilir; kısayolu kaldırıp yeniden sabitleyin. Paketli kurulumda exe simgesi `electron/icon.ico`'dur.)

## 0.23.0 — Aşama 7: günlükler, güncelleme, paketleme
- **Yerel günlükler** (Ayarlar → Günlükler): backend + arayüz + Electron hataları `data/logs/` altında; dosya boyutu/yedek sayısı/saklama süresi ayarlanır; anahtar/token maskelenir; elle `.zip` dışa aktarma; hiçbir yere otomatik gönderilmez.
- **Güncelleme** (Ayarlar → Güncelleme): `electron-updater` + GitHub Releases; yalnızca sürüm sorgusu, telemetri yok; indirme/kurulum onayla. `electron/update.config.json`'a `owner`/`repo` yazın.
- **Paketleme:** `build-windows.cmd` → Installer (NSIS) + Portable. Bu ortamda üretilmedi (bkz. KNOWN_ISSUES #19, FINAL_DELIVERY_REPORT.md).
