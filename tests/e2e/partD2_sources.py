"""FX kaynak seçici (FXCM/Dukascopy) e2e — SAHTE köprü yanıtlarıyla (gerçek sağlayıcı bağlantısı DEĞİLDİR).
Kaynak değişimi, rozet, fiyat-yalnızca (bid/ask yok) davranışı, 35 parite desteği, bağlantı kesilmesi/yeniden bağlanma."""
import json, os, urllib.request
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:5173/"; API = "http://127.0.0.1:8000"
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)
def api(path): return json.load(urllib.request.urlopen(API + path))
for k, name, miss in (("fxcm", "FXCM", {"EURTRY"}), ("dukascopy", "Dukascopy", {"USDTRY"})):
    syms = {s["symbol"] for s in api(f"/api/{k}/symbols?limit=100")}
    ok(len(syms) == 34 and not (syms & miss), f"{name}: 34/35 parite destekli, desteklenmeyen listelenmedi")
    tk = api(f"/api/{k}/tickers?symbols=" + ",".join(sorted(syms)))
    ok(len(tk["tickers"]) == 34 and not tk["errors"] and all(t["exchange"] == k for t in tk["tickers"]), f"{name}: 34 ticker")
    if k == "dukascopy": ok(all(t["bid"] is None and t["ask"] is None for t in tk["tickers"]), "Dukascopy: bid/ask uydurulmadı")
    bad = []
    for n in sorted(syms):
        for iv in ("1h", "1d"):
            c = api(f"/api/{k}/candles?symbol={n}&interval={iv}&limit=30")
            if len(c) != 30 or any(not (x["low"] <= min(x["open"], x["close"]) and x["high"] >= max(x["open"], x["close"])) for x in c) or any(c[i]["time"] >= c[i+1]["time"] for i in range(29)) or (iv == "1d" and any(x["time"] % 86400 for x in c)):
                bad.append((n, iv))
    ok(not bad, f"{name}: mumlar tutarlı/sıralı/UTC {bad[:3]}")
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    page = b.new_page(viewport={"width": 1700, "height": 950}); errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    prefs = {"exchange": "FXCM", "symbol": "EURUSD", "base": "EUR", "timeframe": "1H", "chartType": "Candlestick"}
    page.goto(URL); page.evaluate("v => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(prefs))
    page.reload(); page.wait_for_timeout(5000)
    badge = page.get_by_test_id("fx-provider")
    ok("FXCM" in badge.inner_text() and "kişisel" in badge.inner_text(), f"rozet: {badge.inner_text()}")
    ok(page.get_by_test_id("wl-row").count() == 7 and "Spread" in page.get_by_test_id("wl-spread").first.inner_text(), "FXCM watchlist (7 majör)")
    # kaynak değişimi: Dukascopy -> rozet değişir, parite korunur, fiyat-yalnızca (spread '—')
    page.get_by_label("Borsa").select_option("Dukascopy"); page.wait_for_timeout(4000)
    ok("Dukascopy" in page.get_by_test_id("fx-provider").inner_text(), "kaynak değişince rozet Dukascopy")
    ok("—" in page.get_by_test_id("wl-spread").first.inner_text(), "Dukascopy: spread zorunlu değil, '—'")
    info = page.get_by_test_id("symbol-info-section").inner_text(); ok("Dukascopy" in info and "EURUSD" in info, "sembol bilgisi kaynağı Dukascopy")
    for tf in ["1H", "2H", "3H", "4H", "7H", "12H", "1D", "1W", "1A"]:
        page.get_by_role("button", name=tf, exact=True).first.click(); page.wait_for_timeout(1000)
        ok(page.get_by_test_id("candle-countdown").count() == 1 and page.locator("canvas").count() > 0, f"Dukascopy {tf}")
    # bağlantı kesilmesi
    open("/tmp/bgd_bridge_fail_dukascopy", "w").close(); page.wait_for_timeout(5500)
    body = page.inner_text("body"); ok("Bağlantı" in body or "koptu" in body or "yeniden" in body.lower(), "kesinti arayüzde görünür")
    os.remove("/tmp/bgd_bridge_fail_dukascopy"); page.wait_for_timeout(9000)
    ok(not errs, f"sayfa hatası yok {errs[:2]}")
    page.screenshot(path="/tmp/d2.png"); b.close()
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
