"""Alarm çekirdeği: indikatörler (bağımsız referansa karşı), zaman dilimleri (TypeScript'e karşı), koşullar, depo, Telegram."""
import json
import math
import pathlib

import httpx
import pytest
from pydantic import ValidationError

from app.alerts import timeframes as tfm
from app.alerts.conditions import CONDITIONS, validate_condition
from app.alerts.models import AlertIn
from app.alerts.notifier import TelegramNotifier, format_alert_message
from app.alerts.store import AlertStore
from app.indicators import core as ind
from app.models.market import Candle

FIX = pathlib.Path(__file__).resolve().parents[1] / "fixtures"
REF = json.loads((FIX / "indicators.json").read_text())
TS = json.loads((FIX / "alerts_ts.json").read_text())


def C(d):
    return Candle(**{k: d[k] for k in ("time", "open", "high", "low", "close", "volume")})


def close_list(a, b, tol=1e-9):
    assert len(a) == len(b)
    for i, (x, y) in enumerate(zip(a, b)):
        assert (x is None) == (y is None), f"i={i}"
        if x is not None:
            assert math.isclose(x, y, rel_tol=tol, abs_tol=tol), f"i={i}: {x} != {y}"


# ---------------------------------------------------------------- indikatörler
def test_supertrend_and_vwap_match_independent_reference():
    candles = [C(c) for c in REF["candles"]]
    trend = ind.supertrend(candles, 10, 3)
    assert trend == REF["supertrend"]["trend"]
    close_list(ind.vwap(candles, "day"), REF["vwap"]["vwap"])


def test_rsi_matches_naive_wilder():
    closes = [c["close"] for c in REF["candles"]]
    n = 14
    gains = [max(closes[i] - closes[i - 1], 0) for i in range(1, len(closes))]
    losses = [max(closes[i - 1] - closes[i], 0) for i in range(1, len(closes))]
    ag, al = sum(gains[:n]) / n, sum(losses[:n]) / n
    expected = [None] * n + [100 - 100 / (1 + ag / al)]
    for i in range(n, len(gains)):
        ag = (ag * (n - 1) + gains[i]) / n
        al = (al * (n - 1) + losses[i]) / n
        expected.append(100 - 100 / (1 + ag / al))
    close_list(ind.rsi(closes, n), expected)


def test_rsi_edges():
    assert ind.rsi([float(i) for i in range(1, 40)], 14)[-1] == 100.0
    assert ind.rsi([5.0] * 40, 14)[-1] == 50.0


def test_ema_sma_macd_basic():
    x = [float(i) for i in range(1, 60)]
    assert ind.sma(x, 3)[2] == 2.0 and ind.sma(x, 3)[1] is None
    e = ind.ema(x, 5)
    assert e[4] == 3.0 and math.isclose(e[5], 6 * (2 / 6) + 3.0 * (4 / 6))
    line, sig, hist = ind.macd(x)
    assert line[24] is None and line[25] is not None
    assert sig[25 + 8] is not None and sig[25 + 7] is None
    close_list(hist, [None if a is None or b is None else a - b for a, b in zip(line, sig)])


def test_indicators_have_no_lookahead():
    """Bir değer yalnızca kendisinden önceki verilere bağlıdır: seriyi kesince aynı değerler çıkar."""
    candles = [C(c) for c in REF["candles"]]
    closes = [c.close for c in candles]
    full_rsi, full_macd = ind.rsi(closes), ind.macd(closes)[0]
    full_st = ind.supertrend(candles)
    for cut in (60, 150, 299):
        close_list(ind.rsi(closes[:cut]), full_rsi[:cut])
        close_list(ind.macd(closes[:cut])[0], full_macd[:cut])
        assert ind.supertrend(candles[:cut]) == full_st[:cut]


@pytest.mark.parametrize("case", TS["vp"])
def test_volume_profile_matches_typescript(case):
    sel = [C(c) for c in REF["candles"]][-case["lookback"]:]
    vp = ind.volume_profile(sel, case["rows"], case["pct"])
    assert math.isclose(vp.poc, case["poc"], rel_tol=1e-9)
    assert math.isclose(vp.vah, case["vah"], rel_tol=1e-9)
    assert math.isclose(vp.val, case["val"], rel_tol=1e-9)
    assert math.isclose(vp.total_volume, case["total"], rel_tol=1e-9)


# ---------------------------------------------------------------- zaman dilimleri
@pytest.mark.parametrize("b", TS["buckets"], ids=lambda b: f"{b['tf']}-{b['t']}")
def test_bucket_matches_typescript(b):
    s = tfm.bucket_start(b["t"], b["tf"])
    assert s == b["start"] and tfm.bucket_end(s, b["tf"]) == b["end"]


