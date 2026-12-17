"""Düzeltme 1-2: çizim ayar paneli (sekmeli, türe özel), metin kutusu, kalıcı stil, varsayılan/şablon/örnek ayrımı."""
import json, time, urllib.request
from playwright.sync_api import sync_playwright
from PIL import Image
URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick"}
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)
SET = "(e,v)=>{const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;s.call(e,v);e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}"

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    page = b.new_page(viewport={"width": 1600, "height": 1000}); errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.add_init_script("delete window.showSaveFilePicker")
    def boot():
        page.goto(URL); page.evaluate("(v)=>{localStorage.clear();localStorage.setItem('bgd.prefs.v2',v)}", json.dumps(PREFS))
        page.reload(); page.wait_for_timeout(3500)
    boot()
    box = page.locator("canvas").first.bounding_box()
    X = lambda f: box["x"] + box["width"] * f; Y = lambda f: box["y"] + box["height"] * f
    def click(fx, fy, w=200): page.mouse.move(X(fx), Y(fy)); page.mouse.down(); page.mouse.up(); page.wait_for_timeout(w)
    def drawings():
        page.wait_for_timeout(700)
        raw = page.evaluate("localStorage.getItem('bgd.drawings.v1')")
        return json.loads(raw)["scopes"].get("Binance|BTCUSDT", []) if raw else []
    import re
    def tool(name):
        btn = page.get_by_role("button", name=name, exact=True)
        if btn.count() == 0:
            for i in range(page.locator('[role=button][aria-label$=" araçları"]').count()):
                page.locator('[role=button][aria-label$=" araçları"]').nth(i).click()
                it = page.get_by_role("menuitem", name=re.compile("^" + name + "( Alt.*)?$"))
                if it.count(): it.click(); break
                page.keyboard.press("Escape"); page.mouse.click(5, 5)
        else: btn.first.click()
        page.wait_for_timeout(100)
    def setc(loc, v): loc.evaluate(SET, v)
    dlg = lambda: page.get_by_role("dialog", name="Çizim ayarları")

    # ---------- Dikdörtgen: ayar → bırak → yeniden seç ----------
    tool("Rectangle"); click(0.2, 0.25); click(0.4, 0.45)
    d0 = drawings()[0]; ok(d0["tool"] == "rect", "dikdörtgen çizildi")
    page.mouse.dblclick(X(0.2), Y(0.35)); page.wait_for_timeout(400)
    ok(dlg().count() == 1, "çift tıkla ayar paneli açıldı")
    ok(page.get_by_test_id("autosave-note").is_visible(), "'otomatik kaydedilir' notu görünür")
    ok(all(page.get_by_test_id(f"tab-{k}").count() == 1 for k in ["style", "text", "coords", "vis"]), "4 sekme: Stil / Metin / Koordinatlar / Görünürlük")
    setc(dlg().get_by_label("Renk", exact=True), "#808080")
    setc(dlg().get_by_label("Dolgu rengi"), "#aa00aa")
    setc(dlg().get_by_label("Dolgu opaklığı"), "0.4")
    dlg().get_by_label("Kalınlık").select_option("4"); dlg().get_by_label("Çizgi tipi").select_option("dashed")
    setc(dlg().get_by_label("Nesne opaklığı"), "0.8")
    ok(dlg().get_by_label("Sola uzat").count() == 0, "dikdörtgende 'uzat' seçeneği gösterilmiyor")
    ok(dlg().get_by_label("Seviye değeri").count() == 0, "dikdörtgende Fibonacci seviyeleri yok")
    page.get_by_role("button", name="Tamam").click(); page.wait_for_timeout(300)
    want = {"color": "#808080", "fillColor": "#aa00aa", "fill": 0.4, "width": 4, "lineStyle": "dashed", "opacity": 0.8}
    def chk(tag):
        s = drawings()[0]["style"]; ok(all(abs(s[k] - v) < 1e-9 if isinstance(v, float) else s[k] == v for k, v in want.items()), f"{tag}: stil korundu {({k: s[k] for k in want})}")
    chk("değişiklik sonrası")
    click(0.8, 0.8); click(0.2, 0.35); chk("bırak + yeniden seç")
    page.mouse.dblclick(X(0.2), Y(0.35)); page.wait_for_timeout(400)
    ok(dlg().get_by_label("Renk", exact=True).input_value() == "#808080" and dlg().get_by_label("Dolgu rengi").input_value() == "#aa00aa", "yeniden açılan panel kaydedilen renkleri gösteriyor (maviye dönmüyor)")
    ok(dlg().get_by_label("Kalınlık").input_value() == "4" and dlg().get_by_label("Çizgi tipi").input_value() == "dashed", "panel kalınlık/çizgi tipini koruyor")
    page.keyboard.press("Escape"); page.wait_for_timeout(200)
    for tf in ["1H", "1D", "4H"]: page.get_by_role("button", name=tf, exact=True).first.click(); page.wait_for_timeout(1200)
    chk("zaman dilimi değişimi sonrası")
    page.keyboard.press("Control+k"); page.get_by_test_id("palette-input").fill("ethusdt"); page.keyboard.press("Enter"); page.wait_for_timeout(2500)
    page.keyboard.press("Control+k"); page.get_by_test_id("palette-input").fill("btcusdt"); page.keyboard.press("Enter"); page.wait_for_timeout(2500)
    chk("sembol değişip dönünce")
    page.reload(); page.wait_for_timeout(3500); chk("uygulama yeniden açılınca (yerel)")
    page.wait_for_timeout(4000)
    page.evaluate("localStorage.removeItem('bgd.drawings.v1')"); page.reload(); page.wait_for_timeout(5000); chk("yerel veri silinip sunucudan geri yükleme")

    # ---------- Varsayılan yap: yeni nesne, eski nesne ve şablon bağımsızlığı ----------
    box = page.locator("canvas").first.bounding_box()
    page.mouse.dblclick(X(0.2), Y(0.35)); page.wait_for_timeout(400)
    tpl_before = page.evaluate("localStorage.getItem('bgd.styleTemplates.v1')")
    page.get_by_test_id("set-default").click(); ok("varsayılanı kaydedildi" in page.get_by_test_id("default-msg").text_content(), "'Varsayılan yap' onaylandı")
    page.keyboard.press("Escape"); page.wait_for_timeout(200)
    tool("Rectangle"); click(0.55, 0.25); click(0.75, 0.45); page.keyboard.press("Escape")
    ds = drawings(); ok(len(ds) == 2 and ds[1]["style"]["color"] == "#808080" and ds[1]["style"]["fillColor"] == "#aa00aa", "yeni dikdörtgen kayıtlı varsayılanla başladı (mavi değil)")
    page.mouse.dblclick(X(0.55), Y(0.35)); page.wait_for_timeout(300)
    setc(dlg().get_by_label("Renk", exact=True), "#00ff00"); page.keyboard.press("Escape"); page.wait_for_timeout(300)
    ds = drawings(); ok(ds[1]["style"]["color"] == "#00ff00" and ds[0]["style"]["color"] == "#808080", "ikinci nesneyi düzenlemek birinciyi değiştirmedi")
    ok(json.loads(page.evaluate("localStorage.getItem('bgd.drawDefaults.v1')"))["rect"]["color"] == "#808080", "nesne düzenlemek varsayılanı değiştirmedi")
    ok(page.evaluate("localStorage.getItem('bgd.styleTemplates.v1')") == tpl_before, "stil şablonları değişmedi")

    # ---------- Yatay çizgi / trend / metin: türe özel seçenekler ----------
    tool("Horizontal Line"); click(0.5, 0.7); page.keyboard.press("Escape")
    page.mouse.dblclick(X(0.5), Y(0.7)); page.wait_for_timeout(300)
    ok(dlg().get_by_label("Dolgu rengi").count() == 0 and dlg().get_by_label("Sola uzat").count() == 0, "yatay çizgide dolgu ve uzatma seçeneği yok")
    ok(dlg().get_by_label("Kalınlık").count() == 1 and dlg().get_by_label("Çizgi tipi").count() == 1, "yatay çizgide kalınlık ve çizgi tipi var")
    page.keyboard.press("Escape"); page.wait_for_timeout(200)
    tool("Trend Line"); click(0.15, 0.6); click(0.35, 0.5); page.keyboard.press("Escape")
    page.mouse.dblclick(X(0.25), Y(0.55)); page.wait_for_timeout(300)
    ok(dlg().get_by_label("Sola uzat").count() == 1 and dlg().get_by_label("Sağa uzat").count() == 1 and dlg().get_by_label("Dolgu rengi").count() == 0, "trend çizgisinde uzatma var, dolgu yok")
    page.keyboard.press("Escape"); page.wait_for_timeout(200)

    # ---------- Metin nesnesi ----------
    tool("Text"); click(0.55, 0.62, 400)
    ed = page.get_by_test_id("inline-text-editor"); ok(ed.count() == 1, "metin aracı satır içi düzenleyiciyi açtı")
    ed.locator("textarea").fill("merhaba dünya bu çok uzun bir metin kutusu örneğidir ve satır kaydırmalıdır")
    ed.locator("textarea").press("Control+Enter"); page.wait_for_timeout(500)
    tx = [x for x in drawings() if x["tool"] == "text"]; ok(len(tx) == 1 and tx[0]["text"].startswith("merhaba"), "metin yazıldı ve kaydedildi")
    page.mouse.dblclick(X(0.55) + 10, Y(0.62) - 2); page.wait_for_timeout(400)
    if dlg().count() == 0: page.get_by_role("button", name="Çizim ayarları").click(); page.wait_for_timeout(300)
    ok(dlg().count() == 1, "metin nesnesinin ayar paneli açıldı")
    ok(dlg().get_by_label("Kalınlık").count() == 0 and dlg().get_by_label("Çizgi tipi").count() == 0, "metin nesnesinde çizgi kalınlığı/tipi yok")
    page.get_by_test_id("tab-text").click()
    dlg().get_by_label("Yazı tipi", exact=True).select_option("mono"); setc(dlg().get_by_label("Yazı boyutu", exact=True), "18")
    dlg().get_by_label("Kalın", exact=True).click(); dlg().get_by_test_id("align-center").click()
    setc(dlg().get_by_label("Yazı rengi"), "#ffff00"); setc(dlg().get_by_label("Arka plan rengi"), "#ff00ff"); setc(dlg().get_by_label("Arka plan opaklığı"), "1")
    dlg().get_by_label("Kenarlık kalınlığı").select_option("2"); setc(dlg().get_by_label("Kenarlık rengi"), "#00ffff")
    dlg().get_by_label("Kutu genişliği").fill("200"); dlg().get_by_label("Kutu genişliği").press("Tab")
    page.wait_for_timeout(300)
    s = [x for x in drawings() if x["tool"] == "text"][0]["style"]
    ok((s["fontFamily"], s["fontSize"], s["bold"], s["align"], s["textColor"], s["bgColor"], s["bgOpacity"], s["borderWidth"], s["boxWidth"]) == ("mono", 18, True, "center", "#ffff00", "#ff00ff", 1, 2, 200), f"metin ayarları kaydedildi {s['fontFamily'], s['fontSize'], s['boxWidth']}")
    page.get_by_role("button", name="Tamam").click(); page.wait_for_timeout(500)
    click(0.9, 0.9)  # seçimi kaldır
    page.screenshot(path="/tmp/fix1_text.png")
    im = Image.open("/tmp/fix1_text.png").convert("RGB"); W, H = im.size; px = im.load()
    pts = [(x, y) for y in range(60, H - 100) for x in range(40, W - 400) if abs(px[x, y][0] - 255) < 12 and px[x, y][1] < 30 and abs(px[x, y][2] - 255) < 12]
    ok(len(pts) > 500, f"magenta arka plan kutusu çizildi ({len(pts)} px)")
    xs = [q[0] for q in pts]; ys = [q[1] for q in pts]
    bw = max(xs) - min(xs) + 1; bh = max(ys) - min(ys) + 1
    ok(abs(bw - 200) <= 6, f"kutu genişliği ≈ 200px (ölçülen {bw})")
    ok(bh > 18 * 1.25 * 2, f"uzun metin birden çok satıra kaydı (kutu yüksekliği {bh}px)")
    ok(any(abs(px[x, y][0] - 255) < 20 and abs(px[x, y][1] - 255) < 20 and px[x, y][2] < 60 for x in range(min(xs), max(xs)) for y in range(min(ys), max(ys), 2)), "sarı metin kutunun içinde çizildi")
    ok(any(px[x, y][1] > 180 and px[x, y][2] > 180 and px[x, y][0] < 90 for x in range(min(xs), max(xs)) for y in range(min(ys) - 4, min(ys) + 1)), "cyan kenarlık çizildi")
    # kutu genişliği tutamacı ile yeniden boyutlandırma
    click((min(xs) + bw / 2 - box["x"]) / box["width"], (min(ys) + 12 - box["y"]) / box["height"])  # (yatay çizgiyle çakışmayan üst bölge)
    page.wait_for_timeout(300); page.screenshot(path='/tmp/fix1_sel.png')
    hx, hy = max(xs) + 1, min(ys) + bh / 2
    page.mouse.move(hx, hy); page.mouse.down(); page.mouse.move(hx + 40, hy, steps=6); page.mouse.move(hx + 80, hy, steps=6); page.mouse.up(); page.wait_for_timeout(600)
    nb = [x for x in drawings() if x["tool"] == "text"][0]["style"]["boxWidth"]
    ok(nb > 230, f"sağ kenar tutamacı genişliği değiştirdi (200 → {nb})")
    # taşıma
    t0 = [x for x in drawings() if x["tool"] == "text"][0]["points"][0]
    page.mouse.move(min(xs) + 30, min(ys) + 12); page.mouse.down(); page.mouse.move(min(xs) + 130, min(ys) + 12 - 40, steps=8); page.mouse.up(); page.wait_for_timeout(600)
    t1 = [x for x in drawings() if x["tool"] == "text"][0]["points"][0]
    ok(t1["time"] != t0["time"] or abs(t1["price"] - t0["price"]) > 0, "metin nesnesi sürüklenerek taşındı")
    page.reload(); page.wait_for_timeout(3500)
    s2 = [x for x in drawings() if x["tool"] == "text"][0]["style"]
    ok((s2["fontFamily"], s2["bold"], s2["bgColor"], s2["boxWidth"]) == ("mono", True, "#ff00ff", nb), "yeniden açılışta metin ayarları korundu")
    ok(not errs, f"sayfa hatası yok {errs[:2]}")
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
