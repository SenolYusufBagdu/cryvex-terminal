"""Mum kapanış geri sayımı e2e: başlık etiketi, eksen etiketi, zaman dilimi değişimi, bağlantı kopunca '≈' (en sonda yığını öldürür)."""
import json, re, datetime
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "1H", "chartType": "Candlestick"}
fails = []
def ok(c, label):
    print(("OK   " if c else "FAIL ") + label)
    if not c: fails.append(label)

def secs(t):
    m = re.search(r"(?:(\d+)g )?(?:(\d+):)?(\d+):(\d+)", t)
    g, h, mi, s = (int(x) if x else 0 for x in m.groups())
    return g * 86400 + h * 3600 + mi * 60 + s

def expected(tf):
    n = datetime.datetime.now(datetime.timezone.utc); t = n.timestamp()
    if tf in ("1H", "2H", "3H", "4H", "7H", "12H"):
        h = int(tf[:-1]); day = n.replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
        end = min(day + (int((t - day) // (h * 3600)) + 1) * h * 3600, day + 86400)
        return end - t
    return None

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    page = b.new_page(viewport={"width": 1600, "height": 950}, timezone_id="Pacific/Auckland")
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(URL)
    page.evaluate("a => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', a) }", json.dumps(PREFS))
    page.reload(); page.wait_for_timeout(4000)
    lab = page.get_by_test_id("candle-countdown")
    ok(lab.count() == 1, "başlıkta geri sayım etiketi var")
    t = lab.inner_text(); print("  ", t)
    ok("Mum kapanışına:" in t, "etiket metni")
    a = secs(t); page.wait_for_timeout(2300); c = secs(lab.inner_text())
    ok(0 < a - c <= 4, f"saniyede bir azalır ({a}->{c})")
    for tf in ["1H", "2H", "3H", "4H", "7H", "12H"]:
        page.get_by_role("button", name=tf, exact=True).first.click(); page.wait_for_timeout(1200)
        got = secs(lab.inner_text()); e = expected(tf)
        ok(abs(got - e) <= 3, f"{tf}: {got}s ≈ UTC beklenen {e:.0f}s (yerel TZ=Auckland)")
    for tf in ["1D", "1W", "1A"]:
        page.get_by_role("button", name=tf, exact=True).first.click(); page.wait_for_timeout(1200)
        ok(lab.count() == 1 and secs(lab.inner_text()) > 0, f"{tf}: {lab.inner_text()}")
    ok(page.get_by_test_id("candle-countdown-axis").count() == 1, "eksen etiketi var")
    ok(lab.get_attribute("data-state") == "live", "durum live")
    page.screenshot(path="/tmp/partC2.png")
    import subprocess; subprocess.run(["pkill", "-f", "fake_stack.py"]); page.wait_for_timeout(5000)
    ok(lab.get_attribute("data-state") == "offline" and "≈" in lab.inner_text(), f"bağlantı kopunca tahmini: {lab.inner_text()}")
    ok(not errs, f"sayfa hatası yok {errs[:2]}")
    b.close()
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
