"""Metin hizalama e2e: Sol/Orta/Sağ (Trend Line etiketi üzerinde), kalıcılık, yeniden yükleme, ikinci nesne bağımsız."""
import json
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick"}
fails = []
def ok(c, label):
    print(("OK   " if c else "FAIL ") + label)
    if not c: fails.append(label)
def drawings(page):
    page.evaluate("window.dispatchEvent(new Event('beforeunload'))")
    raw = json.loads(page.evaluate("localStorage.getItem('bgd.drawings.v1') || '{}'") or '{}')
    out = []
    for v in (raw.get("scopes") or {}).values(): out += v
    return out
def pick_tool(page, x, y, name):
    page.mouse.click(x, y, button="right"); page.wait_for_timeout(200)
    page.get_by_test_id("ctx-menu").get_by_role("menuitem", name="Çizim araçları").hover(); page.wait_for_timeout(200)
    page.get_by_test_id("ctx-sub").first.get_by_role("menuitem", name="Çizgiler").hover(); page.wait_for_timeout(250)
    page.get_by_test_id("ctx-sub").last.get_by_role("menuitem", name=name, exact=True).click(); page.wait_for_timeout(200)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    page = b.new_page(viewport={"width": 1600, "height": 950}); errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(URL)
    page.evaluate("v => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(PREFS))
    page.reload(); page.wait_for_timeout(3500)
    box = page.get_by_test_id("chart-panel").bounding_box()
    X = lambda f: box["x"] + box["width"] * f
    Y = lambda f: box["y"] + box["height"] * f
    for fx, fy, gx, gy in [(0.30, 0.50, 0.50, 0.35), (0.55, 0.60, 0.75, 0.70)]:
        pick_tool(page, X(0.5), Y(0.45), "Trend Line")
        page.mouse.click(X(fx), Y(fy)); page.wait_for_timeout(150); page.mouse.click(X(gx), Y(gy)); page.wait_for_timeout(300)
    ds = [d for d in drawings(page) if d["tool"] == "trend"]; ok(len(ds) == 2, "iki trend çizgisi")
    # ikinci (son çizilen) seçili: etiket ver, hizala
    page.get_by_label("Çizim ayarları", exact=True).first.click(); page.wait_for_timeout(300)
    page.get_by_test_id("tab-text").click(); page.get_by_label("Nesne etiketi").fill("ETIKET"); page.wait_for_timeout(200)
    for name, key in [("sol", "left"), ("orta", "center"), ("sağ", "right")]:
        btn = page.get_by_test_id(f"align-{key}")
        ok(btn.count() == 1, f"Metin Hizalama: {name} düğmesi")
        btn.click(); page.wait_for_timeout(250)
        ok(btn.get_attribute("aria-pressed") == "true", f"{name} etkin")
        d = [x for x in drawings(page) if x["tool"] == "trend" and x["style"].get("label") == "ETIKET"]
        ok(len(d) == 1 and d[0]["style"].get("textAlign") == key, f"{name}: nesneye kaydedildi")
    other = [x for x in drawings(page) if x["tool"] == "trend" and x["style"].get("label") != "ETIKET"]
    ok(len(other) == 1 and other[0]["style"].get("textAlign") is None, "diğer nesne etkilenmedi")
    page.screenshot(path="/tmp/partC3.png")
    page.reload(); page.wait_for_timeout(3500)
    d = [x for x in drawings(page) if x["style"].get("label") == "ETIKET"]
    ok(len(d) == 1 and d[0]["style"].get("textAlign") == "right", "yeniden yüklemeden sonra kalıcı")
    ok(not errs, f"sayfa hatası yok {errs[:2]}")
    b.close()
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
