"""Part B-2 uçtan uca: sağ tık menüsü (konum, 16 madde, nesneye özel), Ctrl kısayolları, yazı alanında kısayol yok, kısayol değiştirme ve kalıcılık."""
import json
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick"}
fails = []
def ok(c, label):
    print(("OK   " if c else "FAIL ") + label)
    if not c: fails.append(label)

def count(page):
    page.wait_for_timeout(150)
    return page.evaluate("""() => { const s = window.__bgdDrawings; return s ? s.list().length : -1 }""")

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
        page.reload(); page.wait_for_timeout(3500)
        box = page.get_by_test_id("chart-panel").bounding_box()
        cx, cy = box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.45

        # tarayıcı menüsü engellenir
        prevented = page.evaluate("""([x,y]) => { const el = document.elementFromPoint(x,y); const ev = new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:x,clientY:y}); el.dispatchEvent(ev); return ev.defaultPrevented }""", [cx, cy])
        ok(prevented, "grafikte tarayıcı sağ tık menüsü engellendi")
        page.keyboard.press("Escape"); page.wait_for_timeout(150)

        # ---- genel menü ----
        page.mouse.click(cx, cy, button="right"); page.wait_for_timeout(250)
        m = page.get_by_test_id("ctx-menu")
        ok(m.is_visible(), "sağ tık menüsü açıldı")
        items = m.get_by_role("menuitem").all_inner_texts()
        for w in ["Alarm ekle", "Çizim araçları", "Nesne ayarları", "Metin ekle", "Yatay çizgi ekle", "Dikey çizgi ekle", "Trend çizgisi ekle", "Fibonacci ekle", "Fiyatı kopyala", "Zamanı kopyala", "Grafiği sıfırla", "Görünümü kaydet", "Nesneleri gizle", "Nesneleri kilitle", "Seçili nesneyi sil", "Tüm nesneleri sil"]:
            ok(any(w in t for t in items), f"menü maddesi: {w}")
        bb = m.bounding_box()
        ok(abs(bb["x"] - cx) < 3 and abs(bb["y"] - cy) < 3, f"menü imleç konumunda açıldı ({bb['x']:.0f},{bb['y']:.0f} ~ {cx:.0f},{cy:.0f})")
        page.screenshot(path="/tmp/pb2_menu.png")
        # Çizim araçları alt menüsü
        m.get_by_role("menuitem", name="Çizim araçları").hover(); page.wait_for_timeout(250)
        ok(page.get_by_test_id("ctx-sub").first.is_visible(), "Çizim araçları alt menüsü açıldı")
        page.keyboard.press("Escape"); page.wait_for_timeout(200)
        ok(not page.get_by_test_id("ctx-menu").is_visible(), "Escape menüyü kapattı")

        # sağ alt köşe: ekran dışına taşmaz
        page.mouse.click(box["x"] + box["width"] - 100, box["y"] + box["height"] - 60, button="right"); page.wait_for_timeout(250)
        bb = page.get_by_test_id("ctx-menu").bounding_box()
        vp = page.viewport_size
        ok(bb["x"] >= 0 and bb["y"] >= 0 and bb["x"] + bb["width"] <= vp["width"] and bb["y"] + bb["height"] <= vp["height"], f"köşede menü ekranda kalıyor ({bb['x']:.0f},{bb['y']:.0f},{bb['width']:.0f}x{bb['height']:.0f})")
        page.mouse.click(300, 30); page.wait_for_timeout(200)
        ok(not page.get_by_test_id("ctx-menu").is_visible(), "dışarı tıklama menüyü kapattı")

        # ---- yatay çizgi ekle (menüden) ----
        page.mouse.click(cx, cy, button="right"); page.wait_for_timeout(200)
        page.get_by_test_id("ctx-menu").get_by_role("menuitem", name="Yatay çizgi ekle").click(); page.wait_for_timeout(300)
        saved = lambda: json.loads(page.evaluate("localStorage.getItem('bgd.drawings.v1') || '{}'") or '{}')
        page.evaluate("window.dispatchEvent(new Event('beforeunload'))")
        sc = saved(); flat = json.dumps(sc)
        ok('"horizontal"' in flat, "menüden yatay çizgi eklendi")

        # nesneye sağ tık -> nesneye özel menü
        page.mouse.click(cx + 5, cy, button="right"); page.wait_for_timeout(250)
        om = page.get_by_test_id("ctx-menu")
        it = om.get_by_role("menuitem").all_inner_texts()
        ok(any("Çoğalt" in t for t in it) and any("alarm ekle" in t for t in it) and any("Yeniden adlandır" in t for t in it), "çizim üzerinde nesneye özel menü açıldı")
        page.screenshot(path="/tmp/pb2_objmenu.png")
        om.get_by_role("menuitem", name="Alarm ekle").or_(om.get_by_role("menuitem", name="Bu seviyeye alarm ekle")).first.click(); page.wait_for_timeout(500)
        ad = page.get_by_role("dialog").first
        ok(ad.is_visible(), "alarm penceresi açıldı")
        lvl = ad.get_by_label("Fiyat seviyesi")
        val = float(lvl.input_value()) if lvl.count() else None
        ok(val is not None and val > 1000, f"alarm seviyesi sağ tıklanan fiyatla dolu ({val})")
        page.screenshot(path="/tmp/pb2_alert.png")
        page.keyboard.press("Escape"); page.wait_for_timeout(300)

        # ---- Ctrl kısayolları ----
        page.mouse.move(cx, cy - 150)
        page.mouse.click(cx + 5, cy)  # çizimi seç
        page.wait_for_timeout(200)
        n0 = page.evaluate("document.querySelectorAll('[data-testid^=\"obj-row\"]').length")
        page.keyboard.press("Control+d"); page.wait_for_timeout(250)
        page.evaluate("window.dispatchEvent(new Event('beforeunload'))")
        n_dup = json.dumps(saved(), separators=(',',':')).count('"tool":"horizontal"')
        ok(n_dup == 2, f"Ctrl+D çoğalttı ({n_dup} yatay çizgi)")
        page.keyboard.press("Control+z"); page.wait_for_timeout(250)
        page.evaluate("window.dispatchEvent(new Event('beforeunload'))")
        ok(json.dumps(saved(), separators=(',',':')).count('"tool":"horizontal"') == 1, "Ctrl+Z geri aldı")
        page.keyboard.press("Control+y"); page.wait_for_timeout(250)
        page.evaluate("window.dispatchEvent(new Event('beforeunload'))")
        ok(json.dumps(saved(), separators=(',',':')).count('"tool":"horizontal"') == 2, "Ctrl+Y yeniden yaptı")
        page.keyboard.press("Control+a"); page.keyboard.press("Control+c"); page.keyboard.press("Control+v"); page.wait_for_timeout(250)
        page.evaluate("window.dispatchEvent(new Event('beforeunload'))")
        ok(json.dumps(saved(), separators=(',',':')).count('"tool":"horizontal"') == 4, "Ctrl+A + Ctrl+C + Ctrl+V: 2 nesne kopyalandı")
        page.keyboard.press("Delete"); page.wait_for_timeout(250)
        page.evaluate("window.dispatchEvent(new Event('beforeunload'))")
        ok(json.dumps(saved(), separators=(',',':')).count('"tool":"horizontal"') == 2, "Delete seçili (yapıştırılan) nesneleri sildi")
        page.keyboard.press("Control+a"); page.keyboard.press("Control+x"); page.wait_for_timeout(250)
        page.evaluate("window.dispatchEvent(new Event('beforeunload'))")
        ok(json.dumps(saved(), separators=(',',':')).count('"tool":"horizontal"') == 0, "Ctrl+X kesti")
        page.keyboard.press("Control+v"); page.wait_for_timeout(250)
        page.evaluate("window.dispatchEvent(new Event('beforeunload'))")
        ok(json.dumps(saved(), separators=(',',':')).count('"tool":"horizontal"') == 2, "Ctrl+V kesileni geri yapıştırdı")

        # ---- yazı alanında kısayol çalışmaz ----
        page.keyboard.press("Control+a")  # tümünü seç
        page.get_by_role("button", name="Sembol ara").first.click() if page.get_by_role("button", name="Sembol ara").count() else page.locator("[data-testid=symbol-button]").first.click()
        page.wait_for_timeout(300)
        inp = page.locator("input[type=text], input:not([type])").first
        inp.fill("abc"); page.keyboard.press("Delete"); page.keyboard.press("Control+z"); page.wait_for_timeout(250)
        page.evaluate("window.dispatchEvent(new Event('beforeunload'))")
        ok(json.dumps(saved(), separators=(',',':')).count('"tool":"horizontal"') == 2, "açık pencere/yazı alanında Delete/Ctrl+Z grafiği etkilemedi")
        page.keyboard.press("Escape"); page.wait_for_timeout(300)

        # ---- ayarlardan kısayol değiştirme ----
        page.get_by_role("button", name="Ayarlar", exact=True).first.click(); page.wait_for_timeout(200)
        page.get_by_role("tab", name="Klavye Kısayolları", exact=True).click(); page.wait_for_timeout(200)
        d = page.get_by_role("dialog", name="Ayarlar")
        d.get_by_test_id("sc-copy").click(); page.keyboard.press("Control+w"); page.wait_for_timeout(200)
        txt = d.inner_text()
        ok("kullanılıyor" in txt, "Ctrl+W (tarayıcı/Electron) reddedildi")
        page.keyboard.press("Control+z"); page.wait_for_timeout(200)  # kayıt modu hata sonrası açık kalır
        ok("zaten" in d.inner_text(), "çakışan kısayol (Ctrl+Z) reddedildi")
        page.keyboard.press("Control+Shift+k"); page.wait_for_timeout(250)
        ok("Ctrl+Shift+K" in d.get_by_test_id("sc-copy").inner_text(), "Ctrl+C -> Ctrl+Shift+K atandı")
        page.screenshot(path="/tmp/pb2_shortcuts.png")
        page.keyboard.press("Escape"); page.wait_for_timeout(300)
        stored = json.loads(page.evaluate("localStorage.getItem('bgd.shortcuts.v1')"))
        ok(stored.get("copy") == "Ctrl+Shift+K", "kısayol localStorage'a kaydedildi")
        page.reload(); page.wait_for_timeout(3500)
        page.mouse.click(cx, cy - 200)
        page.keyboard.press("Control+a"); page.keyboard.press("Control+c"); page.keyboard.press("Control+Shift+k"); page.keyboard.press("Control+v"); page.wait_for_timeout(250)
        page.evaluate("window.dispatchEvent(new Event('beforeunload'))")
        ok(json.dumps(saved(), separators=(',',':')).count('"tool":"horizontal"') >= 4, "yeniden yüklemeden sonra yeni kısayol (Ctrl+Shift+K) çalışıyor")

        # Tüm nesneleri sil (onaylı)
        page.mouse.click(cx, cy - 250, button="right"); page.wait_for_timeout(200)
        page.get_by_test_id("ctx-menu").get_by_role("menuitem", name="Tüm nesneleri sil").click(); page.wait_for_timeout(300)
        page.evaluate("window.dispatchEvent(new Event('beforeunload'))")
        ok(json.dumps(saved(), separators=(',',':')).count('"tool":') == 0, "Tüm nesneleri sil çalıştı")

        real = [e for e in errs if "favicon" not in e.lower()]
        ok(not real, f"konsol hatası yok {real[:3]}")
        b.close()
    print("\nBAŞARISIZ:", fails if fails else "yok")
    raise SystemExit(1 if fails else 0)

main()
