"""Part B-1 uçtan uca: mum renkleri, Bid/Ask çizgileri (gerçek ticker alanı), saat dilimi, şablonlar, kalıcılık."""
import io, json, re
from datetime import datetime, timedelta
from PIL import Image
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick"}
fails = []
def ok(c, label):
    print(("OK   " if c else "FAIL ") + label)
    if not c: fails.append(label)

def setcolor(page, label, hexv):
    page.get_by_label(label, exact=True).evaluate("(el,v)=>{const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; s.call(el,v); el.dispatchEvent(new Event('input',{bubbles:true}))}", hexv)

def pixels(page, rgb, tol=6):
    """Grafik kanvasındaki (kenar boşlukları hariç) verilen renge yakın piksellerin satır dizisi."""
    box = page.locator("canvas").first.bounding_box()
    im = Image.open(io.BytesIO(page.screenshot(clip={"x": box["x"], "y": box["y"], "width": box["width"], "height": box["height"]}))).convert("RGB")
    w, h = im.size; px = im.load(); rows = {}
    for y in range(h):
        for x in range(0, w, 2):
            r, g, b = px[x, y]
            if abs(r - rgb[0]) <= tol and abs(g - rgb[1]) <= tol and abs(b - rgb[2]) <= tol:
                rows[y] = rows.get(y, 0) + 1
    return rows

def legend_time(page):
    page.mouse.move(800, 5); page.wait_for_timeout(500)
    t = page.get_by_test_id("ohlc-legend").inner_text()
    m = re.search(r"(\d{4}-\d\d-\d\d \d\d:\d\d)\s+(UTC[+-]?[\d:]*)", t)
    return (datetime.strptime(m.group(1), "%Y-%m-%d %H:%M"), m.group(2)) if m else (None, None)

def dlg(page): return page.get_by_role("dialog", name="Ayarlar")

