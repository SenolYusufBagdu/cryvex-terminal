"""Aşama 3 (gerçek tarayıcı + gerçek backend/SQLite; borsa SİMÜLASYON): önbellek-önce açılış + bağlantı durumu paneli.
Taze veri isteği test düzeneğinde YAPAY geciktirilir/bozulur (playwright route) — uygulama kodunda gecikme/sahte veri yoktur."""
import json, os, time
from playwright.sync_api import sync_playwright
URL = "http://127.0.0.1:5173/"; API = "http://127.0.0.1:8000"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "1H", "chartType": "Candlestick"}
fails = []
def ok(c, l):
    print(("OK   " if c else "FAIL ") + l)
    if not c: fails.append(l)

def is_fresh(url):  # /api/<ex>/candles (cached uç noktası değil)
    return "/candles?" in url and "/candles/cached" not in url

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
    ctx = b.new_context(viewport={"width": 1600, "height": 1000})
    # Test düzeneği: taze mum isteği localStorage.__t_mode'a göre geciktirilir ('slow') veya 502'ye çevrilir ('fail').
    ctx.add_init_script("""
    (() => { const of = window.fetch.bind(window);
      window.fetch = (input, init) => {
        const u = String(input instanceof Request ? input.url : input); let m = null;
        try { m = localStorage.getItem('__t_mode') } catch {}
        if (m && u.includes('/candles?') && !u.includes('/candles/cached')) {
          if (m === 'slow') return new Promise((res, rej) => setTimeout(() => of(input, init).then(res, rej), 3000));
          if (m === 'fail') return Promise.resolve(new Response('{"detail":"test: saglayici kapali"}', {status: 502, headers: {'content-type': 'application/json'}}));
        }
        return of(input, init);
      };
    })();
    """)
    page = ctx.new_page(); errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    api = lambda path: page.evaluate(f"fetch('{API}{path}').then(r=>r.json())")
    page.goto(URL); page.evaluate("(v) => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', v) }", json.dumps(PREFS))
    page.reload(); page.wait_for_timeout(4000)

    # ---- 1: ilk açılış (önbellek boş) → rozet yok; sonra önbellek dolu
    ok(page.get_by_test_id("cache-badge").count() == 0, "ilk açılışta (önbellek boş) 'Önbellek' rozeti yok")
    c = api("/api/binance/candles/cached?symbol=BTCUSDT&interval=1h&limit=1000")
    ok(len(c["candles"]) > 100 and c["updated_at"], f"taze veri önbelleğe yazıldı ({len(c['candles'])} kapanmış mum)")
    ok(api("/api/coinbase/candles/cached?symbol=BTCUSDT&interval=1h&limit=1000")["candles"] == [], "Coinbase önbelleği ayrı (karışmadı)")

    # ---- 2: taze veri 3 sn geciktirilir → önbellek hemen görünür, sonra rozet kaybolur
    page.evaluate("localStorage.setItem('__t_mode','slow')")
    t0 = time.time(); page.reload()
    page.get_by_test_id("cache-badge").wait_for(timeout=2800)
    t_badge = time.time() - t0
    ok(t_badge < 3.0, f"önbellek, taze veri beklenmeden gösterildi ({t_badge:.1f} sn < 3 sn gecikme)")
    ok(page.get_by_text("Mumlar yükleniyor…").count() == 0, "önbellek varken 'Mumlar yükleniyor…' ekranı yok")
    txt = page.get_by_test_id("cache-badge").text_content() or ""
    ok("güncelleniyor" in txt and "güncellendi" in txt, f"rozet yaş + durum bilgisi veriyor: {txt!r}")
    page.get_by_test_id("cache-badge").wait_for(state="detached", timeout=15000)
    ok(True, "taze veri gelince rozet kalktı (önbellek → canlı)")
    page.evaluate("localStorage.removeItem('__t_mode')")

    # ---- 3: taze veri başarısız → önbellek bayat uyarısıyla kalır, canlı gibi sunulmaz
    page.evaluate("localStorage.setItem('__t_mode','fail')")
    page.reload(); page.wait_for_timeout(3500)
    badge = page.get_by_test_id("cache-badge")
    ok(badge.count() == 1, "taze veri hatasında önbellek gösterilmeye devam ediyor")
    ok("güncelleniyor" not in (badge.text_content() or ""), "hata durumunda rozet 'güncelleniyor' demiyor (yalan yok)")
    ok(page.get_by_text("önbellek gösteriliyor", exact=False).count() >= 1, "hata mesajı önbellek olduğunu açıkça söylüyor")
    page.evaluate("localStorage.removeItem('__t_mode')")
    page.reload(); page.wait_for_timeout(3500)

    # ---- 4: bağlantı durumu paneli
    page.get_by_role("button", name="Dosya", exact=True).click(); page.get_by_role("menuitem", name="Bağlantı durumu…").click()
    d = page.get_by_role("dialog", name="Bağlantı durumu"); d.wait_for()
    page.wait_for_timeout(2500)
    rows = d.locator("[data-testid^=conn-][data-state]")
    ok(rows.count() == 6, f"6 sağlayıcı satırı (Pyth dahil) ({rows.count()})")
    st = lambda n: d.get_by_test_id(f"conn-{n}").get_attribute("data-state")
    ok(st("binance") == "connected", f"Binance bağlı ({st('binance')})")
    row = d.get_by_test_id("conn-binance").text_content() or ""
    ok(" ms" in row and "önce" in row, f"gecikme + son veri zamanı görünüyor: {row[:120]!r}")
    ok(st("fx") in ("connected", "disconnected", "stale"), f"FX durumu geçerli ({st('fx')})")
    ok(d.get_by_test_id("sock-state").text_content() == "açık", "arayüz↔backend bağlantısı 'açık'")
    ok(d.get_by_test_id("open-perf").get_by_text("önbellek:", exact=False).count() >= 1, "açılış süreleri listede")
    ok(d.get_by_test_id("open-perf").text_content().count("ms") >= 2, "açılış süresi ms olarak ölçülüp gösteriliyor")

    # ---- 5: bir sağlayıcının kopması diğerini etkilemez
    rc = lambda n: int((d.get_by_test_id(f"reconnects-{n}").text_content() or "0").split()[0])
    before_b, before_c = rc("binance"), rc("coinbase")
    open("/tmp/bgd_drop_binance", "w").close()
    for _ in range(40):
        if rc("binance") > before_b: break
        page.wait_for_timeout(500)
    ok(rc("binance") > before_b, f"Binance kopunca yeniden bağlanma sayacı arttı ({before_b}→{rc('binance')})")
    ok(rc("coinbase") == before_c, "Coinbase sayacı değişmedi (bağımsız)")
    ok(st("coinbase") != "reconnecting", "Coinbase durumu Binance'ten bağımsız")
    try: os.remove("/tmp/bgd_drop_binance")
    except FileNotFoundError: pass
    for _ in range(40):
        if st("binance") == "connected": break
        page.wait_for_timeout(1000)
    ok(st("binance") == "connected", f"bağlantı dönünce panel yeniden 'Bağlı' ({st('binance')})")
    page.keyboard.press("Escape")
    ok(not page.get_by_role("dialog", name="Bağlantı durumu").is_visible(), "Esc ile kapanır")
    ok(not errs, f"konsolda sayfa hatası yok {errs[:2]}")
    b.close()
print("FAILS:", fails); raise SystemExit(1 if fails else 0)
