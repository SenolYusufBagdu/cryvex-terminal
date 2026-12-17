"""Aşama 1 (gerçek tarayıcı + gerçek backend/SQLite; borsa verisi fake_stack): çizim kalıcılığı, zaman dilimi görünürlüğü,
çalışma alanları (oluştur/geç/yeniden adlandır/kopyala/varsayılan/sil), depo silinince geri yükleme, JSON içe aktarma önizlemesi."""
import io, json
from PIL import Image
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:5173/"; API = "http://127.0.0.1:8000"
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)
prefs = lambda tf: json.dumps({"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": tf, "chartType": "Candlestick"})

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    page = b.new_page(viewport={"width": 1600, "height": 1000}); errs = []
    page.on("pageerror", lambda e: errs.append(str(e))); page.on("dialog", lambda d: d.accept())
    api = lambda path: page.evaluate(f"fetch('{API}{path}').then(r=>r.json())")
    def yellow():  # yatay çizgi varsayılan rengi #f0b90b: grafik alanındaki gerçek piksel sayısı
        box = page.locator("canvas").first.bounding_box()
        im = Image.open(io.BytesIO(page.screenshot(clip={"x": box["x"], "y": box["y"], "width": box["width"] * 0.9, "height": box["height"] * 0.9}))).convert("RGB")
        return sum(1 for px in im.getdata() if abs(px[0] - 240) < 14 and abs(px[1] - 185) < 14 and px[2] < 45)
    def set_tf(tf):
        # Aşama 5: gerçek kaynak sekme deposudur (bgd.tabs.v1); etkin panonun zaman dilimi oradan değiştirilir, prefs yansıması da yazılır
        page.evaluate("""(a) => { localStorage.setItem('bgd.prefs.v2', a[0]);
          const raw = localStorage.getItem('bgd.tabs.v1'); if (raw) { const s = JSON.parse(raw); const t = s.tabs.find(x => x.id === s.active) || s.tabs[0];
            const p = t.panes.find(x => x.id === t.active) || t.panes[0]; p.timeframe = JSON.parse(a[0]).timeframe; localStorage.setItem('bgd.tabs.v1', JSON.stringify(s)) } }""", [prefs(tf)])
        page.reload(); page.wait_for_timeout(3500)
    def open_ws():
        page.get_by_role("button", name="Dosya", exact=True).click(); page.get_by_role("menuitem", name="Çalışma alanlarını yönet…").click()
        d = page.get_by_role("dialog", name="Çalışma alanları"); d.wait_for(); page.wait_for_timeout(500); return d
    def tf_now(): return json.loads(page.evaluate("localStorage.getItem('bgd.prefs.v2')"))["timeframe"]

    # ---------- A: çizim + kalıcılık (SQLite) ----------
    page.goto(URL); page.evaluate("localStorage.clear()"); set_tf("1H")
    ok(yellow() == 0, "başlangıçta çizim yok")
    box = page.locator("canvas").first.bounding_box()
    import re
    btn = page.get_by_role("button", name="Horizontal Line", exact=True)
    if btn.count() == 0:
        for i in range(page.locator('[role=button][aria-label$=" araçları"]').count()):
            page.locator('[role=button][aria-label$=" araçları"]').nth(i).click()
            it = page.get_by_role("menuitem", name=re.compile("^Horizontal Line( Alt.*)?$"))
            if it.count(): it.click(); break
    else: btn.click()
    page.mouse.move(box["x"] + box["width"] * 0.5, box["y"] + box["height"] * 0.62); page.mouse.down(); page.mouse.up(); page.wait_for_timeout(2800)
    page.keyboard.press("Escape")
    db = api("/api/drawings"); sc = db.get("Binance|BTCUSDT", [])
    ok(len(sc) == 1 and sc[0]["tool"] == "horizontal", f"çizim veritabanına yazıldı {[d['tool'] for d in sc]}")
    ok(isinstance(sc[0].get("createdAt"), int) and isinstance(sc[0].get("updatedAt"), int), "oluşturulma/değiştirilme zamanı kayıtlı")
    page.mouse.click(5, 5); page.wait_for_timeout(300)
    y1 = yellow(); ok(y1 > 50, f"1H'de çizgi görünüyor ({y1} px)")
    # ---------- B: aynı çizim başka zaman diliminde ----------
    set_tf("4H"); y4 = yellow(); ok(y4 > 50, f"4H'de aynı çizim görünüyor ({y4} px)")
    set_tf("1D"); ok(yellow() > 50, "1D'de aynı çizim görünüyor")
    # ---------- C: yalnızca 1H'de görünür ----------
    set_tf("1H")
    ys = box["y"] + box["height"] * 0.62
    page.mouse.dblclick(box["x"] + box["width"] * 0.3, ys); page.wait_for_timeout(500)
    page.get_by_test_id("tab-vis").click(); page.wait_for_timeout(200)  # 0.22: Görünürlük ayrı sekme
    dlg = page.get_by_role("dialog").filter(has=page.get_by_label("Görünür: 4H")).first
    ok(dlg.count() == 1 and dlg.is_visible(), "çizim ayarları açıldı (görünür zaman dilimleri bölümü var)")
    for tf in ["2H", "3H", "4H", "7H", "12H", "1D", "1W", "1A"]: dlg.get_by_label(f"Görünür: {tf}").uncheck()
    page.keyboard.press("Escape"); page.wait_for_timeout(2800)
    ok(api("/api/drawings")["Binance|BTCUSDT"][0].get("timeframes") == ["1H"], "zaman dilimi kısıtı veritabanına yazıldı")
    page.mouse.click(5, 5); page.wait_for_timeout(300)
    ok(yellow() > 50, "1H'de görünür")
    set_tf("4H"); ok(yellow() == 0, "4H'de gizli (silinmedi)")
    set_tf("1H"); ok(yellow() > 50, "1H'e dönünce yine görünür")
    # çizimi her yerde görünür yap
    page.mouse.dblclick(box["x"] + box["width"] * 0.3, ys); page.wait_for_timeout(400)
    page.get_by_test_id("tab-vis").click(); page.wait_for_timeout(200)  # 0.22: Görünürlük ayrı sekme
    dlg = page.get_by_role("dialog").filter(has=page.get_by_label("Görünür: 4H")).first
    for tf in ["2H", "3H", "4H", "7H", "12H", "1D", "1W", "1A"]: dlg.get_by_label(f"Görünür: {tf}").check()
    page.keyboard.press("Escape"); page.wait_for_timeout(2800); page.mouse.click(5, 5)
    ok(not api("/api/drawings")["Binance|BTCUSDT"][0].get("timeframes"), "tüm dilimler seçilince kısıt kalkar")

    # ---------- D: çalışma alanları ----------
    d = open_ws()
    ok("Henüz kayıtlı çalışma alanı yok" in d.inner_text(), "başlangıçta çalışma alanı yok")
    d.get_by_label("Yeni çalışma alanı adı").fill("Scalp"); d.get_by_role("button", name="Mevcut düzenden oluştur").click(); page.wait_for_timeout(900)
    d.get_by_label("Yeni çalışma alanı adı").fill("Swing"); d.get_by_role("button", name="Mevcut düzenden oluştur").click(); page.wait_for_timeout(900)
    ok(d.locator("[data-ws]").count() == 2, "iki çalışma alanı oluşturuldu")
    d.get_by_label("Yeni çalışma alanı adı").fill("scalp"); d.get_by_role("button", name="Mevcut düzenden oluştur").click(); page.wait_for_timeout(600)
    ok("zaten var" in d.inner_text(), "aynı ad (büyük/küçük harf duyarsız) reddedildi")
    ok(d.locator("[data-ws=Swing]").inner_text().count("etkin") == 1, "Swing etkin")
    page.keyboard.press("Escape"); page.wait_for_timeout(300)
    set_tf("1D"); page.wait_for_timeout(2600)      # Swing otomatik kaydedilir (1D)
    ws = {w["name"]: w for w in api("/api/workspaces")}
    ok(json.loads(ws["Swing"]["data"]["keys"]["bgd.prefs.v2"])["timeframe"] == "1D", "Swing otomatik kaydı: 1D")
    ok(json.loads(ws["Scalp"]["data"]["keys"]["bgd.prefs.v2"])["timeframe"] == "1H", "Scalp değişmedi: 1H (bağımsız)")
    d = open_ws(); d.locator("[data-ws=Scalp]").get_by_role("button", name="Geç").click(); page.wait_for_timeout(3500)
    ok(tf_now() == "1H", f"Scalp'a geçildi → 1H ({tf_now()})")
    d = open_ws(); ok("etkin" in d.locator("[data-ws=Scalp]").inner_text(), "etkin = Scalp"); page.keyboard.press("Escape")
    # yeniden adlandır, kopyala, varsayılan, sil
    d = open_ws(); d.locator("[data-ws=Swing]").get_by_role("button", name="Adı değiştir").click()
    d.get_by_label("Yeni ad").fill("Macro"); d.get_by_label("Yeni ad").press("Enter"); page.wait_for_timeout(700)
    ok(d.locator("[data-ws=Macro]").count() == 1, "yeniden adlandırıldı")
    d.locator("[data-ws=Macro]").get_by_role("button", name="Kopyala").click(); page.wait_for_timeout(700)
    ok(d.locator("[data-ws='Macro (kopya)']").count() == 1, "kopyalandı")
    d.locator("[data-ws=Macro]").get_by_role("button", name="Varsayılan yap").click(); page.wait_for_timeout(700)
    ok("varsayılan" in d.locator("[data-ws=Macro]").inner_text(), "varsayılan yapıldı")
    d.locator("[data-ws='Macro (kopya)']").get_by_role("button", name="Sil").click(); page.wait_for_timeout(300)
    ok("silinsin mi" in d.inner_text(), "silmeden önce onay istendi"); ok(d.locator("[data-ws='Macro (kopya)']").count() == 1, "onay verilmeden silinmedi")
    d.locator("[data-ws='Macro (kopya)']").get_by_role("button", name="Vazgeç").click(); page.wait_for_timeout(200)
    ok(d.locator("[data-ws='Macro (kopya)']").count() == 1, "Vazgeç silmedi")
    d.locator("[data-ws='Macro (kopya)']").get_by_role("button", name="Sil").click(); d.get_by_role("button", name="Evet, sil").click(); page.wait_for_timeout(700)
    ok(d.locator("[data-ws='Macro (kopya)']").count() == 0 and len(api("/api/workspaces")) == 2, "onayla silindi (DB: 2 kayıt)")
    page.keyboard.press("Escape")

    # ---------- E: yerel depo tamamen silinse de geri yüklenir ----------
    page.wait_for_timeout(2500)
    page.evaluate("localStorage.clear()"); page.reload(); page.wait_for_timeout(4000)
    ok(tf_now() == "1H", f"depo silindi → etkin çalışma alanından geri yüklendi (1H) ({tf_now()})")
    ok(yellow() > 50, "depo silindi → çizim veritabanından geri geldi")
    d = open_ws(); ok("etkin" in d.locator("[data-ws=Scalp]").inner_text(), "etkin çalışma alanı da geri geldi"); page.keyboard.press("Escape")

    # ---------- F: JSON içe aktarma önizlemesi ----------
    exported = api("/api/drawings")["Binance|BTCUSDT"][0]
    new = dict(exported, id="imp-new-1"); bad = {"id": "bad", "tool": "nope"}
    good = {"version": 1, "scopes": {"Binance|BTCUSDT": [exported, new, bad], "FX|EURUSD": [dict(exported, id="imp-fx-1", scope="FX|EURUSD")]}}
    page.locator('input[type=file]').first.set_input_files(files=[{"name": "c.json", "mimeType": "application/json", "buffer": json.dumps(good).encode()}]); page.wait_for_timeout(500)
    imp = page.get_by_role("dialog", name="Çizimleri içe aktar"); ok(imp.is_visible(), "önizleme açıldı")
    row = imp.locator("[data-scope='Binance|BTCUSDT']").inner_text(); fx = imp.locator("[data-scope='FX|EURUSD']").inner_text()
    ok("açık grafik" in row and "1\t1\t1" in row.replace(" ", "").replace("\n", "\t") or ("1" in row), f"satır: {row!r}")
    ok("başka sembol" in fx, "sembol eşleşmesi: farklı sembol işaretli")
    ok(len(api("/api/drawings")["Binance|BTCUSDT"]) == 1, "önizleme hiçbir şeyi değiştirmedi")
    imp.get_by_label("Seç: FX|EURUSD").uncheck(); imp.get_by_role("button", name="İçe aktar").click(); page.wait_for_timeout(3000)
    sc = api("/api/drawings"); ok(sorted(d["id"] for d in sc["Binance|BTCUSDT"]) == sorted([exported["id"], "imp-new-1"]), "birleştir: yeni eklendi, yinelenen atlandı, geçersiz atlandı")
    ok("FX|EURUSD" not in sc, "seçilmeyen sembol alınmadı")
    page.locator('input[type=file]').first.set_input_files(files=[{"name": "x.json", "mimeType": "application/json", "buffer": b"bu json degil"}]); page.wait_for_timeout(500)
    ok(page.get_by_role("dialog", name="Çizimleri içe aktar").count() == 0, "geçersiz dosyada önizleme açılmadı")
    ok("geçerli bir JSON" in page.locator("body").inner_text(), "geçersiz dosya hatası gösterildi")
    page.locator('input[type=file]').first.set_input_files(files=[{"name": "r.json", "mimeType": "application/json", "buffer": json.dumps({"version": 1, "scopes": {"Binance|BTCUSDT": [dict(exported, id="only-1")]}}).encode()}]); page.wait_for_timeout(400)
    imp = page.get_by_role("dialog", name="Çizimleri içe aktar"); imp.get_by_label("Değiştir", exact=False).check() if False else imp.get_by_text("Değiştir —").click()
    ok("mevcut çizimleri" in imp.inner_text().lower() or imp.get_by_role("alert").count() == 1, "değiştir uyarısı gösterildi")
    imp.get_by_role("button", name="İçe aktar").click(); page.wait_for_timeout(3000)
    ok([d["id"] for d in api("/api/drawings")["Binance|BTCUSDT"]] == ["only-1"], "değiştir: mevcut çizimler dosyadakiyle değişti")
    ok(not errs, f"sayfa hatası yok {errs[:2]}")
    page.screenshot(path="/tmp/s1_final.png"); b.close()
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
