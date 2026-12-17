"""YALNIZCA TEST: gerçek backend'i, borsa biçimlerini taklit eden sahte REST/WebSocket sunucularına bağlar.
Uygulama kodu hiçbir sahte veri içermez; bu betik sandbox'ta borsalara erişilemediği için uçtan uca sınamada kullanılır.

Çalıştırma:  cd backend && python ../tests/e2e/fake_stack.py
Bağlantıyı kopartmak için: touch /tmp/bgd_drop_binance   (veya /tmp/bgd_drop_coinbase)
"""
import asyncio
import calendar
import json
import math
import os
import sys
import time
from pathlib import Path

import httpx
import uvicorn
from websockets.asyncio.server import serve

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "backend"))
from app.config import Settings  # noqa: E402
from app.exchanges.binance import BinanceAdapter  # noqa: E402
from app.exchanges.coinbase import CoinbaseAdapter  # noqa: E402
from app.exchanges.fx import BridgeProvider, FxAdapter, FxStatus, OandaProvider  # noqa: E402
from app.exchanges.fx_catalog import CATALOG  # noqa: E402
from app.exchanges.ratelimit import AsyncRateLimiter  # noqa: E402
from app.main import create_app  # noqa: E402

BASES = {"BTC": 60000, "ETH": 3000, "BNB": 600, "SOL": 150, "XRP": 0.6, "DOGE": 0.15, "ADA": 0.45, "AVAX": 35, "LINK": 15, "DOT": 7}
COINBASE_MISSING = {"BNB"}  # Coinbase'de listelenmeyen bir sembol senaryosu
STEP = {"1h": 3600, "1d": 86400}


# Test düzeneği: sahte fiyat duvar saatine bağlı olduğundan, saate duyarlı testler (ör. alarm sürükleme) gün içinde farklı
# sonuç vermesin diye BGD_FAKE_OFFSET ile fiyat eğrisi sabit bir bölgeye kaydırılabilir (yalnızca test altyapısı).
OFFSET = float(os.environ.get("BGD_FAKE_OFFSET", "0"))


def price(base: str, t: float) -> float:
    t = t + OFFSET
    b = BASES.get(base, 10)
    return b * (1 + 0.06 * math.sin(t / 250000) + 0.012 * math.sin(t / 9000) + 0.004 * math.sin(t / 700))


def ohlcv(base: str, t0: int, step: int, upto: float | None = None):
    end = step if upto is None else max(1.0, min(step, upto - t0))
    pts = [price(base, t0 + end * k / 12) for k in range(13)]
    vol = (50 + 30 * math.sin(t0 / 5000)) * (end / step) * (1 if BASES.get(base, 10) < 1000 else 0.1)
    return pts[0], max(pts) * 1.0008, min(pts) * 0.9992, pts[-1], abs(vol) + 1


def split(symbol: str):
    if "-" in symbol:
        return symbol.split("-")[0]
    return symbol[:-4] if symbol.endswith("USDT") else symbol

FX_BASE = {"EUR": 1.08, "GBP": 1.27, "AUD": 0.66, "NZD": 0.61, "USD": 1.0, "CAD": 0.73, "CHF": 1.12, "JPY": 0.0066, "TRY": 0.031, "ZAR": 0.054,
           "MXN": 0.055, "SEK": 0.095, "NOK": 0.092, "SGD": 0.74, "HKD": 0.128}


def fx_mid(sym: str, t: float) -> float:
    """YALNIZCA TEST: parite orta fiyatı (USD değerlerinin oranı) + küçük salınım."""
    pair = CATALOG[sym]
    r = FX_BASE[pair.base] / FX_BASE[pair.quote]
    return r * (1 + 0.004 * math.sin(t / 40000) + 0.0008 * math.sin(t / 900) + 0.0002 * math.sin(t / 37))


def fx_ohlcv(sym: str, t0: int, step: int, upto: float):
    end = max(1.0, min(step, upto - t0))
    pts = [fx_mid(sym, t0 + end * k / 12) for k in range(13)]
    return pts[0], max(pts), min(pts), pts[-1]


def fx_rfc(ts: float) -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(ts)) + ".000000000Z"


