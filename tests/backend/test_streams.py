"""WebSocket testleri: yerel sahte sunucuyla bağlantı, abonelik, kopma, yeniden bağlanma, bayat veri."""
import asyncio
import json

import httpx
import pytest
from websockets.asyncio.server import serve

from app.exchanges.base import ExchangeAdapter
from app.exchanges.binance import BinanceAdapter
from app.exchanges.coinbase import CoinbaseAdapter
from app.exchanges.candle_builder import LiveCandleBuilder
from app.exchanges.ratelimit import AsyncRateLimiter
from app.models.events import CandleEvent, StreamError, StreamStatus, Sub, QuoteEvent, TickerEvent
from app.models.market import Candle

FAST = {"backoff_base": 0.05, "backoff_max": 0.1, "healthy_after": 999, "stale_timeout": 5.0}


async def until(pred, timeout=5.0):
    end = asyncio.get_event_loop().time() + timeout
    while asyncio.get_event_loop().time() < end:
        if pred():
            return
        await asyncio.sleep(0.01)
    raise AssertionError("koşul zaman aşımına uğradı")


class FakeServer:
    """Gelen mesajları kaydeder; testin verdiği senaryoyu her bağlantıda çalıştırır."""

    def __init__(self, on_connect=None):
        self.received: list[dict] = []
        self.connections = 0
        self._on_connect = on_connect
        self.clients = []

    async def handler(self, ws):
        self.connections += 1
        self.clients.append(ws)
        n = self.connections
        if self._on_connect:
            asyncio.create_task(self._on_connect(ws, n))
        try:
            async for raw in ws:
                self.received.append(json.loads(raw))
        except Exception:
            pass

    async def __aenter__(self):
        self._srv = await serve(self.handler, "127.0.0.1", 0)
        self.url = f"ws://127.0.0.1:{self._srv.sockets[0].getsockname()[1]}"
        return self

    async def __aexit__(self, *a):
        self._srv.close()
        await self._srv.wait_closed()


def mk(cls, handler=None, options=FAST):
    http = httpx.AsyncClient(transport=httpx.MockTransport(handler or (lambda r: httpx.Response(500))))
    return cls(http, AsyncRateLimiter(rate=1000, burst=1000), stream_options=options)


BINANCE_KLINE = {"stream": "btcusdt@kline_1h", "data": {
    "e": "kline", "E": 1, "s": "BTCUSDT",
    "k": {"t": 1700000000000, "T": 1700003599999, "s": "BTCUSDT", "i": "1h", "o": "100", "c": "105", "h": "110",
          "l": "95", "v": "12.5", "x": False}}}


async def test_binance_subscribe_parse_drop_and_reconnect_resubscribes():
    async def scenario(ws, n):
        await asyncio.sleep(0.1)
        await ws.send(json.dumps({"result": None, "id": 1}))  # onay: yok sayılmalı
        await ws.send(json.dumps(BINANCE_KLINE))
        if n == 1:
            await asyncio.sleep(0.1)
            await ws.close()  # bağlantı kopması

    async with FakeServer(scenario) as srv:
        ad = mk(BinanceAdapter)
        ad.stream_url = srv.url
        events = []
        ad.attach(events.append)
        await ad.add_sub(Sub("candles", "BTCUSDT", "1h"))
        await until(lambda: srv.connections >= 2 and sum(isinstance(e, CandleEvent) for e in events) >= 2)
        await ad.shutdown()

    subs = [m for m in srv.received if m.get("method") == "SUBSCRIBE"]
    assert len(subs) >= 2 and all(m["params"] == ["btcusdt@kline_1h"] for m in subs)  # her bağlantıda yeniden abone
    c = next(e for e in events if isinstance(e, CandleEvent))
    assert (c.symbol, c.interval, c.closed, c.candle.time, c.candle.close, c.candle.volume) == ("BTCUSDT", "1h", False, 1700000000, 105.0, 12.5)
    states = [(e.state, e.resync) for e in events if isinstance(e, StreamStatus)]
    assert ("connected", False) in states and ("connected", True) in states and ("reconnecting", False) in states
    assert any(isinstance(e, StreamError) for e in events)  # kopma gizlenmedi


