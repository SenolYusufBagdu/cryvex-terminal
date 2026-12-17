"""Pyth adaptörü. TÜMÜ SİMÜLASYON (httpx.MockTransport; Pyth belgelerindeki yanıt biçimleri). Gerçek Pyth bağlantısı DEĞİLDİR:
gerçek test için scripts/pyth_live_check.py kullanıcının makinesinde çalıştırılır."""
import asyncio
import dataclasses
import json
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.exchanges.base import ExchangeError
from app.exchanges.pyth import PythAdapter, bgd_symbol, scaled
from app.exchanges.ratelimit import AsyncRateLimiter
from app.main import create_app
from app.models.events import CandleEvent, StreamError, Sub, TickerEvent

KEY = "SENTINEL-PYTH-KEY-0123456789"
BTC, EUR = "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43", "a995d00bb36a63cef7fd2c287dc105fc8f3d93779f062f09551b0af3e81ec30b"
FEEDS = [
    {"id": BTC, "attributes": {"symbol": "Crypto.BTC/USD", "asset_type": "Crypto", "base": "BTC", "quote_currency": "USD"}},
    {"id": EUR, "attributes": {"symbol": "FX.EUR/USD", "asset_type": "FX", "base": "EUR", "quote_currency": "USD"}},
    {"id": "ab" * 32, "attributes": {"symbol": "Equity.US.VERYLONGTICKERNAME.PRE/USD", "asset_type": "Equity", "base": "X", "quote_currency": "USD"}},
]


