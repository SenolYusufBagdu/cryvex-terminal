"""Aşama 7 uçtan uca (sahte borsa + sahte Telegram): alarm oluştur/düzenle/sil/aç-kapa, tetiklenme, Telegram, masaüstü bildirimi,
geçmiş, grafikte çizgi, doğrulama hatası, Telegram ayar penceresi, yeniden yükleme sonrası kalıcılık.
Önkoşul: fake_stack.py + vite çalışıyor. Ekran görüntüleri /tmp/alert_*.png"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick",
         "chartTheme": "dark", "upColor": "#26a69a", "downColor": "#ef5350"}
LOG = "/tmp/bgd_telegram.jsonl"
fails = []

def ok(cond, label):
    print(("OK   " if cond else "FAIL ") + label)
    if not cond: fails.append(label)

def tg_messages():
    if not os.path.exists(LOG): return []
    return [json.loads(l) for l in open(LOG, encoding="utf-8") if l.strip()]

STUB = """
window.__notes = [];
class FakeNotification { constructor(t, o) { window.__notes.push({title: t, body: (o||{}).body}); }
  static requestPermission() { return Promise.resolve('granted'); } }
FakeNotification.permission = 'granted';
window.Notification = FakeNotification;
"""

def create_alert(page, condition_label, fields=None, name="", repeat=None, tf=None):
    page.get_by_role("button", name="+ Alarm ekle").click()
    dlg = page.get_by_role("dialog", name="Yeni alarm")
    dlg.wait_for()
    dlg.get_by_label("Koşul", exact=True).select_option(label=condition_label)
    if tf: dlg.get_by_label("Zaman dilimi").select_option(tf)
    for k, v in (fields or {}).items():
        el = dlg.get_by_label(k, exact=True)
        if el.evaluate("e => e.tagName") == "SELECT": el.select_option(v)
        else: el.fill(str(v))
    if name: dlg.get_by_label("Alarm adı").fill(name)
    if repeat == "continuous": dlg.get_by_label("Sürekli").check()
    return dlg

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
        ctx = b.new_context(viewport={"width": 1600, "height": 1000})
        ctx.add_init_script(STUB)
        page = ctx.new_page()
        errs = []
        page.on("console", lambda m: errs.append(f"{m.type}: {m.text}") if m.type in ("error", "warning") else None)
        page.on("pageerror", lambda e: errs.append(f"PAGEERROR {e}"))
        page.on("dialog", lambda d: d.accept())
        page.goto(URL)
        page.evaluate("(v) => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(PREFS))
        page.reload(); page.wait_for_timeout(3500); page.get_by_role("tab", name="Alarm", exact=True).click()

        ok(page.get_by_text("Henüz alarm yok").is_visible(), "başlangıçta alarm yok mesajı (yer tutucu değil)")
        ok(not page.get_by_text("Aşama 7'de eklenecek").count(), "Aşama 7 yer tutucuları kalktı")

        # --- doğrulama hatası görünür
        dlg = create_alert(page, "RSI seviyeye ulaştığında", {"RSI seviyesi": 150})
        dlg.get_by_role("button", name="Alarm oluştur").click()
        ok(dlg.get_by_role("alert").is_visible() and "en çok 100" in dlg.get_by_role("alert").inner_text(), "geçersiz RSI seviyesi Türkçe hatayla reddedilir")
        dlg.get_by_label("Telegram").uncheck(); dlg.get_by_label("Masaüstü bildirimi").uncheck(); dlg.get_by_label("Sesli bildirim").uncheck()
        dlg.get_by_label("RSI seviyesi").fill("30")
        dlg.get_by_role("button", name="Alarm oluştur").click()
        ok("bildirim yolu" in dlg.get_by_role("alert").inner_text(), "hiç bildirim yolu seçilmezse reddedilir")
        dlg.get_by_label("Telegram").check()
        dlg.get_by_role("button", name="Alarm oluştur").click()
        page.wait_for_timeout(600)
        ok(page.get_by_test_id("alert-row").count() == 1, "RSI alarmı oluşturuldu")
        page.wait_for_timeout(2500)
        txt = page.get_by_test_id("alert-row").first.inner_text()
        ok("İzleniyor" in txt or "Yükleniyor" in txt, f"RSI alarmı izleniyor durumunda ({txt.splitlines()[-1][:40]!r})")

        # --- fiyat seviyeli alarm: grafikte çizgi, son fiyatla önceden doldurulur
        page.keyboard.press("Alt+a")
        dlg = page.get_by_role("dialog", name="Yeni alarm"); dlg.wait_for()
        pre = float(dlg.get_by_label("Fiyat seviyesi").input_value())
        ok(50000 < pre < 70000, f"fiyat seviyesi son fiyatla dolduruldu ({pre})")
        dlg.get_by_label("Fiyat seviyesi").fill(str(round(pre * 1.10, 2)))
        dlg.get_by_label("Alarm adı").fill("Üst seviye")
        dlg.get_by_role("button", name="Alarm oluştur").click(); page.wait_for_timeout(1200)
        page.screenshot(path="/tmp/alert_line.png")
        ok(page.get_by_test_id("alert-row").count() == 2, "fiyat alarmı eklendi")

        # --- hızlı tetiklenecek alarm: referans fiyata göre %0.01 (iki yön), tek seferlik
        dlg = create_alert(page, "Yüzdesel fiyat değişimi", {"Değişim (%)": 0.01}, name="Hızlı yüzde")
        dlg.get_by_role("button", name="Alarm oluştur").click()
        t0 = time.time()
        page.wait_for_selector("[role=alert]:has-text('Hızlı yüzde')", timeout=90000)
        ok(True, f"alarm tetiklendi, toast göründü ({time.time() - t0:.0f} sn)")
        page.wait_for_timeout(2000)
        notes = page.evaluate("window.__notes")
        ok(len(notes) == 1 and "Hızlı yüzde" in notes[0]["title"] and "BTCUSDT" in notes[0]["title"], f"masaüstü bildirimi gösterildi: {notes}")
        rows = page.get_by_test_id("history-row")
        ok(rows.count() == 1, "geçmişte 1 kayıt")
        r0 = rows.first.inner_text()
        ok("BTCUSDT" in r0 and "Binance".lower() in r0.lower() and "4H" in r0 and "Telegram ✓" in r0, f"geçmiş satırı: {r0!r}")
        msgs = tg_messages()
        ok(len(msgs) == 1 and all(s in msgs[0]["text"] for s in ("BTCUSDT", "Binance", "4H", "Tetiklenme fiyatı", "UTC", "Hızlı yüzde")), f"Telegram mesajı alanları tamam")
        page.screenshot(path="/tmp/alert_fired.png")
        row = page.get_by_test_id("alert-row").filter(has_text="Hızlı yüzde")
        ok(not row.get_by_role("checkbox").is_checked() and "Son tetiklenme" in row.inner_text(), "tek seferlik alarm pasifleşti, son tetiklenme yazıyor")
        time.sleep(8)
        ok(page.get_by_test_id("history-row").count() == 1 and len(tg_messages()) == 1, "tek seferlik alarm tekrar tetiklenmedi")

        # --- Telegram başarısızlığı gizlenmez
        open("/tmp/bgd_telegram_fail", "w").close()
        dlg = create_alert(page, "Yüzdesel fiyat değişimi", {"Değişim (%)": 0.01}, name="Telegram hatası")
        dlg.get_by_role("button", name="Alarm oluştur").click()
        page.wait_for_selector("[role=alert]:has-text('Telegram hatası')", timeout=90000)
        page.wait_for_timeout(2500)
        failed = page.get_by_test_id("history-row").filter(has_text="Telegram hatası")
        ok("Telegram ✗" in failed.inner_text(), "Telegram başarısız -> geçmişte ✗ görünür")
        ok("403" in (failed.locator("td").last.get_attribute("title") or ""), "hata ayrıntısı (403) tooltip'te")
        os.remove("/tmp/bgd_telegram_fail")

        # --- düzenle / aç-kapa / sil
        row = page.get_by_test_id("alert-row").filter(has_text="Üst seviye")
        row.get_by_role("button", name="Düzenle").click()
        d = page.get_by_role("dialog", name="Alarmı düzenle"); d.wait_for()
        ok(d.get_by_label("Alarm adı").input_value() == "Üst seviye", "düzenleme penceresi mevcut değerleri gösterir")
        d.get_by_label("Alarm adı").fill("Üst seviye 2"); d.get_by_role("button", name="Kaydet").click(); page.wait_for_timeout(800)
        ok(page.get_by_text("Üst seviye 2").count() >= 1, "alarm adı güncellendi")
        cb = page.get_by_test_id("alert-row").filter(has_text="Üst seviye 2").get_by_role("checkbox")
        cb.click(); page.wait_for_timeout(1200)
        ok(not cb.is_checked(), "alarm pasifleştirildi")
        cb.click(); page.wait_for_timeout(1200)
        ok(cb.is_checked(), "alarm yeniden etkinleştirildi")

        # --- Telegram ayar penceresi
        page.get_by_role("button", name="Telegram", exact=True).click()
        t = page.get_by_role("dialog", name="Telegram ayarları"); t.wait_for(); page.wait_for_timeout(800)
        tt = t.inner_text()
        ok("ayarlı (.env)" in tt and "@bgd_test_bot" in tt and "4242" in tt and "FAKE-TEST-TOKEN" not in tt, "Telegram durumu gösterilir, token sızmaz")
        t.get_by_role("button", name="Chat ID bul").click(); page.wait_for_timeout(600)
        ok("4242" in t.inner_text() and "Test" in t.inner_text(), "Chat ID bulunur")
        n_before = len(tg_messages())
        t.get_by_role("button", name="Test mesajı gönder").click(); page.wait_for_timeout(800)
        ok(len(tg_messages()) == n_before + 1 and "test mesajı" in tg_messages()[-1]["text"], "test mesajı gönderildi")
        page.screenshot(path="/tmp/alert_telegram.png")
        t.get_by_role("button", name="Kapat").click()

        # --- yeniden yükleme: alarmlar ve geçmiş backend'den gelir
        n_alerts = page.get_by_test_id("alert-row").count(); n_hist = page.get_by_test_id("history-row").count()
        page.reload(); page.wait_for_timeout(3500); page.get_by_role("tab", name="Alarm", exact=True).click()
        ok(page.get_by_test_id("alert-row").count() == n_alerts and page.get_by_test_id("history-row").count() == n_hist, f"yeniden yükleme sonrası {n_alerts} alarm / {n_hist} geçmiş kaydı korundu")

        # --- sembol değişince diğer sembol alarmları 'Diğer semboller'de; silme
        row = page.get_by_test_id("alert-row").filter(has_text="Üst seviye 2")
        row.get_by_role("button", name="Sil").click(); page.wait_for_timeout(800)
        ok(page.get_by_test_id("alert-row").filter(has_text="Üst seviye 2").count() == 0, "alarm silindi (onayla)")
        page.get_by_role("button", name="Geçmişi temizle").click(); page.wait_for_timeout(800)
        ok(page.get_by_text("Henüz tetiklenen alarm yok").is_visible(), "geçmiş temizlendi")
        page.screenshot(path="/tmp/alert_final.png")
        ok(not errs, f"konsol hatası yok {errs[:3]}")
        b.close()
    print("\nSONUÇ:", "TÜMÜ BAŞARILI" if not fails else f"{len(fails)} BAŞARISIZ: {fails}")
    sys.exit(1 if fails else 0)

main()