def fx_rest(request: httpx.Request, now: float) -> httpx.Response:
    path, q = request.url.path, dict(request.url.params)
    if os.path.exists("/tmp/bgd_fx_fail") and path.endswith("/pricing"):  # kopma/yeniden bağlanma testi
        return httpx.Response(503, text="fake fx outage")
    if path == "/v3/accounts":
        return httpx.Response(200, json={"accounts": [{"id": "101-FAKE-001"}]})
    if path.endswith("/pricing"):
        out = []
        for ins in q["instruments"].split(","):
            sym = ins.replace("_", "")
            pip = CATALOG[sym].pip_size
            m = fx_mid(sym, now)
            half = pip * (0.6 + 0.2 * (int(now) % 4))  # spread zamanla değişir: 1.2-2.4 pip
            pr = CATALOG[sym].price_precision
            out.append({"instrument": ins, "time": fx_rfc(now), "tradeable": True,
                        "bids": [{"price": f"{m - half:.{pr}f}", "liquidity": 1000000}], "asks": [{"price": f"{m + half:.{pr}f}", "liquidity": 1000000}]})
        return httpx.Response(200, json={"prices": out})
    if "/candles" in path:
        sym = path.split("/")[3].replace("_", "")
        if sym not in CATALOG:
            return httpx.Response(400, json={"errorMessage": "Invalid instrument"})
        step = 3600 if q["granularity"] == "H1" else 86400
        n = int(q["count"])
        end = calendar.timegm(time.strptime(q["to"], "%Y-%m-%dT%H:%M:%SZ")) if "to" in q else int(now)
        last = end // step * step
        rows = []
        for i in range(n - 1, -1, -1):
            t0 = last - i * step
            o, h, l, c = fx_ohlcv(sym, t0, step, now)
            rows.append({"complete": t0 + step <= now, "volume": 800 + int(t0 / step) % 300, "time": fx_rfc(t0),
                         "mid": {"o": f"{o:.5f}", "h": f"{h:.5f}", "l": f"{l:.5f}", "c": f"{c:.5f}"}})
        return httpx.Response(200, json={"candles": rows})
    return httpx.Response(404, text=f"fake fx: {path}")


BRIDGE_UNSUPPORTED = {"dukascopy": {"USDTRY"}, "fxcm": {"EURTRY"}}


def bridge_rest(request: httpx.Request, now: float) -> httpx.Response:
    """YALNIZCA TEST: FXCM/Dukascopy köprü sözleşmesini taklit eder (gerçek sağlayıcı DEĞİL). fxcm: bid/ask'li, dukascopy: yalnızca fiyat."""
    kind = "fxcm" if request.url.host.startswith("fxcm") else "dukascopy"
    path, q = request.url.path, dict(request.url.params)
    down = os.path.exists(f"/tmp/bgd_bridge_fail_{kind}")
    if path == "/health":
        return httpx.Response(200, json={"connected": not down, "detail": "test: oturum kapandı" if down else None})
    if down:
        return httpx.Response(503, json={"error": "down"})
    if path == "/symbols":
        return httpx.Response(200, json={"symbols": [s for s in CATALOG if s not in BRIDGE_UNSUPPORTED[kind]]})
    if path == "/quotes":
        out = {}
        for sym in q["symbols"].split(","):
            m = fx_mid(sym, now); pip = CATALOG[sym].pip_size
            out[sym] = {"price": m, "time_ms": int(now * 1000)}
            if kind == "fxcm":
                out[sym].update(bid=m - pip * 0.4, ask=m + pip * 0.4)
        return httpx.Response(200, json={"quotes": out})
    if path == "/candles":
        sym, step, n = q["symbol"], 3600 if q["interval"] == "1h" else 86400, int(q["limit"])
        last = (int(q["end"]) - 1 if "end" in q else int(now)) // step * step
        rows = []
        for i in range(n - 1, -1, -1):
            t0 = last - i * step
            o, h, l, c = fx_ohlcv(sym, t0, step, now)
            rows.append({"time": t0, "open": o, "high": h, "low": l, "close": c, "volume": 500 + int(t0 / step) % 200})
        return httpx.Response(200, json=rows)
    return httpx.Response(404, text="fake bridge")


PYTH_FEEDS = {"c" * 63 + "1": ("Crypto.BTC/USD", "Crypto", "BTC"), "c" * 63 + "2": ("Crypto.ETH/USD", "Crypto", "ETH"),
              "c" * 63 + "3": ("FX.EUR/USD", "FX", "EUR"), "c" * 63 + "4": ("Metal.XAU/USD", "Metal", "XAU")}


