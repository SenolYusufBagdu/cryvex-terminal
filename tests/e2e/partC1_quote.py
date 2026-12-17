"""Bid/Ask uçtan uca: gerçek zamanlı quote, bağımsız bid/ask, spread, sembol değişimi, Coinbase, bağlantı kopması (en sonda yığını öldürür)."""
import json, re, subprocess
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick"}
fails = []
def ok(c, label):
    print(("OK   " if c else "FAIL ") + label)
    if not c: fails.append(label)

def chip(page):
    c = page.get_by_test_id("bidask-chip")
    if not c.count(): return None
    t = c.inner_text()
    m = re.search(r"Bid ([\d,.]+) · Ask ([\d,.]+)(?: · Spread ([\d,.]+) \(([\d.]+)%\))?", t)
    if not m: return None
    f = lambda x: float(x.replace(",", "")) if x else None
    return {"bid": f(m.group(1)), "ask": f(m.group(2)), "spread": f(m.group(3)), "pct": f(m.group(4))}

def main():
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--disable-gpu"])
        page = b.new_page(viewport={"width": 1600, "height": 950})
        errs = []
        page.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.goto(URL)
        page.evaluate("([a,c]) => { localStorage.clear(); localStorage.setItem('bgd.prefs.v2', a); localStorage.setItem('bgd.chart.v1', c) }",
                      [json.dumps(PREFS), json.dumps({"bidAsk": {"showBid": True, "showAsk": True, "width": 2, "style": "solid", "labels": True}})])
        page.reload(); page.wait_for_timeout(4000)

        # backend'in gönderdiği ham quote akışını bağımsız bir WS ile topla (karşılaştırma için)
        page.evaluate("""() => { window.__q = []; const ws = new WebSocket('ws://127.0.0.1:8000/ws'); ws.onopen = () => ws.send(JSON.stringify({op:'subscribe',exchange:'binance',kind:'quote',symbol:'BTCUSDT'})); ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === 'quote') window.__q.push(m) } }""")
        seen = []
        for _ in range(10):
            page.wait_for_timeout(700); c = chip(page)
            if c: seen.append(c)
        ok(len(seen) >= 6, f"Bid/Ask chip gösteriliyor ({len(seen)} örnek)")
        if seen:
            ok(all(abs(c["spread"] - (c["ask"] - c["bid"])) < 0.011 for c in seen if c["spread"] is not None), "chip'teki spread = ask − bid")
            ok(all(c["ask"] > c["bid"] for c in seen), "ask > bid")
            ok(all(abs(c["pct"] - c["spread"] / ((c["ask"] + c["bid"]) / 2) * 100) < 0.002 for c in seen if c["pct"] is not None), "spread yüzdesi orta fiyata göre doğru")
            raw = page.evaluate("window.__q")
            rb = {round(m["bid"], 2) for m in raw}; ra = {round(m["ask"], 2) for m in raw}
            ok(len(raw) >= 5, f"ham akış mesajı alındı ({len(raw)})")
            ok(all(any(abs(c["bid"] - x) < 0.011 for x in rb) for c in seen), "chip'teki Bid değerleri backend akışındaki Bid'lerle eşleşiyor")
            ok(all(any(abs(c["ask"] - x) < 0.011 for x in ra) for c in seen), "chip'teki Ask değerleri backend akışındaki Ask'larla eşleşiyor")
            sp = [round(m["ask"] - m["bid"], 2) for m in raw]
            ok(len(set(sp)) > 1, f"bid ve ask bağımsız güncelleniyor (spread değişti: {sorted(set(sp))})")
        page.screenshot(path="/tmp/pc1_quote.png")

        # sembol değişimi: önceki sembolün fiyatı gösterilmez
        page.get_by_test_id("wl-row").filter(has_text="ETHUSDT").first.click()
        wrong = False; got = None
        for _ in range(12):
            page.wait_for_timeout(150); c = chip(page)
            if c:
                if c["bid"] > 20000: wrong = True
                got = c
        ok(not wrong, "ETHUSDT'ye geçince BTC fiyatı (>20000) hiç gösterilmedi")
        ok(got is not None and got["bid"] < 20000, f"ETHUSDT için kendi Bid/Ask'i geldi ({got})")

        # Coinbase: BTC-USD'de best bid/ask yok -> bekleniyor; ETH-USD'de var
        page.get_by_role("combobox").first.select_option(label="Coinbase"); page.wait_for_timeout(3500)
        page.get_by_test_id("wl-row").filter(has_text="BTC-USD").first.click(); page.wait_for_timeout(3000)
        ok(page.get_by_text("Bid/Ask verisi bekleniyor").count() == 1 and chip(page) is None, "Coinbase BTC-USD: veri yoksa 'bekleniyor' ve çizgi/chip yok (uydurma yok)")
        page.get_by_test_id("wl-row").filter(has_text="ETH-USD").first.click(); page.wait_for_timeout(2500)
        c = chip(page)
        ok(c is not None and abs((c["ask"] - c["bid"]) - 0.5) < 0.011, f"Coinbase ETH-USD gerçek ticker best_bid/best_ask: {c}")

        # bağlantı kopması: backend'i öldür -> eski fiyat gösterilmez
        page.get_by_role("combobox").first.select_option(label="Binance"); page.wait_for_timeout(3000)
        ok(chip(page) is not None, "kesinti öncesi chip var")
        subprocess.run(["pkill", "-f", "fake_stack.py"])
        page.wait_for_timeout(5000)
        ok(chip(page) is None, "bağlantı kopunca Bid/Ask chip'i kaldırıldı (eski fiyat güncel gösterilmedi)")
        ok(page.get_by_text("Bağlantı yok — Bid/Ask güncel değil").count() == 1, "bağlantı yok uyarısı gösterildi")
        page.screenshot(path="/tmp/pc1_offline.png")
        real = [e for e in errs if "favicon" not in e.lower() and "WebSocket" not in e and "ERR_" not in e and "Failed to load" not in e]
        ok(not real, f"beklenmeyen konsol hatası yok {real[:3]}")
        b.close()
    print("\nBAŞARISIZ:", fails if fails else "yok")
    raise SystemExit(1 if fails else 0)

main()
