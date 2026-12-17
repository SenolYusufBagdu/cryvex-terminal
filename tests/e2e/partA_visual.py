"""Part A uçtan uca: yerleşim, sekmeler, panel boyut/kalıcılık, tema, nesne listesi senkronu, bildirim, günlük, çalışma alanı.
Önkoşul: fake_stack.py + vite. Ekran görüntüleri /tmp/pa_*.png"""
import json
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick"}
fails = []

def ok(c, label):
    print(("OK   " if c else "FAIL ") + label)
    if not c: fails.append(label)

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
        page = b.new_page(viewport={"width": 1600, "height": 950}, device_scale_factor=1)
        errs = []
        page.on("console", lambda m: errs.append(f"{m.type}: {m.text}") if m.type in ("error",) else None)
        page.on("pageerror", lambda e: errs.append(f"PAGEERROR {e}"))
        page.on("dialog", lambda d: d.accept("Benim Düzenim") if d.type == "prompt" else d.accept())
        page.goto(URL)
        page.evaluate("(v) => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(PREFS))
        page.reload(); page.wait_for_timeout(3500)
        page.screenshot(path="/tmp/pa_default.png")

        # --- yerleşim ---
        for t in ["titlebar", "chart-toolbar", "drawing-toolbar", "chart-panel", "right-panel", "bottom-panel"]:
            ok(page.get_by_test_id(t).count() == 1, f"alan var: {t}")
        ok(page.get_by_text("CRYVEX", exact=False).first.is_visible(), "marka adı")
        for tf in ["1H", "2H", "3H", "4H", "7H", "12H", "1D", "1W", "1A"]:
            ok(page.get_by_role("button", name=tf, exact=True).count() == 1, f"zaman dilimi {tf}")
        ok(page.get_by_role("button", name="4H", exact=True).get_attribute("aria-pressed") == "true", "seçili zaman dilimi vurgulu")
        ok(page.get_by_test_id("ohlc-legend").inner_text().count("A ") > 0 or "K " in page.get_by_test_id("ohlc-legend").inner_text(), "OHLC bilgisi görünür")
        ok(page.get_by_test_id("conn-chip").inner_text() != "", "bağlantı durumu")
        ok(page.evaluate("getComputedStyle(document.body).fontFamily").lower().startswith(("\"inter variable\"", "inter variable")) or "Inter" in page.evaluate("getComputedStyle(document.body).fontFamily"), "Inter yazı tipi")

        # --- sağ panel sekmeleri ---
        for tab in ["Watchlist", "Nesne Listesi", "Sembol Bilgisi", "Alarm", "İstatistik"]:
            page.get_by_role("tab", name=tab, exact=True).click(); page.wait_for_timeout(150)
            ok(page.get_by_role("tab", name=tab, exact=True).get_attribute("aria-selected") == "true", f"sağ sekme {tab}")
        ok(page.get_by_test_id("stats").inner_text().count("Yüklü mum") == 1, "istatistik gerçek mumlardan")
        page.get_by_role("tab", name="Sembol Bilgisi", exact=True).click()
        ok("Binance" in page.locator("[data-testid=right-panel]").inner_text(), "sembol bilgisi borsa")

        # --- alt panel sekmeleri ---
        for tab in ["Alarm Geçmişi", "Aktif Alarmlar", "Bildirimler", "Veri Günlükleri", "Sistem Durumu"]:
            page.get_by_role("tab", name=tab, exact=True).click(); page.wait_for_timeout(200)
            ok(page.get_by_role("tab", name=tab, exact=True).get_attribute("aria-selected") == "true", f"alt sekme {tab}")
        ok("çalışıyor" in page.get_by_test_id("system-tab").inner_text(), "sistem durumu: backend ölçümü")
        page.get_by_role("tab", name="Veri Günlükleri", exact=True).click()
        ok(page.get_by_test_id("log-list").locator("li").count() >= 1 and "Backend bağlantısı" in page.get_by_test_id("log-list").inner_text(), "veri günlüğü gerçek olay içerir")

        # --- panel boyutlandırma/gizleme/kalıcılık ---
        canvas_w = lambda: page.locator("canvas").first.bounding_box()["width"]
        canvas_h = lambda: page.locator("canvas").first.bounding_box()["height"]
        w0, h0 = canvas_w(), canvas_h()
        hnd = page.get_by_role("separator", name="Sağ panel genişliği").bounding_box()
        page.mouse.move(hnd["x"] + 2, hnd["y"] + 200); page.mouse.down(); page.mouse.move(hnd["x"] - 120, hnd["y"] + 200, steps=6); page.mouse.up(); page.wait_for_timeout(400)
        ok(canvas_w() < w0 - 80, "sağ panel genişledi -> grafik daraldı")
        hy = page.get_by_role("separator", name="Alt panel yüksekliği").bounding_box()
        cy = hy["y"] + hy["height"] / 2; page.mouse.move(hy["x"] + 300, cy); page.mouse.down(); page.mouse.move(hy["x"] + 300, cy - 100, steps=6); page.mouse.up(); page.wait_for_timeout(400)
        ok(canvas_h() < h0 - 60, "alt panel yükseldi -> grafik kısaldı")
        saved = json.loads(page.evaluate("localStorage.getItem('bgd.ui.v2')"))
        ok(saved["rightW"] > 400 and saved["bottomH"] > 260, f"boyutlar kaydedildi {saved['rightW']}x{saved['bottomH']}")
        page.reload(); page.wait_for_timeout(2500)
        ok(page.get_by_test_id("right-panel").bounding_box()["width"] > 400, "yenilemeden sonra sağ panel genişliği korunur")
        page.keyboard.press("Control+j"); page.wait_for_timeout(500)
        ok(canvas_h() > h0 + 60, "alt panel kapanınca grafik otomatik genişler")
        page.keyboard.press("Control+Alt+b"); page.wait_for_timeout(500)
        ok(page.get_by_test_id("right-panel").bounding_box()["width"] < 2, "sağ panel gizlendi")
        page.keyboard.press("Control+b"); page.wait_for_timeout(300)
        ok(page.get_by_test_id("drawing-toolbar").count() == 0, "sol araç çubuğu gizlendi")
        page.screenshot(path="/tmp/pa_minimal.png")
        page.keyboard.press("Control+j"); page.keyboard.press("Control+Alt+b"); page.keyboard.press("Control+b"); page.wait_for_timeout(500)

        # --- çizim + nesne listesi iki yönlü senkron ---
        page.get_by_role("tab", name="Nesne Listesi", exact=True).click()
        box = page.locator("canvas").first.bounding_box()
        page.get_by_role("button", name="Trend Line", exact=True).click()
        page.mouse.click(box["x"] + box["width"] * .3, box["y"] + box["height"] * .5); page.mouse.click(box["x"] + box["width"] * .6, box["y"] + box["height"] * .3); page.wait_for_timeout(300)
        page.get_by_role("button", name="Horizontal Line", exact=True).click() if page.get_by_role("button", name="Horizontal Line", exact=True).count() else None
        rows = page.get_by_test_id("object-row")
        ok(rows.count() >= 1, "çizim nesne listesinde görünür")
        ok(rows.first.get_attribute("aria-selected") == "true", "yeni çizim listede seçili")
        page.mouse.click(box["x"] + box["width"] * .5, box["y"] + box["height"] * .1); page.keyboard.press("Escape"); page.wait_for_timeout(300)
        ok(rows.first.get_attribute("aria-selected") == "false", "grafikte seçim kalkınca listede de kalkar")
        rows.first.click(); page.wait_for_timeout(200)
        ok(rows.first.get_attribute("aria-selected") == "true", "listeden seçim")
        rows.first.get_by_role("button", name="Gizle").click(); page.wait_for_timeout(300)
        ok(json.loads(page.evaluate("localStorage.getItem('bgd.drawings.v1')"))["scopes"]["Binance|BTCUSDT"][0]["hidden"] is True, "listeden gizleme depoya yazıldı")
        rows.first.get_by_role("button", name="Göster").click()
        rows.first.get_by_role("button", name="Kilitle").click(); page.wait_for_timeout(300)
        ok(json.loads(page.evaluate("localStorage.getItem('bgd.drawings.v1')"))["scopes"]["Binance|BTCUSDT"][0]["locked"] is True, "listeden kilitleme")
        rows.first.dblclick(); page.wait_for_timeout(200)
        page.screenshot(path="/tmp/pa_objects.png"); print("DIALOGS", page.locator("[role=dialog]").evaluate_all("els=>els.map(e=>e.getAttribute(\"aria-label\"))"))
        page.keyboard.press("Escape"); page.wait_for_timeout(300)
        print("AFTER ESC", page.locator("[role=dialog]").count(), page.evaluate("document.activeElement.outerHTML.slice(0,100)"))
        rows.first.get_by_role("button", name="Sil").click(); page.wait_for_timeout(300)
        ok(rows.count() == 0, "listeden silme")

        # --- tema ---
        bg0 = page.evaluate("getComputedStyle(document.querySelector('[data-testid=titlebar]')).backgroundColor")
        page.get_by_role("button", name="Ayarlar", exact=True).first.click(); page.wait_for_timeout(200)
        page.get_by_test_id("theme-bgd-light").click(); page.wait_for_timeout(400)
        bg1 = page.evaluate("getComputedStyle(document.querySelector('[data-testid=titlebar]')).backgroundColor")
        ok(bg0 != bg1, f"tema tüm uygulamaya uygulanır {bg0} -> {bg1}")
        page.screenshot(path="/tmp/pa_light.png")
        page.get_by_label("Ana uygulama arka planı").evaluate("(el)=>{const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; s.call(el,'#202020'); el.dispatchEvent(new Event('input',{bubbles:true}))}")
        page.wait_for_timeout(300)
        th = json.loads(page.evaluate("localStorage.getItem('bgd.theme.v1')"))
        ok(len(th["custom"]) == 1 and th["custom"][0]["colors"]["appBg"] == "#202020", "renk değişimi özel temaya kopyalanıp kaydedildi")
        ok(page.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--bgd-bg').trim()") == "32 32 32", "CSS değişkeni canlı güncellendi")
        page.get_by_test_id("theme-midnight").click(); page.wait_for_timeout(300)
        page.screenshot(path="/tmp/pa_midnight.png")
        page.get_by_role("dialog", name="Ayarlar").get_by_role("button", name="Kapat").click()
        page.reload(); page.wait_for_timeout(2500)
        ok(json.loads(page.evaluate("localStorage.getItem('bgd.theme.v1')"))["activeId"] == "midnight", "tema yenilemeden sonra korunur")

        # --- çalışma alanı ---
        page.get_by_role("button", name="Grafik düzenleri").click()
        page.get_by_role("menuitem", name="Minimal", exact=True).click(); page.wait_for_timeout(500)
        ok(page.get_by_test_id("right-panel").bounding_box()["width"] < 2 and page.get_by_test_id("drawing-toolbar").count() == 0, "Minimal çalışma alanı uygulandı")
        page.get_by_role("button", name="Grafik düzenleri").click()
        page.get_by_role("menuitem", name="Default", exact=True).click(); page.wait_for_timeout(500)
        page.get_by_role("button", name="1W", exact=True).click(); page.wait_for_timeout(300)
        page.get_by_role("button", name="Grafik düzenleri").click()
        page.get_by_role("menuitem", name="Mevcut düzeni kaydet…").click(); page.wait_for_timeout(200)
        page.get_by_role("textbox", name="Çalışma alanını kaydet").fill("Benim Düzenim"); page.keyboard.press("Enter"); page.wait_for_timeout(300)
        ws = json.loads(page.evaluate("localStorage.getItem('bgd.workspaces.v1')"))
        ok(len(ws) == 1 and ws[0]["name"] == "Benim Düzenim" and ws[0]["timeframe"] == "1W" and ws[0]["themeId"] == "midnight", "özel çalışma alanı kaydedildi")
        page.get_by_role("button", name="1D", exact=True).click(); page.get_by_role("button", name="Grafik düzenleri").click()
        page.get_by_role("menuitem", name="Benim Düzenim", exact=True).click(); page.wait_for_timeout(500)
        ok(page.get_by_role("button", name="1W", exact=True).get_attribute("aria-pressed") == "true", "kayıtlı çalışma alanı zaman dilimini geri yükledi")

        # --- bildirim merkezi ---
        page.get_by_role("button", name="Bildirim merkezi").click(); page.wait_for_timeout(200)
        ok(page.get_by_role("dialog", name="Bildirimler").is_visible(), "bildirim merkezi açılır")
        page.screenshot(path="/tmp/pa_notif.png")
        ok(not errs, f"konsol hatası yok {errs[:3]}")
        b.close()
    print("\nBAŞARISIZ:" if fails else "\nHEPSİ GEÇTİ", fails)
    raise SystemExit(1 if fails else 0)

main()
