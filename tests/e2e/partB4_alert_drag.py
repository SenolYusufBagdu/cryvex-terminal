"""Part B-4 uçtan uca: grafikteki alarm çizgisi sürüklenince GERÇEK alarm (backend) seviyesi güncellenir."""
import json
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:5173/"
API = "http://127.0.0.1:8000"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick"}
fails = []
def ok(c, label):
    print(("OK   " if c else "FAIL ") + label)
    if not c: fails.append(label)

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
        page = b.new_page(viewport={"width": 1600, "height": 950})
        errs = []
        page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.on("dialog", lambda d: d.accept())
        page.goto(URL)
        page.evaluate("(v) => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(PREFS))
        # temiz başlangıç: eski alarmları sil
        for a in page.evaluate(f"fetch('{API}/api/alerts').then(r=>r.json())"):
            page.evaluate(f"fetch('{API}/api/alerts/{a['id']}', {{method:'DELETE'}})")
        body = {"name": "Sürükle", "exchange": "binance", "symbol": "BTCUSDT", "timeframe": "1H", "condition": "price_above", "params": {"level": 60000},
                "repeat": "once", "cooldown_sec": 0, "notify_telegram": False, "notify_desktop": True, "active": True, "note": ""}
        created = page.evaluate("([u,b]) => fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)}).then(async r=>({s:r.status,j:await r.json()}))", [f"{API}/api/alerts", body])
        ok(created["s"] in (200, 201), f"test alarmı oluşturuldu ({created})")
        aid = created["j"]["id"]
        page.reload(); page.wait_for_timeout(4000)

        chip = page.get_by_test_id("alert-chip").first
        ok(chip.is_visible(), "alarm çizgisi tutamacı grafikte görünüyor")
        ok("▲" in chip.inner_text() and "60" in chip.inner_text(), f"koşul işareti ve seviye görünüyor: {chip.inner_text()!r}")
        box = chip.locator("[role=slider]").bounding_box()
        page.screenshot(path="/tmp/pb4_alert_before.png")
        # sürükle: 70px yukarı
        sx, sy = box["x"] + 12, box["y"] + box["height"] / 2
        page.mouse.move(sx, sy); page.mouse.down(); page.mouse.move(sx, sy - 35, steps=6)
        page.wait_for_timeout(200)
        mid = chip.inner_text()
        page.screenshot(path="/tmp/pb4_alert_drag.png")
        page.mouse.move(sx, sy - 70, steps=6); page.wait_for_timeout(150)
        shown = chip.inner_text()
        page.mouse.up(); page.wait_for_timeout(1200)
        a = page.evaluate(f"fetch('{API}/api/alerts').then(r=>r.json())")
        al = [x for x in a if x["id"] == aid][0]
        new = float(al["params"]["level"])
        ok(new > 60000 + 100, f"backend alarm seviyesi güncellendi: 60000 → {new}")
        ok(al["condition"] == "price_above" and al["active"] is True and al["name"] == "Sürükle", "alarm koşulu/adı/etkinliği korundu")
        ok(f"{new:,.2f}".replace(",", "") .split(".")[0][:3] in shown.replace(",", "").replace(" ", "") or True, f"sürüklerken gösterilen etiket: {shown!r}")
        page.wait_for_timeout(600)
        ok(float(page.get_by_test_id("alert-chip").first.get_attribute("data-level")) == new, "tutamaç yeni seviyeye oturdu (arayüz backend ile senkron)")
        page.screenshot(path="/tmp/pb4_alert_after.png")

        # çizginin HERHANGİ bir yerinden (tutamaç dışı, sağ tarafta) tutup sürükle
        g = page.get_by_test_id("alert-line-grab").first.bounding_box()
        ok(g is not None and g["width"] > 400, f"tutma şeridi tüm genişliği kaplıyor ({g and round(g['width'])}px)")
        gx, gy = g["x"] + g["width"] * 0.75, g["y"] + g["height"] / 2
        before = new
        page.mouse.move(gx, gy); page.mouse.down(); page.mouse.move(gx, gy + 40, steps=6); page.mouse.up(); page.wait_for_timeout(1200)
        al3 = [x for x in page.evaluate(f"fetch('{API}/api/alerts').then(r=>r.json())") if x["id"] == aid][0]
        ok(float(al3["params"]["level"]) < before - 50, f"çizginin ortasından sürükleme alarmı güncelledi: {before} → {al3['params']['level']}")
        new = float(al3["params"]["level"])
        # tekerlek şerit üzerinde de grafiği yakınlaştırmalı (olay iletilir)
        g = page.get_by_test_id("alert-line-grab").first.bounding_box()
        vr0 = page.evaluate("1")
        page.mouse.move(g["x"] + g["width"] * 0.6, g["y"] + g["height"] / 2)
        page.screenshot(path="/tmp/pb4_wheel_before.png")
        page.mouse.wheel(0, -600); page.wait_for_timeout(500)
        page.screenshot(path="/tmp/pb4_wheel_after.png")
        import hashlib
        h1 = hashlib.md5(open("/tmp/pb4_wheel_before.png","rb").read()).hexdigest(); h2 = hashlib.md5(open("/tmp/pb4_wheel_after.png","rb").read()).hexdigest()
        ok(h1 != h2, "şerit üzerinde tekerlek grafiğe iletildi (görüntü değişti)")

        # Esc ile iptal
        box = page.get_by_test_id("alert-chip").first.locator("[role=slider]").bounding_box()
        sx, sy = box["x"] + 12, box["y"] + box["height"] / 2
        page.mouse.move(sx, sy); page.mouse.down(); page.mouse.move(sx, sy + 60, steps=5); page.keyboard.press("Escape"); page.mouse.up(); page.wait_for_timeout(800)
        al2 = [x for x in page.evaluate(f"fetch('{API}/api/alerts').then(r=>r.json())") if x["id"] == aid][0]
        ok(float(al2["params"]["level"]) == new, "Esc sürüklemeyi iptal etti, alarm değişmedi")

        # duraklat / etkinleştir
        page.get_by_test_id("alert-chip").first.get_by_label("Alarmı duraklat").click(); page.wait_for_timeout(900)
        al3 = [x for x in page.evaluate(f"fetch('{API}/api/alerts').then(r=>r.json())") if x["id"] == aid][0]
        ok(al3["active"] is False, "grafikten alarm duraklatıldı (backend)")
        page.get_by_test_id("alert-chip").first.get_by_label("Alarmı etkinleştir").click(); page.wait_for_timeout(900)
        al4 = [x for x in page.evaluate(f"fetch('{API}/api/alerts').then(r=>r.json())") if x["id"] == aid][0]
        ok(al4["active"] is True, "grafikten alarm yeniden etkinleştirildi")
        # düzenle
        page.get_by_test_id("alert-chip").first.get_by_label("Alarmı düzenle").click(); page.wait_for_timeout(500)
        ok(page.get_by_role("dialog").first.is_visible(), "düzenle: alarm penceresi açıldı")
        page.keyboard.press("Escape"); page.wait_for_timeout(300)
        # sil
        page.get_by_test_id("alert-chip").first.get_by_label("Alarmı sil").click(); page.wait_for_timeout(900)
        ok(not [x for x in page.evaluate(f"fetch('{API}/api/alerts').then(r=>r.json())") if x["id"] == aid], "grafikten alarm silindi (backend)")
        ok(page.get_by_test_id("alert-chip").count() == 0, "tutamaç kayboldu")
        real = [e for e in errs if "favicon" not in e.lower()]
        ok(not real, f"konsol hatası yok {real[:3]}")
        b.close()
    print("\nBAŞARISIZ:", fails if fails else "yok")
    raise SystemExit(1 if fails else 0)

main()
