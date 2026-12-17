"""Alarm motoru + REST entegrasyonu (sahte borsa, sahte Telegram, sahte saat)."""
import asyncio
import dataclasses
import json
import math

import httpx
import pytest
from fastapi.testclient import TestClient

from app.alerts.engine import AlertEngine
from app.alerts.models import AlertIn
from app.alerts.notifier import TelegramNotifier
from app.alerts.store import AlertStore
from app.config import Settings
from app.exchanges.base import ExchangeAdapter, ExchangeError
from app.main import create_app
from app.models.events import CandleEvent, StreamStatus, Sub, TickerEvent
from app.models.market import Candle, SymbolInfo, Ticker, TickersResult
from app.websocket.hub import Hub

START = 1_704_067_200  # 2024-01-01 00:00 UTC
H = 3600


class FakeAd(ExchangeAdapter):
    stream_url = "ws://unused"

    def __init__(self, name="binance"):
        from app.exchanges.ratelimit import AsyncRateLimiter
        super().__init__(httpx.AsyncClient(), AsyncRateLimiter(rate=100, burst=100))
        self.name = name
        self.history: dict[str, list[Candle]] = {"1h": [], "1d": []}
        self.added: list[Sub] = []
        self.removed: list[Sub] = []
        self.fail = False
        self.fetches = 0

    async def _fetch_symbols(self): return []
    async def fetch_tickers(self, symbols): return TickersResult(tickers=[])
    def _wire_keys(self, sub): return []
    def _wire_messages(self, action, keys): return []
    async def _handle_message(self, raw): pass
    async def add_sub(self, sub): self.added.append(sub)
    async def remove_sub(self, sub): self.removed.append(sub)
    async def shutdown(self): pass

    async def fetch_candles(self, symbol, interval, limit=500, end_time=None):
        self.fetches += 1
        if self.fail:
            raise ExchangeError(self.name, "borsa kapalı", 502)
        rows = [c for c in self.history[interval] if end_time is None or c.time < end_time]
        return rows[-limit:]


def candle(i, close, vol=100.0, base=START, step=H):
    return Candle(time=base + i * step, open=close, high=close * 1.001, low=close * 0.999, close=close, volume=vol)


class Env:
    def __init__(self, tg_status=200):
        self.ad = FakeAd()
        self.hub = Hub({"binance": self.ad})
        self.store = AlertStore(":memory:")
        self.now = [float(START + 300 * H)]
        self.sent: list[dict] = []

        def handler(req):
            self.sent.append(json.loads(req.content))
            return httpx.Response(tg_status, json={"ok": tg_status == 200, "description": "Forbidden: bot was blocked", "result": {}})
        self.tg = TelegramNotifier(httpx.AsyncClient(transport=httpx.MockTransport(handler)), "1:tok", lambda: "42",
                                   sleep=lambda s: asyncio.sleep(0))
        self.engine = AlertEngine(self.hub, {"binance": self.ad}, self.store, self.tg, clock=lambda: self.now[0])
        self.ui = self.hub.new_client()

    async def settle(self):
        for _ in range(60):
            await asyncio.sleep(0.005)
            if not self.engine._queue.qsize() and not self.engine._bg:
                await asyncio.sleep(0.01)
                if not self.engine._queue.qsize() and not self.engine._bg:
                    return

    def add(self, **kw):
        base = dict(exchange="binance", symbol="BTCUSDT", timeframe="1H", condition="price_above", params={"level": 100.0})
        return self.store.create_alert(AlertIn(**{**base, **kw}))

    def tick(self, price, change=None):
        self.hub._on_event(TickerEvent(Ticker(exchange="binance", symbol="BTCUSDT", price=price, change_pct=change, time=1)))

    def kline(self, c, closed=False, interval="1h"):
        self.hub._on_event(CandleEvent("binance", "BTCUSDT", interval, c, closed))

    def ui_msgs(self, kind):
        out = []
        while not self.ui.queue.empty():
            out.append(self.ui.queue.get_nowait())
        self._pending = getattr(self, "_pending", []) + out
        return [m for m in self._pending if m["type"] == kind]


@pytest.fixture
async def env():
    e = Env()
    yield e
    await e.engine.stop()


async def boot(e):
    await e.engine.start()
    await e.settle()


