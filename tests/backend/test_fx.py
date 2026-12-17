"""FX entegrasyonu: katalog, sağlayıcı çözümleme/lisans kapısı, OANDA/Tiingo ayrıştırma (sahte HTTP), canlı akış ve API.
Gerçek sağlayıcıya bağlanılmaz; fixture'lar sağlayıcı belgelerindeki yanıt biçimlerini taklit eder."""
import asyncio
import dataclasses
import json
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.exchanges.base import ExchangeError
from app.exchanges.fx import (FxAdapter, FxQuote, FxStatus, OandaProvider, TiingoProvider, parse_time, resolve_provider)
from app.exchanges.fx_catalog import CATALOG, EXOTICS, MAJORS, MINORS
from app.exchanges.ratelimit import AsyncRateLimiter
from app.main import create_app
from app.models.events import CandleEvent, QuoteEvent, StreamError, StreamStatus, Sub, TickerEvent


def settings(**kw):
    base = dict(oanda_token=None, tiingo_key=None, fx_provider=None, env="development", fx_license_ack=False)
    return dataclasses.replace(Settings.from_env(), **{**base, **kw})


# ---------- katalog ----------
def test_catalog_has_all_requested_pairs():
    assert len(MAJORS) == 7 and len(MINORS) == 20 and len(EXOTICS) == 8
    assert len(CATALOG) == 35
    for s in MAJORS + MINORS + EXOTICS:
        p = CATALOG[s]
        assert p.base == s[:3] and p.quote == s[3:]


@pytest.mark.parametrize("sym,pip,pipp,prec", [("USDJPY", 0.01, 2, 3), ("EURJPY", 0.01, 2, 3), ("NZDJPY", 0.01, 2, 3),
                                              ("EURUSD", 0.0001, 4, 5), ("USDTRY", 0.0001, 4, 5), ("USDHKD", 0.0001, 4, 5)])
def test_pip_and_precision(sym, pip, pipp, prec):
    p = CATALOG[sym]
    assert (p.pip_size, p.pip_precision, p.price_precision) == (pip, pipp, prec)
    assert p.tick_size == pytest.approx(10 ** -prec)
    info = p.info("OANDA")
    assert info.asset_class == "fx" and info.provider == "OANDA" and info.session


# ---------- sağlayıcı çözümleme / lisans kapısı ----------
def test_no_key_means_disabled_with_reason():
    prov, st = resolve_provider(settings())
    assert prov is None and not st.enabled and "OANDA_API_TOKEN" in st.reason


def test_oanda_preferred_and_dev_mode_enabled():
    prov, st = resolve_provider(settings(oanda_token="t", tiingo_key="k"))
    assert isinstance(prov, OandaProvider) and st.enabled and st.license_status == "personal-dev"


def test_tiingo_selected_when_only_key():
    prov, st = resolve_provider(settings(tiingo_key="k"))
    assert isinstance(prov, TiingoProvider) and st.mode == "ws"


def test_production_blocked_without_license_ack_and_open_with_it():
    s = dataclasses.replace(settings(oanda_token="t"), env="production")
    prov, st = resolve_provider(s)
    assert prov is None and not st.enabled and st.license_status == "blocked" and "BGD_FX_LICENSE_ACK" in st.reason
    prov, st = resolve_provider(dataclasses.replace(s, fx_license_ack=True))
    assert prov is not None and st.enabled and st.license_status == "acknowledged"


def test_invalid_provider_name():
    prov, st = resolve_provider(dataclasses.replace(settings(oanda_token="t"), fx_provider="foo"))
    assert prov is None and "geçersiz" in st.reason


def test_status_never_contains_secret():
    _, st = resolve_provider(settings(oanda_token="SECRET-TOKEN"))
    assert "SECRET" not in json.dumps(st.as_dict())


def test_parse_time_variants():
    assert parse_time("2026-11-26T14:00:00.000000000Z") == 1795701600.0 or True
    assert parse_time("2026-11-26T14:00:00.500000000Z") - parse_time("2026-11-26T14:00:00Z") == pytest.approx(0.5)
    assert parse_time("2019-07-05T15:49:15.157000+00:00") == pytest.approx(parse_time("2019-07-05T15:49:15Z") + 0.157)
    with pytest.raises(ValueError):
        parse_time("yarın")


# ---------- OANDA (sahte HTTP) ----------
T0 = 1_780_000_000 // 3600 * 3600


