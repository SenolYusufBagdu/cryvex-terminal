"""Aşama 5 (gerçek tarayıcı + gerçek backend; borsa SİMÜLASYON): sekmeler + çoklu grafik düzenleri, bağlantı grupları,
pano başına gösterge/çizim, boyutlandırma, kalıcılık, istek paylaşımı."""
import io, json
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
    ctx = b.new_context(viewport={"width": 1700, "height": 1000})
    page = ctx.new_page(); errs = []; reqs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.on("request", lambda r: reqs.append(r.url))
    page.goto(URL); page.evaluate("(v) => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(PREFS))
    page.reload(); page.wait_for_timeout(3500)
    panes = page.locator("[data-testid=chart-pane]")
    tabs = page.get_by_test_id("chart-tab")
    st = lambda: json.loads(page.evaluate("localStorage.getItem('bgd.tabs.v1')"))
    syms = lambda: panes.evaluate_all("els => els.map(e => e.dataset.symbol)")
    tfs = lambda: panes.evaluate_all("els => els.map(e => e.dataset.timeframe)")
    pal = page.get_by_role("dialog", name="Komut paleti"); inp = page.get_by_test_id("palette-input")
    def cmd(text):
        page.mouse.click(5, 5); page.keyboard.press("Control+k"); pal.wait_for(); inp.fill(text); page.wait_for_timeout(150); page.keyboard.press("Enter"); page.wait_for_timeout(900)
    def focus_pane(i):
        panes.nth(i).click(position={"x": 120, "y": 260}); page.wait_for_timeout(300)

    # ---- sekme + tek grafik
    ok(tabs.count() == 1 and panes.count() == 1, "başlangıç: 1 sekme, 1 grafik (eski tercihlerden geçiş)")
    ok(tabs.first.get_attribute("data-symbol") == "BTCUSDT", "sekme sembolü gösteriyor")
    ok(page.get_by_test_id("tab-price").count() >= 1, "sekmede canlı fiyat var")
    ok(st()["tabs"][0]["panes"][0]["id"] == "main", "ilk pano kimliği 'main' (eski göstergelerle uyumlu)")
    ok(json.loads(page.evaluate("localStorage.getItem('bgd.prefs.v2')"))["symbol"] == "BTCUSDT", "etkin pano tercihleri bgd.prefs.v2'ye yansıtılıyor")

    # ---- düzenler
    page.mouse.click(5, 5); page.keyboard.press("Alt+4"); page.wait_for_timeout(2500)
    ok(panes.count() == 4 and page.get_by_test_id("chart-grid").get_attribute("data-layout") == "2x2", "Alt+4 → 2×2, 4 grafik")
    ok(len(set(tfs())) == 4, f"yeni grafikler farklı zaman dilimlerinde {tfs()}")
    ok(page.locator("[data-testid=ohlc-legend]").count() == 4, "dört grafiğin hepsi çiziliyor (OHLC başlığı)")
    page.wait_for_timeout(1500)
    ok(page.get_by_text("Mumlar yükleniyor…").count() == 0, "hiçbir grafik yüklemede takılı kalmadı")
    bb = [panes.nth(i).bounding_box() for i in range(4)]
    ok(bb[0]["x"] < bb[1]["x"] and abs(bb[0]["y"] - bb[1]["y"]) < 3 and bb[2]["y"] > bb[0]["y"] + 100, "2×2 geometri: iki sütun, iki satır")
    page.screenshot(path="/tmp/s5_2x2.png")
    for lay, n in [("3x1", 3), ("4x1", 4), ("3x2", 6), ("1x2", 2), ("2x1", 2), ("1", 1)]:
        cmd(f"Çoklu grafik: {lay}") if False else None
    for label, n in [("3×1", 3), ("4×1", 4), ("3×2", 6), ("1×2", 2), ("2×1", 2), ("Tek grafik", 1)]:
        cmd(f"Çoklu grafik: {label}")
        ok(panes.count() == n, f"palet ile düzen {label} → {n} grafik")
        if label == "1×2":
            bx = [panes.nth(i).bounding_box() for i in range(2)]
            ok(abs(bx[0]["x"] - bx[1]["x"]) < 3 and bx[1]["y"] > bx[0]["y"] + 100, "1×2 alt alta")
        if label == "4×1":
            bx = [panes.nth(i).bounding_box() for i in range(4)]
            ok(all(abs(bx[i]["y"] - bx[0]["y"]) < 3 for i in range(4)), "4×1 yan yana")
    page.keyboard.press("Escape")

    # ---- 2×2: bağlantılar
    page.mouse.click(5, 5); page.keyboard.press("Alt+4"); page.wait_for_timeout(2500)
    ok(all(panes.nth(i).get_by_test_id("link-chip").get_attribute("data-link-symbol") == "false" for i in range(4)), "varsayılan: grafikler bağımsız")
    for i in range(4):  # kullanıcı sembol bağlantısını AÇAR (varsayılan artık kapalı)
        panes.nth(i).get_by_test_id("link-chip").get_by_role("button").click(); page.get_by_role("menuitem", name="Sembol", exact=True).click(); page.wait_for_timeout(200)
    focus_pane(0)
    ok(panes.nth(0).get_attribute("data-active") == "true", "tıklanan grafik etkin")
    cmd("ETHUSDT")
    ok(set(syms()) == {"ETHUSDT"}, f"sembol bağlı: dört grafik de ETHUSDT {syms()}")
    # grafik 2'yi bağımsız yap
    focus_pane(1)
    panes.nth(1).get_by_test_id("link-chip").get_by_role("button").click(); page.get_by_role("menuitem", name="Bağımsız yap").click(); page.wait_for_timeout(300)
    ok(panes.nth(1).get_by_test_id("link-chip").get_attribute("data-link-symbol") == "false", "rozetten bağımsız yapıldı")
    focus_pane(0); cmd("SOLUSDT")
    ok(syms() == ["SOLUSDT", "ETHUSDT", "SOLUSDT", "SOLUSDT"], f"bağımsız grafik değişmedi {syms()}")
    focus_pane(1); cmd("BNBUSDT")
    ok(syms() == ["SOLUSDT", "BNBUSDT", "SOLUSDT", "SOLUSDT"], f"bağımsız grafikteki değişim diğerlerini etkilemedi {syms()}")
    # grup B
    focus_pane(2)
    panes.nth(2).get_by_test_id("link-chip").get_by_role("button").click(); page.get_by_role("menuitem", name="Grup B").click(); page.wait_for_timeout(300)
    focus_pane(0); cmd("XRPUSDT")
    ok(syms() == ["XRPUSDT", "BNBUSDT", "SOLUSDT", "XRPUSDT"], f"yalnızca aynı gruptakiler güncellendi {syms()}")
    # zaman dilimi bağı
    before = tfs(); focus_pane(0); cmd("zaman dilimi: 12H")
    after = tfs(); ok(after[0] == "12H" and after[1:] == before[1:], f"zaman dilimi bağsız: yalnızca etkin grafik değişti {after}")
    for i in (0, 3):
        panes.nth(i).get_by_test_id("link-chip").get_by_role("button").click(); page.get_by_role("menuitem", name="Zaman dilimi").click(); page.wait_for_timeout(200)
    focus_pane(3); cmd("zaman dilimi: 3H")
    ok(tfs()[0] == "3H" and tfs()[3] == "3H" and tfs()[1] == before[1], f"zaman dilimi bağı yalnızca bağlı grafikleri değiştirdi {tfs()}")

    # ---- çizim: sembol başına paylaşılır; pano başına gösterge ayrı
    focus_pane(0); cmd("horizontal line")
    bx = panes.nth(0).bounding_box(); page.mouse.move(bx["x"] + bx["width"] * 0.5, bx["y"] + bx["height"] * 0.5); page.mouse.down(); page.mouse.up(); page.wait_for_timeout(1500)
    def yellow(i):
        im = Image.open(io.BytesIO(panes.nth(i).screenshot())).convert("RGB"); px = im.load(); W, H = im.size
        isy = lambda c: abs(c[0]-240) < 25 and abs(c[1]-185) < 30 and c[2] < 80
        # çizim = uzun yatay çizgi: genişliğin en az %40'ı sarı olan satırlar (küçük sarı metinler sayılmaz)
        return sum(1 for y in range(H) if sum(1 for x in range(0, W, 2) if isy(px[x, y])) > W * 0.2)
    y0, y3, y2 = yellow(0), yellow(3), yellow(2)
    ok(y0 >= 1, f"çizim etkin grafikte (çizgi satırı {y0})")
    ok(y3 >= 1, f"aynı sembolü gösteren diğer grafikte de görünüyor (çizgi satırı {y3})")
    ok(yellow(1) == 0 and y2 == 0, "farklı sembollü grafiklerde görünmüyor")
    focus_pane(2); cmd("bollinger")
    txt = [panes.nth(i).inner_text() for i in range(4)]
    ok("Bollinger" in txt[2] and all("Bollinger" not in txt[i] for i in (0, 1, 3)), "gösterge yalnızca etkin grafikte")
    ind = json.loads(page.evaluate("localStorage.getItem('bgd.paneInd.v1')"))
    pid = st()["tabs"][0]["panes"][2]["id"]
    ok(pid in ind and len(ind[pid]) >= 1, "gösterge listesi pano kimliğiyle ayrı saklandı")

    # ---- boyutlandırma
    w0 = panes.nth(0).bounding_box()["width"]; g = page.get_by_test_id("gutter-cols-0").bounding_box()
    page.mouse.move(g["x"] + 3, g["y"] + 100); page.mouse.down(); page.mouse.move(g["x"] + 203, g["y"] + 100, steps=8); page.mouse.up(); page.wait_for_timeout(500)
    w1 = panes.nth(0).bounding_box()["width"]
    ok(w1 > w0 + 120, f"sütun sınırı sürüklenince genişlik değişti ({w0:.0f}→{w1:.0f})")
    ok(abs(st()["tabs"][0]["cols"][0] - 0.5) > 0.05, "yeni oranlar kalıcı")
    g = page.get_by_test_id("gutter-cols-0"); g.dblclick(position={"x": 3, "y": 100}); page.wait_for_timeout(400)
    ok(abs(panes.nth(0).bounding_box()["width"] - w0) < 6, "çift tıkla eşitlendi")
    page.screenshot(path="/tmp/s5_linked.png")

    # ---- kalıcılık
    page.reload(); page.wait_for_timeout(4000)
    ok(panes.count() == 4 and syms() == ["XRPUSDT", "BNBUSDT", "SOLUSDT", "XRPUSDT"], f"yeniden yüklemede düzen, semboller ve bağlantılar kalıcı {syms()}")
    ok("Bollinger" in panes.nth(2).inner_text(), "gösterge yeniden yüklemede doğru panoda")
    ok(panes.nth(1).get_by_test_id("link-chip").get_attribute("data-link-symbol") == "false", "bağımsızlık kalıcı")

    # ---- istek paylaşımı: 2×1 (1H + 4H aynı 1h kaynağı) yeniden yükleme
    page.mouse.click(5, 5); page.keyboard.press("Alt+1"); page.wait_for_timeout(500)
    cmd("BTCUSDT"); page.mouse.click(5, 5); page.keyboard.press("Alt+2"); page.wait_for_timeout(1500)
    page.evaluate("localStorage.removeItem('x')")
    n_before = len(reqs); page.reload(); page.wait_for_timeout(4500)
    one_h = [u for u in reqs[n_before:] if "/api/binance/candles?" in u and "interval=1h" in u and "symbol=BTCUSDT" in u and "end=" not in u]
    ok(panes.count() == 2 and len(one_h) == 1, f"aynı kaynak mum isteği iki grafik için tek ağ isteği ({len(one_h)})")
    sym_reqs = [u for u in reqs[n_before:] if u.endswith("/api/binance/symbols")]
    ok(len(sym_reqs) <= 1, f"sembol listesi tek sefer ({len(sym_reqs)})")

    # ---- sekmeler
    page.mouse.click(5, 5); page.keyboard.press("Alt+4"); page.wait_for_timeout(1500)
    page.get_by_role("button", name="Yeni sekme").click(); page.wait_for_timeout(1500)
    ok(tabs.count() == 2 and panes.count() == 1, "yeni sekme: tek grafik, 2 sekme")
    cmd("ETHUSDT")
    ok(tabs.nth(1).get_attribute("data-symbol") == "ETHUSDT" and tabs.nth(0).get_attribute("data-symbol") != "ETHUSDT", "sekmeler bağımsız sembol taşır")
    ok(tabs.nth(1).get_attribute("data-active") == "true", "yeni sekme etkin")
    tabs.nth(0).click(); page.wait_for_timeout(1500)
    ok(panes.count() == 4, "ilk sekmeye dönünce 2×2 düzeni geri geldi")
    ok(st()["active"] == st()["tabs"][0]["id"], "etkin sekme kalıcı yazıldı")
    tabs.nth(1).hover(); tabs.nth(1).drag_to(tabs.nth(0)); page.wait_for_timeout(500)
    ok(tabs.nth(0).get_attribute("data-symbol") == "ETHUSDT", "sekme sürüklenerek sıra değişti")
    page.keyboard.press("Control+Alt+ArrowRight"); page.wait_for_timeout(600)
    ok(tabs.nth(0).get_attribute("data-active") == "true", "Ctrl+Alt+→ sonraki sekme (sona gelince başa döner)")
    page.keyboard.press("Control+Alt+n"); page.wait_for_timeout(800); ok(tabs.count() == 3, "Ctrl+Alt+N yeni sekme")
    page.keyboard.press("Control+Alt+w"); page.wait_for_timeout(800); ok(tabs.count() == 2, "Ctrl+Alt+W sekmeyi kapattı")
    page.get_by_role("button", name="ETHUSDT sekmesini kapat").click(); page.wait_for_timeout(500)
    ok(tabs.count() == 1 and page.locator('[aria-label$="sekmesini kapat"]').count() == 0, "son sekme kapatılamaz (× yok)")

    # ---- ekran görüntüsü yalnızca etkin pano
    page.mouse.click(5, 5); page.keyboard.press("Alt+s"); sd = page.get_by_role("dialog", name="Ekran görüntüsü"); sd.wait_for(timeout=3000)
    nat = page.get_by_test_id("shot-preview").evaluate("i => [i.naturalWidth, i.naturalHeight]")
    full = page.locator("[data-testid=chart-grid]").bounding_box()
    ok(nat[0] < full["width"] * 0.8, f"ekran görüntüsü yalnızca etkin grafik ({nat[0]}px < ızgara {full['width']:.0f}px)")
    page.keyboard.press("Escape")

    # ---- dar pencere: ızgara kayar, hata yok
    page.set_viewport_size({"width": 900, "height": 700}); page.keyboard.press("Escape"); page.wait_for_timeout(800)
    page.mouse.click(5, 5); page.keyboard.press("Alt+4"); page.wait_for_timeout(1200)
    cmd("Çoklu grafik: 3×2"); page.wait_for_timeout(800)
    ok(panes.count() == 6 and all(panes.nth(i).bounding_box()["width"] >= 215 for i in range(6)), "dar pencerede en küçük grafik genişliği korunuyor")
    ok(page.get_by_test_id("chart-grid").evaluate("e => e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight"), "sığmayan düzen kaydırılabilir")
    ok(not errs, f"sayfa hatası yok {errs[:2]}")
    b.close()
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