class Sim:
    def __init__(self):
        self.fail = False
        self.now = int(time.time())
        self.hist_ok = True
        self.calls = []
        self.price = 6543210000000

    def __call__(self, req: httpx.Request) -> httpx.Response:
        self.calls.append(req)
        if self.fail:
            raise httpx.ConnectError("kapalı")
        if req.headers.get("authorization") != f"Bearer {KEY}":
            return httpx.Response(401, text=f"unauthorized {req.headers.get('authorization')}")
        p = req.url.path
        if p == "/v2/price_feeds":
            return httpx.Response(200, json=FEEDS)
        if p == "/v2/updates/price/latest":
            ids = req.url.params.get_list("ids[]")
            rows = []
            if BTC in ids:
                rows.append({"id": BTC, "price": {"price": str(self.price), "conf": "1000", "expo": -8, "publish_time": self.now}})
            if EUR in ids:
                rows.append({"id": EUR, "price": {"price": "108500000", "conf": "10", "expo": -8, "publish_time": self.now - 2}})
            return httpx.Response(200, json={"binary": {}, "parsed": rows})
        if p.endswith("/history"):
            if not self.hist_ok:
                return httpx.Response(403, text="forbidden")
            t0 = (self.now // 3600) * 3600 - 7200
            return httpx.Response(200, json={"s": "ok", "t": [t0, t0 + 3600], "o": [1, 2], "h": [3, 4], "l": [0.5, 1], "c": [2, 3], "v": [0, 0]})
        return httpx.Response(404)


def make(sim, key=KEY, **kw):
    http = httpx.AsyncClient(transport=httpx.MockTransport(sim))
    return PythAdapter(http, AsyncRateLimiter(rate=1000, burst=1000), key=key, poll_interval=0.01, **kw)


def run(c):
    return asyncio.run(c)


def test_scaled_and_symbol():
    assert scaled("6543210000000", -8) == pytest.approx(65432.1)
    assert scaled("0", -8) is None and scaled("x", -8) is None
    assert bgd_symbol("Crypto.BTC/USD") == "CRYPTO.BTCUSD"


def test_disabled_without_key():
    a = make(Sim(), key=None)
    assert a.status.enabled is False and "anahtar" in a.status.reason
    with pytest.raises(ExchangeError):
        run(a.get_symbols())


def test_discovery_mapping_groups():
    sim = Sim(); a = make(sim)
    syms = run(a.get_symbols())
    assert {s.symbol for s in syms} == {"CRYPTO.BTCUSD", "FX.EURUSD"}   # uzun sembol desteklenmez
    assert a.status.skipped_long == 1 and a.status.groups == {"Crypto": 1, "FX": 1} and a.status.feeds == 2
    assert a._ids["CRYPTO.BTCUSD"] == BTC


def test_tickers_real_scale_time_and_unsupported():
    sim = Sim(); a = make(sim)
    r = run(a.fetch_tickers(["CRYPTO.BTCUSD", "FX.EURUSD", "EQUITY.US.AAPLUSD"]))
    t = {x.symbol: x for x in r.tickers}
    assert t["CRYPTO.BTCUSD"].price == pytest.approx(65432.1) and t["CRYPTO.BTCUSD"].time == sim.now * 1000
    assert t["FX.EURUSD"].price == pytest.approx(1.085) and t["FX.EURUSD"].time == (sim.now - 2) * 1000
    assert "desteklenmiyor" in r.errors["EQUITY.US.AAPLUSD"]
    assert t["CRYPTO.BTCUSD"].bid is None and t["CRYPTO.BTCUSD"].ask is None   # bid/ask türetilmez
    assert a.status.last_publish_ts == sim.now and a.status.last_prices["CRYPTO.BTCUSD"]["age_s"] < 5


def test_auth_error_does_not_leak_key():
    sim = Sim(); a = make(sim, key=KEY)
    a._key = "yanlis-anahtar-123456"
    with pytest.raises(ExchangeError) as e:
        run(a.get_symbols())
    assert e.value.status == 401


def test_history_ok_and_fallback():
    sim = Sim(); a = make(sim)
    c = run(a.fetch_candles("CRYPTO.BTCUSD", "1h", 10))
    assert len(c) == 2 and c[0].high == 3 and a.status.history == "var"
    sim.hist_ok = False
    assert run(a.fetch_candles("CRYPTO.BTCUSD", "1h", 10)) == []        # geçmiş uydurulmaz
    assert a.status.history.startswith("yok") and "yerel canlı" in a.status.as_dict()["candle_source"]
    with pytest.raises(ExchangeError):
        run(a.fetch_candles("CRYPTO.BTCUSD", "1h", 10, int(time.time())))
    with pytest.raises(ExchangeError) as e:
        run(a.fetch_candles("NOPE.USD", "1h", 10))
    assert e.value.status == 404


def test_stream_ticker_candle_dedupe_disconnect_reconnect():
    async def go():
        sim = Sim(); sim.hist_ok = False
        a = make(sim, backoff_max=0.05, backoff_base=0.01) if False else make(sim, stream_options={"backoff_max": 0.05, "backoff_base": 0.02})
        ev = []
        a.attach(ev.append)
        await a.add_sub(Sub("ticker", "CRYPTO.BTCUSD"))
        await a.add_sub(Sub("candles", "CRYPTO.BTCUSD", "1h"))
        await asyncio.sleep(0.3)
        tick = [e for e in ev if isinstance(e, TickerEvent)]
        assert len(tick) == 1                                   # aynı yayın tekrar edilmez
        assert tick[0].ticker.price == pytest.approx(65432.1)
        cand = [e for e in ev if isinstance(e, CandleEvent)]
        assert cand and cand[-1].candle.volume == 0 and cand[-1].candle.time % 3600 == 0
        # yeni yayın -> yeni olay
        sim.price += 100000000; sim.now += 1
        await asyncio.sleep(0.2)
        assert len([e for e in ev if isinstance(e, TickerEvent)]) == 2
        # kopma
        sim.fail = True
        await asyncio.sleep(0.3)
        assert any(isinstance(e, StreamError) for e in ev)
        n = len([e for e in ev if isinstance(e, TickerEvent)])
        sim.fail = False; sim.price += 100000000; sim.now += 1
        await asyncio.sleep(0.5)
        assert len([e for e in ev if isinstance(e, TickerEvent)]) > n   # yeniden bağlandı
        assert a._stream.connected
        await a.shutdown()
    run(go())


def test_api_provider_flow(tmp_path):
    s = dataclasses.replace(Settings.from_env(), data_dir=tmp_path, pyth_key=None, oanda_token=None, tiingo_key=None)
    sim = Sim()
    from app.main import build_adapters
    http = httpx.AsyncClient(transport=httpx.MockTransport(sim))
    ad = build_adapters(http, settings=s)
    app = create_app(s, adapters=ad)
    with TestClient(app) as c:
        st = c.get("/api/pyth/status").json()
        assert st["enabled"] is False
        prov = next(p for p in c.get("/api/providers").json() if p["id"] == "pyth")
        assert prov["configured"] is False
        r = c.put("/api/providers/pyth", json={"values": {"key": KEY}})
        assert r.status_code == 200
        prov = next(p for p in r.json() if p["id"] == "pyth")
        assert prov["configured"] and KEY not in json.dumps(r.json())
        t = c.post("/api/providers/pyth/test").json()
        assert t["ok"] and "feed" in t["detail"] and t["price"] == pytest.approx(65432.1)
        assert KEY not in json.dumps(t)
        assert c.get("/api/pyth/symbols?q=BTC").json()[0]["symbol"] == "CRYPTO.BTCUSD"
        tk = c.get("/api/pyth/tickers?symbols=CRYPTO.BTCUSD,EQUITY.US.AAPLUSD").json()
        assert tk["tickers"][0]["price"] == pytest.approx(65432.1) and "EQUITY.US.AAPLUSD" in tk["errors"]
        con = next(p for p in c.get("/api/connections").json()["providers"] if p["name"] == "pyth")
        assert con["configured"] is True
        # bağımsızlık: binance/coinbase adaptörleri etkilenmedi
        assert {"binance", "coinbase", "fx"} <= set(ad)
        c.delete("/api/providers/pyth")
        assert c.get("/api/pyth/status").json()["enabled"] is False