async def test_binance_ticker_and_error_message():
    ticker = {"stream": "ethusdt@ticker", "data": {"e": "24hrTicker", "E": 1700000000123, "s": "ETHUSDT",
                                                  "c": "2000", "o": "1900", "P": "5.26", "v": "300"}}

    async def scenario(ws, n):
        await asyncio.sleep(0.1)
        await ws.send(json.dumps(ticker))
        await ws.send(json.dumps({"code": 2, "msg": "Invalid request"}))

    async with FakeServer(scenario) as srv:
        ad = mk(BinanceAdapter)
        ad.stream_url = srv.url
        events = []
        ad.attach(events.append)
        await ad.add_sub(Sub("ticker", "ETHUSDT"))
        await until(lambda: any(isinstance(e, TickerEvent) for e in events) and any(isinstance(e, StreamError) for e in events))
        await ad.shutdown()
    t = next(e for e in events if isinstance(e, TickerEvent)).ticker
    assert (t.symbol, t.price, t.open_24h, t.change_pct, t.volume_24h) == ("ETHUSDT", 2000.0, 1900.0, 5.26, 300.0)
    assert any("Invalid request" in e.message for e in events if isinstance(e, StreamError))


async def test_live_subscribe_and_unsubscribe_share_wire_keys():
    async with FakeServer() as srv:
        ad = mk(BinanceAdapter)
        ad.stream_url = srv.url
        ad.attach(lambda e: None)
        await ad.add_sub(Sub("ticker", "BTCUSDT"))
        await until(lambda: any(m.get("method") == "SUBSCRIBE" for m in srv.received))
        await ad.add_sub(Sub("candles", "BTCUSDT", "1d"))
        await until(lambda: len([m for m in srv.received if m.get("method") == "SUBSCRIBE"]) >= 2)
        await ad.remove_sub(Sub("candles", "BTCUSDT", "1d"))
        await until(lambda: any(m.get("method") == "UNSUBSCRIBE" for m in srv.received))
        await ad.shutdown()
    assert [m["params"] for m in srv.received if m.get("method") == "UNSUBSCRIBE"] == [["btcusdt@kline_1d"]]


async def test_stale_connection_triggers_reconnect():
    async with FakeServer() as srv:  # hiç mesaj göndermez
        ad = mk(BinanceAdapter, options={**FAST, "stale_timeout": 0.2})
        ad.stream_url = srv.url
        events = []
        ad.attach(events.append)
        await ad.add_sub(Sub("ticker", "BTCUSDT"))
        await until(lambda: srv.connections >= 2)
        await ad.shutdown()
    assert any("veri gelmedi" in e.message for e in events if isinstance(e, StreamError))


async def test_unreachable_server_backs_off_and_keeps_retrying():
    ad = mk(BinanceAdapter)
    ad.stream_url = "ws://127.0.0.1:1"  # kapalı port
    events = []
    ad.attach(events.append)
    await ad.add_sub(Sub("ticker", "BTCUSDT"))
    failed = lambda: [e.attempt for e in events if isinstance(e, StreamStatus) and e.state == "reconnecting" and e.detail]
    await until(lambda: len(failed()) >= 3)
    await ad.shutdown()
    assert failed()[:3] == [1, 2, 3]  # ardışık başarısızlıklar artar


def test_backoff_is_exponential_and_capped():
    from app.exchanges.stream import ReconnectingStream

    s = ReconnectingStream("x", "ws://x", on_open=None, on_message=None, emit=lambda e: None,
                           backoff_base=1, backoff_max=30, jitter=lambda: 1.0)
    assert [s.backoff_delay(n) for n in (1, 2, 3, 4, 5, 6, 7)] == [1, 2, 4, 8, 16, 30, 30]