@pytest.mark.parametrize("tf", tfm.TIMEFRAMES)
def test_aggregate_matches_typescript(tf):
    src = TS["daily"] if tf in ("1D", "1W", "1A") else TS["hourly"]
    got = tfm.aggregate([C(c) for c in src], tf)
    exp = TS["aggregates"][tf]
    assert len(got) == len(exp)
    for g, e in zip(got, exp):
        assert g.time == e["time"]
        for k in ("open", "high", "low", "close", "volume"):
            assert math.isclose(getattr(g, k), e[k], rel_tol=1e-9)


def test_closed_bars_drops_open_and_partial_buckets():
    hourly = [C(c) for c in TS["hourly"]]
    # 7H: 00-07, 07-14, 14-21, 21-24. Son kaynak mum 10:00 -> 07-14 kovası henüz açık
    cut = [c for c in hourly if c.time < hourly[0].time + 86400 + 11 * 3600]  # ertesi gün 10:00 dahil
    bars = tfm.closed_bars(cut, "7H")
    assert bars[-1].time == hourly[0].time + 86400  # ertesi günün 00-07 kovası son kapanan
    # veri kovanın ortasından başlıyorsa ilk (eksik) kova atılır
    mid = [c for c in hourly if c.time >= hourly[0].time + 3 * 3600][:40]
    assert tfm.closed_bars(mid, "7H")[0].time == hourly[0].time + 7 * 3600
    assert tfm.closes_bucket(hourly[0].time + 6 * 3600, "7H") and not tfm.closes_bucket(hourly[0].time + 5 * 3600, "7H")
    assert tfm.closes_bucket(hourly[0].time + 23 * 3600, "7H")  # kısa son kova 21-24


# ---------------------------------------------------------------- koşullar
def mk(closes, vols=None):
    return [Candle(time=1_700_000_000 + i * 3600, open=c, high=c * 1.001, low=c * 0.999, close=c, volume=(vols[i] if vols else 100.0)) for i, c in enumerate(closes)]


def run_bar(ctype, params, bars, state=None):
    d = CONDITIONS[ctype]
    return d.evaluate(validate_condition(ctype, params), bars, state if state is not None else {})


def test_rsi_level_cross_fires_once_on_cross_only():
    closes = [100 - i * 0.5 for i in range(40)] + [80 + i * 3 for i in range(15)]
    fired = [i for i in range(30, len(closes) + 1) if run_bar("rsi_level", {"level": 50, "direction": "up"}, mk(closes[:i]))]
    assert len(fired) == 1  # kenar tetikli: durum sürse de tekrar etmez
    r = ind.rsi(closes)
    assert r[fired[0] - 2] < 50 <= r[fired[0] - 1]
    assert not run_bar("rsi_level", {"level": 50, "direction": "down"}, mk(closes[: fired[0]]))


def test_ma_cross_and_price_cross_and_direction_filter():
    closes = [100.0] * 40 + [100 + i for i in range(1, 12)]
    hits = [i for i in range(30, len(closes) + 1) if run_bar("ema_cross", {"fast": 3, "slow": 8, "direction": "up"}, mk(closes[:i]))]
    assert len(hits) == 1
    assert not [i for i in range(30, len(closes) + 1) if run_bar("ema_cross", {"fast": 3, "slow": 8, "direction": "down"}, mk(closes[:i]))]
    pr = [i for i in range(30, len(closes) + 1) if run_bar("sma_cross", {"against": "price", "slow": 10, "direction": "up"}, mk(closes[:i]))]
    assert len(pr) == 1
    with pytest.raises(ValidationError):
        validate_condition("ema_cross", {"fast": 20, "slow": 10})


