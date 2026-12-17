"""Grafiği sol tuş basılıyken kaydırırken alarm öğeleri/çizimler etkileşime girmemeli; bırakınca normale dönmeli."""
import json
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:5173/"; API = "http://127.0.0.1:8000"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick"}
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    page = b.new_page(viewport={"width": 1600, "height": 950}); errs = []
    page.on("pageerror", lambda e: errs.append(str(e))); page.on("dialog", lambda d: d.accept())
    page.goto(URL); page.evaluate("(v) => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(PREFS))
    for a in page.evaluate(f"fetch('{API}/api/alerts').then(r=>r.json())"):
        page.evaluate(f"fetch('{API}/api/alerts/{a['id']}', {{method:'DELETE'}})")
    body = {"name": "Pan", "exchange": "binance", "symbol": "BTCUSDT", "timeframe": "1H", "condition": "price_above", "params": {"level": 60000},
            "repeat": "once", "cooldown_sec": 0, "notify_telegram": False, "notify_desktop": True, "active": True, "note": ""}
    cr = page.evaluate("([u,b]) => fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}).then(async r=>({s:r.status,j:await r.json()}))", [f"{API}/api/alerts", body])
    aid = cr["j"]["id"]; page.reload(); page.wait_for_timeout(4000)
    chip = page.get_by_test_id("alert-chip").first; ok(chip.is_visible(), "alarm çizgisi görünüyor")
    bb = chip.locator("[role=slider]").bounding_box(); yl = bb["y"] + bb["height"] / 2
    canvas = page.locator("canvas").first.bounding_box(); x0 = canvas["x"] + canvas["width"] * 0.55
    lines = page.get_by_test_id("alert-lines")
    inside = "(([x,y]) => { const e = document.elementFromPoint(x,y); return !!(e && e.closest('[data-testid=alert-lines]')) })"
    ok(page.evaluate(inside, [bb["x"] + 12, yl]), "kaydırma yokken tutamaç etkileşimli")
    # boş grafik alanında bas ve alarm çizgisini kesecek şekilde sürükle
    page.mouse.move(x0, yl + 90); page.mouse.down(); page.mouse.move(x0 + 20, yl + 30, steps=4)
    ok(lines.get_attribute("data-panning") == "true", "basılıyken panning durumu açık")
    ok(not page.evaluate(inside, [bb["x"] + 12, yl]) and not page.evaluate(inside, [x0 + 20, yl]), "basılıyken alarm tutamacı/şeridi imleci yakalamıyor")
    page.mouse.move(x0 + 40, yl - 60, steps=6)   # çizgiyi geç
    ok(lines.get_attribute("data-panning") == "true", "çizgiyi geçerken hâlâ kaydırma modu")
    page.mouse.up(); page.wait_for_timeout(500)
    ok(lines.get_attribute("data-panning") == "false", "bırakınca panning kapandı")
    lvl = page.evaluate(f"fetch('{API}/api/alerts').then(r=>r.json())")[0]["params"]["level"]
    ok(lvl == 60000, f"alarm seviyesi değişmedi ({lvl})")
    cy = page.get_by_test_id("alert-chip").first.locator("[role=slider]").bounding_box(); cyy = cy["y"] + cy["height"] / 2
    ok(page.evaluate(inside, [cy["x"] + 12, cyy]), "bırakınca tutamaç yeniden etkileşimli")
    ok(not errs, f"sayfa hatası yok {errs[:2]}")
    b.close()
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