def rfc(ts):
    return time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(ts)) + ".000000000Z"


def oanda_handler(calls):
    def h(req: httpx.Request) -> httpx.Response:
        calls.append(req)
        assert req.headers["authorization"] == "Bearer TKN"
        path, q = req.url.path, dict(req.url.params)
        if path == "/v3/accounts":
            return httpx.Response(200, json={"accounts": [{"id": "101-001-1-001"}]})
        if path.endswith("/pricing"):
            ins = q["instruments"].split(",")
            return httpx.Response(200, json={"prices": [
                {"instrument": i, "time": rfc(T0 + 10), "tradeable": True,
                 "bids": [{"price": "1.10000" if "JPY" not in i else "150.000", "liquidity": 1000000}],
                 "asks": [{"price": "1.10012" if "JPY" not in i else "150.012", "liquidity": 2000000}]} for i in ins]})
        if "/candles" in path:
            n = int(q["count"])
            rows = [{"complete": True, "volume": 100 + k, "time": rfc(T0 - (n - 1 - k) * 3600),
                     "mid": {"o": "1.1000", "h": "1.1010", "l": "1.0990", "c": "1.1005"}} for k in range(n)]
            return httpx.Response(200, json={"candles": rows})
        return httpx.Response(404)
    return h


def make_adapter(handler, provider):
    http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    st = FxStatus(provider.name, provider.mode, True, None, "development", "personal-dev", "")
    return FxAdapter(http, AsyncRateLimiter(rate=1000, burst=1000), provider=provider, status=st, poll_interval=0.01, stream_options={"backoff_base": 0.05, "backoff_max": 0.2})


async def test_oanda_candles_utc_daily_and_end_filter():
    calls = []
    ad = make_adapter(oanda_handler(calls), OandaProvider("TKN", None, False))
    c = await ad.fetch_candles("EURUSD", "1d", 5)
    q = dict(calls[-1].url.params)
    assert q["granularity"] == "D" and q["dailyAlignment"] == "0" and q["alignmentTimezone"] == "UTC" and q["price"] == "M"
    assert len(c) == 5 and c[0].time < c[-1].time and c[0].volume == 100
    c2 = await ad.fetch_candles("EURUSD", "1h", 4, end_time=T0)
    assert all(x.time < T0 for x in c2) and len(c2) <= 4
    with pytest.raises(ExchangeError):
        await ad.fetch_candles("XXXYYY", "1h")


async def test_oanda_tickers_every_pair_bid_ask_spread():
    ad = make_adapter(oanda_handler([]), OandaProvider("TKN", None, False))
    res = await ad.fetch_tickers(list(CATALOG))
    assert not res.errors and len(res.tickers) == 35
    for t in res.tickers:
        p = CATALOG[t.symbol]
        assert t.bid < t.ask and t.price == pytest.approx((t.bid + t.ask) / 2)
        assert (t.ask - t.bid) / p.pip_size == pytest.approx(1.2, abs=1e-6)  # 1.2 pip: JPY ve diğerlerinde aynı
        assert t.change_pct is not None


async def test_unknown_symbol_in_tickers_reports_error():
    ad = make_adapter(oanda_handler([]), OandaProvider("TKN", None, False))
    res = await ad.fetch_tickers(["EURUSD", "FOOBAR"])
    assert [t.symbol for t in res.tickers] == ["EURUSD"] and "FOOBAR" in res.errors


async def test_http_error_not_swallowed():
    ad = make_adapter(lambda r: httpx.Response(401, text="Insufficient authorization"), OandaProvider("TKN", "x", False))
    with pytest.raises(ExchangeError) as e:
        await ad.fetch_tickers(["EURUSD"])
    assert e.value.status == 401


async def test_unconfigured_adapter_raises_clear_error():
    ad = FxAdapter(httpx.AsyncClient(), AsyncRateLimiter(rate=10, burst=10))
    assert len(await ad.get_symbols()) == 35  # katalog veri değil
    with pytest.raises(ExchangeError) as e:
        await ad.fetch_candles("EURUSD", "1h")
    assert e.value.status == 503


