"""Adaptör testleri: resmî doküman biçimleriyle ayrıştırma, sayfalama, hata eşleme, hız sınırı.
HTTP, httpx.MockTransport ile taklit edilir; gerçek ağ kullanılmaz."""
import json

import httpx
import pytest

from app.exchanges.base import ExchangeError, decimals_of
from app.exchanges.binance import BinanceAdapter, parse_klines
from app.exchanges.coinbase import CoinbaseAdapter, parse_candles
from app.exchanges.ratelimit import AsyncRateLimiter


def make(adapter_cls, handler, rate=1000, burst=1000):
    http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return adapter_cls(http, AsyncRateLimiter(rate=rate, burst=burst))


# ---------- Binance ----------
KLINE = [1700000000000, "100.0", "110.0", "90.0", "105.0", "12.5", 1700003599999, "1300.0", 10, "6", "600", "0"]


def test_parse_klines_layout():
    c = parse_klines([KLINE])[0]
    assert (c.time, c.open, c.high, c.low, c.close, c.volume) == (1700000000, 100.0, 110.0, 90.0, 105.0, 12.5)


def test_parse_klines_bad_row_raises():
    with pytest.raises(ExchangeError):
        parse_klines([[1700000000000, "x"]])


async def test_binance_candles_params_and_dedupe():
    seen = {}

    def handler(req: httpx.Request):
        seen.update(dict(req.url.params))
        return httpx.Response(200, json=[KLINE, KLINE])  # tekrarlı satır

    ad = make(BinanceAdapter, handler)
    out = await ad.fetch_candles("BTCUSDT", "1h", limit=5000, end_time=1700003600)
    assert len(out) == 1
    assert seen["limit"] == "1000" and seen["endTime"] == str(1700003600 * 1000 - 1) and seen["interval"] == "1h"


async def test_binance_exchange_info_filters_and_precision():
    info = {"symbols": [
        {"symbol": "BTCUSDT", "status": "TRADING", "baseAsset": "BTC", "quoteAsset": "USDT", "isSpotTradingAllowed": True,
         "filters": [{"filterType": "PRICE_FILTER", "tickSize": "0.01000000"}]},
        {"symbol": "OLDUSDT", "status": "BREAK", "baseAsset": "OLD", "quoteAsset": "USDT", "filters": []},
    ]}
    ad = make(BinanceAdapter, lambda r: httpx.Response(200, json=info))
    syms = await ad.get_symbols()
    assert [s.symbol for s in syms] == ["BTCUSDT"] and syms[0].price_precision == 2


async def test_binance_tickers_parse():
    body = [{"symbol": "BTCUSDT", "lastPrice": "100.5", "openPrice": "100", "priceChangePercent": "0.5",
             "volume": "42", "closeTime": 1700000000000}]
    seen = {}

    def handler(req):
        seen.update(dict(req.url.params))
        return httpx.Response(200, json=body)

    res = await make(BinanceAdapter, handler).fetch_tickers(["BTCUSDT"])
    assert res.tickers[0].price == 100.5 and res.tickers[0].volume_24h == 42
    assert json.loads(seen["symbols"]) == ["BTCUSDT"]


@pytest.mark.parametrize("status,expect", [(429, 429), (418, 418), (451, 451), (500, 500)])
async def test_http_errors_are_not_hidden(status, expect):
    ad = make(BinanceAdapter, lambda r: httpx.Response(status, headers={"Retry-After": "7"}, text="nope"))
    with pytest.raises(ExchangeError) as ei:
        await ad.fetch_candles("BTCUSDT", "1h")
    assert ei.value.status == expect


async def test_429_blocks_following_requests_without_network():
    calls = 0

    def handler(req):
        nonlocal calls
        calls += 1
        return httpx.Response(429, headers={"Retry-After": "30"})

    ad = make(BinanceAdapter, handler)
    for _ in range(3):
        with pytest.raises(ExchangeError):
            await ad.fetch_candles("BTCUSDT", "1h")
    assert calls == 1  # ilk 429'dan sonra ağa gidilmez


