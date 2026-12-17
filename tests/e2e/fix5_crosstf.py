"""Düzeltme: 1H'de çizilen nesne üst/alt zaman dilimlerinde doğru yerde görünür (LWC kesirli indeks → 0 hatası). Veri SİMÜLASYON."""
import json
from playwright.sync_api import sync_playwright
from PIL import Image
URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "1H", "chartType": "Candlestick"}
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    page = b.new_page(viewport={"width": 1400, "height": 800}); errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(URL); page.evaluate("(v)=>{localStorage.clear();localStorage.setItem('bgd.prefs.v2',v)}", json.dumps(PREFS)); page.reload(); page.wait_for_timeout(3500)
    box = page.locator("canvas").first.bounding_box()
    X = lambda f: box["x"] + box["width"] * f; Y = lambda f: box["y"] + box["height"] * f
    def click(fx, fy): page.mouse.move(X(fx), Y(fy)); page.mouse.down(); page.mouse.up(); page.wait_for_timeout(200)
    page.get_by_role("button", name="Rectangle", exact=True).first.click(); click(0.60, 0.3); click(0.75, 0.6); page.keyboard.press("Escape"); page.wait_for_timeout(900)
    pts = json.loads(page.evaluate("localStorage.getItem('bgd.drawings.v1')"))["scopes"]["Binance|BTCUSDT"][0]["points"]
    def blue(path):
        im = Image.open(path).convert("RGB"); xs = []
        for x in range(0, 1000):
            for y in range(60, 560, 2):
                r, g, bl = im.getpixel((x, y))
                if bl > 220 and r < 80 and g < 130: xs.append(x)
        return xs
    for tf in ["1H", "2H", "4H", "12H", "1D", "1W"]:
        page.get_by_role("button", name=tf, exact=True).first.click(); page.wait_for_timeout(2500)
        page.screenshot(path=f"/tmp/fx5_{tf}.png"); xs = blue(f"/tmp/fx5_{tf}.png")
        ok(len(xs) > 15 and min(xs) > 40, f"{tf}: nesne görünür ve sol kenara yapışmadı (mavi px {len(xs)}, min x {min(xs) if xs else None})")
    # 4H'de beklenen konum: 1H noktasının zamanı 4H mumları arasında; x, komşu mumların x'i arasında olmalı
    page.get_by_role("button", name="4H", exact=True).first.click(); page.wait_for_timeout(2500)
    d = json.loads(page.evaluate("localStorage.getItem('bgd.drawings.v1')"))["scopes"]["Binance|BTCUSDT"][0]["points"]
    ok(d == pts, "zaman dilimi değişince nesne verisi değişmedi")
    ok(not errs, f"sayfa hatası yok {errs[:2]}")
    b.close()
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
