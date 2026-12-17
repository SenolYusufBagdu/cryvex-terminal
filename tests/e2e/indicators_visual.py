"""Aşama 4 uçtan uca: İndikatör diyaloğu, ekleme, çapa yerleştirme, pane'ler, kalıcılık, konsol hatası yok.
Önkoşul: fake_stack.py + vite dev çalışıyor. Ekran görüntüleri /tmp/ind_*.png"""
import json, re, sys
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick",
         "chartTheme": "dark", "upColor": "#26a69a", "downColor": "#ef5350"}

def add(page, name):
    page.get_by_role("button", name="İndikatörler", exact=True).click()
    page.get_by_label("İndikatör ara").fill(name)
    page.get_by_role("dialog", name="İndikatörler").get_by_role("button", name=re.compile("^" + re.escape(name) + "")).first.click()

def main():
    fails = []
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
        page = b.new_page(viewport={"width": 1500, "height": 950})
        errs = []
        page.on("console", lambda m: errs.append(f"{m.type}: {m.text}") if m.type in ("error", "warning") else None)
        page.on("pageerror", lambda e: errs.append(f"PAGEERROR {e}"))
        page.goto(URL)
        page.evaluate("(v) => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(PREFS))
        page.reload(); page.wait_for_timeout(3500)
        for n in ["Ichimoku", "Bollinger", "Supertrend", "Stochastic", "Volume MA", "ATR", "%R Trend Exhaustion", "Volume Profile, Pivot"]:
            add(page, n); page.wait_for_timeout(300)
        # Anchored VWAP: çapa yerleştir
        add(page, "Anchored VWAP")
        box = page.locator("canvas").first.bounding_box()
        page.mouse.click(box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.8); page.wait_for_timeout(400)
        # Fixed range VP: iki tıklama
        add(page, "Fixed Range Volume Profile")
        page.mouse.click(box["x"] + box["width"] * 0.3, box["y"] + box["height"] * 0.8)
        page.wait_for_timeout(700)
        page.mouse.click(box["x"] + box["width"] * 0.6, box["y"] + box["height"] * 0.8); page.wait_for_timeout(400)
        add(page, "Anchored Volume Profile")
        page.mouse.click(box["x"] + box["width"] * 0.7, box["y"] + box["height"] * 0.8); page.wait_for_timeout(1500)
        page.screenshot(path="/tmp/ind_all.png")
        items = json.loads(page.evaluate("localStorage.getItem('bgd.indicators.v1')"))["items"]
        print("kayıtlı örnek sayısı:", len(items), [i["kind"] for i in items])
        if len(items) != 11: fails.append("örnek sayısı")
        # kalıcılık
        page.reload(); page.wait_for_timeout(3500)
        page.screenshot(path="/tmp/ind_reload.png")
        n_legend = page.get_by_label("Kaldır").count()
        print("yeniden yükleme sonrası legend satırı:", n_legend)
        if n_legend != 11: fails.append("kalıcılık")
        # zaman dilimi değişimi + canlı akış sırasında hata yok
        for tf in ("1D", "1W", "1H"):
            page.get_by_role("button", name=tf, exact=True).click(); page.wait_for_timeout(2500)
        page.screenshot(path="/tmp/ind_1h.png")
        # sil
        while page.get_by_label("Kaldır").count():
            page.get_by_label("Kaldır").first.click(); page.wait_for_timeout(100)
        page.wait_for_timeout(500)
        page.screenshot(path="/tmp/ind_removed.png")
        print("Konsol:", errs[:8])
        if errs: fails.append("konsol")
        b.close()
    print("SONUÇ:", "BAŞARISIZ " + ",".join(fails) if fails else "TÜMÜ BAŞARILI")
    sys.exit(1 if fails else 0)
main()
