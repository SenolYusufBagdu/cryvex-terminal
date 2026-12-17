"""FX uçtan uca: 35 parite REST doğruluğu, UI (izleme listesi/spread/pip/sembol değişimi/zaman dilimleri/geri sayım), kopma-yeniden bağlanma."""
import json, os, urllib.request
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:5173/"; API = "http://127.0.0.1:8000"
PREFS = {"exchange": "FX", "symbol": "EURUSD", "base": "EUR", "timeframe": "1H", "chartType": "Candlestick"}
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)
def api(path): return json.load(urllib.request.urlopen(API + path))
syms = api("/api/fx/symbols?limit=100")
ok(len(syms) == 35, f"35 parite listelendi ({len(syms)})")
st = api("/api/fx/status"); ok(st["enabled"] and st["provider"] == "OANDA", f"durum {st['provider']} {st['license_status']}")
names = [s["symbol"] for s in syms]
tk = api("/api/fx/tickers?symbols=" + ",".join(names)); ok(not tk["errors"] and len(tk["tickers"]) == 35, "35 ticker, hata yok")
bad = []
for t in tk["tickers"]:
    s = next(x for x in syms if x["symbol"] == t["symbol"])
    if not (t["bid"] < t["ask"] and abs(t["price"] - (t["bid"] + t["ask"]) / 2) < 1e-9): bad.append(("quote", t["symbol"]))
    pips = (t["ask"] - t["bid"]) / s["pip_size"]
    if not (1.0 < pips < 2.6): bad.append(("pips", t["symbol"], pips))
    if t["symbol"].endswith("JPY") and (s["pip_size"] != 0.01 or s["price_precision"] != 3): bad.append(("jpy", t["symbol"]))
ok(not bad, f"bid/ask/spread/pip tutarlı {bad[:3]}")
for iv in ("1h", "1d"):
    badc = []
    for n in names:
        c = api(f"/api/fx/candles?symbol={n}&interval={iv}&limit=60")
        if len(c) != 60 or any(not (x["low"] <= min(x["open"], x["close"]) and x["high"] >= max(x["open"], x["close"])) for x in c) or any(c[i]["time"] >= c[i+1]["time"] for i in range(59)):
            badc.append(n)
        if iv == "1d" and any(x["time"] % 86400 for x in c): badc.append(n + "-utc")
    ok(not badc, f"{iv}: 35 paritede OHLC tutarlı/sıralı/UTC {badc[:3]}")
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    page = b.new_page(viewport={"width": 1700, "height": 950}); errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(URL); page.evaluate("([a,c]) => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', a); localStorage.setItem('bgd.chart.v1', c) }",
                  [json.dumps(PREFS), json.dumps({"bidAsk": {"showBid": True, "showAsk": True, "width": 2, "style": "solid", "labels": True}})])
    page.reload(); page.wait_for_timeout(5000)
    rows = page.get_by_test_id("wl-row"); ok(rows.count() == 7, f"Majör listesi 7 satır ({rows.count()})")
    sp = page.get_by_test_id("wl-spread"); ok(sp.count() == 7 and "pip" in sp.first.inner_text(), f"watchlist spread: {sp.first.inner_text()}")
    chip = page.get_by_test_id("bidask-chip"); ok(chip.count() == 1 and "pip" in chip.inner_text(), f"Bid/Ask/Spread çipi: {chip.inner_text() if chip.count() else '-'}")
    prov = page.get_by_test_id("fx-provider"); ok(prov.count() == 1 and "OANDA" in prov.inner_text(), "sağlayıcı rozeti")
    page.screenshot(path="/tmp/d_fx1.png")
    # sembol değişimi: USDJPY (3 ondalık) 
    page.get_by_test_id("wl-row").filter(has_text="USDJPY").first.click(); page.wait_for_timeout(2500)
    txt = chip.inner_text(); ok("Bid 1" in txt and "pip" in txt, f"USDJPY çip: {txt}")
    import re
    m = re.search(r"Bid (\d+\.\d+)", txt); ok(m and len(m.group(1).split(".")[1]) == 3, "JPY 3 ondalık")
    # zaman dilimleri
    for tf in ["1H", "2H", "3H", "4H", "7H", "12H", "1D", "1W", "1A"]:
        page.get_by_role("button", name=tf, exact=True).first.click(); page.wait_for_timeout(1200)
        ok(page.locator("canvas").count() > 0 and page.get_by_test_id("candle-countdown").count() == 1, f"TF {tf} çizildi")
    # sembol bilgisi paneli
    info = page.get_by_test_id("symbol-info-section").inner_text()
    ok("Pip büyüklüğü" in info and "0.01" in info and "Veri sağlayıcı" in info and "OANDA" in info and "İşlem seansı" in info, "sembol bilgisi FX satırları")
    # kopma
    open("/tmp/bgd_fx_fail", "w").close(); page.wait_for_timeout(5000)
    body = page.inner_text("body"); ok("Bağlantı yok" in body or "koptu" in body or page.get_by_test_id("bidask-chip").count() == 0, "kopma görünür (eski Bid/Ask gizlendi)")
    os.remove("/tmp/bgd_fx_fail"); page.wait_for_timeout(9000)
    ok(page.get_by_test_id("bidask-chip").count() == 1, "yeniden bağlanınca Bid/Ask döndü")
    # kripto'ya geri geçiş
    page.reload(); page.wait_for_timeout(2500)
    ok(not errs, f"sayfa hatası yok {errs[:2]}")
    b.close()
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
