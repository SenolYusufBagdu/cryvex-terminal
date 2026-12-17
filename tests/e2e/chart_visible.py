"""Regresyon testi (Aşama 3 hatası #1): grafik her açılışta/değişimde mumları GÖRÜNÜR alanda ve son muma yakın göstermeli.

Önkoşul: sahte borsa yığını (python tests/e2e/fake_stack.py) ve Vite (npm --prefix frontend run dev) çalışıyor olmalı.
Ölçüm: grafik alanındaki mum renkli piksellerini sayar; sağ yarıda hiç mum yoksa HATA.
"""
import io
import json
import random
import sys

from PIL import Image
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:5173/"
UP, DOWN = (0x26, 0xA6, 0x9A), (0xEF, 0x53, 0x50)


def near(px, ref, tol=40):
    return all(abs(px[i] - ref[i]) <= tol for i in range(3))


def candle_pixels(png: bytes, box) -> tuple[int, int]:
    """(sol yarı, sağ yarı) mum pikseli sayısı; fiyat ekseni ve zaman ekseni dışarıda bırakılır."""
    im = Image.open(io.BytesIO(png)).convert("RGB")
    x0, y0, w, h = (int(v) for v in (box["x"], box["y"], box["width"], box["height"]))
    plot_w = w - 90  # sağ fiyat ekseni
    plot_h = h - 30  # alt zaman ekseni
    left = right = 0
    for x in range(x0, x0 + plot_w, 2):
        for y in range(y0 + 40, y0 + plot_h, 2):
            px = im.getpixel((x, y))
            if near(px, UP) or near(px, DOWN):
                if x < x0 + plot_w / 2:
                    left += 1
                else:
                    right += 1
    return left, right


def prefs(exchange, tf, theme, chart="Candlestick"):
    sym = "BTCUSDT" if exchange == "Binance" else "BTC-USD"
    return {"exchange": exchange, "symbol": sym, "base": "BTC", "timeframe": tf, "chartType": chart, "chartTheme": theme,
            "upColor": "#26a69a", "downColor": "#ef5350"}


def check(page, label, failures, wait_ms=4500):
    page.wait_for_timeout(wait_ms)
    box = page.locator("canvas").first.bounding_box()
    # grafik alanının kendisi: ilk canvas ana panelde
    png = page.screenshot()
    left, right = candle_pixels(png, box)
    ok = right > 150  # sağ yarıda belirgin mum olmalı (son muma gidilmiş demektir)
    print(f"{'OK  ' if ok else 'FAIL'} {label:48s} sol={left:5d} sağ={right:5d}")
    if not ok:
        failures.append(label)
        page.screenshot(path=f"/tmp/chart_fail_{len(failures)}.png")


def main():
    failures: list[str] = []
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
        page = b.new_page(viewport={"width": 1440, "height": 900})
        errors: list[str] = []
        page.on("console", lambda m: errors.append(f"{m.type}: {m.text}") if m.type in ("error", "warning") else None)
        page.on("pageerror", lambda e: errors.append(f"PAGEERROR {e}"))

        # A) soğuk açılış: borsa x zaman dilimi x tema
        for ex in ("Binance", "Coinbase"):
            for tf in ("1H", "4H", "12H", "1D", "1W", "1A"):
                theme = "light" if tf in ("12H", "1W") else "dark"
                page.goto(URL)
                page.evaluate("(v) => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(prefs(ex, tf, theme)))
                page.reload()
                check(page, f"soğuk açılış {ex} {tf} {theme}", failures)

        # B) hızlı değişimler (yarış durumları): rastgele zaman dilimi ve borsa
        rnd = random.Random(7)
        page.goto(URL)
        page.evaluate("(v) => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(prefs("Coinbase", "12H", "light")))
        page.reload()
        page.wait_for_timeout(2500)
        for round_no in range(3):
            for _ in range(8):
                tf = rnd.choice(["1H", "2H", "3H", "4H", "7H", "12H", "1D", "1W", "1A"])
                page.get_by_role("button", name=tf, exact=True).click()
                page.wait_for_timeout(rnd.choice([0, 80, 250, 600]))
            if round_no == 1:
                page.select_option('select[aria-label="Borsa"]', rnd.choice(["Binance", "Coinbase"]))
                page.wait_for_timeout(rnd.choice([100, 400]))
            check(page, f"hızlı değişim turu {round_no + 1}", failures)

        # C) pencere boyutu değişimi
        page.set_viewport_size({"width": 1100, "height": 700})
        check(page, "yeniden boyutlandırma 1100x700", failures, wait_ms=1500)

        # D) fiyat ekseni elle ölçeklenmiş (eksene sürükleme) -> zaman dilimi/sembol değişince mumlar yine görünmeli
        page.set_viewport_size({"width": 1440, "height": 900})
        page.goto(URL)
        page.evaluate("(v) => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(prefs("Binance", "1D", "dark")))
        page.reload()
        page.wait_for_timeout(3500)
        box = page.locator("canvas").first.bounding_box()
        ax, ay = box["x"] + box["width"] - 40, box["y"] + box["height"] / 2
        page.mouse.move(ax, ay)
        page.mouse.down()
        page.mouse.move(ax, ay - 250, steps=15)  # eksende yukarı sürükle = ölçeği sıkıştırır, otomatik ölçeği kapatır
        page.mouse.up()
        page.wait_for_timeout(300)
        for tf in ("4H", "1W"):
            page.get_by_role("button", name=tf, exact=True).click()
            check(page, f"elle ölçeklenmiş fiyat ekseni, ardından {tf}", failures, wait_ms=2500)
        page.get_by_role("button", name="ETHUSDT").first.click()
        check(page, "elle ölçeklenmiş fiyat ekseni, ardından sembol değişimi", failures, wait_ms=2500)

        print("Konsol hataları:", errors[:8])
        b.close()
    print("SONUÇ:", "BAŞARISIZ -> " + ", ".join(failures) if failures else "TÜMÜ BAŞARILI")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