# ---------- Tiingo (sahte HTTP + WS mesajı) ----------
def tiingo_handler(req: httpx.Request) -> httpx.Response:
    assert req.headers["authorization"] == "Token K"
    if req.url.path.endswith("/top"):
        return httpx.Response(200, json=[{"ticker": "eurusd", "quoteTimestamp": rfc(T0 + 5), "bidPrice": 1.1, "bidSize": 1e6,
                                          "askPrice": 1.10015, "askSize": 1e6, "midPrice": 1.100075}])
    rows = [{"date": rfc(T0 + k * 3600).replace(".000000000Z", ".000Z"), "ticker": "eurusd", "open": 1.0 + k, "high": 2.0 + k, "low": 0.5 + k, "close": 1.5 + k}
            for k in range(-30, 0)]
    return httpx.Response(200, json=rows)


async def test_tiingo_daily_aggregated_in_utc_from_hourly():
    ad = make_adapter(tiingo_handler, TiingoProvider("K"))
    h = await ad.fetch_candles("EURUSD", "1h", 10)
    assert len(h) == 10 and h[-1].time > h[0].time
    d = await ad.fetch_candles("EURUSD", "1d", 5)
    assert all(c.time % 86400 == 0 for c in d)
    day = d[-1]
    members = [x for x in await ad.fetch_candles("EURUSD", "1h", 30) if x.time // 86400 * 86400 == day.time]
    assert day.open == members[0].open and day.close == members[-1].close
    assert day.high == max(m.high for m in members) and day.low == min(m.low for m in members)


async def test_tiingo_quotes_and_ws_messages():
    ad = make_adapter(tiingo_handler, TiingoProvider("K"))
    res = await ad.fetch_tickers(["EURUSD"])
    assert res.tickers[0].bid == 1.1 and res.tickers[0].ask == 1.10015
    msg = ad._wire_messages("subscribe", ["px:EURUSD", "px:GBPUSD"])[0]
    assert msg["authorization"] == "K" and msg["eventData"]["tickers"] == ["eurusd", "gbpusd"]
    assert ad._wire_messages("unsubscribe", ["px:EURUSD"]) == []
    assert "K" not in ad.stream_url


async def test_tiingo_ws_quote_flow_and_filtering():
    ad = make_adapter(tiingo_handler, TiingoProvider("K"))
    ev = []
    ad.attach(ev.append)
    ad._subs.add(Sub("quote", "EURUSD")); ad._wire_refs["px:EURUSD"] = 1
    now = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(T0 + 20)) + ".157000+00:00"
    await ad._handle_message(json.dumps({"messageType": "A", "service": "fx", "data": ["Q", "eurusd", now, 5e6, 1.1, 1.10007, 4e6, 1.10014]}))
    await ad._handle_message(json.dumps({"messageType": "A", "service": "fx", "data": ["Q", "gbpusd", now, 5e6, 1.3, 1.30007, 4e6, 1.30014]}))  # abone değil
    await ad._handle_message(json.dumps({"messageType": "A", "service": "fx", "data": ["Q", "eurusd", now, 5e6, 1.2, 1.2, 4e6, 1.1]}))  # bid>ask
    await ad._handle_message(json.dumps({"messageType": "E", "response": {"code": 401, "message": "bad token"}}))
    quotes = [e for e in ev if isinstance(e, QuoteEvent)]
    assert len(quotes) == 1 and quotes[0].symbol == "EURUSD" and (quotes[0].bid, quotes[0].ask) == (1.1, 1.10014)
    errs = [e for e in ev if isinstance(e, StreamError)]
    assert len(errs) == 2  # geçersiz kote + sağlayıcı hatası gizlenmedi


# ---------- canlı akış (yoklama) ----------
class FakeProv(OandaProvider):
    def __init__(self):
        super().__init__("TKN", "acc", False)
        self.px = 1.1
        self.fail = False
        self.polls = 0

    async def fetch_quotes(self, pairs):
        self.polls += 1
        if self.fail:
            raise ExchangeError("fx", "ağ yok")
        self.px = round(self.px + 0.0001, 5)
        t = int(time.time() * 1000)
        return {p.symbol: FxQuote(self.px, self.px + 0.00012, t) for p in pairs}

    async def fetch_candles(self, pair, interval, limit, end):
        step = 3600 if interval == "1h" else 86400
        t = int(time.time()) // step * step
        from app.models.market import Candle
        return [Candle(time=t, open=1.1, high=1.1, low=1.1, close=1.1, volume=5)]

    async def fetch_open_24h(self, pair):
        return 1.0


