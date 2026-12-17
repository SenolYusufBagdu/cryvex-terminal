"""Düzeltme 4: çoklu grafikte bağımsız sembol/zaman dilimi (varsayılan), isteğe bağlı sembol/zaman/imleç/aralık bağlantısı, eski kayıt göçü."""
import json
from playwright.sync_api import sync_playwright
from PIL import Image, ImageChops
URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "1H", "chartType": "Candlestick"}
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    page = b.new_page(viewport={"width": 1600, "height": 1000}); errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    def boot(extra=None):
        page.goto(URL); page.evaluate("(a)=>{localStorage.clear();localStorage.setItem('bgd.prefs.v2',a[0]); if(a[1]) localStorage.setItem('bgd.tabs.v1',a[1])}", [json.dumps(PREFS), extra])
        page.reload(); page.wait_for_timeout(3500)
    panes = lambda: page.locator('[data-testid=chart-pane]')
    state = lambda: [(panes().nth(i).get_attribute("data-symbol"), panes().nth(i).get_attribute("data-timeframe")) for i in range(panes().count())]
    def activate(i):
        bb = panes().nth(i).bounding_box(); page.mouse.click(bb["x"] + bb["width"] * 0.5, bb["y"] + bb["height"] * 0.3); page.wait_for_timeout(300)
    def sym(text):
        page.keyboard.press("Control+k"); page.get_by_test_id("palette-input").fill(text); page.keyboard.press("Enter"); page.wait_for_timeout(2200)
    def shot(i, name):
        bb = panes().nth(i).bounding_box(); page.screenshot(path=name, clip={"x": bb["x"] + 10, "y": bb["y"] + 60, "width": bb["width"] - 90, "height": bb["height"] - 100})
        return Image.open(name).convert("RGB")
    def diff(a, b_): return sum(1 for px in ImageChops.difference(a, b_).convert("L").getdata() if px > 25)
    def chip_menu(i, item):
        panes().nth(i).get_by_role("button", name="Grafik bağlantısı").click(); page.wait_for_timeout(200)
        page.get_by_text(item, exact=True).first.click(); page.wait_for_timeout(300)

    boot(); page.keyboard.press("Alt+4"); page.wait_for_timeout(3000)
    ok(panes().count() == 4, "2x2 düzen: 4 grafik")
    chips = page.locator('[data-testid=link-chip]')
    ok(all(chips.nth(i).get_attribute("data-link-symbol") == "false" and chips.nth(i).get_attribute("data-link-tf") == "false" and chips.nth(i).get_attribute("data-link-crosshair") == "false" and chips.nth(i).get_attribute("data-link-range") == "false" for i in range(4)), "varsayılan: 4 grafiğin hiçbir bağlantısı açık değil")
    ok(all("Bağımsız" in chips.nth(i).text_content() for i in range(4)), "rozetler 'Bağımsız' diyor")
    # her grafik farklı sembol
    activate(0); sym("ethusdt"); s1 = state(); ok([s[0] for s in s1] == ["ETHUSDT", "BTCUSDT", "BTCUSDT", "BTCUSDT"], f"1. grafikte sembol değişti, diğerleri değişmedi {s1}")
    activate(1); sym("solusdt"); activate(2); sym("xrpusdt")
    s2 = state(); ok([s[0] for s in s2] == ["ETHUSDT", "SOLUSDT", "XRPUSDT", "BTCUSDT"], f"4 grafik 4 farklı sembol {s2}")
    # zaman dilimi bağımsızlığı
    tf_before = [s[1] for s in state()]
    activate(0); page.get_by_role("button", name="1D", exact=True).first.click(); page.wait_for_timeout(1500)
    tf_after = [s[1] for s in state()]
    ok(tf_after[0] == "1D" and tf_after[1:] == tf_before[1:], f"1. grafikte zaman dilimi {tf_before[0]}→1D; diğerleri aynı {tf_after}")
    activate(3); page.get_by_role("button", name="1W", exact=True).first.click(); page.wait_for_timeout(1500)
    ok([s[1] for s in state()][0] == "1D" and state()[3][1] == "1W", "farklı grafiklerde farklı zaman dilimleri aynı anda")
    # çizim yalnızca kendi sembolünde; diğer grafik bozulmaz
    shot2_before = shot(1, "/tmp/f4_p2_a.png")
    activate(0); page.get_by_role("button", name="Rectangle", exact=True).first.click()
    bb = panes().nth(0).bounding_box()
    for fx, fy in [(0.3, 0.4), (0.6, 0.7)]: page.mouse.click(bb["x"] + bb["width"] * fx, bb["y"] + bb["height"] * fy); page.wait_for_timeout(250)
    page.keyboard.press("Escape"); page.wait_for_timeout(500)
    d = json.loads(page.evaluate("localStorage.getItem('bgd.drawings.v1')"))["scopes"]
    ok(list(d.keys()) == ["Binance|ETHUSDT"], f"çizim yalnızca 1. grafiğin sembolüne kaydedildi {list(d.keys())}")
    ok(diff(shot2_before, shot(1, "/tmp/f4_p2_b.png")) < 40, "2. grafik çizimden etkilenmedi (piksel farkı ~0; canlı mum kıpırtısı hariç)")
    # zoom/pan bağımsızlığı: 1. grafikte tekerlek
    a1, a2 = shot(1, "/tmp/f4_z2a.png"), shot(2, "/tmp/f4_z3a.png")
    bb = panes().nth(0).bounding_box(); page.mouse.move(bb["x"] + 200, bb["y"] + 300)
    for _ in range(4): page.mouse.wheel(0, -400); page.wait_for_timeout(120)
    page.wait_for_timeout(500)
    ok(diff(a1, shot(1, "/tmp/f4_z2b.png")) < 40 and diff(a2, shot(2, "/tmp/f4_z3b.png")) < 40, "1. grafikte zoom diğer grafikleri etkilemedi")
    # ---- isteğe bağlı sembol bağlantısı ----
    chip_menu(0, "Sembol"); chip_menu(1, "Sembol")
    ok(chips.nth(0).get_attribute("data-link-symbol") == "true" and chips.nth(1).get_attribute("data-link-symbol") == "true", "kullanıcı 1. ve 2. grafikte sembol bağını açtı")
    activate(0); sym("linkusdt")
    s3 = state(); ok(s3[0][0] == "LINKUSDT" and s3[1][0] == "LINKUSDT" and s3[2][0] == "XRPUSDT" and s3[3][0] == "BTCUSDT", f"yalnız bağlı iki grafik birlikte değişti, bağlantısızlar değişmedi {s3}")
    chip_menu(0, "Bağımsız yap"); chip_menu(1, "Bağımsız yap")
    activate(0); sym("adausdt"); ok(state()[0][0] == "ADAUSDT" and state()[1][0] == "LINKUSDT", "bağımsız yapılınca tekrar ayrıştı")
    # ---- imleç bağlantısı ----
    chip_menu(0, "İmleç (crosshair)"); chip_menu(1, "İmleç (crosshair)")
    ok(chips.nth(0).get_attribute("data-link-crosshair") == "true", "imleç bağlantısı açıldı")
    base2, base3 = shot(1, "/tmp/f4_c2a.png"), shot(2, "/tmp/f4_c3a.png")
    bb = panes().nth(0).bounding_box()
    page.mouse.move(bb["x"] + bb["width"] * 0.5, bb["y"] + bb["height"] * 0.5); page.mouse.move(bb["x"] + bb["width"] * 0.55, bb["y"] + bb["height"] * 0.5, steps=5); page.wait_for_timeout(500)
    d2, d3 = diff(base2, shot(1, "/tmp/f4_c2b.png")), diff(base3, shot(2, "/tmp/f4_c3b.png"))
    ok(d2 > 100, f"imleç bağlı 2. grafikte imleç çizgisi göründü ({d2} px)")
    ok(d3 < 60, f"bağlantısız 3. grafikte imleç görünmedi ({d3} px)")
    # ---- görünür aralık bağlantısı ----
    chip_menu(0, "Görünür aralık (kaydırma/zoom)"); chip_menu(1, "Görünür aralık (kaydırma/zoom)")
    page.mouse.move(bb["x"] + bb["width"] * 0.9, bb["y"] + bb["height"] * 0.9)
    r2, r3 = shot(1, "/tmp/f4_r2a.png"), shot(2, "/tmp/f4_r3a.png")
    page.mouse.move(bb["x"] + 300, bb["y"] + 250); page.mouse.down(); page.mouse.move(bb["x"] + 150, bb["y"] + 250, steps=10); page.mouse.up(); page.wait_for_timeout(900)
    ok(diff(r2, shot(1, "/tmp/f4_r2b.png")) > 800, "aralık bağlı 2. grafik 1. grafikle birlikte kaydı")
    ok(diff(r3, shot(2, "/tmp/f4_r3b.png")) < 60, "bağlantısız 3. grafik kaymadı")

    # ---- eski kayıt göçü: sembol bağı varsayılan AÇIK olan eski kayıt bağımsıza döner ----
    old = {"tabs": [{"id": "t1", "layout": "2x1", "active": "main", "cols": [0.5, 0.5], "rows": [1], "panes": [
        {"id": "main", "exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "1H", "chartType": "Candlestick", "group": "A", "linkSymbol": True, "linkTf": False},
        {"id": "p2", "exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick", "group": "A", "linkSymbol": True, "linkTf": False}]}], "active": "t1"}
    boot(json.dumps(old))
    ok(panes().count() == 2 and all(page.locator('[data-testid=link-chip]').nth(i).get_attribute("data-link-symbol") == "false" for i in range(2)), "eski kayıt: düzen korundu, sembol bağı sıfırlandı")
    activate(0); sym("ethusdt"); ok(state()[0][0] == "ETHUSDT" and state()[1][0] == "BTCUSDT", f"eski kullanıcıda da parite değişimi diğer grafiği etkilemiyor {state()}")
    ok(not errs, f"sayfa hatası yok {errs[:2]}")
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