async def test_price_alert_once_fires_deactivates_notifies(env):
    a = env.add(name="Test", params={"level": 100.0})
    await boot(env)
    assert any(s.kind == "ticker" for s in env.ad.added)
    env.tick(99); env.tick(101); await env.settle()
    h = env.store.list_history()
    assert len(h) == 1 and h[0].price == 101 and h[0].telegram == "sent" and h[0].symbol == "BTCUSDT"
    assert env.store.get_alert(a.id).active is False and env.store.get_alert(a.id).trigger_count == 1
    assert len(env.sent) == 1 and "BTCUSDT" in env.sent[0]["text"] and "Binance" in env.sent[0]["text"] and env.sent[0]["chat_id"] == "42"
    alerts = env.ui_msgs("alert")
    assert len(alerts) == 1 and alerts[0]["notify_desktop"] is True and alerts[0]["entry"]["price"] == 101
    assert env.ui_msgs("alert_delivery")[0]["telegram"] == "sent"
    env.tick(99); env.tick(101); await env.settle()
    assert len(env.store.list_history()) == 1  # tek seferlik: bir daha tetiklenmez
    assert any(s.kind == "ticker" for s in env.ad.removed)  # pasif alarm aboneliği bırakır


async def test_first_observation_above_level_does_not_fire(env):
    env.add(params={"level": 100.0})
    await boot(env)
    env.tick(150); env.tick(151); await env.settle()
    assert env.store.list_history() == []


async def test_continuous_alert_respects_cooldown(env):
    a = env.add(repeat="continuous", cooldown_sec=600)
    await boot(env)
    for _ in range(2):
        env.tick(99); env.tick(101); await env.settle()
    assert len(env.store.list_history()) == 1  # soğuma süresi içinde ikinci tetiklenme yok
    env.now[0] += 601
    env.tick(99); env.tick(101); await env.settle()
    assert len(env.store.list_history()) == 2 and env.store.get_alert(a.id).active is True


async def test_wick_between_ticks_is_not_missed(env):
    env.add(params={"level": 103.0}, repeat="continuous")
    await boot(env)
    env.tick(100)
    k = Candle(time=START + 300 * H, open=100, high=100.5, low=99.5, close=100, volume=1)
    env.kline(k)  # ilk gözlem
    env.kline(Candle(time=k.time, open=100, high=105, low=99.5, close=100.2, volume=2))  # iğne 105'e çıkıp döndü
    await env.settle()
    h = env.store.list_history()
    assert len(h) == 1 and h[0].price == 105


async def test_disabled_telegram_and_failed_telegram_are_recorded(env):
    env.add(notify_telegram=False)
    await boot(env)
    env.tick(99); env.tick(101); await env.settle()
    assert env.store.list_history()[0].telegram == "disabled" and env.sent == []

    e2 = Env(tg_status=403)
    e2.add()
    await boot(e2)
    e2.tick(99); e2.tick(101); await e2.settle()
    h = e2.store.list_history()[0]
    assert h.telegram == "failed" and "403" in h.telegram_error
    assert e2.ui_msgs("alert")  # Telegram başarısız olsa da arayüze bildirim gider
    assert e2.ui_msgs("alert_delivery")[0]["telegram"] == "failed"
    await e2.engine.stop()


async def test_subscriptions_follow_alert_changes(env):
    a = env.add()
    await boot(env)
    n_added = len(env.ad.added)
    assert {s.kind for s in env.ad.added} == {"ticker", "candles"}
    env.store.set_active(a.id, False); await env.engine.reload()
    assert len(env.ad.removed) == n_added
    env.store.set_active(a.id, True); await env.engine.reload()
    assert len(env.ad.added) == 2 * n_added


def hist_closes(n=300):
    return [100 + 8 * math.sin(i / 9) for i in range(n)]


async def test_indicator_alert_fires_only_on_closed_bar_cross_and_not_twice(env):
    closes = hist_closes()
    env.ad.history["1h"] = [candle(i, c) for i, c in enumerate(closes)]
    env.add(condition="ema_cross", timeframe="1H", params={"fast": 3, "slow": 8, "direction": "any"}, repeat="continuous", cooldown_sec=0)
    await boot(env)
    assert env.store.list_history() == []  # geçmiş mumlar tetiklemez
    rt = env.engine.runtime_info(env.store.list_alerts()[0].id)
    assert rt["status"] == "ok" and rt["bars"] >= 60
    # canlı: kapanan mumlar sırayla gelir; sürekli yeniden boyama yok -> yalnızca kapanışta
    fired_at = []
    price = closes[-1]
    for i in range(300, 340):
        price = price - 2.0 if i < 320 else price + 3.0
        c = candle(i, price)
        env.now[0] = c.time + H
        env.kline(Candle(time=c.time, open=c.open, high=c.high, low=c.low, close=c.close, volume=1), closed=False)
        await env.settle()
        n = len(env.store.list_history())
        env.kline(c, closed=True); await env.settle()
        if len(env.store.list_history()) > n:
            fired_at.append(i)
        env.kline(c, closed=True); await env.settle()  # tekrar eden kapanış olayı
    h = env.store.list_history()
    assert len(h) == len(fired_at) >= 1
    assert len({x.trigger_key for x in h}) == len(h)
    assert all(x.trigger_key.startswith("b:") for x in h)


