"""Aşama 2 (gerçek tarayıcı + gerçek backend/SQLite; borsa/Telegram SİMÜLASYON; Notification ve AudioContext SAHTE ve sayılıyor):
alarm penceresi seçenekleri, kanal bazlı bildirim (masaüstü/ses), genel bildirim ayarları, geçmiş filtreleri."""
import json
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:5173/"; API = "http://127.0.0.1:8000"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick"}
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)
STUB = """
window.__notes = []; window.__osc = 0;
class FN { constructor(t, o) { window.__notes.push({title: t, body: (o||{}).body}); } static requestPermission() { return Promise.resolve('granted'); } }
FN.permission = 'granted'; window.Notification = FN;
class AC { constructor(){ this.currentTime = 0; this.destination = {}; this.state = 'running'; }
  createOscillator(){ window.__osc++; return {type:'', frequency:{value:0}, connect(){}, start(){}, stop(){}}; }
  createGain(){ return {gain:{value:1, setValueAtTime(){}, exponentialRampToValueAtTime(){}}, connect(){}}; } resume(){ return Promise.resolve(); } }
window.AudioContext = AC;
"""
def new_dialog(page, cond="Yüzdesel fiyat değişimi"):
    page.get_by_role("button", name="+ Alarm ekle").click()
    d = page.get_by_role("dialog", name="Yeni alarm"); d.wait_for()
    d.get_by_label("Koşul", exact=True).select_option(label=cond); return d
