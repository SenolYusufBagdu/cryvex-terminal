# FXCM ve Dukascopy veri köprüleri

İki sağlayıcının resmî SDK'ları yerel (yerleşik) süreçlerdir: **ForexConnect** (C++ çekirdekli, Python 3.5–3.7 paketi) ve **JForex** (Java). Bu yüzden her biri,
backend'den ayrı çalışan küçük bir **köprü** sürecidir ve backend'e yalnızca loopback HTTP/JSON ile veri verir. Kimlik bilgileri **yalnızca köprünün ortamında** durur.

> **DURUM: DOĞRULANMADI.** Bu köprüler geliştirme ortamında (ağ erişimi ve SDK yok) çalıştırılamadı/derlenemedi. Backend tarafı (köprü sözleşmesi, adapter, bağlantı kesilmesi)
> sahte köprü yanıtlarıyla test edildi; **gerçek FXCM/Dukascopy verisi hiç alınmadı.** İlk gerçek çalıştırma sizin hesabınızla yapılmalı ve aşağıdaki "Doğrulama" adımları geçmelidir.

## Sözleşme (backend ↔ köprü)

| Uç nokta | Yanıt |
|---|---|
| `GET /health` | `{"connected": bool, "detail": str\|null}` |
| `GET /symbols` | `{"symbols": ["EURUSD", ...]}` — sağlayıcının desteklediği katalog pariteleri |
| `GET /quotes?symbols=EURUSD,GBPUSD` | `{"quotes": {"EURUSD": {"price": f, "bid": f\|null, "ask": f\|null, "time_ms": int}}}` |
| `GET /candles?symbol=EURUSD&interval=1h\|1d&limit=N[&end=epoch_sn]` | `[{"time","open","high","low","close","volume"}]` UTC, artan; `end` hariç |

`price` = orta fiyat (bid/ask'ın ortası) veya sağlayıcının sunduğu uygun fiyat. bid/ask zorunlu değildir. Günlük mumlar **UTC 00:00**'a göre saatliklerden birleştirilir.

## FXCM (`bridges/fxcm/bridge.py`)
Gerekenler: FXCM **demo** hesabı (kullanıcı adı, şifre; URL `http://www.fxcorporate.com/Hosts.jsp`, bağlantı `Demo`), Python 3.7 ve `pip install forexconnect`.
```
FXCM_USER=... FXCM_PASSWORD=... FXCM_CONNECTION=Demo python bridge.py        # 127.0.0.1:8791
```
Not: ForexConnect'in son sürümü (1.6.43) 2021 tarihlidir; FXCM'in kamuya açık API'yi sürdürdüğü doğrulanamadı (bir üçüncü taraf kaynak API'nin kapatıldığını söylüyor).

## Dukascopy (`bridges/dukascopy/`)
Gerekenler: Dukascopy **demo** hesabı (JForex), JDK 11+, Maven (Dukascopy'nin kendi Maven deposu).
```
mvn -q package && DUKASCOPY_USER=... DUKASCOPY_PASSWORD=... java -jar target/bridge.jar     # 127.0.0.1:8792
```

## Doğrulama (gerçek bağlantı)
1. `curl http://127.0.0.1:879X/health` → `connected:true`
2. `/quotes?symbols=EURUSD` iki kez, birkaç sn arayla: `time_ms` ilerliyor mu?
3. `/candles?symbol=EURUSD&interval=1h&limit=5` son mum piyasadaki mumla eşleşiyor mu?
4. Terminalde FX sağlayıcı seçicisinden FXCM/Dukascopy seçin; rozet "demo/kişisel kullanım" ve canlı mum güncellemesi görünmeli.

## Lisans
FXCM ForexConnect: EULA kapsamında kişisel kullanım. Dukascopy Şartları §2.2: veri ve API erişimi üçüncü kişilere verilemez (anlaşma yoksa). Başkalarına dağıtılacak sürümde
`BGD_ENV=production` iken bu kaynaklar `BGD_FXCM_LICENSE_ACK=1` / `BGD_DUKASCOPY_LICENSE_ACK=1` (yazılı lisans alındıktan sonra) verilmeden **kapalıdır**.
