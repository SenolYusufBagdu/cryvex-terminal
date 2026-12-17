"""REST + istemci WebSocket (hub) testleri; borsa adaptörü sahtedir."""
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.config import Settings
from app.exchanges.base import ExchangeAdapter, ExchangeError
from app.main import create_app
from app.models.events import CandleEvent, StreamStatus, Sub, QuoteEvent, TickerEvent
from app.models.market import Candle, SymbolInfo, Ticker, TickersResult


class FakeAdapter(ExchangeAdapter):
    stream_url = "ws://unused"

    def __init__(self, name):
        import httpx
        from app.exchanges.ratelimit import AsyncRateLimiter
        super().__init__(httpx.AsyncClient(), AsyncRateLimiter(rate=10, burst=10))
        self.name = name
        self.added: list[Sub] = []
        self.removed: list[Sub] = []
        self.fail = False
        self.candle_calls = []

    async def _fetch_symbols(self):
        return [SymbolInfo(exchange=self.name, symbol="BTCUSDT", base="BTC", quote="USDT", price_precision=2),
                SymbolInfo(exchange=self.name, symbol="ETHUSDT", base="ETH", quote="USDT", price_precision=2)]

    async def fetch_candles(self, symbol, interval, limit=500, end_time=None):
        self.candle_calls.append((symbol, interval, limit, end_time))
        if self.fail:
            raise ExchangeError(self.name, "kapalı", 502)
        return [Candle(time=1, open=1, high=2, low=0.5, close=1.5, volume=3)]

    async def fetch_tickers(self, symbols):
        return TickersResult(tickers=[Ticker(exchange=self.name, symbol=s, price=1.0, time=1) for s in symbols])

    def _wire_keys(self, sub): return []
    def _wire_messages(self, action, keys): return []
    async def _handle_message(self, raw): pass
    async def add_sub(self, sub): self.added.append(sub)
    async def remove_sub(self, sub): self.removed.append(sub)
    async def shutdown(self): pass


@pytest.fixture
def env():
    adapters = {"binance": FakeAdapter("binance"), "coinbase": FakeAdapter("coinbase")}
    app = create_app(Settings.from_env(), adapters)
    with TestClient(app) as client:
        yield client, adapters, app


def test_health_and_symbols_search(env):
    c, _, _ = env
    assert c.get("/api/health").json() == {"status": "ok"}
    r = c.get("/api/binance/symbols", params={"q": "eth"}).json()
    assert [s["symbol"] for s in r] == ["ETHUSDT"]


def test_candles_validation_and_paging_params(env):
    c, ad, _ = env
    assert c.get("/api/binance/candles", params={"symbol": "BTCUSDT", "interval": "1h", "limit": 10, "end": 1700}).status_code == 200
    assert ad["binance"].candle_calls[-1] == ("BTCUSDT", "1h", 10, 1700)
    assert c.get("/api/binance/candles", params={"symbol": "BTCUSDT", "interval": "4h"}).status_code == 422  # yalnızca 1h/1d
    assert c.get("/api/binance/candles", params={"symbol": "btc;drop", "interval": "1h"}).status_code == 422
    assert c.get("/api/kraken/candles", params={"symbol": "BTCUSDT", "interval": "1h"}).status_code == 422
    assert c.get("/api/binance/candles", params={"symbol": "BTCUSDT", "interval": "1h", "limit": 5000}).status_code == 422


def test_exchange_errors_are_reported_not_swallowed(env):
    c, ad, _ = env
    ad["binance"].fail = True
    r = c.get("/api/binance/candles", params={"symbol": "BTCUSDT", "interval": "1h"})
    assert r.status_code == 502 and "kapalı" in r.json()["detail"]


def test_tickers_limits(env):
    c, _, _ = env
    assert c.get("/api/coinbase/tickers", params={"symbols": "BTC-USD,ETH-USD"}).json()["tickers"][1]["symbol"] == "ETH-USD"
    assert c.get("/api/coinbase/tickers", params={"symbols": ""}).status_code == 422