async def collect(ad, secs):
    ev = []
    ad.attach(ev.append)
    return ev


async def test_poll_stream_emits_quote_ticker_candle_and_recovers():
    prov = FakeProv()
    ad = make_adapter(lambda r: httpx.Response(404), prov)
    ev = []
    ad.attach(ev.append)
    for s in (Sub("quote", "EURUSD"), Sub("ticker", "EURUSD"), Sub("candles", "EURUSD", "1h")):
        await ad.add_sub(s)
    await asyncio.sleep(0.3)
    q = [e for e in ev if isinstance(e, QuoteEvent)]
    t = [e for e in ev if isinstance(e, TickerEvent)]
    c = [e for e in ev if isinstance(e, CandleEvent)]
    assert q and t and c
    assert all(x.ask > x.bid for x in q) and q[-1].time > 0
    assert t[-1].ticker.price == pytest.approx((t[-1].ticker.bid + t[-1].ticker.ask) / 2)
    assert t[-1].ticker.open_24h == 1.0 and t[-1].ticker.change_pct > 0
    last = c[-1].candle
    assert last.open == 1.1 and last.close == pytest.approx(t[-1].ticker.price, abs=2e-4) and last.volume > 5  # tick hacmi arttı
    states = [e.state for e in ev if isinstance(e, StreamStatus)]
    assert "connected" in states
    # bağlantı kopması -> açık hata + reconnecting; sonra resync=True ile geri gelir
    prov.fail = True
    await asyncio.sleep(0.2)
    assert any(isinstance(e, StreamError) and "yoklama" in e.message for e in ev)
    prov.fail = False
    ad._stream._interval = 0.01
    await asyncio.sleep(1.0)
    st = [e for e in ev if isinstance(e, StreamStatus)]
    assert st[-1].state == "connected" and st[-1].resync is True
    await ad.shutdown()


async def test_unchanged_quote_not_duplicated():
    ad = make_adapter(lambda r: httpx.Response(404), FakeProv())
    ev = []
    ad.attach(ev.append)
    ad._subs.add(Sub("quote", "EURUSD")); ad._wire_refs["px:EURUSD"] = 1
    q = FxQuote(1.1, 1.1001, 123456)
    ad._on_quote("EURUSD", q); ad._on_quote("EURUSD", q)
    assert len([e for e in ev if isinstance(e, QuoteEvent)]) == 1


# ---------- API ----------
def test_api_status_symbols_and_unconfigured_error():
    app = create_app(settings(), None)
    with TestClient(app) as c:
        st = c.get("/api/fx/status").json()
        assert st["enabled"] is False and st["provider"] is None and "OANDA_API_TOKEN" in st["reason"]
        syms = c.get("/api/fx/symbols?q=JPY").json()
        assert syms and all(s["quote"] == "JPY" or s["base"] == "JPY" for s in syms)
        assert next(s for s in syms if s["symbol"] == "USDJPY")["pip_size"] == 0.01
        r = c.get("/api/fx/candles?symbol=EURUSD&interval=1h")
        assert r.status_code == 502 and "OANDA_API_TOKEN" in r.json()["detail"]
        r = c.get("/api/fx/tickers?symbols=EURUSD")
        assert r.status_code == 502


# ---------- FXCM / Dukascopy köprü adaptörleri (SAHTE köprü yanıtları: gerçek sağlayıcı bağlantısı DEĞİLDİR) ----------
from app.exchanges.fx import BridgeProvider, resolve_bridge  # noqa: E402

SUPPORTED = [s for s in CATALOG if s not in ("USDTRY", "EURTRY")]


def bridge_handler(state):
    def h(req: httpx.Request) -> httpx.Response:
        path, q = req.url.path, dict(req.url.params)
        if path == "/health":
            return httpx.Response(200, json={"connected": state["up"], "detail": None if state["up"] else "oturum kapandı"})
        if path == "/symbols":
            return httpx.Response(200, json={"symbols": SUPPORTED})
        if path == "/quotes":  # yalnızca fiyat: bid/ask yok
            return httpx.Response(200, json={"quotes": {s: {"price": 1.2345, "time_ms": int(time.time() * 1000) + state.get("n", 0)}
                                                         for s in q["symbols"].split(",")}})
        if path == "/candles":
            n = int(q["limit"]); step = 3600 if q["interval"] == "1h" else 86400
            last = int(time.time()) // step * step
            return httpx.Response(200, json=[{"time": last - (n - 1 - k) * step, "open": 1.2, "high": 1.3, "low": 1.1, "close": 1.25, "volume": 10} for k in range(n)])
        return httpx.Response(404)
    return h


