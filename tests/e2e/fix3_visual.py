"""Düzeltme 3: görsel kalite — çizgi netliği, hover/seçim geri bildirimi, tutamaçlar, dar panelde mum yoğunluğu. Ekran görüntüleri /tmp/fix3_*.png"""
import json, re
from playwright.sync_api import sync_playwright
from PIL import Image
URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick"}
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    page = b.new_page(viewport={"width": 1600, "height": 1000}); errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(URL); page.evaluate("(v)=>{localStorage.clear();localStorage.setItem('bgd.prefs.v2',v)}", json.dumps(PREFS)); page.reload(); page.wait_for_timeout(3500)
    box = page.locator("canvas").first.bounding_box()
    X = lambda f: box["x"] + box["width"] * f; Y = lambda f: box["y"] + box["height"] * f
    def click(fx, fy): page.mouse.move(X(fx), Y(fy)); page.mouse.down(); page.mouse.up(); page.wait_for_timeout(200)
    def tool(name):
        btn = page.get_by_role("button", name=name, exact=True)
        if btn.count() == 0:
            for i in range(page.locator('[role=button][aria-label$=" araçları"]').count()):
                page.locator('[role=button][aria-label$=" araçları"]').nth(i).click()
                it = page.get_by_role("menuitem", name=re.compile("^" + name + "( Alt.*)?$"))
                if it.count(): it.click(); break
                page.keyboard.press("Escape"); page.mouse.click(5, 5)
        else: btn.first.click()
        page.wait_for_timeout(100)
    # 1px kırmızı yatay çizgi: tek piksel satırında tam opak olmalı (yarım piksel/bulanıklık yok)
    tool("Horizontal Line"); click(0.5, 0.35); page.keyboard.press("Escape")
    page.mouse.dblclick(X(0.5), Y(0.35)); page.wait_for_timeout(300)
    dlg = page.get_by_role("dialog", name="Çizim ayarları")
    dlg.get_by_label("Renk", exact=True).evaluate("(e)=>{const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;s.call(e,'#ff0000');e.dispatchEvent(new Event('input',{bubbles:true}))}")
    dlg.get_by_label("Kalınlık").select_option("1"); page.get_by_role("button", name="Tamam").click(); page.wait_for_timeout(200)
    page.mouse.click(X(0.9), Y(0.9)); page.mouse.move(X(0.5), Y(0.05)); page.wait_for_timeout(400)
    page.screenshot(path="/tmp/fix3_line.png")
    im = Image.open("/tmp/fix3_line.png").convert("RGB"); px = im.load()
    x = int(X(0.45))
    reds = [y for y in range(60, 900) if px[x, y][0] > 200 and px[x, y][1] < 60 and px[x, y][2] < 60]
    ok(len(reds) == 1, f"1px yatay çizgi tek piksel satırında tam opak ({len(reds)} satır)")
    if reds:
        y0 = reds[0]
        near = [px[x, y0 - 1], px[x, y0 + 1]]
        ok(all(not (c[0] > 150 and c[1] < 100) for c in near), "komşu satırlarda kırmızı bulaşma yok (bulanık kenar yok)")
    # hover: üzerine gelince hale
    page.mouse.move(X(0.45), reds[0] if reds else Y(0.35)); page.wait_for_timeout(500)
    page.screenshot(path="/tmp/fix3_hover.png"); im2 = Image.open("/tmp/fix3_hover.png").convert("RGB"); p2 = im2.load()
    halo = sum(1 for dy in (-3, -2, 2, 3) if p2[x, reds[0] + dy] != px[x, reds[0] + dy])
    ok(halo >= 3, f"üzerine gelince nesne etrafında hale çiziliyor ({halo}/4 komşu piksel değişti)")
    # dikdörtgen seçili: tutamaçlar (köşe daire + kenar kutu) ve koyu halka
    tool("Rectangle"); click(0.2, 0.5); click(0.4, 0.75)
    page.mouse.move(X(0.9), Y(0.9)); page.wait_for_timeout(300)
    page.screenshot(path="/tmp/fix3_rect.png"); im3 = Image.open("/tmp/fix3_rect.png").convert("RGB"); p3 = im3.load()
    cx, cy = int(X(0.2)), int(Y(0.5))
    white = sum(1 for dx in range(-6, 7) for dy in range(-6, 7) if p3[cx + dx, cy + dy] == (255, 255, 255))
    ok(white >= 20, f"köşe tutamacı beyaz dolgulu çizildi ({white} px)")
    ring = sum(1 for dx in range(-9, 10) for dy in range(-9, 10) if 5 <= (dx * dx + dy * dy) ** .5 <= 8 and sum(p3[cx + dx, cy + dy]) < 150)
    ok(ring > 8, f"tutamaç çevresinde koyu halka var ({ring} px)")
    mx, my = int((X(0.2) + X(0.4)) / 2), int(Y(0.5))
    ok(sum(1 for dx in range(-8, 9) for dy in range(-6, 7) if p3[mx + dx, my + dy] == (255, 255, 255)) >= 10, "üst kenar ortasında kenar tutamacı (yuvarlatılmış kare) çizildi")
    # köşe tutamacının üstüne gelince büyür/dolar
    page.mouse.move(cx, cy); page.wait_for_timeout(400); page.screenshot(path="/tmp/fix3_hh.png"); p4 = Image.open("/tmp/fix3_hh.png").convert("RGB").load()
    white2 = sum(1 for dx in range(-8, 9) for dy in range(-8, 9) if p4[cx + dx, cy + dy] == (255, 255, 255))
    ok(white2 < white, "tutamaç üzerine gelince renkle dolup büyüyor (hover durumu ayırt ediliyor)")
    ok(not errs, f"sayfa hatası yok {errs[:2]}")

    # dar panelde mum yoğunluğu: 3 sütun düzeni
    page.keyboard.press("Escape")
    page.evaluate("""()=>{const t=JSON.parse(localStorage.getItem('bgd.tabs.v1'));}""")
    page.keyboard.press("Control+k"); page.get_by_test_id("palette-input").fill("3 sütun"); page.wait_for_timeout(300)
    n = page.get_by_test_id("palette-input").evaluate("e=>e.value")
    page.keyboard.press("Enter"); page.wait_for_timeout(3000)
    page.screenshot(path="/tmp/fix3_multi.png")
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