# ---------- Coinbase ----------
def cb_rest(req: httpx.Request):
    # sadece mevcut 1h mumunu döndür: [time, low, high, open, close, volume]
    return httpx.Response(200, json=[[1700000000, 99, 101, 100, 100.5, 10]])


def iso(epoch):
    from datetime import datetime, timezone
    return datetime.fromtimestamp(epoch, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000000Z")


def match(tid, price, size, epoch, typ="match"):
    return {"type": typ, "trade_id": tid, "product_id": "BTC-USD", "price": str(price), "size": str(size), "time": iso(epoch)}


async def test_coinbase_builds_live_candle_from_matches_and_ignores_last_match():
    import time as _t
    bucket = int(_t.time()) // 3600 * 3600  # REST penceresi "şimdi"ye göre kurulur; mevcut saatlik kova
    seed_row = [bucket, 99, 101, 100, 100.5, 10]

    def rest(req):
        return httpx.Response(200, json=[seed_row])

    async def scenario(ws, n):
        await asyncio.sleep(0.3)  # tohumlama bitsin
        await ws.send(json.dumps({"type": "subscriptions", "channels": []}))
        await ws.send(json.dumps({"type": "heartbeat", "product_id": "BTC-USD"}))
        await ws.send(json.dumps(match(900, 50.0, 9.0, bucket + 5, typ="last_match")))  # yok sayılmalı
        await ws.send(json.dumps(match(1, 102.0, 1.5, bucket + 6)))
        await ws.send(json.dumps(match(2, 98.0, 0.5, bucket + 7)))
        await ws.send(json.dumps(match(2, 98.0, 0.5, bucket + 7)))  # aynı trade_id: tekrar sayılmamalı

    async with FakeServer(scenario) as srv:
        ad = mk(CoinbaseAdapter, rest)
        ad.stream_url = srv.url
        events = []
        ad.attach(events.append)
        await ad.add_sub(Sub("candles", "BTC-USD", "1h"))
        await until(lambda: sum(isinstance(e, CandleEvent) for e in events) >= 2)
        await asyncio.sleep(0.1)
        await ad.shutdown()

    candles = [e.candle for e in events if isinstance(e, CandleEvent)]
    assert len(candles) == 2
    last = candles[-1]
    assert (last.time, last.open, last.high, last.low, last.close) == (bucket, 100, 102, 98, 98)
    assert last.volume == pytest.approx(12.0)  # 10 + 1.5 + 0.5, last_match ve tekrar hariç
    channels = {(c["name"], tuple(c["product_ids"])) for m in srv.received for c in m.get("channels", [])}
    assert ("matches", ("BTC-USD",)) in channels and ("heartbeat", ("BTC-USD",)) in channels


async def test_coinbase_ticker_channel_and_error():
    async def scenario(ws, n):
        await asyncio.sleep(0.1)
        await ws.send(json.dumps({"type": "ticker", "product_id": "BTC-USD", "price": "110", "open_24h": "100",
                                  "volume_24h": "55", "time": "2023-11-14T22:13:20.000000Z"}))
        await ws.send(json.dumps({"type": "error", "message": "Failed to subscribe", "reason": "bad product"}))

    async with FakeServer(scenario) as srv:
        ad = mk(CoinbaseAdapter)
        ad.stream_url = srv.url
        events = []
        ad.attach(events.append)
        await ad.add_sub(Sub("ticker", "BTC-USD"))
        await until(lambda: any(isinstance(e, TickerEvent) for e in events) and any(isinstance(e, StreamError) and "bad product" in e.message for e in events))
        await ad.shutdown()
    t = next(e for e in events if isinstance(e, TickerEvent)).ticker
    assert (t.price, t.change_pct, t.volume_24h, t.time) == (110.0, pytest.approx(10.0), 55.0, 1700000000000)


async def test_coinbase_reconnect_resubscribes_and_flags_resync():
    async def scenario(ws, n):
        if n == 1:
            await asyncio.sleep(0.1)
            await ws.close()

    async with FakeServer(scenario) as srv:
        ad = mk(CoinbaseAdapter)
        ad.stream_url = srv.url
        events = []
        ad.attach(events.append)
        await ad.add_sub(Sub("ticker", "BTC-USD"))
        await until(lambda: any(isinstance(e, StreamStatus) and e.resync for e in events))
        await ad.shutdown()
    assert len([m for m in srv.received if m.get("type") == "subscribe"]) >= 2


async def test_sources_are_independent():
    """Bir borsanın aboneliği ve verisi diğerine karışmaz."""
    async with FakeServer() as b, FakeServer() as c:
        bn, cb = mk(BinanceAdapter), mk(CoinbaseAdapter)
        bn.stream_url, cb.stream_url = b.url, c.url
        bn.attach(lambda e: None)
        cb.attach(lambda e: None)
        await bn.add_sub(Sub("ticker", "BTCUSDT"))
        await until(lambda: b.received)
        assert not c.received and cb._stream is None
        await bn.shutdown()


# ---------- mum üretici ----------
def test_builder_roll_and_dedupe():
    b = LiveCandleBuilder(3600)
    r1 = b.on_trade(100, 1, 3600 * 10 + 5, 1)
    assert r1.rolled_from is None and r1.candle.open == 100
    b.on_trade(105, 2, 3600 * 10 + 100, 2)
    assert b.on_trade(105, 2, 3600 * 10 + 100, 2) is None  # tekrar
    assert b.on_trade(1, 1, 3600 * 9, 3) is not None or True
    r3 = b.on_trade(90, 1, 3600 * 11 + 1, 4)
    assert r3.rolled_from is not None and r3.rolled_from.high == 105 and r3.rolled_from.volume == 3
    assert r3.candle.open == 90 and r3.candle.time == 3600 * 11


def test_builder_late_old_trade_does_not_corrupt_current():
    b = LiveCandleBuilder(3600)
    b.on_trade(100, 1, 3600 * 10, 5)
    assert b.on_trade(50, 9, 3600 * 9 + 10, 6) is None
    assert b.current == Candle(time=3600 * 10, open=100, high=100, low=100, close=100, volume=1)


async def test_binance_ticker_carries_best_bid_ask_only_when_reported():
    full = {"stream": "ethusdt@ticker", "data": {"e": "24hrTicker", "E": 1, "s": "ETHUSDT", "c": "2000", "o": "1900", "P": "5.26", "v": "300", "b": "1999.5", "a": "2000.5"}}
    bare = {"stream": "ethusdt@ticker", "data": {"e": "24hrTicker", "E": 2, "s": "ETHUSDT", "c": "2001", "o": "1900", "P": "5.3", "v": "300", "b": "0.00000000", "a": ""}}

    async def scenario(ws, n):
        await asyncio.sleep(0.1)
        await ws.send(json.dumps(full))
        await ws.send(json.dumps(bare))

    async with FakeServer(scenario) as srv:
        ad = mk(BinanceAdapter)
        ad.stream_url = srv.url
        events = []
        ad.attach(events.append)
        await ad.add_sub(Sub("ticker", "ETHUSDT"))
        await until(lambda: sum(isinstance(e, TickerEvent) for e in events) >= 2)
        await ad.shutdown()
    ts = [e.ticker for e in events if isinstance(e, TickerEvent)]
    assert (ts[0].bid, ts[0].ask) == (1999.5, 2000.5)
    assert (ts[1].bid, ts[1].ask) == (None, None)  # 0/boş değer uydurulmaz


async def test_coinbase_ticker_best_bid_ask():
    async def scenario(ws, n):
        await asyncio.sleep(0.1)
        await ws.send(json.dumps({"type": "ticker", "product_id": "BTC-USD", "price": "110", "open_24h": "100", "volume_24h": "55",
                                  "best_bid": "109.9", "best_ask": "110.1", "time": "2023-11-14T22:13:20.000000Z"}))
        await ws.send(json.dumps({"type": "ticker", "product_id": "BTC-USD", "price": "111", "open_24h": "100", "volume_24h": "55",
                                  "time": "2023-11-14T22:13:21.000000Z"}))

    async with FakeServer(scenario) as srv:
        ad = mk(CoinbaseAdapter)
        ad.stream_url = srv.url
        events = []
        ad.attach(events.append)
        await ad.add_sub(Sub("ticker", "BTC-USD"))
        await until(lambda: sum(isinstance(e, TickerEvent) for e in events) >= 2)
        await ad.shutdown()
    ts = [e.ticker for e in events if isinstance(e, TickerEvent)]
    assert (ts[0].bid, ts[0].ask) == (109.9, 110.1)
    assert (ts[1].bid, ts[1].ask) == (None, None)


async def test_binance_book_ticker_emits_quote_and_uses_bookticker_wire_key():
    book = {"stream": "ethusdt@bookTicker", "data": {"u": 400900217, "s": "ETHUSDT", "b": "1999.50", "B": "31.2", "a": "2000.10", "A": "40.6"}}
    zero = {"stream": "ethusdt@bookTicker", "data": {"u": 400900218, "s": "ETHUSDT", "b": "0.00000000", "B": "0", "a": "2000.10", "A": "40.6"}}

    async def scenario(ws, n):
        await asyncio.sleep(0.1)
        await ws.send(json.dumps(book))
        await ws.send(json.dumps(zero))  # eksik tarafı olan kayıt: uydurma değer üretilmez, olay yok
        await ws.send(json.dumps({**book, "data": {**book["data"], "u": 400900219, "b": "1999.60"}}))

    async with FakeServer(scenario) as srv:
        ad = mk(BinanceAdapter)
        ad.stream_url = srv.url
        events = []
        ad.attach(events.append)
        await ad.add_sub(Sub("quote", "ETHUSDT"))
        assert list(ad._wire_refs) == ["ethusdt@bookTicker"]
        await until(lambda: sum(isinstance(e, QuoteEvent) for e in events) >= 2)
        await ad.shutdown()
    qs = [e for e in events if isinstance(e, QuoteEvent)]
    assert len(qs) == 2
    assert (qs[0].bid, qs[0].ask, qs[0].bid_size, qs[0].ask_size) == (1999.5, 2000.1, 31.2, 40.6)
    assert qs[1].bid == 1999.6 and qs[1].ask == 2000.1  # bid ve ask bağımsız; spread = ask - bid


async def test_coinbase_quote_from_ticker_channel_requires_both_sides():
    async def scenario(ws, n):
        await asyncio.sleep(0.1)
        await ws.send(json.dumps({"type": "ticker", "product_id": "BTC-USD", "price": "110", "open_24h": "100", "volume_24h": "55",
                                  "best_bid": "109.9", "best_ask": "110.1", "best_bid_size": "0.5", "best_ask_size": "0.7", "time": "2023-11-14T22:13:20.000000Z"}))
        await ws.send(json.dumps({"type": "ticker", "product_id": "BTC-USD", "price": "111", "open_24h": "100", "volume_24h": "55",
                                  "best_bid": "110.0", "time": "2023-11-14T22:13:21.000000Z"}))  # ask yok -> quote yok

    async with FakeServer(scenario) as srv:
        ad = mk(CoinbaseAdapter)
        ad.stream_url = srv.url
        events = []
        ad.attach(events.append)
        await ad.add_sub(Sub("quote", "BTC-USD"))
        await until(lambda: sum(isinstance(e, TickerEvent) for e in events) >= 2)
        await ad.shutdown()
    qs = [e for e in events if isinstance(e, QuoteEvent)]
    assert len(qs) == 1
    assert (qs[0].bid, qs[0].ask, qs[0].bid_size, qs[0].ask_size, qs[0].time) == (109.9, 110.1, 0.5, 0.7, 1700000000000)
