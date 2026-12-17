"""Telegram token'ı arayüzden (.env'siz) girilir: doğrulanır, yerelde saklanır, hiçbir yerde geri sızmaz. (Telegram API'si fake_stack'te SİMÜLASYON.)"""
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:5173/"
SENT = "7123456789:AAHsentinelTELEGRAMtokenValue_0123456789x"
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    page = b.new_page(viewport={"width": 1600, "height": 950}); leaks = []; errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    def on_resp(r):
        try:
            if SENT in r.text(): leaks.append(r.url)
        except Exception: pass
    page.on("response", on_resp)
    page.goto(URL); page.evaluate("localStorage.clear()"); page.reload(); page.wait_for_timeout(3000)
    page.get_by_role("button", name="Dosya", exact=True).click(); page.get_by_role("menuitem", name="Telegram ayarları…").click()
    t = page.get_by_role("dialog", name="Telegram ayarları"); t.wait_for(); page.wait_for_timeout(800)
    ok("ayarlı (.env)" in t.inner_text(), "başlangıçta kaynak .env")
    ok("BotFather" in t.inner_text() and "token'ı proje kökündeki" not in t.inner_text(), ".env talimatı yok; arayüzden giriş açıklaması var")
    inp = t.get_by_label("Bot token"); ok(inp.get_attribute("type") == "password", "token alanı password türünde")
    inp.fill(SENT); t.get_by_role("button", name="Kaydet").first.click(); page.wait_for_timeout(1200)
    ok("Token doğrulandı ve kaydedildi: @bgd_test_bot" in t.inner_text(), "token doğrulandı ve kaydedildi")
    ok("bu bilgisayarda saklı" in t.inner_text(), "kaynak: bu bilgisayarda saklı")
    ok(inp.input_value() == "" and SENT not in t.inner_html() and SENT not in page.content(), "alan temizlendi, DOM'da token yok")
    ok(not leaks, f"hiçbir yanıtta token yok {leaks}")
    ok(SENT not in str(page.evaluate("Object.assign({}, localStorage)")), "localStorage'da token yok")
    page.screenshot(path="/tmp/g_tg.png")
    t.get_by_role("button", name="Sil").click(); page.wait_for_timeout(1000)
    ok("ayarlı (.env)" in t.inner_text(), "silinince .env değerine dönüldü")
    ok(not errs, f"sayfa hatası yok {errs[:2]}")
    b.close()
ok(SENT not in open("/tmp/fs.log", errors="ignore").read(), "backend log'unda token yok")
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
