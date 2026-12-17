"""Aşama 7: yerel hata günlüğü uçtan uca (arayüz hatası → yerel dosya, maskeleme, dışa aktarma, ayar, temizleme). Borsa verisi SİMÜLASYON."""
import io, json, urllib.request, zipfile
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:5173/"; API = "http://127.0.0.1:8000"
SECRET = "sk-live-ABCDEF0123456789SECRET"
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)
def api(p): return json.load(urllib.request.urlopen(API + p))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    page = b.new_page(viewport={"width": 1500, "height": 900}); page.add_init_script("delete window.showSaveFilePicker")
    ext = []
    page.on("request", lambda r: ext.append(r.url) if not r.url.startswith(("http://127.0.0.1", "ws://127.0.0.1", "data:", "blob:")) else None)
    page.goto(URL); page.wait_for_timeout(3000)
    page.evaluate("setTimeout(() => { throw new Error('TEST-UI-HATASI token=%s') }, 10)" % SECRET)
    page.evaluate("setTimeout(() => { Promise.reject(new Error('TEST-RED')) }, 10)"); page.wait_for_timeout(1500)
    page.get_by_role("button", name="Ayarlar", exact=True).first.click()
    dlg = page.get_by_role("dialog", name="Ayarlar"); dlg.get_by_role("tab", name="Günlükler").click(); page.wait_for_timeout(800)
    t = dlg.get_by_test_id("logs-tab"); ok(t.is_visible(), "Günlükler sekmesi açıldı")
    ok("logs" in dlg.get_by_test_id("logs-dir").inner_text(), "yerel konum: " + dlg.get_by_test_id("logs-dir").inner_text())
    ok("otomatik gönderilmez" in t.inner_text(), "gizlilik notu görünür")
    with page.expect_download() as d:
        dlg.get_by_test_id("logs-export").click()
    z = zipfile.ZipFile(d.value.path()); txt = "".join(z.read(n).decode() for n in z.namelist())
    ok("TEST-UI-HATASI" in txt and "TEST-RED" in txt, "arayüz hataları yerel günlüğe yazıldı")
    ok(SECRET not in txt and "token=***" in txt, "token maskelendi")
    ok("backend başladı" in txt, "backend olayları da günlükte")
    dlg.get_by_label("Saklama süresi").fill("7"); page.wait_for_timeout(700)
    ok(api("/api/logs")["config"]["retention_days"] == 7, "ayar backend'e kaydedildi")
    dlg.get_by_label("Dosya başına en çok boyut").fill("9999"); page.wait_for_timeout(700)
    ok(api("/api/logs")["config"]["max_mb"] == 50, "sınır dışı değer kısıtlandı (50 MB)")
    page.once("dialog", lambda x: x.accept()); dlg.get_by_test_id("logs-clear").click(); page.wait_for_timeout(800)
    ok("silindi" in dlg.get_by_test_id("logs-msg").inner_text(), "günlükler temizlendi")
    ok(not ext, f"harici ağ isteği yok {ext[:3]}")
    b.close()
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
