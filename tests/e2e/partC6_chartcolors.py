"""Açık renkli grafik zemininde grafik üstü yazılar/düğmeler görünür ve ayarlanabilir."""
import json
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "1D", "chartType": "Candlestick"}
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    page = b.new_page(viewport={"width": 1500, "height": 900}); errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(URL)
    page.evaluate("""v => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v)
      const dark = {appBg:'#0B1018',chartBg:'#E8E6EA',panelBg:'#111923',panelBg2:'#182332',menuBg:'#162030',border:'#263241'}
      localStorage.setItem('bgd.theme.v1', JSON.stringify({custom:[{id:'u1',name:'Kullanıcı',mode:'dark',colors:dark}],defaultId:'u1',activeId:'u1'})) }""", json.dumps(PREFS))
    page.reload(); page.wait_for_timeout(4000)
    def lum(sel):
        return page.evaluate("s => { const e = document.querySelector(s); const m = getComputedStyle(e).color.match(/\\d+/g).map(Number); return m[0]*.299+m[1]*.587+m[2]*.114 }", sel)
    ok(lum("[data-testid=ohlc-legend] span") < 110, "başlık yazısı açık zeminde koyu")
    ok(lum("[data-testid=candle-countdown] span") < 150, "geri sayım etiketi okunur")
    ok(lum("[data-testid=quick-range] button") < 150, "hızlı aralık düğmeleri okunur")
    page.screenshot(path="/tmp/c6.png")
    ok(not errs, f"sayfa hatası yok {errs[:2]}")
    b.close()
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