def test_macd_cross_supertrend_volume_conditions():
    closes = [100 - i * 0.3 for i in range(50)] + [85 + i * 1.5 for i in range(30)]
    macd_hits = [i for i in range(40, len(closes) + 1) if run_bar("macd_cross", {"direction": "up"}, mk(closes[:i]))]
    _, _, hist = ind.macd(closes)
    real = [i + 1 for i in range(1, len(hist)) if hist[i] is not None and hist[i - 1] is not None and hist[i - 1] <= 0 < hist[i] and i >= 39]
    assert macd_hits == real and len(real) >= 1  # tetiklenmeler tam olarak histogramın negatiften pozitife geçtiği mumlar
    candles = mk(closes)
    st = ind.supertrend(candles)
    flips = [i for i in range(1, len(st)) if st[i] is not None and st[i - 1] is not None and st[i] != st[i - 1]]
    got = [i for i in range(20, len(closes) + 1) if run_bar("supertrend_flip", {}, mk(closes[:i]))]
    assert [g - 1 for g in got] == [f for f in flips if f >= 19]
    vols = [100.0] * 30 + [450.0]
    assert run_bar("volume_surge", {"multiplier": 3, "period": 20}, mk([100.0] * 31, vols))
    assert not run_bar("volume_surge", {"multiplier": 5, "period": 20}, mk([100.0] * 31, vols))
    v2 = [100.0] * 25 + [90.0, 150.0]
    assert run_bar("volume_ma_close", {"period": 20}, mk([100.0] * 27, v2))
    v3 = [100.0] * 25 + [150.0, 160.0]  # zaten üstteydi: "cross" modunda tetiklenmez, "every" tetikler
    assert not run_bar("volume_ma_close", {"period": 20}, mk([100.0] * 27, v3))
    assert run_bar("volume_ma_close", {"period": 20, "mode": "every"}, mk([100.0] * 27, v3))


def test_price_conditions_first_observation_never_fires():
    d = CONDITIONS["price_above"]
    p = validate_condition("price_above", {"level": 100})
    st: dict = {}
    assert d.evaluate(p, st, 150, {}) is None  # alarm kurulduğunda zaten üstte
    st["prev"] = 150
    assert d.evaluate(p, st, 160, {}) is None
    st["prev"] = 99
    assert d.evaluate(p, st, 100, {}) is not None  # tam seviyeye ulaşma
    below = CONDITIONS["price_below"]
    assert below.evaluate(validate_condition("price_below", {"level": 100}), {"prev": 101}, 99, {})
    touch = CONDITIONS["price_touch"]
    tp = validate_condition("price_touch", {"level": 100})
    assert touch.evaluate(tp, {"prev": 101}, 99, {}) and touch.evaluate(tp, {"prev": 99}, 101, {})
    assert not touch.evaluate(tp, {"prev": 101}, 102, {})


def test_pct_change_creation_reference_rearms():
    d, p = CONDITIONS["pct_change"], validate_condition("pct_change", {"percent": 2, "direction": "up"})
    st: dict = {}
    assert d.evaluate(p, st, 100, {}) is None and st["ref"] == 100
    assert d.evaluate(p, st, 101.9, {}) is None
    t = d.evaluate(p, st, 102.5, {})
    assert t and st["ref"] == 102.5  # sürekli alarm için yeniden kurulur
    assert d.evaluate(p, st, 99, {}) is None  # yön 'up'
    p24 = validate_condition("pct_change", {"percent": 5, "ref": "24h"})
    st2: dict = {}
    assert d.evaluate(p24, st2, 1, {"change_pct": 4.0}) is None
    assert d.evaluate(p24, st2, 1, {"change_pct": 5.5}) is not None
    assert d.evaluate(p24, st2, 1, {"change_pct": 6.0}) is None  # eşik üstünde kalma tekrar tetiklemez


def test_validation_rejects_bad_input():
    base = dict(exchange="binance", symbol="BTCUSDT", timeframe="4H", condition="price_above", params={"level": 1})
    AlertIn(**base)
    for bad in [dict(symbol="btc usdt"), dict(timeframe="5M"), dict(condition="nope"), dict(params={"level": -1}),
                dict(params={"level": 1, "x": 2}), dict(notify_telegram=False, notify_desktop=False, notify_sound=False), dict(exchange="kraken"),
                dict(condition="vwap_cross", params={}, timeframe="1A")]:
        with pytest.raises(ValidationError):
            AlertIn(**{**base, **bad})


# ---------------------------------------------------------------- depo
def test_store_crud_history_dedupe_and_state():
    s = AlertStore(":memory:")
    a = s.create_alert(AlertIn(exchange="binance", symbol="BTCUSDT", timeframe="1H", condition="price_above", params={"level": 5}))
    assert s.get_alert(a.id).active and len(s.list_alerts()) == 1
    s.save_state(a.id, {"ref": 7.0})
    same = AlertIn(**{**a.model_dump(exclude={"id", "created_at", "updated_at", "last_triggered_at", "trigger_count", "state"}), "name": "x"})
    assert s.update_alert(a.id, same).state == {"ref": 7.0}  # koşul aynı: durum korunur
    changed = same.model_copy(update={"params": {"level": 9.0}})
    assert s.update_alert(a.id, changed).state == {}  # koşul değişti: durum sıfırlanır
    e = s.record_trigger(a, condition_text="c", price=1.0, triggered_at_ms=1000, trigger_key="k1", message="m", deactivate=True)
    assert e and s.record_trigger(a, condition_text="c", price=1.0, triggered_at_ms=1001, trigger_key="k1", message="m", deactivate=True) is None
    got = s.get_alert(a.id)
    assert got.trigger_count == 1 and got.active is False and got.last_triggered_at == 1
    s.set_delivery(e.id, "failed", "hata")
    h = s.list_history()
    assert len(h) == 1 and h[0].telegram == "failed" and h[0].telegram_error == "hata"
    assert s.set_active(a.id, True).active
    s.delete_alert(a.id)
    assert s.list_history()  # alarm silinse de geçmiş kalır
    assert s.clear_history() == 1
    s.set_setting("k", "v"); assert s.get_setting("k") == "v"; s.set_setting("k", None); assert s.get_setting("k") is None


