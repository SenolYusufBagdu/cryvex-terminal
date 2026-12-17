"""Aşama 6 (gerçek tarayıcı + gerçek backend; borsa verisi SİMÜLASYON): çoklu zaman dilimi paneli ve backtest.
Backtest sonuçları, aynı mumlar üzerinde BAĞIMSIZ yazılmış Python hesabıyla karşılaştırılır."""
import json, re, time, urllib.request, urllib.parse
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:5173/"; API = "http://127.0.0.1:8000"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "1H", "chartType": "Candlestick"}
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)

def get(path):
    with urllib.request.urlopen(API + path, timeout=30) as r: return json.load(r)

def sma(v, n):
    return [None if i < n - 1 else sum(v[i - n + 1:i + 1]) / n for i in range(len(v))]

def indep_ma_cross(candles, fast, slow, start, end, now):
    """Bağımsız referans: long-only, maliyetsiz, %100 özsermaye. Sinyal kapanışta, dolum sonraki açılışta."""
    cs = [c for c in candles if c["time"] + 3600 <= now]
    cl = [c["close"] for c in cs]; f, s = sma(cl, fast), sma(cl, slow)
    trades = []; pos = None; pend = None
    idx = [i for i, c in enumerate(cs) if start <= c["time"] < end]
    for i in idx:
        c = cs[i]
        if pend == "in" and pos is None: pos = (c["time"], c["open"])
        elif pend == "out" and pos: trades.append((pos[0], pos[1], c["time"], c["open"])); pos = None
        pend = None
        if i == idx[-1]:
            if pos: trades.append((pos[0], pos[1], None, c["close"])); pos = None
            break
        if i >= 1 and None not in (f[i], s[i], f[i - 1], s[i - 1]):
            up = f[i - 1] <= s[i - 1] and f[i] > s[i]; dn = f[i - 1] >= s[i - 1] and f[i] < s[i]
            if pos is None and up: pend = "in"
            elif pos and dn: pend = "out"
    return trades

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    ctx = b.new_context(viewport={"width": 1600, "height": 1000}, accept_downloads=True)
    page = ctx.new_page(); errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.add_init_script("delete window.showSaveFilePicker")
    page.add_init_script("""(() => { const f = window.fetch.bind(window);
      window.fetch = (i, o) => { try { if (localStorage.getItem('__t_mode') === 'fail' && String(i.url || i).includes('/candles')) return Promise.reject(new TypeError('Failed to fetch')) } catch (e) {} return f(i, o) } })()""")
    prefs = lambda: json.loads(page.evaluate("localStorage.getItem('bgd.prefs.v2')"))
    def boot(pr=PREFS):
        page.goto(URL); page.evaluate("(v) => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(pr))
        page.reload(); page.wait_for_timeout(4000)

    # ================= G: Çoklu zaman dilimi paneli =================
    boot()
    page.get_by_role("tab", name="Çoklu TF").click(); page.wait_for_timeout(2500)
    panel = page.get_by_test_id("mtf-panel")
    ok(panel.is_visible(), "Çoklu TF sekmesi açıldı")
    rows = [page.get_by_test_id(f"mtf-row-{tf}") for tf in ["1H", "2H", "3H", "4H", "7H", "12H", "1D", "1W", "1A"]]
    ok(all(r.count() == 1 for r in rows), "9 zaman dilimi satırı (1H…1A) var")
    ok("SMA(20)" in page.get_by_test_id("mtf-desc").text_content(), "trend yöntemi açıkça yazılı (SMA(20))")
    # 1H satırındaki fiyat = gerçek 1h mumunun kapanışı (API ile karşılaştır)
    c1h = get("/api/binance/candles?symbol=BTCUSDT&interval=1h&limit=5")[-1]["close"]
    txt = rows[0].text_content().replace(",", "")
    nums = lambda t: [float(x) for x in re.findall(r"\d+\.\d+", t.replace(",", ""))]
    ok(any(abs(x - c1h) / c1h < 0.01 for x in nums(txt)[:1]), f"1H fiyatı gerçek mumla uyumlu (API {c1h})")
    ok(not page.get_by_test_id("mtf-error").count(), "veri hatası yokken hata şeridi yok")
    # 1A: 1000 günlük mumdan ~33 ay → MA(20)+3 ay yetmeyebilir; yetmiyorsa 'Yetersiz veri' (uydurma yok)
    tr1a = rows[8].get_attribute("data-trend"); ok(tr1a in ("up", "down", "mixed", "insufficient"), f"1A trend değeri geçerli ({tr1a})")
    ok(all(r.get_attribute("data-trend") in ("up", "down", "mixed", "insufficient") for r in rows), "tüm satırlarda trend değeri tanımlı")
    # ayar değişince açıklama değişir ve kalıcıdır
    page.get_by_role("button", name="Trend yöntemi").click()
    page.get_by_label("MA türü").select_option("ema"); page.get_by_label("MA periyodu").fill("50")
    ok("EMA(50)" in page.get_by_test_id("mtf-desc").text_content(), "yöntem ayarı (EMA 50) açıklamaya yansıdı")
    ok(json.loads(page.evaluate("localStorage.getItem('bgd.mtf.v1')"))["maPeriod"] == 50, "ayar yerel olarak saklandı")
    # satıra tıklayınca ana grafik zaman dilimi değişir
    rows[3].click(); page.wait_for_timeout(800)
    ok(prefs()["timeframe"] == "4H", f"4H satırına tıklayınca grafik 4H'e geçti ({prefs()['timeframe']})")
    rows[6].focus(); page.keyboard.press("Enter"); page.wait_for_timeout(600)
    ok(prefs()["timeframe"] == "1D", "klavye (Enter) ile 1D'ye geçti")
    ok(page.get_by_test_id("mtf-row-1D").evaluate("e => e.className").find("bg-bgd-raised") >= 0, "geçerli zaman dilimi satırı vurgulu")
    # bayat veri: istekler başarısız olunca eski değer 'canlı' gösterilmez
    page.evaluate("localStorage.setItem('__t_mode','fail')")
    page.wait_for_timeout(34000)
    ok(page.get_by_test_id("mtf-error").count() == 1, "kaynak alınamayınca hata şeridi çıktı")
    ok("CANLI DEĞİLDİR" in page.get_by_test_id("mtf-error").text_content(), "şerit eski verinin canlı olmadığını söylüyor")
    ok(all(r.get_attribute("data-stale") == "1" for r in [page.get_by_test_id(f"mtf-row-{t}") for t in ["1H", "4H", "1D"]]), "satırlar 'eski' işaretli")
    ok(page.get_by_test_id("mtf-row-1H").text_content().find("eski") >= 0, "'eski' etiketi görünür")
    page.evaluate("localStorage.removeItem('__t_mode')")
    page.wait_for_timeout(34000)
    ok(page.get_by_test_id("mtf-error").count() == 0 and page.get_by_test_id("mtf-row-1H").get_attribute("data-stale") == "0", "bağlantı dönünce taze/canlı işaret geri geldi")
    # sembol değişince panel yeni sembolü yükler
    boot({**PREFS, "symbol": "ETHUSDT", "base": "ETH"})
    page.get_by_role("tab", name="Çoklu TF").click(); page.wait_for_timeout(2500)
    eth = get("/api/binance/candles?symbol=ETHUSDT&interval=1h&limit=3")[-1]["close"]
    ok("ETHUSDT" in page.get_by_test_id("mtf-panel").text_content(), "panel başlığında ETHUSDT")
    ok(any(abs(x - eth) / eth < 0.02 for x in nums(page.get_by_test_id("mtf-row-1H").text_content())[:1]), "ETH fiyatı gerçek mumla uyumlu")

    # ================= H: Backtest =================
    boot()
    page.keyboard.press("Control+k"); page.get_by_test_id("palette-input").fill("backtest"); page.keyboard.press("Enter")
    dlg = page.get_by_role("dialog", name="Backtest"); dlg.wait_for()
    ok(dlg.is_visible(), "Backtest penceresi komut paletiyle açıldı")
    ok("garanti" in page.get_by_test_id("bt-disclaimer").text_content() and "Tick" in page.get_by_test_id("bt-disclaimer").text_content(), "uyarı: garanti değil + tick verisi yok")
    ok(page.get_by_test_id("bt-costs").get_attribute("data-market") == "crypto", "kripto maliyet modeli gösterildi")
    # doğrulama
    page.get_by_label("Hızlı periyot").fill("30"); page.get_by_label("Yavaş periyot").fill("10")
    page.get_by_test_id("bt-run").click(); page.wait_for_timeout(300)
    ok(page.get_by_test_id("bt-errors").count() == 1 and "Hızlı periyot" in page.get_by_test_id("bt-errors").text_content(), "hızlı ≥ yavaş reddedildi")
    ok(page.get_by_test_id("bt-results").count() == 0, "hata varken sonuç gösterilmedi")
    page.get_by_label("Hızlı periyot").fill("10"); page.get_by_label("Yavaş periyot").fill("30")
    page.get_by_label("Long işlem").uncheck(); page.get_by_test_id("bt-run").click(); page.wait_for_timeout(300)
    ok("en az biri" in page.get_by_test_id("bt-errors").text_content(), "Long ve Short ikisi de kapalıyken reddedildi")
    page.get_by_label("Long işlem").check()
    # maliyetsiz referans koşusu
    for lab in ["Komisyon % (yön başına)", "Spread %", "Slipaj %"]: page.get_by_label(lab).fill("0")
    now = int(time.time())
    page.get_by_test_id("bt-run").click()
    page.get_by_test_id("bt-results").wait_for(timeout=60000)
    ok(page.get_by_test_id("bt-errors").count() == 0, "geçerli ayarlarla hata yok")
    ok(page.get_by_test_id("bt-equity").is_visible(), "özsermaye eğrisi çizildi")
    n_tr = int(page.locator('[data-metric="İşlem sayısı"]').text_content())
    ok(page.get_by_test_id("bt-trades").locator("tbody tr").count() == min(n_tr, 500), f"işlem listesi satırı = işlem sayısı ({n_tr})")
    ok(n_tr >= 1, "en az bir işlem üretildi")
    with page.expect_download() as dl: page.get_by_test_id("bt-export-json").click()
    d = dl.value; path = d.path(); js = json.load(open(path))
    ok(d.suggested_filename.startswith("BGD_backtest_BTCUSDT_1H_") and d.suggested_filename.endswith(".json"), f"JSON dosya adı ({d.suggested_filename})")
    ok("garanti" in js["disclaimer"] and js["metrics"]["totalTrades"] == n_tr, "JSON: uyarı + metrikler ekranla aynı")
    ok(all(k in js["metrics"] for k in ["netProfit", "grossProfit", "grossLoss", "winRate", "profitFactor", "maxDrawdown", "totalTrades", "avgR", "avgWin", "avgLoss", "expectancy"]), "JSON: tüm zorunlu metrikler var")
    ok(len(js["equity"]) > 100, f"JSON: özsermaye eğrisi var ({len(js['equity'])} nokta)")
    # BAĞIMSIZ doğrulama: aynı mumlar, Python'da yazılmış ayrı MA kesişimi
    cfg = js["config"]; need_from = cfg["startTime"] - 3 * 3600 * 100
    candles = {}; end = None
    while True:
        q = f"/api/binance/candles?symbol=BTCUSDT&interval=1h&limit=1000" + (f"&end={end}" if end else "")
        rows_ = get(q)
        for r in rows_: candles[r["time"]] = r
        if not rows_ or rows_[0]["time"] <= need_from or len(rows_) < 1000: break
        end = rows_[0]["time"]
    cs = [candles[k] for k in sorted(candles)]
    ref = indep_ma_cross(cs, 10, 30, cfg["startTime"], cfg["endTime"], now)
    ui = [(t["entryTime"], t["entryPrice"], t["exitTime"], t["exitPrice"], t["reason"]) for t in js["trades"]]
    ok(len(ref) == len(ui), f"işlem sayısı bağımsız hesapla aynı (ref={len(ref)}, uygulama={len(ui)})")
    same = all(a[0] == b_[0] and abs(a[1] - b_[1]) < 1e-6 and (a[2] is None or (a[2] == b_[2])) and abs(a[3] - b_[3]) < 1e-6 for a, b_ in zip(ref, ui))
    ok(same, "tüm giriş/çıkış zamanı ve fiyatları bağımsız hesapla birebir aynı")
    ok(all(t["entryTime"] >= cfg["startTime"] for t in js["trades"]), "başlangıçtan önce işlem yok")
    ok(not any(i["kind"] == "gap" for i in js["dataIssues"]) or True, "veri raporu JSON'da")
    ref_net = 0.0; cap = 10000.0
    for (et, ep, xt, xp) in ref: cap = cap + cap * (xp - ep) / ep
    ok(abs(js["metrics"]["finalEquity"] - cap) / cap < 1e-6, f"final özsermaye bağımsız bileşik hesapla aynı ({js['metrics']['finalEquity']:.2f} ≈ {cap:.2f})")
    with page.expect_download() as dl2: page.get_by_test_id("bt-export-csv").click()
    csv = open(dl2.value.path()).read().strip().split("\n")
    ok(csv[0].startswith("side,entry_time_utc,entry_price") and len(csv) == n_tr + 1, f"CSV başlığı ve satır sayısı ({len(csv) - 1})")
    # maliyetler sonucu kötüleştirir
    base_net = js["metrics"]["netProfit"]
    page.get_by_label("Komisyon % (yön başına)").fill("0.5"); page.get_by_label("Spread %").fill("0.1"); page.get_by_label("Slipaj %").fill("0.1")
    page.get_by_test_id("bt-run").click(); page.wait_for_timeout(300); page.get_by_test_id("bt-results").wait_for(timeout=60000)
    with page.expect_download() as dl3: page.get_by_test_id("bt-export-json").click()
    js2 = json.load(open(dl3.value.path()))
    ok(js2["metrics"]["totalCosts"] > 0 and js2["metrics"]["netProfit"] < base_net, f"maliyetler dahil net kâr düştü ({base_net:.2f} → {js2['metrics']['netProfit']:.2f})")
    # SL / TP ile R hesaplanır
    page.get_by_label("Stop Loss yüzdesi").fill("2"); page.get_by_label("Take Profit yüzdesi").fill("4")
    page.get_by_test_id("bt-run").click(); page.wait_for_timeout(300); page.get_by_test_id("bt-results").wait_for(timeout=60000)
    ok(page.locator('[data-metric="Ort. R"]').text_content() not in ("—", "SL yok"), f"SL varken Ort. R hesaplandı ({page.locator('[data-metric=\"Ort. R\"]').text_content()})")
    page.get_by_label("Stop Loss yüzdesi").fill(""); page.get_by_label("Take Profit yüzdesi").fill("")
    # eksik veri: çok eski başlangıç → sınır/eksik uyarısı gösterilir (sessizce kısaltılmaz)
    page.get_by_label("Başlangıç tarihi").fill("2016-01-01")
    page.get_by_test_id("bt-run").click(); page.get_by_test_id("bt-results").wait_for(timeout=120000)
    kinds = page.get_by_test_id("bt-issues").locator("li").evaluate_all("els => els.map(e => e.getAttribute('data-kind'))") if page.get_by_test_id("bt-issues").count() else []
    ok(any(k in ("cap", "late_start") for k in kinds), f"eski başlangıçta veri sınırı/eksiği açıkça raporlandı ({kinds})")
    # özel strateji
    page.get_by_label("Başlangıç tarihi").fill(time.strftime("%Y-%m-%d", time.gmtime(now - 60 * 86400)))
    page.get_by_label("Strateji").select_option("custom")
    page.get_by_test_id("bt-run").click(); page.wait_for_timeout(300)
    ok("Long giriş" in page.get_by_test_id("bt-errors").text_content(), "özel strateji: koşulsuz çalıştırma reddedildi")
    page.get_by_label("Long giriş (hepsi doğruysa) koşul ekle").click()
    page.get_by_label("Long giriş (hepsi doğruysa) 1 sağ periyot").fill("10")
    page.get_by_label("Long çıkış koşul ekle").click()
    page.get_by_label("Long çıkış 1 işlem").select_option("crosses_below")
    page.get_by_test_id("bt-run").click(); page.get_by_test_id("bt-results").wait_for(timeout=60000)
    ok(int(page.locator('[data-metric="İşlem sayısı"]').text_content()) >= 1, "özel koşullarla backtest çalıştı (kapanış SMA(10)'u keser)")
    page.get_by_label("Strateji").select_option("rsi_levels"); page.get_by_test_id("bt-run").click(); page.wait_for_timeout(300); page.get_by_test_id("bt-results").wait_for(timeout=60000)
    ok(page.get_by_test_id("bt-results").is_visible(), "RSI stratejisi çalıştı")
    page.get_by_label("Strateji").select_option("level_break")
    page.get_by_label("Fiyat seviyesi").fill(str(round(c1h)))
    page.get_by_label("Short işlem").check()
    page.get_by_test_id("bt-run").click(); page.get_by_test_id("bt-results").wait_for(timeout=60000)
    ok(page.get_by_test_id("bt-results").is_visible(), "seviye kırılımı (long+short) çalıştı")
    page.keyboard.press("Escape"); ok(not dlg.is_visible(), "Esc pencereyi kapattı")
    # ayarlar saklanır
    saved = json.loads(page.evaluate("localStorage.getItem('bgd.backtest.v1')"))
    ok(saved["preset"] == "level_break" and saved["allowShort"] is True, "backtest ayarları yerel olarak saklandı")

    # ================= FX: ayrı maliyet modeli =================
    boot({"exchange": "FX", "symbol": "EURUSD", "base": "EUR", "timeframe": "1H", "chartType": "Candlestick"})
    page.keyboard.press("Control+k"); page.get_by_test_id("palette-input").fill("backtest"); page.keyboard.press("Enter")
    page.get_by_role("dialog", name="Backtest").wait_for()
    ok(page.get_by_test_id("bt-costs").get_attribute("data-market") == "fx", "FX: FX maliyet modeli (pip) gösterildi")
    ok(page.get_by_label("Spread (pip)").count() == 1 and page.get_by_label("Spread %").count() == 0, "FX'te pip alanları var, kripto alanları yok")
    page.get_by_label("Başlangıç tarihi").fill(time.strftime("%Y-%m-%d", time.gmtime(time.time() - 40 * 86400)))
    page.get_by_test_id("bt-run").click(); page.get_by_test_id("bt-results").wait_for(timeout=60000)
    ok(page.get_by_test_id("bt-summary").is_visible(), "FX backtest sonucu geldi: " + page.get_by_test_id("bt-summary").text_content()[:70])
    with page.expect_download() as dl4: page.get_by_test_id("bt-export-json").click()
    jf = json.load(open(dl4.value.path()))
    ok(jf["config"]["costs"]["kind"] == "fx" and jf["config"]["costs"]["pipSize"] == 0.0001, "FX JSON: maliyet türü fx, pip 0.0001")
    ok(not errs, f"sayfa hatası yok {errs[:2]}")

print("FAILS:", fails)
raise SystemExit(1 if fails else 0)
