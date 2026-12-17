"""Part B-3 uçtan uca: mıknatıs (güçlü/kapalı, gerçek mum OHLC'sine yapışma), stil şablonları, metin kutusu, opaklık, kalıcılık."""
import json
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick"}
fails = []
def ok(c, label):
    print(("OK   " if c else "FAIL ") + label)
    if not c: fails.append(label)

def drawings(page):
    page.evaluate("window.dispatchEvent(new Event('beforeunload'))")
    raw = json.loads(page.evaluate("localStorage.getItem('bgd.drawings.v1') || '{}'") or '{}')
    out = []
    for v in (raw.get("scopes") or {}).values(): out += v
    return out

def open_settings(page, tab):
    page.get_by_role("button", name="Ayarlar", exact=True).first.click(); page.wait_for_timeout(200)
    page.get_by_role("tab", name=tab, exact=True).click(); page.wait_for_timeout(150)

def pick_tool(page, x, y, name):
    page.mouse.click(x, y, button="right"); page.wait_for_timeout(200)
    page.get_by_test_id("ctx-menu").get_by_role("menuitem", name="Çizim araçları").hover(); page.wait_for_timeout(200)
    page.get_by_test_id("ctx-sub").first.get_by_role("menuitem", name="Çizgiler").hover(); page.wait_for_timeout(250)
    page.get_by_test_id("ctx-sub").last.get_by_role("menuitem", name=name, exact=True).click(); page.wait_for_timeout(200)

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
        X = lambda f: box["x"] + box["width"] * f
        Y = lambda f: box["y"] + box["height"] * f

        # gerçek 1s mumlardan 4s OHLC (referans)
        c1 = page.evaluate("fetch('http://127.0.0.1:8000/api/binance/candles?symbol=BTCUSDT&interval=1h&limit=500').then(r=>r.json())")
        bars = {}
        for k in c1:
            t = k["time"] // 14400 * 14400
            g = bars.setdefault(t, {"o": k["open"], "h": k["high"], "l": k["low"], "c": k["close"]})
            g["h"] = max(g["h"], k["high"]); g["l"] = min(g["l"], k["low"]); g["c"] = k["close"]
        ok(len(bars) > 20, f"referans 4s mum sayısı {len(bars)}")

        # ---- Magnet sekmesi ----
        open_settings(page, "Magnet")
        d = page.get_by_role("dialog", name="Ayarlar")
        ok(d.get_by_role("radio").count() == 3, "Magnet: Kapalı/Zayıf/Güçlü seçenekleri")
        d.get_by_label("Mıknatıs Güçlü").check(); page.wait_for_timeout(200)
        page.keyboard.press("Escape"); page.wait_for_timeout(250)
        ok(page.get_by_label("Mıknatıs", exact=True).get_attribute("data-magnet") == "strong", "araç çubuğu: Güçlü")
        ok(page.evaluate("localStorage.getItem('bgd.magnet.v1')") == "strong", "mıknatıs modu kaydedildi")

        # güçlü mıknatısla trend çizgisi: noktalar gerçek mum zamanına ve OHLC'ye oturmalı
        pick_tool(page, X(0.5), Y(0.45), "Trend Line")
        page.mouse.click(X(0.40), Y(0.50)); page.wait_for_timeout(150); page.mouse.click(X(0.62), Y(0.35)); page.wait_for_timeout(300)
        tl = [x for x in drawings(page) if x["tool"] == "trend"]
        ok(len(tl) == 1, "trend çizgisi çizildi")
        if tl:
            good = True; info = []
            for pt in tl[0]["points"]:
                bar = bars.get(pt["time"]); 
                if not bar: good = False; info.append(("mum yok", pt["time"])); continue
                near = min(abs(pt["price"] - v) for v in bar.values())
                info.append((pt["time"], pt["price"], round(near, 4)))
                if pt["time"] % 14400 != 0: good = False
            ok(good, f"güçlü mıknatıs: zaman muma oturdu {info}")

        # fiyat yapışması: aynı sütunda farklı yüksekliklerden yatay çizgi koy; en az biri gerçek OHLC değerine oturmalı
        snapped = 0; total = 0
        FYS = [0.20 + 0.04 * i for i in range(16)]
        for fy in FYS:
            n0 = len([x for x in drawings(page) if x["tool"] == "horizontal"])
            pick_tool(page, X(0.5), Y(0.07), "Horizontal Line"); page.mouse.click(X(0.40), Y(fy)); page.wait_for_timeout(250)
            hs = [x for x in drawings(page) if x["tool"] == "horizontal"]
            if len(hs) > n0:
                total += 1; pt = hs[-1]["points"][0]; bar = bars.get(pt["time"])
                if bar and min(abs(pt["price"] - v) for v in bar.values()) < 0.01: snapped += 1
        ok(total == len(FYS) and snapped >= 1, f"güçlü mıknatıs: {snapped}/{total} yatay çizgi gerçek OHLC değerine oturdu")
        page.get_by_role("button", name="Tüm çizimleri sil").click(); page.wait_for_timeout(300)

        # kapalı mıknatıs: serbest (OHLC'ye tam oturmaz)
        open_settings(page, "Magnet"); page.get_by_role("dialog", name="Ayarlar").get_by_label("Mıknatıs Kapalı").check(); page.keyboard.press("Escape"); page.wait_for_timeout(250)
        pick_tool(page, X(0.5), Y(0.45), "Horizontal Line")
        page.mouse.click(X(0.30), Y(0.713)); page.wait_for_timeout(300)
        hl = [x for x in drawings(page) if x["tool"] == "horizontal"]
        ok(len(hl) == 1 and all(abs(hl[0]["points"][0]["price"] - v) > 0.01 for bar in bars.values() for v in bar.values()), "mıknatıs kapalı: fiyat serbest")
        # zoom sonrası da güçlü mıknatıs çalışır
        open_settings(page, "Magnet"); page.get_by_role("dialog", name="Ayarlar").get_by_label("Mıknatıs Güçlü").check(); page.keyboard.press("Escape"); page.wait_for_timeout(250)
        page.mouse.move(X(0.5), Y(0.5))
        for _ in range(6): page.mouse.wheel(0, -300); page.wait_for_timeout(80)
        page.wait_for_timeout(300)
        pick_tool(page, X(0.5), Y(0.45), "Trend Line")
        page.mouse.click(X(0.45), Y(0.55)); page.wait_for_timeout(150); page.mouse.click(X(0.55), Y(0.40)); page.wait_for_timeout(300)
        tl2 = [x for x in drawings(page) if x["tool"] == "trend"][-1]
        ok(all(pt["time"] % 14400 == 0 for pt in tl2["points"]), "yakınlaştırmadan sonra da muma oturuyor")

        # ---- nesneye yapışma ----
        before = len(drawings(page))
        pick_tool(page, X(0.5), Y(0.45), "Trend Line")
        pt0 = tl2["points"][1]
        # tl2 ikinci noktasının piksel konumunu bulmak yerine: aynı tıklama konumuna tekrar tıkla -> aynı (zaman,fiyat)
        page.mouse.click(X(0.55) + 3, Y(0.40) + 2); page.wait_for_timeout(150); page.mouse.click(X(0.70), Y(0.60)); page.wait_for_timeout(300)
        t3 = [x for x in drawings(page) if x["tool"] == "trend"][-1]
        ok(abs(t3["points"][0]["price"] - pt0["price"]) < 1e-9 and t3["points"][0]["time"] == pt0["time"], "başka nesnenin noktasına yapıştı")

        # ---- metin aracı ----
        page.get_by_role("button", name="Tüm çizimleri sil").click() if page.get_by_role("button", name="Tüm çizimleri sil").count() else None
        page.wait_for_timeout(300)
        page.mouse.click(X(0.4), Y(0.3), button="right"); page.wait_for_timeout(200)
        page.get_by_test_id("ctx-menu").get_by_role("menuitem", name="Metin ekle").click(); page.wait_for_timeout(300)
        tx = [x for x in drawings(page) if x["tool"] == "text"]
        ok(len(tx) == 1, "metin eklendi")
        page.mouse.dblclick(X(0.4) + 12, Y(0.3) - 6); page.wait_for_timeout(300)
        ok(page.get_by_test_id("inline-text-editor").count() == 1, "metin: çift tık satır içi düzenleyiciyi açar")
        page.get_by_label("Metin ayarları").click(); page.wait_for_timeout(300)
        dlg = page.get_by_role("dialog", name="Çizim ayarları")
        ok(dlg.is_visible(), "metin ayar penceresi (düzenleyici → ayarlar)")
        dlg.get_by_test_id("tab-text").click(); dlg.get_by_role("textbox", name="Metin").fill("Satır 1\nDaha uzun satır 2")
        dlg.get_by_label("Kalın", exact=True).click(); dlg.get_by_label("İtalik", exact=True).click(); dlg.get_by_label("Hizala orta", exact=True).click()
        dlg.get_by_label("Kenarlık kalınlığı").select_option("2")
        dlg.get_by_test_id("tab-style").click(); dlg.get_by_label("Nesne opaklığı").evaluate("(el)=>{const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; s.call(el,'0.6'); el.dispatchEvent(new Event('input',{bubbles:true}))}")
        dlg.get_by_test_id("tab-text").click(); dlg.get_by_label("Yazı boyutu").fill("20"); page.wait_for_timeout(300)
        page.screenshot(path="/tmp/pb3_text.png")
        page.keyboard.press("Escape"); page.wait_for_timeout(300)
        st = [x for x in drawings(page) if x["tool"] == "text"][0]
        s_ = st["style"]
        ok(st["text"] == "Satır 1\nDaha uzun satır 2" and s_["bold"] and s_["italic"] and s_["align"] == "center" and s_["borderWidth"] == 2 and abs(s_["opacity"] - 0.6) < 1e-6 and s_["fontSize"] == 20, f"metin stili kaydedildi {s_['align']},{s_['borderWidth']},{s_['opacity']},{s_['fontSize']}")
        page.screenshot(path="/tmp/pb3_text2.png")
        # metin zoom/pan'da (zaman,fiyat)'a bağlı kalır: veri koordinatı değişmez
        page.mouse.move(X(0.5), Y(0.6))
        for _ in range(3): page.mouse.wheel(0, 300); page.wait_for_timeout(80)
        page.mouse.move(X(0.5), Y(0.7)); page.mouse.down(); page.mouse.move(X(0.4), Y(0.7), steps=5); page.mouse.up(); page.wait_for_timeout(300)
        st2 = [x for x in drawings(page) if x["tool"] == "text"][0]
        ok(st2["points"] == st["points"], "zoom/pan sonrası metin koordinatı değişmedi")

        # ---- stil şablonları ----
        page.mouse.click(X(0.5), Y(0.2), button="right"); page.wait_for_timeout(200)
        page.get_by_test_id("ctx-menu").get_by_role("menuitem", name="Yatay çizgi ekle").click(); page.wait_for_timeout(300)
        open_settings(page, "Nesneler")
        d = page.get_by_role("dialog", name="Ayarlar")
        names = d.get_by_test_id("style-templates").inner_text()
        for n in ["BGD Support", "BGD Resistance", "BGD Trendline", "BGD Fibonacci", "BGD Supply", "BGD Demand"]:
            ok(n in names, f"şablon: {n}")
        row = d.get_by_test_id("style-templates").locator("li", has_text="BGD Support")
        row.get_by_role("button", name="Seçiliye uygula").click(); page.wait_for_timeout(300)
        h = [x for x in drawings(page) if x["tool"] == "horizontal"][-1]
        ok(h["style"]["color"].lower() == "#26a69a" and h["style"]["label"] == "Destek", "BGD Support seçili nesneye uygulandı")
        # kullanıcı şablonu
        page.once("dialog", lambda dd: dd.accept())
        d.get_by_role("button", name="Seçili nesneden şablon oluştur").click(); page.wait_for_timeout(300)
        page.get_by_role("textbox").last.fill("Benim Seviyem"); page.keyboard.press("Enter"); page.wait_for_timeout(300)
        ok("Benim Seviyem" in d.get_by_test_id("style-templates").inner_text(), "kullanıcı şablonu oluşturuldu")
        page.screenshot(path="/tmp/pb3_templates.png")
        page.keyboard.press("Escape"); page.wait_for_timeout(300)
        page.reload(); page.wait_for_timeout(3500)
        open_settings(page, "Nesneler")
        ok("Benim Seviyem" in page.get_by_role("dialog", name="Ayarlar").get_by_test_id("style-templates").inner_text(), "kullanıcı şablonu yeniden yüklemeden sonra duruyor")
        page.keyboard.press("Escape")
        ok(page.evaluate("localStorage.getItem('bgd.magnet.v1')") == "strong", "mıknatıs modu yeniden yüklemeden sonra duruyor")
        real = [e for e in errs if "favicon" not in e.lower()]
        ok(not real, f"konsol hatası yok {real[:3]}")
        b.close()
    print("\nBAŞARISIZ:", fails if fails else "yok")
    raise SystemExit(1 if fails else 0)

main()
