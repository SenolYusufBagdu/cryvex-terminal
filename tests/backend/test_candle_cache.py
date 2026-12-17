"""Mum geçmişi önbelleği (SQLite). Borsa yanıtları SİMÜLASYON; önbellek mantığı gerçektir."""
import dataclasses

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.database.candle_cache import CandleCache
from app.main import build_adapters, create_app
from app.models.market import Candle


def c(t, p=1.0):
    return Candle(time=t, open=p, high=p + 1, low=p - 1, close=p, volume=2)


def test_only_closed_candles_stored_and_before_order():
    db = CandleCache(":memory:")
    now = 10 * 3600 + 100
    assert db.put("binance", "BTCUSDT", "1h", [c(h * 3600) for h in range(11)], now=now) == 10  # 10. saat açık: yazılmaz
    got = db.before("binance", "BTCUSDT", "1h", 5 * 3600, 3)
    assert [x.time for x in got] == [2 * 3600, 3 * 3600, 4 * 3600]  # end hariç, eskiden yeniye


def test_exchanges_are_isolated_and_upsert():
    db = CandleCache(":memory:")
    db.put("binance", "BTCUSDT", "1h", [c(0, 1)], now=99999)
    db.put("coinbase", "BTCUSDT", "1h", [c(0, 5)], now=99999)
    db.put("binance", "BTCUSDT", "1h", [c(0, 3)], now=99999)
    assert db.before("binance", "BTCUSDT", "1h", 10, 5)[0].close == 3
    assert db.before("coinbase", "BTCUSDT", "1h", 10, 5)[0].close == 5
    assert db.count() == 2


def test_prune_drops_oldest():
    db = CandleCache(":memory:")
    db.put("binance", "X", "1h", [c(h * 3600) for h in range(100)], now=10**9)
    assert db.prune(max_rows=200) == 0
    assert db.prune(max_rows=50) > 0 and db.count() <= 50
    assert db.before("binance", "X", "1h", 10**9, 100)[-1].time == 99 * 3600  # en yeniler kalır


@pytest.fixture()
def app_client(tmp_path):
    state = {"fail": False}

    def handler(req: httpx.Request) -> httpx.Response:
        if state["fail"]:
            return httpx.Response(503, text="down")
        # Binance klines: [openTime ms, o, h, l, c, v, closeTime, ...]
        rows = [[h * 3600 * 1000, "1", "2", "0.5", "1.5", "3", 0, "0", 0, "0", "0", "0"] for h in range(3, 8)]
        return httpx.Response(200, json=rows)

    s = dataclasses.replace(Settings.from_env(), data_dir=tmp_path)
    http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    app = create_app(s, build_adapters(http, settings=s))
    with TestClient(app) as cl:
        yield cl, state


def test_history_falls_back_to_cache_but_latest_never_stale(app_client):
    cl, state = app_client
    ok = cl.get("/api/binance/candles", params={"symbol": "BTCUSDT", "interval": "1h", "limit": 5, "end": 8 * 3600})
    assert ok.status_code == 200 and len(ok.json()) == 5 and "x-bgd-source" not in ok.headers
    state["fail"] = True
    hist = cl.get("/api/binance/candles", params={"symbol": "BTCUSDT", "interval": "1h", "limit": 5, "end": 8 * 3600})
    assert hist.status_code == 200 and hist.headers["x-bgd-source"] == "cache" and len(hist.json()) == 5
    latest = cl.get("/api/binance/candles", params={"symbol": "BTCUSDT", "interval": "1h", "limit": 5})
    assert latest.status_code in (429, 502)  # en güncel istek bayat veriyle yanıtlanmaz
    other = cl.get("/api/coinbase/candles", params={"symbol": "BTCUSDT", "interval": "1h", "limit": 5, "end": 8 * 3600})
    assert other.status_code in (429, 502)  # başka borsanın önbelleği karışmaz
