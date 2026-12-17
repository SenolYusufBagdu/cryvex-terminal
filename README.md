 <div align="center">

<img src="frontend/public/brand/icon-256.png" alt="CRYVEX TERMINAL" width="120" />

# CRYVEX TERMINAL

**Ücretsiz, açık kaynaklı, yerel çalışan analiz terminali**

Kripto ve FX için grafik, çizim araçları, indikatörler, alarmlar ve backtest — verileriniz ve anahtarlarınız yalnızca kendi bilgisayarınızda.

![Lisans](https://img.shields.io/badge/lisans-Apache--2.0-blue)
![Sürüm](https://img.shields.io/badge/sürüm-0.23.0-informational)
![Platform](https://img.shields.io/badge/platform-Windows%20%28Electron%29-lightgrey)

</div>

---

## Neden CRYVEX?

- **Merkezi sunucu yok.** Telemetri yok. Her kullanıcı kendi sağlayıcı anahtarını kullanır. Anahtarlar yerel gizli depoda saklanır, hiçbir yere gönderilmez ve günlük dosyalarına yazılmaz.
- **Gerçek veri, dürüst durum.** Sağlayıcı verileri sessizce birleştirilmez. Bağlantı durumu, veri tazeliği ve kaynak arayüzde görünür. Veri yoksa uydurulmaz.
- **Sizin çalışma alanınız.** Çizimler, şablonlar, sekmeler ve ayarlar otomatik kaydedilir ve uygulama yeniden başlatıldığında korunur.

## Özellikler

| Alan                          | Neler var                                                                                                                                                                        |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Grafik**                    | Lightweight Charts tabanlı; mum, çizgi, Heikin Ashi ve daha fazlası; 1H, 2H, 3H, 4H, 7H, 12H, 1D, 1W, 1A zaman dilimleri; UTC veri ve saat dilimi seçimi                         |
| **Sekmeler ve çoklu grafik**  | Grafik sekmeleri; 2×1, 2×2, 3×2 vb. düzenler; her pencere varsayılan olarak bağımsız, sembol/zaman dilimi/imleç/aralık bağlantısı isteğe bağlı                                   |
| **Çizim araçları**            | Trend çizgisi, dikdörtgen, Fibonacci, metin ve daha fazlası; tür bazında ayarlar, metin kutusu, satır kaydırma, yazı tipi, hizalama, renk/saydamlık, şablonlar ve otomatik kayıt |
| **İndikatörler**              | MA/EMA, RSI ve diğer indikatörler, Volume Profile, %R Trend Exhaustion                                                                                                           |
| **Alarmlar**                  | Fiyat, indikatör ve çizim tabanlı gelişmiş alarmlar; yerel bildirimler ve Telegram                                                                                               |
| **Çoklu zaman dilimi paneli** | Aynı sembol için 1H–1A trend özeti; yalnızca kapanmış mumlar kullanılır                                                                                                          |
| **Backtest**                  | MA kesişimi, RSI, seviye kırılımı ve özel koşullar; komisyon, spread, slipaj, SL/TP, drawdown ve profit factor; JSON/CSV dışa aktarma                                            |
| **Ekran görüntüsü**           | PNG/JPEG; tek veya çoklu grafik, çizimler dahil                                                                                                                                  |
| **Veri sağlayıcıları**        | Binance, Coinbase, FX (OANDA, Tiingo), FXCM, Dukascopy köprüleri ve isteğe bağlı Pyth Network                                                                                    |
| **Sistem**                    | Yerel geçmiş önbelleği, bağlantı durumu paneli, dışa aktarılabilir yerel hata günlükleri ve onaylı otomatik güncelleme                                                           |

## Ekran Görüntüleri

### Ana Grafik Ekranı

![CRYVEX TERMINAL - Main Chart](docs/screenshots/main-chart.png)

### Çoklu Grafik Düzeni

![CRYVEX TERMINAL - Multi Chart](docs/screenshots/multi-chart.png)

### İndikatörler ve Teknik Analiz

![CRYVEX TERMINAL - Indicators](docs/screenshots/indicators.png)

## Durum ve dürüst notlar

Proje geliştirme sürecinde gerçek testlerle ilerlemektedir:

- **294** birim testi
- **547** backend testi
- **36** tarayıcı test paketi

Ancak tarayıcı testlerindeki borsa, FX ve Pyth verileri simülasyondur. Aşağıdaki alanlar henüz gerçek ortamda doğrulanmamıştır:

- Windows kurulum dosyaları
- Gerçek sağlayıcı hesaplarıyla bağlantı (OANDA, Tiingo, FXCM, Dukascopy, Pyth)
- Windows ortamında Electron davranışları

Ayrıntılar için: [KNOWN_ISSUES.md](KNOWN_ISSUES.md), [TEST_REPORT.md](TEST_REPORT.md) ve [FINAL_DELIVERY_REPORT.md](FINAL_DELIVERY_REPORT.md).

> **Pyth Network:** API erişimi ve ücretlendirme koşulları sağlayıcının güncel planlarına bağlıdır. Bu entegrasyon isteğe bağlıdır.

## Hızlı başlangıç (Windows)

**Gereksinimler:**

- Node.js 22+
- Python 3.11+

```powershell
git clone https://github.com/SenolYusufBagdu/cryvex-terminal.git
cd cryvex-terminal

npm install
npm --prefix frontend install

python -m pip install -r backend\requirements.txt

npm run dev
```

`npm run dev` arayüzü ve Electron penceresini birlikte açar. Backend'i ayrı bir terminalde aşağıdaki komutla başlatın:

```powershell
python backend\run.py
```

### Windows kurulum dosyası üretme

```powershell
.\build-windows.cmd
```

`release\` klasöründe aşağıdaki çıktılar oluşturulur:

- **Installer:** `CRYVEX-TERMINAL-Setup-<sürüm>.exe`
- **Portable:** `CRYVEX-TERMINAL-Portable-<sürüm>.exe`

## Veri sağlayıcı anahtarları

Anahtarlar uygulamadaki **Dosya → Veri sağlayıcıları** penceresinden girilir.

OANDA, Tiingo, Pyth ve desteklenen diğer sağlayıcıların anahtarları işletim sisteminin anahtar zincirinde veya yerel sınırlı izinli dosyada saklanır.

**Güvenlik notları:**

- Gerçek API anahtarlarını GitHub'a yüklemeyin.
- `.env.example` yalnızca örnek yapılandırma dosyasıdır.
- Gerçek anahtarlarınızı commit etmeyin veya paylaşmayın.

## Testler

```powershell
npm test

cd backend
python -m pytest -q -c pytest.ini ..\tests\backend

cd ..\frontend
npx tsc --noEmit -p .
```

Playwright tarayıcı testleri `tests\e2e\` dizinindedir.

## Kullanılan Teknolojiler

### Frontend

![React](https://img.shields.io/badge/React-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)
![Lightweight Charts](https://img.shields.io/badge/Lightweight_Charts-2962FF?style=for-the-badge)

### Backend

![Python](https://img.shields.io/badge/Python-3776AB?style=for-the-badge&logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-003B57?style=for-the-badge&logo=sqlite&logoColor=white)
![WebSocket](https://img.shields.io/badge/WebSocket-010101?style=for-the-badge)

### Desktop Application

![Electron](https://img.shields.io/badge/Electron-47848F?style=for-the-badge&logo=electron&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![PyInstaller](https://img.shields.io/badge/PyInstaller-3776AB?style=for-the-badge)

### Testing & CI/CD

![Pytest](https://img.shields.io/badge/Pytest-0A9EDC?style=for-the-badge&logo=pytest&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33?style=for-the-badge&logo=playwright&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-2088FF?style=for-the-badge&logo=githubactions&logoColor=white)

### Development Tools

![Git](https://img.shields.io/badge/Git-F05032?style=for-the-badge&logo=git&logoColor=white)
![GitHub](https://img.shields.io/badge/GitHub-181717?style=for-the-badge&logo=github&logoColor=white)
![npm](https://img.shields.io/badge/npm-CB3837?style=for-the-badge&logo=npm&logoColor=white)

### Market Data Integrations

Binance · Coinbase · OANDA · Tiingo · FXCM · Dukascopy · Pyth Network

## Proje yapısı

```text
backend/    FastAPI + WebSocket, SQLite, sağlayıcı adaptörleri
frontend/   React + TypeScript + Vite + Tailwind + Lightweight Charts
electron/   Masaüstü kabuğu, günlükleme, güncelleyici
scripts/    Yardımcı betikler
tests/      Birim, backend ve uçtan uca testler
docs/       Lisans ve dağıtım belgeleri, geliştirme günlüğü
```

## Lisans ve sorumluluk reddi

Yazılım **Apache-2.0** lisansı altında yayımlanmıştır ([LICENSE](LICENSE)). Bu lisans yalnızca yazılımı kapsar; piyasa verilerinin kullanım lisansı değildir.

Veri sağlayıcılarının kullanım şartları kullanıcının sorumluluğundadır:

- [Dağıtım ve veri lisansları](docs/DISTRIBUTION_AND_DATA_LICENSES.md)
- [Marka ve veri politikası](docs/TRADEMARK_AND_DATA.md)
- [Üçüncü taraf lisansları](docs/THIRD_PARTY_LICENSES.md)

**Bu yazılım yatırım tavsiyesi değildir.** Backtest sonuçları simülasyondur ve gelecekteki performansı garanti etmez. Yazılımı kendi sorumluluğunuzda kullanın.

Ayrıntılı sürüm geçmişi: [Geliştirme Günlüğü](docs/GELISTIRME_GUNLUGU.md)