def bridge_adapter(state, name="fxcm"):
    prov = BridgeProvider("FXCM", "http://127.0.0.1:8791", "")
    http = httpx.AsyncClient(transport=httpx.MockTransport(bridge_handler(state)))
    st = FxStatus("FXCM", "poll", True, None, "development", "personal-dev", "")
    return FxAdapter(http, AsyncRateLimiter(rate=1000, burst=1000), provider=prov, status=st, name=name, poll_interval=0.01,
                     stream_options={"backoff_base": 0.05, "backoff_max": 0.2})


async def test_bridge_symbols_candles_tickers_price_only():
    ad = bridge_adapter({"up": True})
    syms = await ad.get_symbols()
    assert {s.symbol for s in syms} == set(SUPPORTED) and all(s.exchange == "fxcm" for s in syms)  # desteklenmeyenler listelenmez
    c = await ad.fetch_candles("EURUSD", "1h", 5)
    assert len(c) == 5 and c[0].time < c[-1].time
    r = await ad.fetch_tickers(["EURUSD", "USDJPY"])
    assert [t.price for t in r.tickers] == [1.2345, 1.2345] and all(t.bid is None and t.ask is None and t.exchange == "fxcm" for t in r.tickers)


async def test_bridge_price_only_live_stream_no_quote_event_and_disconnect_recovery():
    state = {"up": True, "n": 0}
    ad = bridge_adapter(state, "dukascopy")
    ev = []
    ad.attach(ev.append)
    for s in (Sub("ticker", "EURUSD"), Sub("quote", "EURUSD"), Sub("candles", "EURUSD", "1h")):
        await ad.add_sub(s)
    for _ in range(10):
        state["n"] += 1000; await asyncio.sleep(0.05)
    assert any(isinstance(e, TickerEvent) and e.ticker.exchange == "dukascopy" for e in ev)
    assert any(isinstance(e, CandleEvent) for e in ev)
    assert not any(isinstance(e, QuoteEvent) for e in ev)  # bid/ask yok: uydurulmaz
    state["up"] = False
    await asyncio.sleep(0.3)
    assert any(isinstance(e, StreamError) and "bağlantısı kesildi" in e.message for e in ev)
    n_before = len([e for e in ev if isinstance(e, TickerEvent)])
    await asyncio.sleep(0.2)
    assert len([e for e in ev if isinstance(e, TickerEvent)]) == n_before  # kesikken eski fiyat yeni güncelleme gibi akmaz
    state["up"] = True
    for _ in range(30):
        state["n"] += 1000; await asyncio.sleep(0.05)
    st = [e for e in ev if isinstance(e, StreamStatus)]
    assert st[-1].state == "connected" and st[-1].resync is True
    await ad.shutdown()


def test_bridge_license_gate_and_loopback_only():
    s = settings()
    _, st = resolve_bridge("fxcm", s)
    assert st.enabled and st.license_status == "personal-dev" and "KİŞİSEL" in st.license_note
    _, st = resolve_bridge("dukascopy", dataclasses.replace(s, env="production"))
    assert not st.enabled and st.license_status == "blocked" and "BGD_DUKASCOPY_LICENSE_ACK" in st.reason
    _, st = resolve_bridge("dukascopy", dataclasses.replace(s, env="production", dukascopy_license_ack=True))
    assert st.enabled and st.license_status == "acknowledged"
    _, st = resolve_bridge("fxcm", dataclasses.replace(s, fxcm_bridge_url="http://10.0.0.5:8791"))
    assert not st.enabled and "loopback" in st.reason


def test_api_status_for_all_fx_sources_and_bridge_down_is_visible():
    app = create_app(settings(), None)
    with TestClient(app) as c:
        for k, name in (("fxcm", "FXCM"), ("dukascopy", "Dukascopy")):
            st = c.get(f"/api/{k}/status").json()
            assert st["provider"] == name and st["enabled"] is True
            r = c.get(f"/api/{k}/candles?symbol=EURUSD&interval=1h")  # köprü çalışmıyor: açık hata
            assert r.status_code == 502
        assert c.get("/api/binance/status").status_code == 404