def test_ws_subscribe_refcount_and_routing(env):
    c, ad, app = env
    with c.websocket_connect("/ws") as a, c.websocket_connect("/ws") as b:
        sub = {"op": "subscribe", "exchange": "binance", "kind": "candles", "symbol": "BTCUSDT", "interval": "1h"}
        a.send_json(sub)
        b.send_json(sub)
        a.send_json({"op": "subscribe", "exchange": "binance", "kind": "ticker", "symbol": "ETHUSDT"})
        a.send_json({"op": "subscribe", "exchange": "binance", "kind": "ticker", "symbol": "NOPE"})
        a.send_json({"op": "bogus"})  # geçersiz: hata dönmeli
        err = a.receive_json()
        assert err["type"] == "error" and "Geçersiz" in err["message"]

        hub = app.state.hub
        cand = Candle(time=5, open=1, high=2, low=1, close=2, volume=9)
        hub._on_event(CandleEvent("binance", "BTCUSDT", "1h", cand, False))
        hub._on_event(CandleEvent("binance", "BTCUSDT", "1d", cand, False))  # abone değil
        hub._on_event(TickerEvent(Ticker(exchange="binance", symbol="ETHUSDT", price=7, time=1)))
        ma, mb = a.receive_json(), b.receive_json()
        assert ma["type"] == "candle" and ma["interval"] == "1h" and ma["candle"]["close"] == 2
        assert mb == ma  # aynı abone ikisi de alır
        assert a.receive_json()["type"] == "ticker"

        # iki istemci aynı aboneliği paylaşır: borsa tarafına bir kez eklenir
        assert ad["binance"].added.count(Sub("candles", "BTCUSDT", "1h")) == 1
        a.send_json({**sub, "op": "unsubscribe"})
    # her iki istemci de kapandı: tüm abonelikler borsa tarafında kaldırılmış olmalı
    assert Sub("candles", "BTCUSDT", "1h") in ad["binance"].removed
    assert Sub("ticker", "ETHUSDT") in ad["binance"].removed


def test_ws_status_broadcast_and_late_joiner(env):
    c, _, app = env
    app.state.hub._on_event(StreamStatus("binance", "connected", attempt=0, resync=False))
    with c.websocket_connect("/ws") as ws:
        m = ws.receive_json()  # geç bağlanan, son durumu hemen alır
        assert m == {"type": "status", "exchange": "binance", "state": "connected", "detail": None, "attempt": 0, "resync": False}
        app.state.hub._on_event(StreamStatus("binance", "connected", attempt=1, resync=True))
        assert ws.receive_json()["resync"] is True


def test_ws_rejects_foreign_origin(env):
    c, _, _ = env
    with pytest.raises(WebSocketDisconnect):
        with c.websocket_connect("/ws", headers={"origin": "https://evil.example"}) as ws:
            ws.receive_json()
    with c.websocket_connect("/ws", headers={"origin": "http://127.0.0.1:5173"}):
        pass


def test_non_loopback_host_is_refused(monkeypatch):
    monkeypatch.setenv("BACKEND_HOST", "0.0.0.0")
    with pytest.raises(RuntimeError, match="loopback"):
        Settings.from_env()


def test_ws_quote_subscription_routes_only_quotes_for_symbol(env):
    c, ad, app = env
    with c.websocket_connect("/ws") as a:
        a.send_json({"op": "subscribe", "exchange": "binance", "kind": "quote", "symbol": "BTCUSDT"})
        hub = app.state.hub
        hub._on_event(QuoteEvent("binance", "ETHUSDT", 1.0, 2.0, None, None, 1))  # başka sembol: iletilmez
        hub._on_event(TickerEvent(Ticker(exchange="binance", symbol="BTCUSDT", price=7, time=1)))  # ticker aboneliği yok: iletilmez
        hub._on_event(QuoteEvent("binance", "BTCUSDT", 99.5, 100.5, 1.5, 2.5, 1700000000000))
        m = a.receive_json()
        assert m == {"type": "quote", "exchange": "binance", "symbol": "BTCUSDT", "bid": 99.5, "ask": 100.5, "bid_size": 1.5, "ask_size": 2.5, "time": 1700000000000}
        assert Sub("quote", "BTCUSDT") in ad["binance"].added
    assert Sub("quote", "BTCUSDT") in ad["binance"].removed