def pyth_rest(request: httpx.Request, now: float) -> httpx.Response:
    """YALNIZCA TEST: Pyth Hermes/REST yanıt biçimini taklit eder (gerçek Pyth DEĞİL)."""
    if not request.headers.get("authorization", "").startswith("Bearer ") or os.path.exists("/tmp/bgd_pyth_fail"):
        return httpx.Response(401 if not os.path.exists("/tmp/bgd_pyth_fail") else 503, text="test")
    path = request.url.path
    if path == "/v2/price_feeds":
        return httpx.Response(200, json=[{"id": i, "attributes": {"symbol": v[0], "asset_type": v[1], "base": v[2], "quote_currency": "USD"}} for i, v in PYTH_FEEDS.items()])
    if path == "/v2/updates/price/latest":
        rows = []
        for i in request.url.params.get_list("ids[]"):
            if i in PYTH_FEEDS:
                b = PYTH_FEEDS[i][2]
                px = fx_mid("EURUSD", now) if b == "EUR" else (2350.0 + 5 * math.sin(now / 60) if b == "XAU" else price(b, now))
                rows.append({"id": i, "price": {"price": str(int(px * 1e8)), "conf": "100000", "expo": -8, "publish_time": int(now)}})
        return httpx.Response(200, json={"binary": {}, "parsed": rows})
    if path.endswith("/history"):
        q = dict(request.url.params)
        if os.path.exists("/tmp/bgd_pyth_nohist"):
            return httpx.Response(403, text="forbidden")
        base = {"Crypto.BTC/USD": "BTC", "Crypto.ETH/USD": "ETH"}.get(q["symbol"], "BTC")
        step = 3600 if q["resolution"] == "60" else 86400
        t0 = int(q["from"]) // step * step; ts, o, h, l, c = [], [], [], [], []
        while t0 < int(q["to"]) and t0 <= now:
            a, b_, c_, d_ = ohlcv(base, t0, step, now)[:4]
            ts.append(t0); o.append(a); h.append(b_); l.append(c_); c.append(d_); t0 += step
        return httpx.Response(200, json={"s": "ok", "t": ts, "o": o, "h": h, "l": l, "c": c, "v": [0] * len(ts)})
    return httpx.Response(404)


