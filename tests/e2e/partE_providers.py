"""Sağlayıcı ayarları e2e (fake_stack: sağlayıcı yanıtları SİMÜLASYON). Sızıntı: token yalnızca PUT isteğinde, hiçbir yanıtta/DOM'da/localStorage'da/log'da yok."""
import json
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:5173/"
SENT = "SENTINEL-OANDA-TOKEN-9988776655"
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    page = b.new_page(viewport={"width": 1700, "height": 1000}); errs = []; leaks = []; puts = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    def on_resp(r):
        try:
            if SENT in r.text(): leaks.append(r.url)
        except Exception: pass
    page.on("response", on_resp)
    page.on("request", lambda r: puts.append(r.method) if r.method == "PUT" and "/api/providers/oanda" in r.url else None)
    page.goto(URL); page.evaluate("localStorage.clear()"); page.reload(); page.wait_for_timeout(3000)
    page.get_by_role("button", name="Dosya", exact=True).click(); page.get_by_role("menuitem", name="Veri sağlayıcıları…").click()
    d = page.get_by_role("dialog", name="Veri sağlayıcıları"); d.wait_for(); page.wait_for_timeout(800)
    ok("merkezi bir veri sunucusu yoktur" in d.inner_text() and "veri lisansı değildir" in d.inner_text(), "açıklama: merkezi sunucu yok, kod lisansı ≠ veri lisansı")
    for pid in ("oanda", "tiingo", "fxcm", "dukascopy"): ok(d.get_by_test_id(f"prov-{pid}").count() == 1, f"{pid} bölümü")
    inp = d.get_by_label("OANDA (v20 REST) API token"); ok(inp.get_attribute("type") == "password", "token alanı password türünde")
    inp.fill(SENT); d.get_by_test_id("prov-oanda").get_by_role("button", name="Kaydet").click(); page.wait_for_timeout(1500)
    ok(len(puts) == 1, "tek PUT gönderildi")
    ok(d.get_by_test_id("prov-oanda").inner_text().count("kayıtlı (gizli)") == 1, "token 'kayıtlı (gizli)' görünür")
    ok(inp.input_value() == "" and SENT not in d.inner_html() and SENT not in page.content(), "token alanı temizlendi, DOM'da yok")
    ok(not leaks, f"hiçbir HTTP yanıtında token yok {leaks}")
    ok(SENT not in json.dumps(page.evaluate("Object.assign({}, localStorage)")), "localStorage'da token yok")
    d.get_by_test_id("prov-oanda").get_by_role("button", name="Gerçek bağlantıyı dene").click(); page.wait_for_timeout(2500)
    t = d.get_by_test_id("prov-oanda").get_by_role("status").inner_text(); ok("EURUSD" in t and "ms" in t, f"bağlantı denemesi: {t}")
    ok("etkin FX kaynağı" in d.get_by_test_id("prov-oanda-state").inner_text(), "OANDA etkin FX kaynağı")
    d.get_by_test_id("prov-dukascopy").locator("summary").click()
    ok("§2.2" in d.get_by_test_id("prov-dukascopy").inner_text(), "Dukascopy lisans kısıtı görünür (§2.2)")
    page.screenshot(path="/tmp/e_prov.png")
    d.get_by_role("button", name="Kapat").click(); page.reload(); page.wait_for_timeout(2500)
    page.get_by_role("button", name="Dosya", exact=True).click(); page.get_by_role("menuitem", name="Veri sağlayıcıları…").click(); d.wait_for(); page.wait_for_timeout(800)
    ok("kayıtlı (gizli)" in d.get_by_test_id("prov-oanda").inner_text(), "yeniden açınca anahtar kayıtlı (kalıcı)")
    d.get_by_test_id("prov-oanda").get_by_role("button", name="Anahtarı sil").click(); page.wait_for_timeout(1200)
    ok("kayıtlı (gizli)" not in d.get_by_test_id("prov-oanda").inner_text(), "anahtar silindi")
    ok(not errs and not leaks, f"sayfa hatası/sızıntı yok {errs[:2]}")
    b.close()
log = open("/tmp/fs.log", errors="ignore").read()
ok(SENT not in log, "backend log'unda token yok")
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