async def test_7h_alert_evaluates_only_when_7h_bucket_closes(env):
    # 00:00 UTC'de biten saatlik geçmiş: 300 saat = 12.5 gün -> sonraki mum 12:00 (gün 13, 7H kovası 07-14)
    env.ad.history["1h"] = [candle(i, 100.0, vol=100.0) for i in range(300)]
    a = env.add(condition="volume_surge", timeframe="7H", params={"multiplier": 3.0, "period": 20}, repeat="continuous", cooldown_sec=0)
    await boot(env)
    assert env.engine.runtime_info(a.id)["status"] == "ok"
    # 300. saat = 12. gün 12:00. 7H kovaları: 07-14. Mumlar 12:00..19:00; 13:00 kapanışta 07-14 kovası biter
    fired = []
    for i in range(300, 312):
        c = candle(i, 100.0, vol=1000.0)  # hacim patlaması
        env.now[0] = c.time + H
        n = len(env.store.list_history())
        env.kline(c, closed=True); await env.settle()
        if len(env.store.list_history()) > n:
            fired.append((c.time - START) // H % 24)
    # 07-14 kovası saat 13 mumuyla (13:00-14:00) biter; 14-21 kovası saat 20 mumuyla; yalnızca bu mumlarda değerlendirilir
    assert fired == [13, 20]


async def test_not_enough_history_and_fetch_failure_are_visible_not_silent(env):
    env.ad.history["1h"] = [candle(i, 100.0) for i in range(10)]
    a = env.add(condition="rsi_level", params={"level": 30}, timeframe="1H")
    b = env.add(condition="price_above")  # fiyat alarmı veri yüklemesinden etkilenmez
    await boot(env)
    info = env.engine.runtime_info(a.id)
    assert info["status"] == "waiting_data" and "Yetersiz" in info["message"]

    e2 = Env()
    e2.ad.fail = True
    x = e2.add(condition="rsi_level", params={"level": 30})
    await boot(e2)
    info = e2.engine.runtime_info(x.id)
    assert info["status"] == "error" and "borsa kapalı" in info["message"]
    e2.ad.fail = False
    e2.ad.history["1h"] = [candle(i, 100.0 + (i % 5)) for i in range(300)]
    async with e2.engine._sync_lock:
        for k, sd in e2.engine._series.items():
            await e2.engine._load(k, sd)
        e2.engine._process_all()
    assert e2.engine.runtime_info(x.id)["status"] == "ok"
    await e2.engine.stop()


async def test_gap_triggers_rest_reload_and_catchup(env):
    env.ad.history["1h"] = [candle(i, 100.0, vol=100.0) for i in range(300)]
    env.add(condition="volume_surge", params={"multiplier": 3.0, "period": 20}, repeat="continuous", cooldown_sec=0)
    await boot(env)
    f0 = env.ad.fetches
    # 300 ve 301 kaçırıldı (bağlantı kopması); REST bunları getirir, 301 hacim patlaması
    env.ad.history["1h"] += [candle(300, 100.0, vol=100.0), candle(301, 100.0, vol=900.0)]
    env.now[0] = START + 303 * H
    env.kline(candle(302, 100.0, vol=100.0), closed=True); await env.settle()
    assert env.ad.fetches > f0
    h = env.store.list_history()
    assert len(h) == 1 and h[0].trigger_key == f"b:{START + 301 * H}"
    assert "geç tespit" in h[0].message  # kesinti sonrası yakalanan tetiklenme etiketlenir


async def test_resync_status_reloads_history(env):
    env.ad.history["1h"] = [candle(i, 100.0) for i in range(300)]
    env.add(condition="volume_surge", params={"multiplier": 3.0, "period": 20})
    await boot(env)
    f0 = env.ad.fetches
    env.hub._on_event(StreamStatus("binance", "connected", resync=True)); await env.settle()
    assert env.ad.fetches > f0


async def test_volume_profile_level_alert(env):
    cs = [candle(i, 100 + 5 * math.sin(i / 6), vol=100 + 30 * math.cos(i / 4)) for i in range(300)]
    env.ad.history["1h"] = cs
    a = env.add(condition="vp_level", timeframe="1H", params={"level": "poc", "lookback": 100}, repeat="continuous", cooldown_sec=0)
    await boot(env)
    from app.indicators.core import volume_profile
    poc = volume_profile(cs[-100:], 24, 0.7).poc
    assert math.isclose(env.engine._rt[a.id].state["levels"]["poc"], poc)
    env.tick(poc - 1); env.tick(poc + 1); await env.settle()
    h = env.store.list_history()
    assert len(h) == 1 and "POC" in h[0].condition_text


async def test_engine_runs_without_ui_client(env):
    env.add()
    env.hub._clients.discard(env.ui)  # arayüz yok: motor yine çalışır
    await boot(env)
    env.tick(99); env.tick(101); await env.settle()
    assert len(env.store.list_history()) == 1 and len(env.sent) == 1


# ------------------------------------------------------------------ REST
@pytest.fixture
def client():
    ad = FakeAd()
    sent = []

    def handler(req):
        body = json.loads(req.content) if req.content else {}
        sent.append((req.url.path.rsplit("/", 1)[-1], body))
        method = req.url.path.rsplit("/", 1)[-1]
        if method == "getMe":
            return httpx.Response(200, json={"ok": True, "result": {"username": "bgd_bot", "first_name": "BGD"}})
        if method == "getUpdates":
            return httpx.Response(200, json={"ok": True, "result": [{"message": {"chat": {"id": 7, "type": "private", "first_name": "Ali"}}}]})
        return httpx.Response(200, json={"ok": True, "result": {}})
    settings = dataclasses.replace(Settings.from_env(), telegram_token="999:SECRETTOKEN", telegram_chat_id=None)
    app = create_app(settings, {"binance": ad, "coinbase": FakeAd("coinbase")}, AlertStore(":memory:"),
                     httpx.AsyncClient(transport=httpx.MockTransport(handler)))
    with TestClient(app) as c:
        c.sent = sent
        yield c


BODY = dict(name="A", exchange="binance", symbol="BTCUSDT", timeframe="4H", condition="price_above", params={"level": 100000})


def test_rest_crud_and_validation(client):
    r = client.post("/api/alerts", json=BODY)
    assert r.status_code == 201
    a = r.json()
    assert a["description"].startswith("Fiyat 100000") and a["runtime"]["status"] in ("loading", "ok") and "state" in a
    assert client.get("/api/alerts").json()[0]["id"] == a["id"]
    r = client.put(f"/api/alerts/{a['id']}", json={**BODY, "name": "B", "params": {"level": 90000}})
    assert r.status_code == 200 and r.json()["name"] == "B" and r.json()["params"]["level"] == 90000
    assert client.post(f"/api/alerts/{a['id']}/active", json={"active": False}).json()["active"] is False
    assert client.get("/api/alerts/history").json() == []
    assert client.delete(f"/api/alerts/{a['id']}").json() == {"deleted": True}
    assert client.get(f"/api/alerts/{a['id']}").status_code == 404
    assert client.delete(f"/api/alerts/{a['id']}").status_code == 404
    for bad in [{**BODY, "timeframe": "5m"}, {**BODY, "params": {"level": -5}}, {**BODY, "condition": "x"}, {**BODY, "symbol": "bad sym"},
                {**BODY, "notify_telegram": False, "notify_desktop": False, "notify_sound": False}]:
        assert client.post("/api/alerts", json=bad).status_code == 422


def test_rest_meta_lists_all_condition_types(client):
    m = client.get("/api/alerts/meta").json()
    assert {c["type"] for c in m["conditions"]} == {
        "price_above", "price_below", "price_touch", "pct_change", "rsi_level", "ema_cross", "sma_cross", "macd_cross",
        "vwap_cross", "supertrend_flip", "volume_surge", "volume_ma_close", "vp_level"}
    assert m["timeframes"] == ["1H", "2H", "3H", "4H", "7H", "12H", "1D", "1W", "1A"]


def test_rest_rejects_foreign_origin_on_mutations(client):
    r = client.post("/api/alerts", json=BODY, headers={"Origin": "https://evil.example"})
    assert r.status_code == 403
    assert client.post("/api/alerts", json=BODY, headers={"Origin": "http://127.0.0.1:5173"}).status_code == 201


def test_rest_telegram_endpoints_never_leak_token(client):
    st = client.get("/api/telegram/status").json()
    assert st["token_configured"] and st["bot"]["username"] == "bgd_bot" and st["chat_id"] is None
    assert client.post("/api/telegram/test").status_code == 409  # chat ID yok
    assert client.get("/api/telegram/discover").json()[0]["id"] == "7"
    assert client.put("/api/telegram/chat-id", json={"chat_id": "7"}).json() == {"chat_id": "7"}
    assert client.put("/api/telegram/chat-id", json={"chat_id": "abc; drop"}).status_code == 422
    assert client.post("/api/telegram/test").json() == {"status": "sent"}
    assert any(m == "sendMessage" and b["chat_id"] == "7" for m, b in client.sent)
    for path in ("/api/telegram/status", "/api/alerts", "/api/alerts/history"):
        assert "SECRETTOKEN" not in client.get(path).text
