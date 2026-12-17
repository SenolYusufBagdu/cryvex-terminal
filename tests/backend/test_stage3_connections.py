"""Aşama 3: bağlantı izleyicisi + önbellekli hızlı açılış. Borsa yanıtları SİMÜLASYON; mantık gerçektir."""
import dataclasses
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.connections import ConnectionMonitor, classify_error
from app.database.candle_cache import CandleCache
from app.main import build_adapters, create_app
from app.models.events import StreamStatus
from app.models.market import Candle


class Clock:
    def __init__(self): self.t = 1000.0
    def __call__(self): return self.t


def ad(enabled=True, reason=None):
    return SimpleNamespace(status=SimpleNamespace(enabled=enabled, reason=reason))


def snap(m, name="binance", adapter=None, subs=0):
    return m.snapshot({name: adapter or SimpleNamespace()}, {name: subs})[0]


def st(ex, state, **kw):
    return StreamStatus(ex, state, kw.get("detail"), kw.get("attempt", 0), kw.get("resync", False))


def test_classify():
    assert classify_error(401, "x") == "auth" and classify_error(403, "x") == "auth"
    assert classify_error(429, "x") == "rate" and classify_error(None, "Hız sınırı aşıldı") == "rate"
    assert classify_error(502, "boom") == "other"


def test_state_machine_all_seven():
    clk = Clock(); m = ConnectionMonitor(clk)
    assert snap(m)["state"] == "disconnected"
    m.observe(st("binance", "connecting")); assert snap(m)["state"] == "connecting"
    m.observe(st("binance", "connected")); assert snap(m)["state"] == "connected"
    m.observe(st("binance", "reconnecting", attempt=2)); s = snap(m)
    assert s["state"] == "reconnecting" and s["reconnect"]["attempt"] == 2
    assert s["reconnect"]["count"] == 1 and s["reconnect"]["last_time"] == clk.t
    m.observe(st("binance", "reconnecting", attempt=3)); assert snap(m)["reconnect"]["count"] == 1  # aynı kesinti tek sayılır
    m.observe(st("binance", "connected"))
    clk.t += 100  # abonelik var, fiyat yok → bayat
    assert snap(m, subs=3)["state"] == "stale"
    assert snap(m, subs=0)["state"] == "connected"  # abonelik yoksa bayat iddiası yok
    m.record_rest("binance", False, 5, 429, "Hız sınırı aşıldı", 30)
    assert snap(m)["state"] == "rate_limited"
    clk.t += 31
    assert snap(m)["state"] != "rate_limited"
    m.record_rest("binance", False, 5, 401, "HTTP 401")
    s = snap(m); assert s["state"] == "auth_error" and "401" in s["error"]
    m.record_rest("binance", True, 12.5)
    s = snap(m); assert s["state"] != "auth_error" and s["latency_ms"] == 12.5


def test_fx_not_configured_is_disconnected_with_reason():
    m = ConnectionMonitor(Clock())
    s = snap(m, "fx", ad(False, "OANDA anahtarı yok"))
    assert s["state"] == "disconnected" and s["configured"] is False and "OANDA" in s["detail"]


def test_provider_isolation():
    m = ConnectionMonitor(Clock())
    m.record_rest("fx", False, 1, 401, "HTTP 401")
    m.observe(st("binance", "connected"))
    out = {p["name"]: p for p in m.snapshot({"fx": ad(), "binance": SimpleNamespace()}, {})}
    assert out["fx"]["state"] == "auth_error" and out["binance"]["state"] == "connected"


def test_last_times_and_error_truncated():
    clk = Clock(); m = ConnectionMonitor(clk)
    m.observe(SimpleNamespace(exchange="binance"))  # tanınmayan tür: yok sayılır
    assert snap(m)["last_price_time"] is None
    m.record_rest("binance", False, 1, 502, "x" * 5000)
    assert len(snap(m)["error"]) <= 300


def test_candle_cache_latest_and_meta():
    db = CandleCache(":memory:")
    cs = [Candle(time=h * 3600, open=1, high=2, low=0, close=1, volume=1) for h in range(5)]
    assert db.latest("binance", "X", "1h", 10) == ([], None)
    db.put("binance", "X", "1h", cs, now=10 * 3600, latest=True)
    rows, upd = db.latest("binance", "X", "1h", 3)
    assert [r.time for r in rows] == [2 * 3600, 3 * 3600, 4 * 3600] and upd == 10 * 3600
    db.put("binance", "X", "1h", cs, now=20 * 3600)  # latest=False: damga değişmez
    assert db.latest("binance", "X", "1h", 3)[1] == 10 * 3600
    assert db.latest("coinbase", "X", "1h", 3) == ([], None)  # sağlayıcı izolasyonu


@pytest.fixture()
def app_client(tmp_path):
    state = {"fail": 0}

    def handler(req: httpx.Request) -> httpx.Response:
        if state["fail"]:
            return httpx.Response(state["fail"], text="down")
        rows = [[h * 3600 * 1000, "1", "2", "0.5", "1.5", "3", 0, "0", 0, "0", "0", "0"] for h in range(3, 8)]
        return httpx.Response(200, json=rows)

    s = dataclasses.replace(Settings.from_env(), data_dir=tmp_path)
    http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    with TestClient(create_app(s, build_adapters(http, settings=s))) as cl:
        yield cl, state


def test_connections_endpoint_and_cached_flow(app_client):
    cl, state = app_client
    r = cl.get("/api/connections").json()
    names = {p["name"] for p in r["providers"]}
    assert names == {"binance", "coinbase", "fx", "fxcm", "dukascopy", "pyth"}
    assert all(p["state"] in ("connected", "connecting", "disconnected", "reconnecting", "auth_error", "rate_limited", "stale") for p in r["providers"])
    empty = cl.get("/api/binance/candles/cached", params={"symbol": "BTCUSDT", "interval": "1h"}).json()
    assert empty["candles"] == [] and empty["updated_at"] is None
    cl.get("/api/binance/candles", params={"symbol": "BTCUSDT", "interval": "1h", "limit": 5})
    cached = cl.get("/api/binance/candles/cached", params={"symbol": "BTCUSDT", "interval": "1h"}).json()
    assert cached["source"] == "cache" and len(cached["candles"]) == 5 and cached["updated_at"] is not None
    assert cl.get("/api/coinbase/candles/cached", params={"symbol": "BTCUSDT", "interval": "1h"}).json()["candles"] == []
    b = {p["name"]: p for p in cl.get("/api/connections").json()["providers"]}["binance"]
    assert b["state"] == "connected" and b["latency_ms"] is not None and b["last_success_time"] is not None
    state["fail"] = 429
    cl.get("/api/binance/candles", params={"symbol": "BTCUSDT", "interval": "1h", "limit": 5})
    p = {p["name"]: p for p in cl.get("/api/connections").json()["providers"]}
    assert p["binance"]["state"] == "rate_limited" and p["coinbase"]["state"] == "disconnected"
    state["fail"] = 0


def test_cached_validates_symbol(app_client):
    cl, _ = app_client
    assert cl.get("/api/binance/candles/cached", params={"symbol": "bad sym", "interval": "1h"}).status_code == 422
    assert cl.get("/api/binance/candles/cached", params={"symbol": "BTCUSDT", "interval": "5m"}).status_code == 422