def rest_handler_sync(request: httpx.Request) -> httpx.Response:
    host, path, q = request.url.host, request.url.path, dict(request.url.params)
    now = time.time()
    if host in ("hermes.pyth.network", "pyth.dourolabs.app"):
        return pyth_rest(request, now)
    if host.endswith(".bridge.test"):
        return bridge_rest(request, now)
    if host == "api-fxpractice.oanda.com":
        return fx_rest(request, now)
    if host == "api.binance.com":
        if path == "/api/v3/exchangeInfo":
            syms = [{"symbol": f"{b}USDT", "status": "TRADING", "baseAsset": b, "quoteAsset": "USDT", "isSpotTradingAllowed": True,
                     "filters": [{"filterType": "PRICE_FILTER", "tickSize": "0.01000000" if BASES[b] > 1 else "0.00010000"}]} for b in BASES]
            syms.append({"symbol": "SOLBTC", "status": "TRADING", "baseAsset": "SOL", "quoteAsset": "BTC", "isSpotTradingAllowed": True, "filters": []})
            return httpx.Response(200, json={"symbols": syms})
        if path == "/api/v3/klines":
            step = STEP[q["interval"]]
            base = split(q["symbol"])
            if base not in BASES:
                return httpx.Response(400, json={"code": -1121, "msg": "Invalid symbol."})
            end_ms = int(q["endTime"]) if "endTime" in q else int(now * 1000)
            last = (end_ms // 1000) // step * step
            limit = int(q.get("limit", 500))
            rows = []
            for i in range(limit - 1, -1, -1):
                t0 = last - i * step
                o, h, l, c, v = ohlcv(base, t0, step, upto=now)
                rows.append([t0 * 1000, f"{o:.4f}", f"{h:.4f}", f"{l:.4f}", f"{c:.4f}", f"{v:.4f}", (t0 + step) * 1000 - 1, "0", 1, "0", "0", "0"])
            return httpx.Response(200, json=rows)
        if path == "/api/v3/ticker/24hr":
            out = []
            for s in json.loads(q["symbols"]):
                base = split(s)
                p, o = price(base, now), price(base, now - 86400)
                out.append({"symbol": s, "lastPrice": f"{p:.4f}", "openPrice": f"{o:.4f}", "priceChangePercent": f"{(p - o) / o * 100:.3f}",
                            "volume": f"{1234.5 + hash(s) % 1000}", "closeTime": int(now * 1000)})
            return httpx.Response(200, json=out)
    if host == "api.exchange.coinbase.com":
        if path == "/products":
            return httpx.Response(200, json=[{"id": f"{b}-USD", "base_currency": b, "quote_currency": "USD", "quote_increment": "0.01", "status": "online"}
                                            for b in BASES if b not in COINBASE_MISSING])
        if path.endswith("/candles"):
            pid = path.split("/")[2]
            base, step = split(pid), int(q["granularity"])
            from datetime import datetime
            s_ = datetime.fromisoformat(q["start"].replace("Z", "+00:00")).timestamp()
            e_ = datetime.fromisoformat(q["end"].replace("Z", "+00:00")).timestamp()
            rows = []
            t = int(e_) // step * step
            while t >= s_:
                o, h, l, c, v = ohlcv(base, t, step, upto=now)
                rows.append([t, l, h, o, c, v])
                t -= step
            return httpx.Response(200, json=rows[:300])
        if path.endswith("/stats"):
            base = split(path.split("/")[2])
            p, o = price(base, now), price(base, now - 86400)
            return httpx.Response(200, json={"open": f"{o:.4f}", "high": f"{p * 1.02:.4f}", "low": f"{p * 0.97:.4f}", "last": f"{p:.4f}", "volume": "987.6"})
    return httpx.Response(404, text=f"fake: {host}{path}")


async def rest_handler(request: httpx.Request) -> httpx.Response:
    delay = float(os.environ.get("FAKE_DELAY_MS", "0")) / 1000
    if delay:
        await asyncio.sleep(delay)
    return rest_handler_sync(request)


async def fake_binance_ws(ws):
    streams: set[str] = set()

    async def pump():
        while True:
            await asyncio.sleep(0.5)
            now = time.time()
            for s in list(streams):
                name, _, kind = s.partition("@")
                base = split(name.upper())
                if kind.startswith("kline_"):
                    iv = kind.split("_")[1]
                    step = STEP[iv]
                    t0 = int(now) // step * step
                    o, h, l, c, v = ohlcv(base, t0, step, upto=now)
                    data = {"e": "kline", "E": int(now * 1000), "s": name.upper(), "k": {"t": t0 * 1000, "T": (t0 + step) * 1000 - 1, "s": name.upper(), "i": iv,
                            "o": f"{o:.4f}", "c": f"{c:.4f}", "h": f"{h:.4f}", "l": f"{l:.4f}", "v": f"{v:.4f}", "x": False}}
                elif kind == "ticker":
                    p, o = price(base, now), price(base, now - 86400)
                    data = {"e": "24hrTicker", "E": int(now * 1000), "s": name.upper(), "c": f"{p:.4f}", "o": f"{o:.4f}", "P": f"{(p - o) / o * 100:.3f}", "v": "1500.5", "b": f"{p - 0.5:.4f}", "a": f"{p + 0.5:.4f}"}
                elif kind == "bookTicker":
                    p = price(base, now)
                    # bid ve ask bağımsız oynar (sahte borsa): spread zamanla değişir
                    data = {"u": int(now * 1000), "s": name.upper(), "b": f"{p - 0.5 - (int(now) % 3) * 0.1:.2f}", "B": "1.5", "a": f"{p + 0.5 + (int(now) % 2) * 0.2:.2f}", "A": "2.5"}
                else:
                    continue
                await ws.send(json.dumps({"stream": s, "data": data}))

    task = asyncio.create_task(pump())
    try:
        async for raw in ws:
            msg = json.loads(raw)
            if msg.get("method") == "SUBSCRIBE":
                streams.update(msg["params"])
            elif msg.get("method") == "UNSUBSCRIBE":
                streams.difference_update(msg["params"])
            await ws.send(json.dumps({"result": None, "id": msg.get("id")}))
    finally:
        task.cancel()


async def fake_coinbase_ws(ws):
    products: dict[str, set[str]] = {}
    tid = [1000]

    async def pump():
        while True:
            await asyncio.sleep(0.5)
            now = time.time()
            iso = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(now)) + ".000000Z"
            for ch, prods in list(products.items()):
                for pid in list(prods):
                    base = split(pid)
                    p = price(base, now)
                    if ch == "matches":
                        tid[0] += 1
                        await ws.send(json.dumps({"type": "match", "trade_id": tid[0], "product_id": pid, "price": f"{p:.4f}", "size": "0.05", "time": iso}))
                    elif ch == "ticker":
                        msg = {"type": "ticker", "product_id": pid, "price": f"{p:.4f}", "open_24h": f"{price(base, now - 86400):.4f}", "volume_24h": "987.6", "time": iso}
                        if pid != "BTC-USD":  # BTC-USD'de bilerek best_bid/best_ask yok: "veri yok" yolunu sınar
                            msg.update({"best_bid": f"{p - 0.25:.2f}", "best_ask": f"{p + 0.25:.2f}", "best_bid_size": "0.4", "best_ask_size": "0.6"})
                        await ws.send(json.dumps(msg))
                    elif ch == "heartbeat":
                        await ws.send(json.dumps({"type": "heartbeat", "product_id": pid}))

    task = asyncio.create_task(pump())
    try:
        async for raw in ws:
            msg = json.loads(raw)
            for c in msg.get("channels", []):
                s = products.setdefault(c["name"], set())
                if msg["type"] == "subscribe":
                    s.update(c["product_ids"])
                else:
                    s.difference_update(c["product_ids"])
    finally:
        task.cancel()


