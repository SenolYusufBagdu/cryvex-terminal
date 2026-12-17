# Dağıtım modeli ve veri lisansları

## Dağıtım modeli: açık kaynak masaüstü yazılımı
CRYVEX TERMINAL (BGD TERMINAL) GitHub'da açık kaynaklı bir **masaüstü yazılımıdır**. Ticari SaaS veya merkezi veri dağıtım platformu **değildir**.

- **Merkezi FX veri sunucusu yoktur.** Uygulama, internete açık bir BGD sunucusuna bağımlı değildir. Backend yalnızca `127.0.0.1` üzerinde dinler (başka adres reddedilir) ve masaüstü uygulaması onunla yerelde konuşur.
- Her kullanıcı, **kendi hesabıyla, kendi bilgisayarından** seçtiği sağlayıcıya bağlanır (OANDA, Tiingo, FXCM, Dukascopy). Veri başka bir kullanıcıya iletilmez/yeniden dağıtılmaz.
- Sağlayıcılar **bağımsız ve isteğe bağlıdır**: her biri ayrı adaptördür (`fx`=OANDA veya Tiingo, `fxcm`, `dukascopy`); biri erişilemezse diğerleri, Binance ve Coinbase çalışmaya devam eder. Veriler asla birleştirilmez.
- Sağlayıcı seçimi ve anahtar girişi: **Dosya → Veri sağlayıcıları…**

## Anahtarlar ve gizli bilgiler
- Anahtarlar yalnızca yerelde saklanır: işletim sistemi anahtar zinciri (`keyring`; Windows Credential Manager), yoksa `data/provider_secrets.json` (POSIX'te 0600). `data/` ve `provider_*.json` `.gitignore`'dadır.
- Arayüze/yanıtlara **geri döndürülmez** (yalnızca "kayıtlı" bilgisi). Ayarlar uç noktaları yalnızca loopback istemciye ve izinli origin'e açıktır.
- Log ve hata metinlerinde kayıtlı sırlar `***` ile maskelenir (`app/redact.py`); Tiingo anahtarı URL'de gitmez (yalnızca başlıkta).
- `.env` yine desteklenir (depo > `.env`). `.env` commit edilmez; testler depoda sır kalıntısı arar (`test_no_secrets_committed_in_repo`).
- **Telegram bot token'ı** da aynı yerel depoya girilir (Dosya → Telegram ayarları…): Telegram'a doğrulatılır (`getMe`), geçersizse saklanmaz, geri gösterilmez/loglanmaz. `.env` gerekmez (varsa yedek olarak kullanılır; uygulamada girilen öncelikli). Chat ID gizli değildir; uygulama ayarında tutulur.
- FXCM/Dukascopy hesap bilgileri **köprü sürecinin kendi ortamında** kalır (bkz. `bridges/README.md`); backend bunları görmez.

## Kod lisansı ≠ veri lisansı
Yazılımın açık kaynak lisansı (kod) yalnızca **kodu** kapsar. Piyasa verisi sağlayıcılara aittir ve her sağlayıcının kendi koşulları geçerlidir; yazılımın açık kaynak olması veriyi başkalarına dağıtma hakkı vermez. 
> Not: Depoda henüz bir `LICENSE` dosyası yok. Açık kaynak yayımlamadan önce bir kod lisansı seçilmelidir (ör. MIT/Apache-2.0); bu karar proje sahibine aittir.

## Sağlayıcı koşulları (kişisel / açık kaynak / ticari / yeniden dağıtım)
| Sağlayıcı | Kişisel kullanım | Açık kaynak yazılımla (her kullanıcı kendi hesabı) | Ticari kullanım | Veriyi başkalarına dağıtma | Doğrulama |
|---|---|---|---|---|---|
| OANDA v20 | Ücretsiz practice hesap + token | Kullanıcı kendi hesabıyla bağlanır | OANDA ile anlaşma gerekir | İzin yok/doğrulanmadı | Resmî şartlar doğrulanmadı |
| Tiingo FX | Ücretsiz plan kişisel | Kullanıcı kendi anahtarıyla | Ticari lisans gerekir | İzin yok (lisanssız) | Plan limitleri/WebSocket izni doğrulanmadı |
| FXCM ForexConnect | EULA: kişisel; demo hesap | Kullanıcı kendi hesabıyla (köprü) | FXCM ile yazılı lisans | Lisans gerekir | SDK 2021'den beri güncellenmedi; çalışması doğrulanmadı |
| Dukascopy JForex | Demo hesapla kişisel/bilgi amaçlı | Kullanıcı kendi hesabıyla (köprü) | Dukascopy ile anlaşma | **Şartlar §2.2: üçüncü kişilere veri/API erişimi verilemez** (anlaşma yoksa) | §2.2 resmî PDF'den okundu; köprü çalıştırılmadı |

Önemli: "her kullanıcı kendi hesabıyla" modeli, sağlayıcı şartlarının **kullanıcı başına** kişisel kullanım koşuluna dayanır. Sağlayıcıların şartları değişebilir ve bazıları "kişisel, ticari olmayan" ifadesi nedeniyle bir ürüne gömülü kullanımı kısıtlayabilir; yayımlamadan önce her sağlayıcının güncel şartları gözden geçirilmelidir. Bu belge hukuki danışmanlık değildir.

## Merkezi / ticari mod
Bu sürümde **kapsam dışıdır** ve geliştirilmemiştir. İleride düşünülürse yalnızca ticari yeniden-dağıtım lisansı yazılı olarak alınmış bir sağlayıcıyla, ayrı bir dağıtım profili olarak ele alınmalıdır (mevcut `BGD_ENV=production` + `BGD_*_LICENSE_ACK` kapıları bunun için korunmuştur; varsayılan masaüstü kullanımında devrede değildir).

## Gerçek bağlantı testleri ↔ simülasyon testleri
- **Simülasyon** (sahte yanıt/sahte köprü; CI'da çalışır): `tests/backend`, `tests/*.test.mjs`, `tests/e2e/*` (fake_stack). Sağlayıcı bağlantısını KANITLAMAZ.
- **Gerçek bağlantı**: yalnızca kullanıcı kendi hesabıyla `python -m tools.verify_provider <sağlayıcı>` çalıştırınca (veya Ayarlar'da "Gerçek bağlantıyı dene") yapılır; rapor `data/live_verification_<sağlayıcı>.md`. Bu çalışma ortamında hiçbir gerçek sağlayıcı testi çalıştırılmadı. Ayrıntı: `TEST_REPORT.md`.
