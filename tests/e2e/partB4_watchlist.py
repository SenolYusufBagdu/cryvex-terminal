"""Part B-4 uçtan uca: watchlist (çoklu liste, sürükle-sırala, grup, sütunlar, sıralama, kalıcılık)."""
import json
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:5173/"
PREFS = {"exchange": "Binance", "symbol": "BTCUSDT", "base": "BTC", "timeframe": "4H", "chartType": "Candlestick"}
fails = []
def ok(c, label):
    print(("OK   " if c else "FAIL ") + label)
    if not c: fails.append(label)

def order(page):
    return page.evaluate("[...document.querySelectorAll('[data-testid=wl-row]')].map(e=>e.dataset.symbol)")

def fill_prompt(page, text):
    page.get_by_role("textbox").last.fill(text); page.keyboard.press("Enter"); page.wait_for_timeout(250)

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
        o0 = order(page)
        ok(len(o0) == 10 and o0[0] == "BTCUSDT", f"varsayılan liste 10 sembol ({o0[:3]}…)")

        # sürükle-bırak: ilk satırı 4. satırın üstüne
        rows = page.get_by_test_id("wl-row")
        rows.nth(0).drag_to(rows.nth(3)); page.wait_for_timeout(300)
        o1 = order(page)
        ok(o1[3] == "BTCUSDT" and o1 != o0, f"sürükle-bırak sırayı değiştirdi ({o1[:5]})")

        # sıralama: değişim/fiyat/ad
        page.get_by_label("Sıralama", exact=True).select_option("name"); page.wait_for_timeout(250)
        o2 = order(page); ok(o2 == sorted(o2), "ada göre sıralama")
        page.get_by_label("Sıralama", exact=True).select_option("price"); page.wait_for_timeout(250)
        prices = page.evaluate("[...document.querySelectorAll('[data-testid=wl-row] [data-col=price]')].map(e=>parseFloat(e.textContent.replace(/,/g,'')))")
        ok(prices == sorted(prices, reverse=True), f"fiyata göre azalan sıralama ({prices[:3]})")
        page.get_by_role("button", name="Azalan sıra").click(); page.wait_for_timeout(250)
        prices = page.evaluate("[...document.querySelectorAll('[data-testid=wl-row] [data-col=price]')].map(e=>parseFloat(e.textContent.replace(/,/g,'')))")
        ok(prices == sorted(prices), "yön değiştirilince artan")
        page.get_by_label("Sıralama", exact=True).select_option("volume"); page.get_by_label("Sıralama", exact=True).select_option("change"); page.wait_for_timeout(200)
        page.get_by_label("Sıralama", exact=True).select_option("manual"); page.wait_for_timeout(250)
        ok(order(page) == o1, "elle sıraya dönünce sürüklenen düzen korundu")

        # sütunlar
        page.get_by_role("button", name="Sütunlar").click()
        page.get_by_label("Sütun: Hacim").uncheck(); page.get_by_label("Sütun: Değişim %").uncheck(); page.wait_for_timeout(250)
        ok(page.locator("[data-col=volume]").filter(has_text="Hacim").count() == 0 and page.locator("[data-col=change]").count() == 0 and page.locator("[data-col=price]").count() == 10, "hacim ve değişim sütunları gizlendi, fiyat duruyor")
        page.get_by_label("Sütun: Hacim").check(); page.get_by_label("Sütun: Değişim %").check(); page.get_by_label("Sütun: Fiyat").uncheck(); page.wait_for_timeout(250)
        ok(page.locator("[data-col=price]").count() == 0 and page.locator("[data-col=change]").count() == 10, "fiyat gizlendi, değişim/hacim geri geldi")
        page.get_by_label("Sütun: Fiyat").check(); page.get_by_role("button", name="Sütunlar").click()

        # çoklu liste
        page.get_by_role("button", name="Yeni liste").click(); page.wait_for_timeout(250); fill_prompt(page, "Scalp")
        ok(len(order(page)) == 0, "yeni liste boş ve aktif")
        page.get_by_role("textbox", name="Sembol ara").fill("SOL"); page.wait_for_timeout(300)
        page.get_by_role("button", name="+ Ekle").first.click(); page.wait_for_timeout(200)
        page.get_by_role("textbox", name="Sembol ara").fill(""); page.wait_for_timeout(300)
        o3 = order(page); ok(len(o3) == 1 and "SOL" in o3[0], f"yeni listeye sembol eklendi {o3}")
        page.get_by_role("button", name="Listeyi yeniden adlandır").click(); page.wait_for_timeout(250); fill_prompt(page, "Scalp 2")
        ok("Scalp 2" in page.get_by_label("İzleme listesi").inner_text(), "liste yeniden adlandırıldı")
        # gruplar
        page.get_by_role("button", name="Grup ekle").click(); page.wait_for_timeout(250); fill_prompt(page, "Memecoin")
        ok(page.get_by_test_id("wl-group").count() == 1, "grup eklendi")
        page.get_by_test_id("wl-row").first.drag_to(page.get_by_test_id("wl-group").first); page.wait_for_timeout(300)
        ok("1" in page.get_by_test_id("wl-group").first.inner_text(), f"sembol gruba taşındı ({page.get_by_test_id('wl-group').first.inner_text()!r})")
        page.get_by_test_id("wl-group").first.get_by_role("button", name=r"Memecoin grubunu kapat".replace("kapat", "kapat")).click(); page.wait_for_timeout(250)
        ok(len(order(page)) == 0, "grup daraltıldı")
        page.get_by_test_id("wl-group").first.get_by_role("button", name="Memecoin grubunu aç").click(); page.wait_for_timeout(250)
        page.screenshot(path="/tmp/pb4_watchlist.png")

        # kalıcılık
        page.reload(); page.wait_for_timeout(3500)
        ok("Scalp 2" in page.get_by_label("İzleme listesi").inner_text(), "aktif liste yeniden yüklemeden sonra duruyor")
        ok(len(order(page)) == 1 and page.get_by_test_id("wl-group").count() == 1, "grup ve sembol kalıcı")
        page.get_by_label("İzleme listesi").select_option(label="Ana liste"); page.wait_for_timeout(300)
        ok(order(page) == o1, "Ana liste sırası kalıcı")
        # liste sil
        page.get_by_label("İzleme listesi").select_option(label="Scalp 2"); page.get_by_role("button", name="Listeyi sil").click(); page.wait_for_timeout(300)
        ok("Scalp 2" not in page.get_by_label("İzleme listesi").inner_text(), "liste silindi")
        ok(page.get_by_role("button", name="Listeyi sil").is_disabled(), "son liste silinemez (buton pasif)")
        real = [e for e in errs if "favicon" not in e.lower()]
        ok(not real, f"konsol hatası yok {real[:3]}")
        b.close()
    print("\nBAŞARISIZ:", fails if fails else "yok")
    raise SystemExit(1 if fails else 0)

main()
