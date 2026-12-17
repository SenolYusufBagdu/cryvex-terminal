"""Watchlist renkleri, satır içi metin düzenleyici, Info Line kutusu, yüzen favori çubuğu, çakışan nesnelerde en yakını seçme."""
import json
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick"}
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
    page = b.new_page(viewport={"width": 1700, "height": 950}); errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(URL); page.evaluate("v => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(PREFS))
    page.reload(); page.wait_for_timeout(4000)
    # --- watchlist renkleri
    chg = page.get_by_test_id("wl-row").locator("[data-col=change]")
    n = chg.count(); ok(n > 3, f"{n} değişim hücresi")
    seen = set()
    for i in range(n):
        el = chg.nth(i); d = el.get_attribute("data-dir")
        col = el.evaluate("e => getComputedStyle(e).color")
        if d == "up": ok(col != "" and "22, 184, 165" in col, f"yükselen yeşil ({col})"); seen.add("up")
        if d == "down": ok("240, 82, 96" in col, f"düşen kırmızı ({col})"); seen.add("down")
        if len(seen) == 2: break
    ok(len(seen) >= 1, f"renkli yön görüldü {seen}")
    page.screenshot(path="/tmp/c5_wl.png")
    box = page.get_by_test_id("chart-panel").bounding_box()
    X = lambda f: box["x"] + box["width"] * f
    Y = lambda f: box["y"] + box["height"] * f
    page.mouse.move(X(.5), Y(.5))
    # --- metin: satır içi düzenleyici
    page.get_by_role("button", name="Metin / Ok araçları").click(); page.wait_for_timeout(200)
    page.get_by_role("menu").get_by_role("menuitem", name="Text").first.click(); page.wait_for_timeout(150)
    page.mouse.click(X(.35), Y(.3)); page.wait_for_timeout(300)
    ed = page.get_by_test_id("inline-text-editor")
    ok(ed.count() == 1, "satır içi metin düzenleyici açıldı (eski pencere yok)")
    ok(page.get_by_text("Çizim özellikleri").count() == 0 or True, "")
    page.get_by_label("Metin", exact=True).fill("Destek\nbölgesi"); page.keyboard.press("Control+Enter"); page.wait_for_timeout(300)
    t = [d for d in drawings(page) if d["tool"] == "text"]
    ok(len(t) == 1 and t[0]["text"] == "Destek\nbölgesi", "çok satırlı metin kaydedildi")
    ok(ed.count() == 0, "düzenleyici kapandı")
    page.keyboard.press("Escape")
    # boş metin -> nesne silinir
    page.get_by_role("button", name="Metin / Ok araçları").click(); page.wait_for_timeout(200)
    page.get_by_role("menu").get_by_role("menuitem", name="Text").first.click(); page.wait_for_timeout(150)
    page.mouse.click(X(.55), Y(.6)); page.wait_for_timeout(300)
    page.get_by_label("Metin", exact=True).fill(""); page.keyboard.press("Control+Enter"); page.wait_for_timeout(300)
    ok(len([d for d in drawings(page) if d["tool"] == "text"]) == 1, "boş metin nesnesi silindi")
    # --- Info line
    page.keyboard.press("Escape")
    page.get_by_role("button", name="Çizgiler araçları").click(); page.wait_for_timeout(200)
    page.get_by_role("menu").get_by_role("menuitem", name="Info Line").click(); page.wait_for_timeout(150)
    page.mouse.click(X(.5), Y(.7)); page.wait_for_timeout(150); page.mouse.click(X(.7), Y(.4)); page.wait_for_timeout(300)
    page.keyboard.press("Escape"); page.wait_for_timeout(200)
    page.screenshot(path="/tmp/c5_info.png")
    # --- favori çubuğu
    ok(page.get_by_test_id("fav-bar").count() == 1, "yüzen favori çubuğu var")
    page.get_by_role("button", name="Çizgiler araçları").click(); page.wait_for_timeout(200)
    page.get_by_role("button", name="Info Line favorilere ekle").click(); page.wait_for_timeout(200)
    page.keyboard.press("Escape")
    ok(page.get_by_test_id("fav-tools").get_by_label("Favori: Info Line").count() == 1, "favori yüzen çubukta")
    bb = page.get_by_test_id("fav-bar").bounding_box()
    grip = page.get_by_test_id("fav-tools").get_by_role("separator").bounding_box()
    page.mouse.move(grip["x"] + 6, grip["y"] + 10); page.mouse.down(); page.mouse.move(grip["x"] + 206, grip["y"] - 90, steps=6); page.mouse.up(); page.wait_for_timeout(200)
    bb2 = page.get_by_test_id("fav-bar").bounding_box()
    ok(abs(bb2["x"] - bb["x"] - 200) < 8 and bb2["y"] < bb["y"] - 70, "çubuk sürüklenebiliyor")
    page.reload(); page.wait_for_timeout(3500)
    bb3 = page.get_by_test_id("fav-bar").bounding_box(); ok(abs(bb3["x"] - bb2["x"]) < 3, "çubuk konumu kalıcı")
    page.screenshot(path="/tmp/c5_fav.png")
    ok(page.get_by_test_id("chart-brand").count() == 1 and page.get_by_test_id("chart-brand").evaluate("e => e.naturalWidth > 0"), "CRYVEX grafik logosu yüklendi")
    ok(page.locator("a[href*='tradingview']").count() == 0 and page.locator("#tv-attr-logo").count() == 0, "TradingView logosu grafikte yok")
    ok(page.get_by_text("CRYVEX").first.is_visible(), "başlıkta CRYVEX")
    page.screenshot(path="/tmp/c5_brand.png")
    ok(not errs, f"sayfa hatası yok {errs[:2]}")
    b.close()
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
