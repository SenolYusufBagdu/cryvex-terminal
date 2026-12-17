"""Part B-5: Nesne Listesi iki yönlü senkron, satır içi stil, fiyat alarmı satırı."""
import json
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:5173/"
API = "http://127.0.0.1:8000"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick"}
fails = []
def ok(c, label):
    print(("OK   " if c else "FAIL ") + label)
    if not c: fails.append(label)

def drawings(page):
    page.evaluate("window.dispatchEvent(new Event('beforeunload'))")
    raw = json.loads(page.evaluate("localStorage.getItem('bgd.drawings.v1') || '{}'") or '{}')
    return [d for v in (raw.get("scopes") or {}).values() for d in v]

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
        for a in page.evaluate(f"fetch('{API}/api/alerts').then(r=>r.json())"):
            page.evaluate(f"fetch('{API}/api/alerts/{a['id']}', {{method:'DELETE'}})")
        body = {"name": "Liste alarmı", "exchange": "binance", "symbol": "BTCUSDT", "timeframe": "1H", "condition": "price_below", "params": {"level": 55000},
                "repeat": "once", "cooldown_sec": 0, "notify_telegram": False, "notify_desktop": True, "active": True, "note": ""}
        page.evaluate("([u,b]) => fetch(u,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(b)})", [f"{API}/api/alerts", body])
        page.reload(); page.wait_for_timeout(3800)
        box = page.get_by_test_id("chart-panel").bounding_box()
        cx, cy = box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.45
        for dy in (0, 40):
            page.mouse.click(cx, cy + dy, button="right"); page.wait_for_timeout(200)
            page.get_by_test_id("ctx-menu").get_by_role("menuitem", name="Yatay çizgi ekle").click(); page.wait_for_timeout(250)
        page.get_by_role("tab", name="Nesne Listesi").click(); page.wait_for_timeout(300)
        rows = page.get_by_test_id("object-row")
        ok(rows.count() == 2, f"nesne listesinde 2 çizgi ({rows.count()})")
        ok(page.get_by_test_id("object-alert-row").count() == 1 and "▼" in page.get_by_test_id("object-alert-row").inner_text(), "fiyat alarmı satırı (koşul işaretiyle) listede")
        # listeden seç -> grafikte seçili (iki yönlü: kopyala kısayolu seçimi kullanır)
        rows.nth(1).click(); page.wait_for_timeout(200)
        ok(rows.nth(1).get_attribute("aria-selected") == "true", "listeden seçildi")
        page.get_by_test_id("object-list").get_by_label("Nesne rengi").evaluate("(el)=>{const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; s.call(el,'#ff00ff'); el.dispatchEvent(new Event('input',{bubbles:true}))}")
        page.get_by_test_id("object-list").get_by_label("Çizgi kalınlığı").select_option("4"); page.get_by_test_id("object-list").get_by_label("Çizgi stili").select_option("dotted"); page.wait_for_timeout(250)
        ds = drawings(page)
        sel = [d for d in ds if d["style"]["color"].lower() == "#ff00ff"]
        ok(len(sel) == 1 and sel[0]["style"]["width"] == 4 and sel[0]["style"]["lineStyle"] == "dotted", "satır içi renk/kalınlık/stil çizime uygulandı")
        # yeniden adlandır
        rows.nth(1).locator("div.font-medium").first.dblclick(); page.wait_for_timeout(200)
        page.keyboard.type("Seviye A"); page.keyboard.press("Enter"); page.wait_for_timeout(250)
        ok(any(d["name"] == "Seviye A" for d in drawings(page)), "liste içinde yeniden adlandırma")
        # çoğalt / gizle / kilitle / sil
        rows.nth(1).get_by_label("Çoğalt").click(); page.wait_for_timeout(200)
        ok(page.get_by_test_id("object-row").count() == 3, "çoğaltıldı")
        rows.nth(1).get_by_label("Gizle").click(); page.wait_for_timeout(200)
        ok(sum(1 for d in drawings(page) if d["hidden"]) == 1, "gizlendi")
        rows.nth(1).get_by_label("Kilitle").click(); page.wait_for_timeout(200)
        ok(sum(1 for d in drawings(page) if d["locked"]) >= 1, "kilitlendi")
        n = page.get_by_test_id("object-row").count()
        page.get_by_test_id("object-row").last.get_by_label("Sil").click(); page.wait_for_timeout(200)
        ok(page.get_by_test_id("object-row").count() == n - 1, "listeden silindi")
        # alarm satırı: duraklat
        page.get_by_test_id("object-alert-row").get_by_label("Alarmı duraklat").click(); page.wait_for_timeout(900)
        al = page.evaluate(f"fetch('{API}/api/alerts').then(r=>r.json())")
        ok(al and al[0]["active"] is False, "listeden alarm duraklatıldı (backend)")
        page.screenshot(path="/tmp/pb5_objects.png")
        for a in al: page.evaluate(f"fetch('{API}/api/alerts/{a['id']}', {{method:'DELETE'}})")
        real = [e for e in errs if "favicon" not in e.lower()]
        ok(not real, f"konsol hatası yok {real[:3]}")
        b.close()
    print("\nBAŞARISIZ:", fails if fails else "yok")
    raise SystemExit(1 if fails else 0)

main()
