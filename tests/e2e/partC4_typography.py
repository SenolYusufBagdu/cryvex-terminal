"""Tipografi/ölçek: 1920x1080 ve 2560x1440'ta watchlist + alt panel yazı boyutları ve taşma kontrolü; ekran görüntüleri."""
import json
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick"}
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    for w, h in [(1920, 1080), (2560, 1440), (1366, 768)]:
        page = b.new_page(viewport={"width": w, "height": h}); errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.goto(URL); page.evaluate("v => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(PREFS))
        page.reload(); page.wait_for_timeout(4000)
        row = page.get_by_test_id("wl-row").first
        fs = page.evaluate("""() => { const r = document.querySelector('[data-testid=wl-row]'); const q = (s) => parseFloat(getComputedStyle(r.querySelector(s)).fontSize);
          return {sym: q('.truncate'), price: q('[data-col=price] span'), vol: q('[data-col=volume]'), chg: q('[data-col=change]'), h: r.getBoundingClientRect().height} }""")
        print("  ", w, fs)
        ok(fs["sym"] >= 13 and fs["price"] >= 13, f"{w}: ana metin >=13px")
        ok(fs["vol"] >= 11.5 and fs["chg"] >= 11.5, f"{w}: ikincil metin >=12px")
        ok(fs["h"] >= 40, f"{w}: satır yüksekliği {fs['h']:.0f}px")
        ok(page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), f"{w}: yatay taşma yok")
        page.screenshot(path=f"/tmp/typo_{w}.png"); ok(not errs, f"{w}: sayfa hatası yok"); page.close()
    b.close()
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