async def dropper(servers):
    while True:
        await asyncio.sleep(0.3)
        for name, srv in servers.items():
            flag = f"/tmp/bgd_drop_{name}"
            if os.path.exists(flag):
                os.remove(flag)
                for conn in list(srv.connections):
                    await conn.close()


TELEGRAM_LOG = "/tmp/bgd_telegram.jsonl"


def telegram_handler(request: httpx.Request) -> httpx.Response:
    """Sahte Telegram Bot API: gönderilen mesajları dosyaya yazar (BGD_FAKE_TELEGRAM_FAIL=1 ise 403 döner)."""
    method = request.url.path.rsplit("/", 1)[-1]
    body = json.loads(request.content) if request.content else {}
    if method == "getMe":
        return httpx.Response(200, json={"ok": True, "result": {"username": "bgd_test_bot", "first_name": "BGD Test"}})
    if method == "getUpdates":
        return httpx.Response(200, json={"ok": True, "result": [{"message": {"chat": {"id": 4242, "type": "private", "first_name": "Test"}}}]})
    if method == "sendMessage":
        if os.environ.get("BGD_FAKE_TELEGRAM_FAIL") == "1" or os.path.exists("/tmp/bgd_telegram_fail"):
            return httpx.Response(403, json={"ok": False, "description": "Forbidden: bot was blocked by the user"})
        with open(TELEGRAM_LOG, "a", encoding="utf-8") as f:
            f.write(json.dumps(body) + "\n")
        return httpx.Response(200, json={"ok": True, "result": {}})
    return httpx.Response(404, json={"ok": False, "description": "fake"})


async def main():
    bsrv = await serve(fake_binance_ws, "127.0.0.1", 9101)
    csrv = await serve(fake_coinbase_ws, "127.0.0.1", 9102)
    http = httpx.AsyncClient(transport=httpx.MockTransport(rest_handler))
    opts = {"backoff_base": 1.0, "backoff_max": 3.0, "stale_timeout": 15.0}
    bn = BinanceAdapter(http, AsyncRateLimiter(rate=1000, burst=1000), stream_options=opts)
    cb = CoinbaseAdapter(http, AsyncRateLimiter(rate=1000, burst=1000), stream_options=opts)
    fxp = OandaProvider("FAKE", None, False)
    fx = FxAdapter(http, AsyncRateLimiter(rate=1000, burst=1000), provider=fxp, poll_interval=0.5, stream_options={"backoff_base": 1.0, "backoff_max": 3.0},
                   status=FxStatus("OANDA", "poll", True, None, "development", "personal-dev", fxp.license_note))
    bridges = {}
    for k, label in (("fxcm", "FXCM"), ("dukascopy", "Dukascopy")):
        bp = BridgeProvider(label, f"http://{k}.bridge.test", "TEST köprüsü (sahte)")
        bridges[k] = FxAdapter(http, AsyncRateLimiter(rate=1000, burst=1000), provider=bp, name=k, poll_interval=0.5,
                               stream_options={"backoff_base": 1.0, "backoff_max": 3.0},
                               status=FxStatus(label, "poll", True, None, "development", "personal-dev", bp.license_note))
    from app.exchanges.pyth import PythAdapter
    py = PythAdapter(http, AsyncRateLimiter(rate=1000, burst=1000), key=None, poll_interval=0.5, stream_options={"backoff_base": 1.0, "backoff_max": 3.0})
    bn.stream_url, cb.stream_url = "ws://127.0.0.1:9101", "ws://127.0.0.1:9102"
    import dataclasses
    settings = dataclasses.replace(Settings.from_env(), telegram_token="111:FAKE-TEST-TOKEN", telegram_chat_id="4242")
    app = create_app(settings, {"binance": bn, "coinbase": cb, "fx": fx, "pyth": py, **bridges}, telegram_http=httpx.AsyncClient(transport=httpx.MockTransport(telegram_handler)))
    asyncio.create_task(dropper({"binance": bsrv, "coinbase": csrv}))
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=8000, log_level="warning"))
    await server.serve()


if __name__ == "__main__":
    asyncio.run(main())