def fast(page, name, desk=True, snd=True):
    d = new_dialog(page); d.get_by_label("Değişim (%)", exact=True).fill("0.01"); d.get_by_label("Alarm adı").fill(name)
    d.get_by_label("Masaüstü bildirimi").set_checked(desk); d.get_by_label("Sesli bildirim").set_checked(snd)
    d.get_by_role("button", name="Alarm oluştur").click(); page.wait_for_timeout(700)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    ctx = b.new_context(viewport={"width": 1600, "height": 1000}); ctx.add_init_script(STUB)
    page = ctx.new_page(); errs = []
    page.on("pageerror", lambda e: errs.append(str(e))); page.on("dialog", lambda d: d.accept())
    api = lambda path: page.evaluate(f"fetch('{API}{path}').then(r=>r.json())")
    page.goto(URL); page.evaluate("(v) => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(PREFS))
    page.reload(); page.wait_for_timeout(3500); page.get_by_role("tab", name="Alarm", exact=True).click()

    # ---- A: alarm penceresi seçenekleri
    d = new_dialog(page, "Fiyat seviyenin üzerine çıktığında")
    ok(d.get_by_label("Kontrol zamanı").is_visible(), "fiyat seviyesi alarmında 'Kontrol zamanı' var")
    d.get_by_label("Kontrol zamanı").select_option("bar_close"); d.get_by_label("Sürekli").check()
    opts = d.get_by_label("Tekrar sıklığı").locator("option").all_inner_texts()
    ok(any("Her temasta" in o for o in opts) and "Özel aralık…" in opts, f"tekrar seçenekleri: her temasta + özel aralık {opts[:3]}")
    d.get_by_label("Tekrar sıklığı").select_option(label="Özel aralık…")
    d.get_by_label("Özel aralık (dakika)").fill("7"); d.get_by_label("Fiyat seviyesi").fill("1000000"); d.get_by_label("Alarm adı").fill("Kapanış alarmı")
    ok(d.get_by_label("Sesli bildirim").is_checked(), "sesli bildirim varsayılan açık")
    d.get_by_role("button", name="Alarm oluştur").click(); page.wait_for_timeout(1000)
    al = [a for a in api("/api/alerts") if a["name"] == "Kapanış alarmı"][0]
    ok(al["trigger_on"] == "bar_close" and al["cooldown_sec"] == 420 and al["repeat"] == "continuous" and al["notify_sound"] is True, f"API: trigger_on/cooldown/sound doğru ({al['trigger_on']},{al['cooldown_sec']})")
    d = new_dialog(page, "RSI seviyeye ulaştığında"); ok(d.get_by_label("Kontrol zamanı").count() == 0, "RSI alarmında 'Kontrol zamanı' yok (zaten mum kapanışında)")
    d.get_by_role("button", name="İptal").click() if d.get_by_role("button", name="İptal").count() else page.keyboard.press("Escape")
    page.wait_for_timeout(300)
    # düzenleme: ayarlar korunur
    page.get_by_test_id("alert-row").filter(has_text="Kapanış alarmı").get_by_role("button", name="Düzenle").click(); page.wait_for_timeout(400)
    d = page.get_by_role("dialog").filter(has=page.get_by_label("Kontrol zamanı")).first
    ok(d.get_by_label("Kontrol zamanı").input_value() == "bar_close" and d.get_by_label("Özel aralık (dakika)").input_value() == "7", "düzenlemede mum kapanışı ve özel aralık korunuyor")
    page.keyboard.press("Escape"); page.wait_for_timeout(300)

    # ---- B: kanal bazlı bildirim (genel ayarlar açık)
    d = page.get_by_role("button", name="Dosya", exact=True); d.click(); page.get_by_role("menuitem", name="Bildirim ayarları…").click()
    ns = page.get_by_role("dialog", name="Bildirim ayarları"); ns.wait_for()
    ok(ns.get_by_label("Alarm sesi").locator("option").count() >= 4, "en az 4 alarm sesi seçilebilir")
    n0 = page.evaluate("window.__osc"); ns.get_by_role("button", name="Sesi dene").click(); page.wait_for_timeout(300)
    ok(page.evaluate("window.__osc") > n0 and "Ses çalındı" in ns.inner_text(), f"'Sesi dene' gerçekten osilatör çalıyor (osc {n0}→{page.evaluate('window.__osc')}, msg={ns.get_by_role('status').all_inner_texts()})")
    ns.get_by_label("Alarm sesi").select_option("siren"); n1 = page.evaluate("window.__osc"); ns.get_by_role("button", name="Sesi dene").click(); page.wait_for_timeout(200)
    ok(page.evaluate("window.__osc") - n1 == 4, "siren 4 tonluk (seçilen ses çalındı)")
    ns.get_by_role("button", name="Masaüstü bildirimini dene").click(); page.wait_for_timeout(300)
    ok(any("CRYVEX" in n["title"] for n in page.evaluate("window.__notes")), "masaüstü deneme bildirimi gösterildi")
    page.keyboard.press("Escape"); page.wait_for_timeout(200)
    page.evaluate("window.__notes.length = 0; window.__osc = 0")
    fast(page, "A masaüstü+ses", True, True); fast(page, "B yalnız masaüstü", True, False); fast(page, "C yalnız ses", False, True)
    page.wait_for_function("document.querySelectorAll('[data-testid=history-row]').length >= 3", timeout=150000)
    page.wait_for_timeout(1500)
    notes = page.evaluate("window.__notes"); osc = page.evaluate("window.__osc")
    ok(sorted(n["title"].split(" · ")[0] for n in notes) == ["A masaüstü+ses", "B yalnız masaüstü"], f"masaüstü yalnız A ve B için: {[n['title'] for n in notes]}")
    ok(osc == 2 * 4, f"ses yalnız A ve C için çaldı (siren 4 ton × 2 = 8): {osc}")

    # ---- C: genel ayar kapalıyken bildirim yok (ama toast + geçmiş var)
    page.get_by_role("button", name="Dosya", exact=True).click(); page.get_by_role("menuitem", name="Bildirim ayarları…").click()
    ns = page.get_by_role("dialog", name="Bildirim ayarları"); ns.get_by_label("Masaüstü bildirimleri").uncheck(); ns.get_by_label("Sesli bildirim").uncheck(); page.keyboard.press("Escape")
    page.evaluate("window.__notes.length = 0; window.__osc = 0")
    fast(page, "D genel kapalı", True, True)
    page.wait_for_selector("[role=alert]:has-text('D genel kapalı')", timeout=150000); page.wait_for_timeout(1500)
    ok(page.evaluate("window.__notes.length") == 0 and page.evaluate("window.__osc") == 0, "genel ayar kapalı: masaüstü bildirimi ve ses yok")
    ok(page.get_by_test_id("history-row").filter(has_text="D genel kapalı").count() == 1, "ama geçmişe yine yazıldı")
    page.reload(); page.wait_for_timeout(3500); page.get_by_role("button", name="Dosya", exact=True).click(); page.get_by_role("menuitem", name="Bildirim ayarları…").click()
    ns = page.get_by_role("dialog", name="Bildirim ayarları")
    ok(not ns.get_by_label("Sesli bildirim").is_checked() and not ns.get_by_label("Masaüstü bildirimleri").is_checked() and ns.get_by_label("Alarm sesi").input_value() == "siren", "bildirim ayarları yeniden açılışta korundu")
    page.keyboard.press("Escape")

    # ---- D: geçmiş paneli, filtre ve arama
    page.get_by_role("tab", name="Alarm", exact=True).click(); page.get_by_role("tab", name="Geçmiş").click() if page.get_by_role("tab", name="Geçmiş").count() else None
    page.wait_for_timeout(500)
    rows = page.get_by_test_id("history-row"); total = rows.count(); ok(total == 4, f"geçmişte 4 kayıt ({total})")
    head = page.locator("thead").last.text_content()
    ok(all(h in head for h in ("Tür", "Seviye", "Gerçekleşen fiyat", "Kanal", "Durum")), f"geçmiş sütunları tamam")
    page.get_by_label("Kanal filtresi").select_option("sound"); ok(rows.count() == 3, f"kanal=Ses → A,C,D ({rows.count()})")
    page.get_by_label("Kanal filtresi").select_option("desktop"); ok(rows.count() == 3, f"kanal=Masaüstü → A,B,D ({rows.count()})")
    page.get_by_label("Kanal filtresi").select_option(""); page.get_by_label("Geçmişte ara").fill("yalnız ses"); ok(rows.count() == 1 and "C yalnız ses" in rows.first.inner_text(), "arama: 'yalnız ses' → C")
    ok("1 / 4" in page.get_by_test_id("history-count").inner_text(), "sayaç '1 / 4'")
    page.get_by_label("Geçmişte ara").fill("yok-böyle-bir-şey"); ok("eşleşen kayıt yok" in page.locator("body").inner_text(), "eşleşme yoksa açıklayıcı mesaj")
    page.get_by_role("button", name="Filtreyi temizle").click(); ok(rows.count() == 4, "filtre temizlenince 4 kayıt")
    r = rows.first.inner_text(); ok("Yüzdesel" in r and "tek sefer" in r, f"tür sütunu: {r[:120]!r}")
    page.reload(); page.wait_for_timeout(3500); page.get_by_role("tab", name="Alarm", exact=True).click(); page.wait_for_timeout(600)
    ok(page.get_by_test_id("history-row").count() == 4, "yeniden açılışta geçmiş korundu")
    ok(not errs, f"sayfa hatası yok {errs[:2]}"); page.screenshot(path="/tmp/s2_final.png"); b.close()
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
