"""Aşama 6 uçtan uca: 13 aracın oluşturulması, sürükleme/tutamaç, özellikler, kilit/gizle/sil, geri al, kalıcılık, kapsam.
Önkoşul: fake_stack.py + vite çalışıyor. Ekran görüntüleri /tmp/draw_*.png"""
import json, sys
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick",
         "chartTheme": "dark", "upColor": "#26a69a", "downColor": "#ef5350"}
fails = []

def ok(cond, label):
    print(("OK   " if cond else "FAIL ") + label)
    if not cond: fails.append(label)

def stored(page):
    page.wait_for_timeout(500)
    raw = page.evaluate("localStorage.getItem('bgd.drawings.v1')")
    if not raw: return {}
    return json.loads(raw)["scopes"]

def drawings(page, scope="Binance|BTCUSDT"):
    return stored(page).get(scope, [])

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
        page = b.new_page(viewport={"width": 1600, "height": 1000})
        errs = []
        page.on("console", lambda m: errs.append(f"{m.type}: {m.text}") if m.type in ("error", "warning") else None)
        page.on("pageerror", lambda e: errs.append(f"PAGEERROR {e}"))
        page.on("dialog", lambda d: d.accept())
        page.goto(URL)
        page.evaluate("(v) => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(PREFS))
        page.reload(); page.wait_for_timeout(3500)
        box = page.locator("canvas").first.bounding_box()
        X = lambda f: box["x"] + box["width"] * f
        Y = lambda f: box["y"] + box["height"] * f

        def click(fx, fy, wait=150):
            page.mouse.move(X(fx), Y(fy)); page.mouse.down(); page.mouse.up(); page.wait_for_timeout(wait)

        def tool(name):
            btn = page.get_by_role("button", name=name, exact=True)
            if btn.count() == 0:  # araç açılır grubun içinde: grupların ok düğmelerini sırayla dene
                for i in range(page.locator('[role=button][aria-label$=" araçları"]').count()):
                    page.locator('[role=button][aria-label$=" araçları"]').nth(i).click()
                    if page.get_by_role("menuitem", name=__import__("re").compile("^" + name + "( Alt.*)?$")).count():
                        page.get_by_role("menuitem", name=__import__("re").compile("^" + name + "( Alt.*)?$")).click(); break
                    page.keyboard.press("Escape"); page.mouse.click(5, 5)
            else:
                btn.first.click()
            page.wait_for_timeout(100)

        # --- 13 aracın oluşturulması ---
        plan = [
            ("Trend Line", [(0.15, 0.55), (0.35, 0.40)]),
            ("Horizontal Line", [(0.5, 0.62)]),
            ("Vertical Line", [(0.45, 0.5)]),
            ("Ray", [(0.2, 0.7), (0.4, 0.6)]),
            ("Extended Line", [(0.25, 0.3), (0.45, 0.35)]),
            ("Parallel Channel", [(0.55, 0.3), (0.75, 0.25), (0.65, 0.45)]),
            ("Rectangle", [(0.6, 0.5), (0.8, 0.65)]),
            ("Fibonacci Retracement", [(0.1, 0.8), (0.3, 0.3)]),
            ("Fibonacci Extension", [(0.5, 0.75), (0.6, 0.45), (0.7, 0.6)]),
            ("Text", [(0.82, 0.35)]),
            ("Arrow", [(0.85, 0.75), (0.92, 0.6)]),
            ("Long Position", [(0.3, 0.85)]),
            ("Short Position", [(0.6, 0.2)]),
        ]
        for i, (name, pts) in enumerate(plan, 1):
            tool(name)
            for (fx, fy) in pts:
                click(fx, fy)
            if name == "Text":
                page.keyboard.press("Escape"); page.wait_for_timeout(100)  # metin penceresi açılır; kapat
                page.get_by_role("button", name="Tamam").click() if page.get_by_role("dialog", name="Çizim ayarları").count() else None
            ds = drawings(page)
            ok(len(ds) == i and ds[-1]["tool"] == {"Trend Line":"trend","Horizontal Line":"horizontal","Vertical Line":"vertical","Ray":"ray","Extended Line":"extended","Parallel Channel":"channel","Rectangle":"rect","Fibonacci Retracement":"fibRetr","Fibonacci Extension":"fibExt","Text":"text","Arrow":"arrow","Long Position":"long","Short Position":"short"}[name],
               f"{name} oluşturuldu (toplam {len(ds)})")
        page.mouse.move(X(0.5), Y(0.05)); page.wait_for_timeout(200)
        page.screenshot(path="/tmp/draw_all.png")

        # --- sürükleme (mıknatıs kapalı: piksel konumları kesin) ---
        page.keyboard.press("Escape")
        for _ in range(3):  # mıknatıs düğmesi Zayıf → Güçlü → Kapalı döngüsünde; Kapalı olana dek tıkla
            if page.get_by_role("button", name="Mıknatıs").get_attribute("data-magnet") == "off": break
            page.get_by_role("button", name="Mıknatıs").click(); page.wait_for_timeout(100)
        tool("Trend Line"); click(0.7, 0.9); click(0.9, 0.9)
        t0 = drawings(page)[-1]
        ok(len(drawings(page)) == 14, "mıknatıssız trend çizgisi eklendi")
        mx, my = X(0.8), Y(0.9)
        page.mouse.move(mx, my); page.mouse.down(); page.mouse.move(mx + 40, my + 30, steps=8); page.mouse.up(); page.wait_for_timeout(100)
        t1 = drawings(page)[-1]
        ok(t1["points"][0]["time"] != t0["points"][0]["time"] and t1["points"][1]["price"] != t0["points"][1]["price"], "gövde sürükleme noktaları taşıdı")
        d_t0 = t0["points"][1]["time"] - t0["points"][0]["time"]; d_t1 = t1["points"][1]["time"] - t1["points"][0]["time"]
        ok(abs(d_t1 - d_t0) < 1.0, f"sürüklemede çizgi uzunluğu (zaman farkı) korundu ({d_t0:.0f} -> {d_t1:.0f})")
        ok(abs((t1["points"][1]["price"] - t1["points"][0]["price"]) - (t0["points"][1]["price"] - t0["points"][0]["price"])) < 1e-6, "sürüklemede fiyat farkı korundu")
        ex, ey = X(0.9) + 40, Y(0.9) + 30
        page.mouse.move(ex, ey); page.mouse.down(); page.mouse.move(ex + 60, ey - 40, steps=8); page.mouse.up(); page.wait_for_timeout(100)
        t2 = drawings(page)[-1]
        ok(t2["points"][0] == t1["points"][0] and t2["points"][1] != t1["points"][1], "tutamaç yalnızca ilgili noktayı taşıdı")

        # --- özellikler ---
        page.get_by_label("Çizgi kalınlığı").select_option("4"); page.wait_for_timeout(100)
        page.get_by_label("Çizgi stili").select_option("dashed"); page.wait_for_timeout(100)
        d = drawings(page)[-1]
        ok(d["style"]["width"] == 4 and d["style"]["lineStyle"] == "dashed", "kalınlık ve stil değişti")
        page.get_by_label("Kilitle", exact=True).click(); page.wait_for_timeout(100)
        ok(drawings(page)[-1]["locked"] is True, "kilitlendi")
        before = drawings(page)[-1]["points"]
        lx = (X(0.7) + 40 + X(0.9) + 100) / 2; ly = (Y(0.9) + 30 + Y(0.9) - 10) / 2
        page.mouse.move(lx, ly); page.mouse.down(); page.mouse.move(lx + 80, ly + 80, steps=6); page.mouse.up(); page.wait_for_timeout(100)
        ok(drawings(page)[-1]["points"] == before, "kilitli çizim sürüklenmedi")
        page.get_by_label("Kilitle", exact=True).click(); page.wait_for_timeout(100)

        # --- ayar penceresi (çift tıklama) ---
        page.get_by_label("Çizim ayarları", exact=True).first.click() if page.get_by_role("toolbar", name="Çizim özellikleri").count() else None
        ok(page.get_by_role("dialog", name="Çizim ayarları").count() == 1, "ayar penceresi açıldı")
        page.screenshot(path="/tmp/draw_settings.png")
        page.get_by_role("button", name="Tamam").click()

        # --- gizle/göster, sil, geri al ---
        n = len(drawings(page))
        page.get_by_label("Gizle", exact=True).click(); page.wait_for_timeout(100)
        ok(sum(1 for x in drawings(page) if x["hidden"]) == 1, "çizim gizlendi")
        page.get_by_text("gizli çizim").click(); page.get_by_text("göster").first.click(); page.wait_for_timeout(100)
        ok(sum(1 for x in drawings(page) if x["hidden"]) == 0, "gizli çizim yeniden gösterildi")
        # yatay çizgiyi seç: mıknatıs çizgiyi birkaç piksel kaydırmış olabilir, bu yüzden çevresini tara
        page.keyboard.press("Escape")
        for off in (0, -5, 5, -10, 10, -15, 15):
            page.mouse.move(X(0.5), Y(0.62) + off); page.mouse.down(); page.mouse.up(); page.wait_for_timeout(100)
            if page.get_by_role("toolbar", name="Çizim özellikleri").count(): break
        page.keyboard.press("Delete"); page.wait_for_timeout(100)
        ok(len(drawings(page)) == n - 1, "Delete tuşu seçili çizimi sildi")
        page.keyboard.press("Control+z"); page.wait_for_timeout(100)
        ok(len(drawings(page)) == n, "Ctrl+Z silmeyi geri aldı")
        page.keyboard.press("Control+y"); page.wait_for_timeout(100)
        ok(len(drawings(page)) == n - 1, "Ctrl+Y yineledi")
        page.keyboard.press("Control+z"); page.wait_for_timeout(100)

        # --- kalıcılık, kapsam, zaman dilimi ---
        page.reload(); page.wait_for_timeout(3500)
        page.screenshot(path="/tmp/draw_reload.png")
        ok(len(drawings(page)) == n, "yeniden yüklemeden sonra çizimler duruyor")
        for tf in ("1D", "1H", "7H"):
            page.get_by_role("button", name=tf, exact=True).click(); page.wait_for_timeout(2500)
        page.screenshot(path="/tmp/draw_7h.png")
        page.get_by_role("button", name="ETHUSDT").first.click(); page.wait_for_timeout(2500)
        page.screenshot(path="/tmp/draw_eth.png")
        ok(page.get_by_text("gizli çizim").count() == 0, "başka sembolde BTC çizimleri görünmüyor")
        ok(len(drawings(page)) == n, "BTC çizimleri depoda korunuyor")
        page.get_by_role("button", name="BTCUSDT").first.click(); page.wait_for_timeout(2500)
        ok(page.get_by_role("button", name="Tüm çizimleri sil").is_enabled(), "BTC'ye dönünce çizimler geri geldi")

        # --- dışa aktarma ---
        with page.expect_download() as dl:
            page.get_by_role("button", name="Çizimleri dışa aktar").click()
        ok(dl.value.suggested_filename.startswith("bgd-cizimler-"), "dışa aktarma dosyası indi")

        print("Konsol:", errs[:8])
        if errs: fails.append("konsol")
        b.close()
    print("SONUÇ:", "BAŞARISIZ -> " + ", ".join(fails) if fails else "TÜMÜ BAŞARILI")
    sys.exit(1 if fails else 0)
main()
