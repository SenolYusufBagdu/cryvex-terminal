#!/usr/bin/env python3
"""Pyth GERÇEK bağlantı denetimi (kullanıcının makinesinde çalıştırılır; yalnızca Python standart kütüphanesi).
Kullanım (PowerShell):  $env:PYTH_API_KEY="..." ; python scripts/pyth_live_check.py
Anahtar yalnızca bu süreçte kullanılır; ekrana/dosyaya yazılmaz. Çıktıyı (anahtarsız) rapora yapıştırabilirsiniz."""
import json, os, sys, time, urllib.request, urllib.error

KEY = os.environ.get("PYTH_API_KEY", "")
HERMES = os.environ.get("PYTH_HERMES_URL", "https://hermes.pyth.network").rstrip("/")
HIST = os.environ.get("PYTH_HISTORY_URL", "https://pyth.dourolabs.app/v1").rstrip("/")
CHAN = os.environ.get("PYTH_CHANNEL", "fixed_rate@200ms")
HKEY = os.environ.get("PYTH_HISTORY_API_KEY", KEY)
res = []

def get(url, key):
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {key}"} if key else {})
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read()), time.time() - t0
    except urllib.error.HTTPError as e:
        return e.code, e.read()[:200].decode("utf-8", "replace").replace(key or "\0", "***"), time.time() - t0
    except Exception as e:  # noqa
        return 0, f"{type(e).__name__}: {e}".replace(key or "\0", "***"), time.time() - t0

def check(name, ok, detail=""):
    res.append(ok); print(("OK   " if ok else "FAIL ") + name + (f" — {detail}" if detail else ""))

if not KEY:
    print("PYTH_API_KEY ortam değişkeni yok."); sys.exit(2)
st, feeds, dt = get(f"{HERMES}/v2/price_feeds", KEY)
check("1 Hermes feed keşfi", st == 200 and isinstance(feeds, list) and len(feeds) > 0, f"HTTP {st}, {len(feeds) if isinstance(feeds, list) else feeds}, {dt:.2f}s")
if not isinstance(feeds, list): sys.exit(1)
groups = {}
for f in feeds: groups[f["attributes"].get("asset_type")] = groups.get(f["attributes"].get("asset_type"), 0) + 1
print("     gruplar:", groups)
by = {f["attributes"]["symbol"]: f["id"] for f in feeds}
want = [s for s in ("Crypto.BTC/USD", "FX.EUR/USD", "Metal.XAU/USD") if s in by]
check("2 Beklenen feed'ler mevcut", len(want) >= 1, f"bulunan: {want}; eksik: {[s for s in ('Crypto.BTC/USD','FX.EUR/USD','Metal.XAU/USD') if s not in by]}")
q = "&".join(f"ids[]={by[s]}" for s in want)
st, d, dt = get(f"{HERMES}/v2/updates/price/latest?{q}&parsed=true", KEY)
check("3 Gerçek canlı fiyat", st == 200 and isinstance(d, dict) and d.get("parsed"), f"HTTP {st}, {dt:.2f}s")
if isinstance(d, dict):
    now = time.time(); rid = {v: k for k, v in by.items()}
    for r in d.get("parsed", []):
        p = r["price"]; v = int(p["price"]) * 10 ** int(p["expo"]); age = now - int(p["publish_time"])
        print(f"     {rid.get(r['id'])}: {v}  (yayın {age:.1f} sn önce, conf={int(p['conf'])*10**int(p['expo'])})")
        check(f"4 Zaman damgası makul ({rid.get(r['id'])})", -5 < age < 600, f"{age:.1f} sn")
st, bad, _ = get(f"{HERMES}/v2/updates/price/latest?ids[]={'00'*32}&parsed=true", KEY)
check("5 Geçersiz feed dürüstçe reddedilir/boş döner", st in (400, 404) or (st == 200 and not bad.get("parsed")), f"HTTP {st}")
st, _, _ = get(f"{HERMES}/v2/price_feeds", "yanlis")
check("6 Yanlış anahtar reddedilir (kimlik doğrulama gerçekten uygulanıyor)", st in (401, 403), f"HTTP {st}")
now = int(time.time())
st, h, dt = get(f"{HIST}/{CHAN}/history?symbol=Crypto.BTC/USD&resolution=60&from={now-6*3600}&to={now}", HKEY)
check("7 Geçmiş OHLC (Pyth REST)", st == 200 and isinstance(h, dict) and h.get("s") == "ok" and len(h.get("t", [])) > 0, f"HTTP {st}, {dt:.2f}s" + (f", {len(h['t'])} mum, son t={h['t'][-1]}" if isinstance(h, dict) and h.get('t') else f" {h if not isinstance(h, dict) else h.get('s')}"))
print("\nSONUÇ:", "TÜMÜ GEÇTİ" if all(res) else f"{res.count(False)} başarısız"); sys.exit(0 if all(res) else 1)