def open_settings(page, tab):
    page.get_by_role("button", name="Ayarlar", exact=True).first.click(); page.wait_for_timeout(200)
    page.get_by_role("tab", name=tab, exact=True).click(); page.wait_for_timeout(150)

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
        page = b.new_page(viewport={"width": 1600, "height": 950})
        errs = []
        page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.on("dialog", lambda d: d.accept("Şablon A") if d.type == "prompt" else d.accept())
        page.goto(URL)
        page.evaluate("(v) => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(PREFS))
        page.reload(); page.wait_for_timeout(3500)

        open_settings(page, "Görünüm")
        tabs = page.get_by_role("tab").all_inner_texts()
        for t in ["Görünüm", "Grafik", "Mumlar", "Fiyat Skalası", "Zaman Skalası", "Bid / Ask", "Saat Dilimi", "Şablonlar"]:
            ok(t in tabs, f"ayar sekmesi: {t}")

        # ---- mum renkleri ----
        page.get_by_role("tab", name="Mumlar", exact=True).click()
        for lab, col in [("Yükseliş mumu gövdesi", "#ff00ff"), ("Yükseliş mumu kenarlığı", "#ff00ff"), ("Yükseliş mumu fitili", "#ff00ff"),
                         ("Düşüş mumu gövdesi", "#00ffff"), ("Düşüş mumu kenarlığı", "#00ffff"), ("Düşüş mumu fitili", "#00ffff")]:
            setcolor(page, lab, col)
        page.wait_for_timeout(500)
        page.screenshot(path="/tmp/pb1_candles.png")
        page.keyboard.press("Escape"); page.wait_for_timeout(300)
        bull, bear = pixels(page, (255, 0, 255)), pixels(page, (0, 255, 255))
        ok(sum(bull.values()) > 200 and sum(bear.values()) > 200, f"mum renkleri grafikte uygulandı (yükseliş {sum(bull.values())}px, düşüş {sum(bear.values())}px)")
        th = json.loads(page.evaluate("localStorage.getItem('bgd.theme.v1')"))
        ok(th["custom"][0]["colors"]["bullBody"].lower() == "#ff00ff", "mum rengi özel temaya kaydedildi")
        # fitil/kenarlık kapat -> gövde dışı çizim azalır
        open_settings(page, "Mumlar")
        dlg(page).get_by_label("Grafik türü").select_option("Hollow Candles"); page.wait_for_timeout(300)
        ok(dlg(page).get_by_label("Grafik türü").input_value() == "Hollow Candles", "grafik türü ayarlardan değişti")
        dlg(page).get_by_label("Grafik türü").select_option("Candlestick")
        page.keyboard.press("Escape"); page.wait_for_timeout(300)

        # ---- Bid/Ask ----
        open_settings(page, "Bid / Ask")
        setcolor(page, "Bid çizgisi", "#ff8800"); setcolor(page, "Ask çizgisi", "#88ff00")
        page.get_by_label("Çizgi stili").select_option("solid"); page.get_by_label("Çizgi kalınlığı").select_option("2")
        page.wait_for_timeout(300); page.keyboard.press("Escape"); page.wait_for_timeout(300)
        before = sum(pixels(page, (255, 136, 0)).values())
        open_settings(page, "Bid / Ask")
        page.get_by_label("Bid çizgisini göster").check() if False else page.get_by_text("Bid çizgisini göster").click()
        page.get_by_text("Ask çizgisini göster").click(); page.wait_for_timeout(1500); page.keyboard.press("Escape"); page.wait_for_timeout(500)
        bid, ask = pixels(page, (255, 136, 0)), pixels(page, (136, 255, 0))
        ok(sum(bid.values()) > 150 and sum(ask.values()) > 150, f"Bid ve Ask çizgileri çizildi (bid {sum(bid.values())}px, ask {sum(ask.values())}px; önce {before})")
        yb = max(bid, key=bid.get); ya = max(ask, key=ask.get)
        ok(ya < yb, f"Ask çizgisi Bid'in üstünde (ask y={ya}, bid y={yb})")
        page.screenshot(path="/tmp/pb1_bidask.png")
        # Coinbase: ticker'da best_bid/best_ask gelmiyorsa -> çizgi YOK (fake akışta BTC-USD) ve açıklama gösterilir (uydurma yok)
        page.get_by_role("combobox").first.select_option(label="Coinbase"); page.wait_for_timeout(3500)
        ok(page.get_by_text("Bid/Ask verisi bekleniyor").count() >= 1, "Coinbase'de bid/ask yoksa açıklayıcı uyarı gösterilir")
        ok(sum(pixels(page, (255, 136, 0)).values()) < 20, "Coinbase'de uydurma bid çizgisi çizilmedi")
        page.get_by_role("combobox").first.select_option(label="Binance"); page.wait_for_timeout(3000)

        # ---- saat dilimi ----
        t_utc, lab_utc = legend_time(page)
        ok(t_utc is not None and lab_utc == "UTC", f"varsayılan UTC: {t_utc} {lab_utc}")
        open_settings(page, "Saat Dilimi")
        page.get_by_label("Europe/Istanbul", exact=False).first.check() if False else page.get_by_text("Europe/Istanbul").first.click()
        page.wait_for_timeout(500); page.keyboard.press("Escape"); page.wait_for_timeout(500)
        t_ist, lab_ist = legend_time(page)
        open_settings(page, "Saat Dilimi"); page.get_by_text("UTC", exact=True).first.click(); page.wait_for_timeout(400); page.keyboard.press("Escape"); page.wait_for_timeout(400)
        t_utc2, lab_utc2 = legend_time(page)
        open_settings(page, "Saat Dilimi"); page.get_by_text("Europe/Istanbul").first.click(); page.wait_for_timeout(400); page.keyboard.press("Escape"); page.wait_for_timeout(400)
        ok(lab_ist == "UTC+3" and lab_utc2 == "UTC" and t_ist - t_utc2 == timedelta(hours=3), f"İstanbul: aynı mum +3 saat gösterilir ({t_utc2} UTC -> {t_ist} {lab_ist}); veri UTC kalır")
        ok("Europe/Istanbul" in page.locator("footer, [data-testid=statusbar]").first.inner_text() or "UTC+3" in page.get_by_text("Zaman:").first.inner_text(), "durum çubuğu saat dilimini gösterir")
        # 1D: tarih UTC gününe göre
        page.get_by_role("button", name="1D", exact=True).click(); page.wait_for_timeout(2500)
        txt = page.get_by_test_id("ohlc-legend").inner_text()
        ok(re.search(r"\d{4}-\d\d-\d\d UTC", txt) is not None, "günlük mumda tarih UTC gününe göre")
        page.get_by_role("button", name="4H", exact=True).click(); page.wait_for_timeout(2000)
        page.screenshot(path="/tmp/pb1_tz.png")

        # ---- grafik / ölçek ayarları ----
        open_settings(page, "Grafik")
        page.get_by_text("Yatay grid çizgileri").click(); page.get_by_text("Dikey grid çizgileri").click(); page.wait_for_timeout(300)
        s = json.loads(page.evaluate("localStorage.getItem('bgd.chart.v1')"))
        ok(s["grid"] == {"vert": False, "horz": False} and s["timezone"] == "Europe/Istanbul", "grafik ayarları kaydedildi")
        page.get_by_role("tab", name="Fiyat Skalası", exact=True).click()
        page.get_by_label("Ölçek türü").select_option("log"); page.wait_for_timeout(400)
        page.keyboard.press("Escape"); page.wait_for_timeout(300)
        ok(sum(pixels(page, (255, 0, 255)).values()) > 100, "log ölçekte mumlar görünür")
        page.screenshot(path="/tmp/pb1_log.png")

        # ---- şablon ----
        open_settings(page, "Şablonlar")
        page.get_by_label("Şablon adı").fill("Şablon A"); page.get_by_role("button", name="Mevcut grafiği kaydet").click(); page.wait_for_timeout(300)
        ts = json.loads(page.evaluate("localStorage.getItem('bgd.chartTemplates.v1')"))
        ok(len(ts) == 1 and ts[0]["candleColors"]["bullBody"].lower() == "#ff00ff" and ts[0]["settings"]["priceScale"]["mode"] == "log" and "timezone" not in ts[0]["settings"], "şablon kaydedildi (renkler + ayarlar)")
        page.get_by_role("tab", name="Fiyat Skalası", exact=True).click(); page.get_by_label("Ölçek türü").select_option("normal")
        page.get_by_role("tab", name="Mumlar", exact=True).click(); setcolor(page, "Yükseliş mumu gövdesi", "#123456")
        page.get_by_role("tab", name="Şablonlar", exact=True).click()
        page.get_by_role("button", name="Uygula").click(); page.wait_for_timeout(500)
        s = json.loads(page.evaluate("localStorage.getItem('bgd.chart.v1')")); th = json.loads(page.evaluate("localStorage.getItem('bgd.theme.v1')"))
        act = [t for t in th["custom"] if t["id"] == th["activeId"]][0]
        ok(s["priceScale"]["mode"] == "log" and act["colors"]["bullBody"].lower() == "#ff00ff", "şablon uygulandı (ölçek ve renk geri geldi)")
        page.keyboard.press("Escape")

        # ---- kalıcılık ----
        page.reload(); page.wait_for_timeout(3500)
        s2 = json.loads(page.evaluate("localStorage.getItem('bgd.chart.v1')"))
        ok(s2 == s, "ayarlar yeniden yüklemede korundu")
        t2, l2 = legend_time(page)
        ok(l2 == "UTC+3", "saat dilimi yeniden yüklemede korundu")
        ok(not errs, f"konsol hatası yok {errs[:3]}")
        b.close()
    print("\nBAŞARISIZ:" if fails else "\nHEPSİ GEÇTİ", fails)
    raise SystemExit(1 if fails else 0)
main()