async def test_connection_error_is_wrapped():
    def handler(req):
        raise httpx.ConnectError("boom")

    with pytest.raises(ExchangeError, match="Bağlantı hatası"):
        await make(BinanceAdapter, handler).fetch_candles("BTCUSDT", "1h")


# ---------- Coinbase ----------
def test_parse_coinbase_candle_layout():
    # [time, low, high, open, close, volume]
    c = parse_candles([[1700000000, 90, 110, 100, 105, 12.5]])[0]
    assert (c.time, c.open, c.high, c.low, c.close, c.volume) == (1700000000, 100, 110, 90, 105, 12.5)


async def test_coinbase_candles_paging_sorted_and_trimmed():
    step = 3600
    base = 1700000000 // step * step
    requests = []

    def handler(req: httpx.Request):
        requests.append(dict(req.url.params))
        assert req.url.params["granularity"] == "3600"
        # Her istek için 300 saatlik pencerenin tamamını yeni→eski sırada döndür
        from datetime import datetime
        s = datetime.fromisoformat(req.url.params["start"].replace("Z", "+00:00")).timestamp()
        e = datetime.fromisoformat(req.url.params["end"].replace("Z", "+00:00")).timestamp()
        rows = [[int(t), 1, 2, 1.5, 1.8, 3] for t in range(int(e) // step * step, int(s) - 1, -step) if s <= t <= e]
        return httpx.Response(200, json=rows)

    ad = make(CoinbaseAdapter, handler)
    out = await ad.fetch_candles("BTC-USD", "1h", limit=450, end_time=base + 1000 * step)
    assert len(out) == 450 and len(requests) == 2
    times = [c.time for c in out]
    assert times == sorted(set(times)) and times[-1] == base + 999 * step


async def test_coinbase_stops_on_empty_history():
    n = 0

    def handler(req):
        nonlocal n
        n += 1
        return httpx.Response(200, json=[])

    out = await make(CoinbaseAdapter, handler).fetch_candles("NEW-USD", "1d", limit=1000, end_time=1700000000)
    assert out == [] and n == 2  # sonsuz döngüye girmez


async def test_coinbase_products_filter():
    body = [
        {"id": "BTC-USD", "base_currency": "BTC", "quote_currency": "USD", "quote_increment": "0.01", "status": "online"},
        {"id": "X-USD", "base_currency": "X", "quote_currency": "USD", "quote_increment": "0.01", "status": "online", "trading_disabled": True},
        {"id": "Y-USD", "base_currency": "Y", "quote_currency": "USD", "quote_increment": "0.01", "status": "delisted"},
    ]
    syms = await make(CoinbaseAdapter, lambda r: httpx.Response(200, json=body)).get_symbols()
    assert [s.symbol for s in syms] == ["BTC-USD"] and syms[0].price_precision == 2


async def test_coinbase_tickers_partial_errors_reported():
    def handler(req: httpx.Request):
        if "BAD-USD" in req.url.path:
            return httpx.Response(404, text="NotFound")
        return httpx.Response(200, json={"open": "100", "high": "120", "low": "90", "last": "110", "volume": "5"})

    res = await make(CoinbaseAdapter, handler).fetch_tickers(["BTC-USD", "BAD-USD"])
    assert res.tickers[0].change_pct == pytest.approx(10.0)
    assert "BAD-USD" in res.errors


# ---------- yardımcılar ----------
@pytest.mark.parametrize("inc,expect", [("0.01000000", 2), ("1.00000000", 0), ("0.00000001", 8), ("10", 0)])
def test_decimals_of(inc, expect):
    assert decimals_of(inc) == expect


async def test_rate_limiter_spaces_requests():
    t = [0.0]
    slept = []

    async def sleep(d):
        slept.append(d)
        t[0] += d

    rl = AsyncRateLimiter(rate=10, burst=2, clock=lambda: t[0], sleep=sleep)
    for _ in range(4):
        await rl.acquire()
    assert sum(slept) == pytest.approx(0.2)  # 2 burst + 2 istek x 0.1 sn
    with pytest.raises(ValueError):
        await rl.acquire(cost=3)
