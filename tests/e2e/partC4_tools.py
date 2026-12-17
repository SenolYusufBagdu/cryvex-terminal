"""Araç çubuğu: yeni araçlar, kısayollar (Alt+T/H/J/V/C), tooltip'te kısayol, favoriler, hızlı aralık düğmeleri."""
import json
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "1H", "chartType": "Candlestick"}
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)
def drawings(page):
    page.evaluate("window.dispatchEvent(new Event('beforeunload'))")
    raw = json.loads(page.evaluate("localStorage.getItem('bgd.drawings.v1') || '{}'") or '{}')
    out = []
    for v in (raw.get("scopes") or {}).values(): out += v
    return out
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    page = b.new_page(viewport={"width": 1600, "height": 950}); errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(URL); page.evaluate("v => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(PREFS))
    page.reload(); page.wait_for_timeout(3500)
    box = page.get_by_test_id("chart-panel").bounding_box()
    X = lambda f: box["x"] + box["width"] * f
    Y = lambda f: box["y"] + box["height"] * f
    # tooltip'te kısayol
    tb = page.get_by_test_id("drawing-toolbar")
    titles = [t.get_attribute("title") or "" for t in tb.locator("button").all()]
    ok(any("Trend Line (Alt+T)" in t for t in titles), "tooltip: Trend Line (Alt+T)")
    # kısayollarla araç seçimi ve çizim
    page.mouse.move(X(0.5), Y(0.5))
    for key, tool, clicks in [("Alt+T", "trend", 2), ("Alt+H", "horizontal", 1), ("Alt+J", "hray", 1), ("Alt+V", "vertical", 1), ("Alt+C", "cross", 1), ("Alt+Shift+R", "rect", 2)]:
        page.keyboard.press(key); page.wait_for_timeout(150)
        pts = [(0.3, 0.3), (0.5, 0.5)][:clicks]
        for fx, fy in pts:
            page.mouse.click(X(fx + 0.05 * len([d for d in drawings(page)])), Y(fy)); page.wait_for_timeout(150)
        page.keyboard.press("Escape"); page.wait_for_timeout(100)
        ok(any(d["tool"] == tool for d in drawings(page)), f"{key} → {tool} çizildi")
    # yeni araçlar menüden
    def pick(group, name):
        g = tb.get_by_role("button", name=f"{group} araçları")
        g.click(); page.wait_for_timeout(200)
        page.get_by_role("menu").get_by_role("menuitem", name=__import__("re").compile("^" + name + "( Alt.*)?$")).click(); page.wait_for_timeout(150)
    for group, name, tool, clicks in [("Çizgiler", "Info Line", "info", 2), ("Çizgiler", "Trend Angle", "angle", 2), ("Şekiller", "Circle", "circle", 2),
                                      ("Ölçüm", "Price Range", "priceRange", 2), ("Ölçüm", "Date Range", "dateRange", 2), ("Ölçüm", "Date and Price Range", "datePrice", 2),
                                      ("Metin / Ok", "Arrow Mark Up", "arrowUp", 1), ("Metin / Ok", "Arrow Mark Down", "arrowDown", 1)]:
        pick(group, name)
        n = len(drawings(page))
        for i in range(clicks):
            page.mouse.click(X(0.2 + 0.08 * (n % 6) + 0.1 * i), Y(0.25 + 0.07 * (n % 5) + 0.12 * i)); page.wait_for_timeout(150)
        page.keyboard.press("Escape"); page.wait_for_timeout(100)
        ok(any(d["tool"] == tool for d in drawings(page)), f"{name} çizildi ve kaydedildi")
    page.screenshot(path="/tmp/partC4_tools.png")
    # favori
    tb.get_by_role("button", name="Çizgiler araçları").click(); page.wait_for_timeout(200)
    page.get_by_role("button", name="Info Line favorilere ekle").click(); page.keyboard.press("Escape"); page.mouse.click(X(0.9), Y(0.9)); page.wait_for_timeout(200)
    ok(page.get_by_test_id("fav-tools").get_by_label("Favori: Info Line").count() == 1, "favori araç araç çubuğunda")
    page.reload(); page.wait_for_timeout(3000)
    ok(page.get_by_test_id("fav-tools").get_by_label("Favori: Info Line").count() == 1, "favori yeniden yüklemede kalıcı")
    # hızlı aralık
    qr = page.get_by_test_id("quick-range")
    ok(qr.locator("button").count() == 8, "8 hızlı aralık düğmesi")
    def vis():
        return page.evaluate("1") and page.get_by_test_id("chart-panel").inner_text()
    base = page.screenshot()
    qr.locator("[data-range='1G']").click(); page.wait_for_timeout(500); s1 = page.screenshot()
    ok(base != s1, "1G grafiği değiştirdi")
    qr.locator("[data-range='ALL']").click(); page.wait_for_timeout(500); s2 = page.screenshot()
    ok(s1 != s2, "Tümü grafiği değiştirdi")
    ok(not errs, f"sayfa hatası yok {errs[:2]}")
    b.close()
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