# ---------------------------------------------------------------- Telegram
def notifier(handler, token="123456:SECRET-token_x", chat="42", **kw):
    http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    sleeps = []

    async def fake_sleep(s):
        sleeps.append(s)
    return TelegramNotifier(http, token, lambda: chat, sleep=fake_sleep, **kw), sleeps


async def test_telegram_send_ok_and_payload():
    seen = {}

    def h(req):
        seen["url"], seen["body"] = str(req.url), json.loads(req.content)
        return httpx.Response(200, json={"ok": True, "result": {}})
    n, _ = notifier(h)
    r = await n.send("merhaba")
    assert r.status == "sent" and seen["url"].endswith("/bot123456:SECRET-token_x/sendMessage")
    assert seen["body"]["chat_id"] == "42" and seen["body"]["text"] == "merhaba"


async def test_telegram_retries_429_then_succeeds_and_gives_up_on_401_without_leaking_token():
    calls = []

    def h(req):
        calls.append(1)
        if len(calls) == 1:
            return httpx.Response(429, json={"ok": False, "description": "Too Many Requests", "parameters": {"retry_after": 3}})
        return httpx.Response(200, json={"ok": True, "result": {}})
    n, sleeps = notifier(h)
    assert (await n.send("x")).status == "sent" and len(calls) == 2 and sleeps == [3.0]

    calls.clear()
    n2, _ = notifier(lambda req: (calls.append(1), httpx.Response(401, json={"ok": False, "description": "Unauthorized bot123456:SECRET-token_x"}))[1])
    r = await n2.send("x")
    assert r.status == "failed" and len(calls) == 1 and "SECRET" not in (r.error or "") and "401" in r.error


async def test_telegram_network_error_never_leaks_token_and_unconfigured_cases():
    def boom(req):
        raise httpx.ConnectError("fail https://api.telegram.org/bot123456:SECRET-token_x/sendMessage")
    n, _ = notifier(boom)
    r = await n.send("x")
    assert r.status == "failed" and "SECRET" not in r.error
    assert (await notifier(boom, token=None)[0].send("x")).status == "unconfigured"
    assert (await notifier(boom, chat=None)[0].send("x")).status == "unconfigured"


async def test_telegram_discover_chats():
    n, _ = notifier(lambda req: httpx.Response(200, json={"ok": True, "result": [
        {"update_id": 1, "message": {"chat": {"id": 99, "type": "private", "first_name": "Ali"}}},
        {"update_id": 2, "message": {"chat": {"id": 99, "type": "private", "first_name": "Ali"}}}]}))
    assert await n.discover_chats() == [{"id": "99", "type": "private", "title": "Ali"}]


def test_message_contains_required_fields_and_escapes_html():
    m = format_alert_message(name="<b>x", exchange="binance", symbol="BTCUSDT", timeframe="4H", condition="Fiyat 1 üzerine çıktı",
                             price=65000.5, triggered_at_ms=1_700_000_000_000, note="n")
    for part in ("BTCUSDT", "Binance", "4H", "Fiyat 1 üzerine çıktı", "65000.5", "2023-11-14 22:13:20 UTC", "&lt;b&gt;x"):
        assert part in m


@pytest.mark.parametrize("f", TS["forms"], ids=lambda f: f["type"])
def test_frontend_form_defaults_are_accepted_by_backend(f):
    """Arayüz formunun ürettiği parametreler backend doğrulamasından geçmeli ve koşul listeleri aynı olmalı."""
    a = AlertIn(exchange="binance", symbol="BTCUSDT", timeframe="4H", condition=f["type"], params=f["params"])
    assert a.condition == f["type"]
    assert (CONDITIONS[f["type"]].timeframes and list(CONDITIONS[f["type"]].timeframes)) == f["timeframes"] or (CONDITIONS[f["type"]].timeframes is None and f["timeframes"] is None)


def test_frontend_and_backend_condition_sets_match():
    assert {f["type"] for f in TS["forms"]} == set(CONDITIONS)
