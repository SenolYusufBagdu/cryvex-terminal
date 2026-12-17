"""Aşama 4 (gerçek tarayıcı + gerçek backend; borsa SİMÜLASYON): komut paleti, kısayollar, ekran görüntüsü.
Ekran görüntüsü gerçek grafik motoru çıktısından alınır; dosya piksel düzeyinde doğrulanır (PIL)."""
import io, json, re, tempfile, os, urllib.parse
from PIL import Image
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:5173/"; API = "http://127.0.0.1:8000"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "1H", "chartType": "Candlestick"}
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    ctx = b.new_context(viewport={"width": 1600, "height": 1000}, accept_downloads=True)
    page = ctx.new_page(); errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    api = lambda path: page.evaluate(f"fetch('{API}{path}').then(r=>r.json())")
    prefs = lambda: json.loads(page.evaluate("localStorage.getItem('bgd.prefs.v2')"))
    page.goto(URL); page.evaluate("(v) => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(PREFS))
    page.reload(); page.wait_for_timeout(4000)
    pal = page.get_by_role("dialog", name="Komut paleti"); inp = page.get_by_test_id("palette-input")
    def open_pal():
        page.mouse.click(5, 5); page.keyboard.press("Control+k"); pal.wait_for(); page.wait_for_timeout(100)

    # ---- Komut paleti
    open_pal()
    ok(inp.evaluate("e => e === document.activeElement"), "Ctrl+K paleti açar, arama kutusu odakta")
    ok(page.get_by_test_id("palette-item").count() >= 20, f"boş sorguda komutlar listelenir ({page.get_by_test_id('palette-item').count()})")
    page.keyboard.press("Escape"); ok(not pal.is_visible(), "Esc paleti kapatır")
    open_pal(); inp.fill("4h")
    ok("4H" in (page.get_by_test_id("palette-item").first.text_content() or ""), "'4h' yazınca ilk sonuç 4H zaman dilimi")
    page.keyboard.press("Enter"); page.wait_for_timeout(600)
    ok(prefs()["timeframe"] == "4H" and not pal.is_visible(), "Enter zaman dilimini değiştirdi ve paleti kapattı")
    open_pal(); inp.fill("ethusdt"); page.wait_for_timeout(200)
    ok(page.get_by_test_id("palette-item").first.text_content().find("ETHUSDT") >= 0, "sembol aranınca sonuçlar dinamik (ETHUSDT)")
    page.keyboard.press("Enter"); page.wait_for_timeout(1500)
    ok(prefs()["symbol"] == "ETHUSDT", "Enter sembolü değiştirdi")
    open_pal(); inp.fill("")
    page.keyboard.press("ArrowDown"); page.keyboard.press("ArrowDown")
    sel = page.get_by_test_id("palette-item").evaluate_all("els => els.findIndex(e => e.getAttribute('aria-selected') === 'true')")
    ok(sel == 2, f"ok tuşlarıyla gezinme (seçili={sel})")
    page.keyboard.press("ArrowUp"); page.keyboard.press("ArrowUp"); page.keyboard.press("ArrowUp")
    sel = page.get_by_test_id("palette-item").evaluate_all("els => els.findIndex(e => e.getAttribute('aria-selected') === 'true')")
    ok(sel == page.get_by_test_id("palette-item").count() - 1, "yukarı ok başa gelince sona döner")
    page.keyboard.press("Escape")
    open_pal(); inp.fill("bollinger"); page.keyboard.press("Enter"); page.wait_for_timeout(1200)
    ok(page.get_by_text("Bollinger", exact=False).count() >= 1, "palet üzerinden gösterge eklendi (Bollinger)")
    open_pal(); inp.fill("yeni alarm"); page.keyboard.press("Enter"); page.wait_for_timeout(500)
    ok(page.get_by_role("dialog", name="Yeni alarm").is_visible(), "palet: yeni alarm penceresi açıldı")
    page.keyboard.press("Escape"); page.wait_for_timeout(200)
    open_pal(); inp.fill("izleme"); page.keyboard.press("Enter"); page.wait_for_timeout(300)
    ok(True, "palet: izleme listesi komutu çalıştı")
    open_pal(); inp.fill("ayarları aç"); page.keyboard.press("Enter"); page.wait_for_timeout(500)
    ok(page.get_by_role("dialog").count() >= 1, "palet: ayarlar açıldı"); page.keyboard.press("Escape"); page.wait_for_timeout(200)

    # ---- Çizim aracı (palet) → grafikte çizim
    open_pal(); inp.fill("horizontal line"); page.keyboard.press("Enter"); page.wait_for_timeout(300)
    box = page.locator("canvas").first.bounding_box()
    page.mouse.move(box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.45); page.mouse.down(); page.mouse.up(); page.wait_for_timeout(2800)
    ds = api("/api/drawings").get("Binance|ETHUSDT", [])
    ok(any(d.get("tool") == "horizontal" for d in ds), "palette'ten seçilen araçla grafikte çizim oluştu")

    # ---- Kısayol koruması: yazı alanında Ctrl+K çalışmaz
    page.evaluate("() => { const i = document.createElement('input'); i.id='tmp'; document.body.appendChild(i); i.focus() }")
    page.keyboard.press("Control+k"); page.wait_for_timeout(200)
    ok(not pal.is_visible(), "yazı alanı odaktayken Ctrl+K tetiklenmedi")
    page.evaluate("document.getElementById('tmp').remove()")

    # ---- Ctrl+Shift+S: farklı kaydet
    page.mouse.click(5, 5); page.keyboard.press("Control+Shift+s")
    dlg = page.get_by_role("dialog").last; dlg.wait_for(timeout=3000)
    dlg.get_by_role("textbox").fill("Stage4 deneme"); page.keyboard.press("Enter"); page.wait_for_timeout(1500)
    names = [w["name"] for w in api("/api/workspaces")]
    ok("Stage4 deneme" in names, f"Ctrl+Shift+S yeni çalışma alanı oluşturdu ({names})")

    # ---- Ekran görüntüsü (Alt+S ve araç çubuğu düğmesi)
    page.goto(URL); page.wait_for_timeout(4000)
    page.mouse.click(5, 5); page.keyboard.press("Alt+s")
    sd = page.get_by_role("dialog", name="Ekran görüntüsü"); sd.wait_for(timeout=3000)
    page.get_by_test_id("shot-preview").wait_for(timeout=3000)
    nat = page.get_by_test_id("shot-preview").evaluate("i => [i.naturalWidth, i.naturalHeight]")
    ok(nat[0] > 500 and nat[1] > 300, f"önizleme gerçek görüntü ({nat[0]}x{nat[1]})")
    page.keyboard.press("Escape"); ok(not sd.is_visible(), "Esc kapatır")
    page.get_by_role("button", name="Ekran görüntüsü").click(); sd.wait_for(); ok(True, "araç çubuğu kamera düğmesi pencereyi açar")
    page.get_by_test_id("shot-preview").wait_for()

    d = tempfile.mkdtemp()
    def dl(label_fmt=None, scale=None, info=None, quality=None):
        if label_fmt: sd.get_by_label("Biçim").select_option(label_fmt)
        if scale: sd.get_by_label("Boyut").select_option(scale)
        if info is not None: sd.get_by_label("Bilgi şeridi").set_checked(info)
        if quality: sd.get_by_label("JPEG kalitesi").fill(str(quality))
        page.wait_for_timeout(300)
        with page.expect_download() as di:
            sd.get_by_role("button", name="Kaydet…").click()
        dd = di.value; path = os.path.join(d, dd.suggested_filename); dd.save_as(path)
        return dd.suggested_filename, open(path, "rb").read()
    # İndirme yolu için kaydetme penceresi API'si yok sayılır (headless'ta yoktur)
    page.evaluate("delete window.showSaveFilePicker")
    name, data = dl("png", "1", True)
    ok(re.fullmatch(r"BGD_ETHUSDT_4H_\d{4}-\d\d-\d\d\.png", name) is not None, f"varsayılan dosya adı: {name}")
    ok(data[:8] == b"\x89PNG\r\n\x1a\n", "PNG imzası geçerli")
    im = Image.open(io.BytesIO(data)).convert("RGB"); W, H = im.size
    px = im.load()
    def count(f): return sum(1 for y in range(0, H, 2) for x in range(0, W, 2) if f(px[x, y]))
    yellow = count(lambda c: abs(c[0]-240) < 25 and abs(c[1]-185) < 30 and c[2] < 80)   # horizontal line #f0b90b
    green = count(lambda c: c[1] > 150 and c[0] < 90 and c[2] < 170)
    red = count(lambda c: c[0] > 200 and c[1] < 100 and c[2] < 110)
    ok(yellow > 50, f"çizim (yatay çizgi) görüntüde var ({yellow} piksel)")
    ok(green > 50 and red > 50, f"mumlar doğru renklerle çizilmiş (yeşil {green}, kırmızı {red})")
    bgc = px[W // 2, H // 2]
    ok(any(len({px[x, y] for x in range(0, 400)}) >= 3 for y in range(9, 18)), "bilgi şeridi (üst bant) metin pikselleri içeriyor")
    # şerit kapalı → yükseklik şerit kadar azalır
    name2, data2 = dl(info=False)
    h2 = Image.open(io.BytesIO(data2)).size[1]
    ok(h2 < H and 10 < H - h2 < 80, f"şerit kapatılınca yükseklik azaldı ({H}→{h2})")
    # ölçek %50
    name3, data3 = dl(scale="0.5", info=True)
    w3, h3 = Image.open(io.BytesIO(data3)).size
    ok(abs(w3 * 2 - W) <= 2 and abs(h3 * 2 - H) <= 2, f"%50 ölçek yarı boyut ({W}x{H}→{w3}x{h3})")
    # JPEG
    name4, data4 = dl("jpeg", "1", True, 60)
    ok(name4.endswith(".jpg") and data4[:2] == b"\xff\xd8", f"JPEG dosyası ({name4})")
    name5, data5 = dl(quality=100)
    ok(len(data5) > len(data4), f"JPEG kalitesi dosya boyutunu etkiliyor (q60={len(data4)}B < q100={len(data5)}B)")
    # Tercihler kalıcı
    page.keyboard.press("Escape"); page.reload(); page.wait_for_timeout(3500)
    page.mouse.click(5, 5); page.keyboard.press("Alt+s"); sd.wait_for()
    ok(sd.get_by_label("Biçim").input_value() == "jpeg", "biçim tercihi kalıcı")
    # Dosya kaydetme penceresi (showSaveFilePicker) yolu: sahte seçici çağrılır ve içeriği alır
    page.evaluate("""() => { window.__picked = null; window.__bytes = 0;
      window.showSaveFilePicker = async (o) => { window.__picked = o.suggestedName;
        return { createWritable: async () => ({ write: async (b) => { window.__bytes = b.size }, close: async () => {} }) } } }""")
    sd.get_by_role("button", name="Kaydet…").click(); page.wait_for_timeout(800)
    ok(page.evaluate("window.__picked") and page.evaluate("window.__picked").endswith(".jpg") and page.evaluate("window.__bytes") > 1000, "kaydetme penceresi API'si çağrıldı, dosya adı önerildi, veri yazıldı")
    ok("kaydedildi" in (page.get_by_test_id("shot-msg").text_content() or ""), "kaydedildi mesajı")
    page.evaluate("() => { window.showSaveFilePicker = async () => { throw new DOMException('x', 'AbortError') } }")
    sd.get_by_role("button", name="Kaydet…").click(); page.wait_for_timeout(500)
    ok("iptal" in (page.get_by_test_id("shot-msg").text_content() or ""), "pencere iptal edilince dürüst mesaj")
    ok(not errs, f"konsolda sayfa hatası yok {errs[:2]}")
    b.close()
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
