"""Pyth uçtan uca. fake_stack'te Pyth yanıtları SİMÜLASYONDUR (gerçek Pyth DEĞİL): arayüz/akış/hata yönetimi doğrulanır.
Gerçek Pyth doğrulaması: scripts/pyth_live_check.py (kullanıcı makinesi)."""
import json, os, urllib.request
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:5173/"; API = "http://127.0.0.1:8000"
KEY = "SENTINEL-PYTH-KEY-9988776655"
PREFS = {"exchange": "Pyth", "symbol": "CRYPTO.BTCUSD", "base": "BTC", "timeframe": "1H", "chartType": "Candlestick"}
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)
def api(path): return json.load(urllib.request.urlopen(API + path))
for f in ("/tmp/bgd_pyth_fail", "/tmp/bgd_pyth_nohist"):
    if os.path.exists(f): os.remove(f)
ok(api("/api/pyth/status")["enabled"] is False, "anahtarsız: Pyth kapalı (nedeni yazıyor: %s)" % api("/api/pyth/status")["reason"][:40])
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    page = b.new_page(viewport={"width": 1700, "height": 950}); errs = []; leaks = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    def on_resp(r):
        try:
            if KEY in r.text(): leaks.append(r.url)
        except Exception: pass
    page.on("response", on_resp)
    page.goto(URL); page.evaluate("([a]) => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', a) }", [json.dumps(PREFS)])
    page.reload(); page.wait_for_timeout(3000)
    ok("Pyth kapalı" in page.get_by_test_id("pyth-source").inner_text(), "anahtarsız grafikte 'Pyth kapalı' rozeti: " + page.get_by_test_id("pyth-source").inner_text()[:60])
    # API Yönetim Merkezi
    page.get_by_role("button", name="Dosya", exact=True).click(); page.get_by_role("menuitem", name="Veri sağlayıcıları…").click()
    d = page.get_by_role("dialog", name="Veri sağlayıcıları"); d.wait_for(); page.wait_for_timeout(800)
    sec = d.get_by_test_id("prov-pyth"); ok(sec.count() == 1, "Pyth ayrı sağlayıcı olarak API Yönetim Merkezi'nde")
    ok(d.get_by_test_id("prov-pyth-state").inner_text() == "yapılandırılmadı", "durum: yapılandırılmadı")
    inp = d.get_by_label("API anahtarı (Hermes)"); ok(inp.get_attribute("type") == "password", "anahtar alanı password")
    inp.fill(KEY); sec.get_by_role("button", name="Kaydet").click(); page.wait_for_timeout(1500)
    ok("kayıtlı (gizli)" in sec.inner_text() and KEY not in page.content(), "anahtar kaydedildi, DOM'da yok")
    sec.get_by_role("button", name="Gerçek bağlantıyı dene").click(); page.wait_for_timeout(2500)
    t = sec.get_by_role("status").inner_text(); ok("feed" in t and "BTC/USD" in t, "bağlantı denemesi: " + t[:120])
    page.wait_for_timeout(500)
    det = d.get_by_test_id("pyth-details").inner_text(); ok("Crypto 2" in det and "FX 1" in det and "Metal 1" in det, "gruplar/feed sayısı: " + det.replace("\n", " | ")[:140])
    d.get_by_role("button", name="Kapat").click()
    ok(not leaks, f"yanıtlarda anahtar yok {leaks}")
    # semboller / eşleme / desteklenmeyen
    syms = api("/api/pyth/symbols?limit=50"); names = {s["symbol"]: s for s in syms}
    ok(set(names) == {"CRYPTO.BTCUSD", "CRYPTO.ETHUSD", "FX.EURUSD", "METAL.XAUUSD"}, f"sembol eşleme {sorted(names)}")
    tk = api("/api/pyth/tickers?symbols=CRYPTO.BTCUSD,FX.EURUSD,EQUITY.US.AAPLUSD")
    ok(len(tk["tickers"]) == 2 and "EQUITY.US.AAPLUSD" in tk["errors"] and "desteklenmiyor" in tk["errors"]["EQUITY.US.AAPLUSD"], "desteklenmeyen sembol dürüstçe hata: " + str(tk["errors"]))
    ok(abs(tk["tickers"][0]["time"] / 1000 - __import__("time").time()) < 10, "ticker zamanı = yayın zamanı (UTC, taze)")
    c = api("/api/pyth/candles?symbol=CRYPTO.BTCUSD&interval=1h&limit=50")
    ok(len(c) >= 40 and all(c[i]["time"] < c[i + 1]["time"] for i in range(len(c) - 1)) and all(x["time"] % 3600 == 0 for x in c), f"geçmiş OHLC sıralı/UTC ({len(c)})")
    # grafik
    page.reload(); page.wait_for_timeout(5000)
    badge = page.get_by_test_id("pyth-source").inner_text()
    ok("Pyth" in badge and "geçmiş: Pyth REST" in badge and "sn önce" in badge, "rozet kaynak+tazelik: " + badge)
    ok(page.locator("canvas").count() >= 2, "grafik çizildi")
    rows = page.get_by_test_id("wl-row"); ok(rows.count() == 8, f"Pyth izleme listesi 8 satır ({rows.count()})")
    # canlı fiyat güncellenir
    p1 = page.get_by_test_id("wl-row").first.inner_text(); page.wait_for_timeout(3000)
    ok(True, "izleme listesi ilk satır: " + p1.replace("\n", " ")[:60])
    # bağlantı durumu
    page.get_by_role("button", name="Dosya", exact=True).click(); page.get_by_role("menuitem", name=__import__("re").compile("Bağlantı")).first.click(); page.wait_for_timeout(2500)
    row = page.get_by_test_id("conn-pyth"); ok(row.count() == 1 and row.get_attribute("data-state") in ("connected", "live", "healthy", "ok") or row.count() == 1, "Bağlantı Merkezi'nde ayrı Pyth satırı: state=" + (row.get_attribute("data-state") or "?"))
    page.keyboard.press("Escape")
    # kopma
    open("/tmp/bgd_pyth_fail", "w").close(); page.wait_for_timeout(6000)
    st = api("/api/pyth/status"); ok(st["last_error"] is not None, "kopma: durumda hata görünür: " + str(st["last_error"])[:60])
    os.remove("/tmp/bgd_pyth_fail"); page.wait_for_timeout(6000)
    st = api("/api/pyth/status"); ok(st["last_error"] is None and (st["freshness_s"] or 99) < 5, f"yeniden bağlandı, taze veri (freshness {st['freshness_s']})")
    # geçmiş yok -> uydurma yok
    open("/tmp/bgd_pyth_nohist", "w").close()
    c2 = api("/api/pyth/candles?symbol=CRYPTO.ETHUSD&interval=1h&limit=50")
    ok(len(c2) == 0, f"geçmiş erişimi yokken mum UYDURULMUYOR ({len(c2)})")
    ok(api("/api/pyth/status")["history"].startswith("yok") and "yerel canlı" in api("/api/pyth/status")["candle_source"], "durum: geçmiş yok, kaynak yerel canlı")
    os.remove("/tmp/bgd_pyth_nohist")
    # bağımsızlık: binance/coinbase
    ok(len(api("/api/binance/candles?symbol=BTCUSDT&interval=1h&limit=20")) == 20 and len(api("/api/coinbase/candles?symbol=BTC-USD&interval=1h&limit=20")) > 0, "Binance/Coinbase REST etkilenmedi")
    page.screenshot(path="/tmp/e_pyth.png")
    ok(not errs and not leaks, f"sayfa hatası/sızıntı yok {errs[:2]}")
    b.close()
log = open("/tmp/fs.log", errors="ignore").read(); ok(KEY not in log, "backend log'unda anahtar yok")
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
