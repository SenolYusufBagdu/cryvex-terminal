<div align="center">

<img src="frontend/public/brand/icon-256.png" alt="CRYVEX TERMINAL" width="120" />

# CRYVEX TERMINAL

**Ücretsiz, açık kaynaklı, yerel çalışan analiz terminali**
Kripto ve FX için grafik, çizim araçları, indikatörler, alarmlar ve backtest — verileriniz ve anahtarlarınız yalnızca kendi bilgisayarınızda.

![Lisans](https://img.shields.io/badge/lisans-Apache--2.0-blue) ![Sürüm](https://img.shields.io/badge/sürüm-0.23.0-informational) ![Platform](https://img.shields.io/badge/platform-Windows%20%28Electron%29-lightgrey)

</div>

---

## Neden CRYVEX?
- **Merkezi sunucu yok.** Telemetri yok. Her kullanıcı kendi sağlayıcı anahtarını kullanır; anahtarlar yerel gizli depoda durur, hiçbir yere gönderilmez ve günlüklere yazılmaz.
- **Gerçek veri, dürüst durum.** Sağlayıcı verileri asla sessizce birleştirilmez; bağlantı durumu, veri tazeliği ve kaynak her zaman arayüzde görünür. Veri yoksa uydurulmaz.
- **Sizin çalışma alanınız.** Çizimler, şablonlar, sekmeler ve ayarlar otomatik kaydedilir ve yeniden başlatmada korunur.

## Özellikler
| Alan | Neler var |
|---|---|
| **Grafik** | Lightweight Charts tabanlı; mum, çizgi, Heikin Ashi ve daha fazlası; zaman dilimleri 1H, 2H, 3H, 4H, 7H, 12H, 1D, 1W, 1A; UTC veri, saat dilimi seçimi |
| **Sekmeler ve çoklu grafik** | Başlık çubuğunda grafik sekmeleri; 2×1, 2×2, 3×2 vb. düzenler; her pencere **varsayılan bağımsız**, sembol/zaman dilimi/imleç/aralık bağlantısı isteğe bağlı |
| **Çizim araçları** | Trend çizgisi, dikdörtgen, Fibonacci, metin ve dahası; tür başına ilgili ayarlar, metin kutusu (satır kaydırma, yazı tipi, hizalama, renk/saydamlık), şablonlar, otomatik kayıt, her zaman diliminde doğru konum |
| **İndikatörler** | MA/EMA, RSI ve diğerleri, Volume Profile, %R Trend Exhaustion |
| **Alarmlar** | Fiyat/indikatör/çizim tabanlı gelişmiş alarmlar, yerel bildirim ve Telegram |
| **Çoklu zaman dilimi paneli** | Aynı sembol için 1H…1A trend özeti (yalnızca kapanmış mumlarla) |
| **Backtest** | MA kesişimi, RSI, seviye kırılımı, özel koşullar; komisyon/spread/slipaj, SL/TP, drawdown, profit factor; JSON/CSV dışa aktarma |
| **Ekran görüntüsü** | PNG/JPEG, tek veya çoklu grafik, çizimler dahil |
| **Veri sağlayıcıları** | Binance, Coinbase, FX (OANDA, Tiingo), FXCM, Dukascopy köprüleri, Pyth Network (isteğe bağlı) |
| **Sistem** | Hızlı açılış için yerel geçmiş önbelleği, bağlantı durumu paneli, yerel hata günlükleri (dışa aktarılabilir), onaylı otomatik güncelleme |

## Durum ve dürüst notlar
Bu proje geliştirme sürecinde gerçek testlerle ilerledi: birim 294, backend 547 test ve 36 tarayıcı test paketi geçiyor. **Ancak** tarayıcı testlerindeki borsa/FX/Pyth verisi simülasyondur ve şunlar henüz **doğrulanmadı**: Windows kurulum dosyaları, gerçek sağlayıcı hesaplarıyla bağlantı (OANDA, Tiingo, FXCM, Dukascopy, Pyth) ve Windows'ta Electron davranışları. Ayrıntılar için [`KNOWN_ISSUES.md`](KNOWN_ISSUES.md), [`TEST_REPORT.md`](TEST_REPORT.md) ve [`FINAL_DELIVERY_REPORT.md`](FINAL_DELIVERY_REPORT.md).

> **Pyth Network** API anahtarı Pyth'in duyurusuna göre ücretli plan gerektirir; bu sağlayıcı isteğe bağlıdır.

## Hızlı başlangıç (Windows)
Gerekenler: **Node.js 22+**, **Python 3.11+**.

```powershell
git clone https://github.com/SenolYusufBagdu/cryvex-terminal.git
cd cryvex-terminal
npm install
npm --prefix frontend install
python -m pip install -r backend\requirements.txt
npm run dev
```
`npm run dev` arayüzü ve Electron penceresini birlikte açar. Backend'i ayrı bir terminalde `python backend\run.py` ile başlatın.

### Kurulum dosyası üretme
```powershell
.\build-windows.cmd
```
`release\` klasöründe **Installer** (`CRYVEX-TERMINAL-Setup-<sürüm>.exe`) ve **Portable** (`CRYVEX-TERMINAL-Portable-<sürüm>.exe`) oluşur.

## Veri sağlayıcı anahtarları
**Dosya → Veri sağlayıcıları** penceresinden girilir (OANDA, Tiingo, Pyth…). Anahtarlar işletim sisteminin anahtar zincirinde veya yerel sınırlı izinli dosyada saklanır; **asla commit etmeyin**. `.env.example` yalnızca örnektir.

## Testler
```powershell
npm test                                   # birim testleri
cd backend; python -m pytest -q -c pytest.ini ..\tests\backend
cd ..\frontend; npx tsc --noEmit -p .      # tip denetimi
```
Tarayıcı (Playwright) testleri `tests\e2e\` altındadır.
## Kullanılan Teknolojiler

### Frontend
- React
- TypeScript
- Vite
- Tailwind CSS
- Lightweight Charts

### Backend
- Python
- FastAPI
- WebSocket
- SQLite

### Desktop Application
- Electron
- Node.js
- PyInstaller

### Testing & CI/CD
- Pytest
- Playwright
- GitHub Actions

### Market Data Integrations
- Binance
- Coinbase
- OANDA
- Tiingo
- FXCM
- Dukascopy
- Pyth Network (Optional)

### Development Tools
- Git
- GitHub
- npm
- Visual Studio Code

## Proje yapısı
```
backend/    FastAPI + WebSocket, SQLite, sağlayıcı adaptörleri
frontend/   React + TypeScript + Vite + Tailwind + Lightweight Charts
electron/   Masaüstü kabuğu, günlükleme, güncelleyici
scripts/    Yardımcı betikler (ör. Pyth gerçek bağlantı denetimi)
tests/      Birim, backend ve uçtan uca testler
docs/       Lisans ve dağıtım belgeleri, ayrıntılı geliştirme günlüğü
```

## Lisans ve sorumluluk reddi
Yazılım **Apache-2.0** lisanslıdır ([`LICENSE`](LICENSE)); bu yalnızca **yazılım** lisansıdır, piyasa verisi lisansı değildir. Veri sağlayıcılarının kullanım şartları kullanıcıya aittir ([`docs/DISTRIBUTION_AND_DATA_LICENSES.md`](docs/DISTRIBUTION_AND_DATA_LICENSES.md), [`docs/TRADEMARK_AND_DATA.md`](docs/TRADEMARK_AND_DATA.md)). Üçüncü taraf paketler: [`docs/THIRD_PARTY_LICENSES.md`](docs/THIRD_PARTY_LICENSES.md).

**Bu yazılım yatırım tavsiyesi değildir.** Backtest sonuçları simülasyondur ve gelecekteki performansı garanti etmez. Kendi sorumluluğunuzda kullanın.

Ayrıntılı sürüm geçmişi: [`docs/GELISTIRME_GUNLUGU.md`](docs/GELISTIRME_GUNLUGU.md)
