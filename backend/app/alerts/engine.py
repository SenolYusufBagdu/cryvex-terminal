# SPDX-License-Identifier: Apache-2.0
"""Alarm motoru. Arayüzden (grafik/React) bağımsızdır: yalnızca borsa verisi (Hub) ve depo ile konuşur.

Çalışma modeli
  * Aktif alarmların ihtiyaç duyduğu ticker ve mum akışlarına Hub üzerinden iç istemci olarak abone olur.
  * Fiyat alarmları: canlı fiyat gözlemleri (+ 1s mumun yeni tepe/dip değerleri; iki gözlem arasındaki iğne kaçmasın diye).
  * İndikatör/hacim alarmları: yalnızca KAPANMIŞ zaman dilimi mumlarıyla (yeniden boyama yok).
  * Tetiklenme: geçmişe yazılır (aynı alarm+anahtar iki kez yazılmaz), arayüze yayınlanır, Telegram arka planda gönderilir.
Sınırlar (dürüst notlar)
  * Motor yalnızca motorun çalıştığı süre boyunca izler. Bilgisayar kapalıyken alarm göndermesi için aynı motor
    bir sunucuda çalıştırılmalıdır (bkz. worker.py ve README "Bulut uyumluluğu").
  * Yeniden başlatmada kenar durumu (bir önceki fiyat) sıfırlanır; ilk gözlem tetiklemez.
"""
from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, field
from typing import Any, Callable

from app.indicators import core as ind
from app.models.market import Candle
from .conditions import CONDITIONS, Trigger
from .models import MIN_CONTINUOUS_COOLDOWN, Alert
from .notifier import TelegramNotifier, format_alert_message
from .store import AlertStore
from .timeframes import SOURCE_SECONDS, SPECS, closed_bars, source_interval

log = logging.getLogger("bgd.alerts")

MAX_SOURCE = 3000
MAX_CATCHUP_BARS = 5
Feed = tuple[str, str]  # (exchange, symbol)


def _ratio(tf: str) -> int:
    sec, _, kind = SPECS[tf]
    if kind == "hour":
        return int(sec // 3600)  # type: ignore[operator]
    return {"day": 1, "week": 7, "month": 31}[kind]


@dataclass
class Runtime:
    updated_at: int
    state: dict[str, Any] = field(default_factory=dict)  # prev, ref, levels, last_bar, ...
    status: str = "loading"  # loading | ok | waiting_data | error
    message: str = ""
    last_price: float | None = None
    last_tick: float | None = None
    last_fire: float = 0.0
    bars: int = 0


@dataclass
class SeriesData:
    candles: list[Candle] = field(default_factory=list)
    need: int = 0
    loaded: bool = False


class AlertEngine:
    def __init__(self, hub: Any, adapters: dict[str, Any], store: AlertStore, notifier: TelegramNotifier,
                 *, clock: Callable[[], float] = time.time) -> None:
        self.hub, self.adapters, self.store, self.notifier, self._clock = hub, adapters, store, notifier, clock
        self._alerts: dict[str, Alert] = {}
        self._rt: dict[str, Runtime] = {}
        self._series: dict[tuple[str, str, str], SeriesData] = {}
        self._wick: dict[Feed, tuple[int, float, float]] = {}  # son 1s mum: (zaman, tepe, dip)
        self._subs: set[tuple[str, str, str, str | None]] = set()
        self._queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=20000)
        self._client: Any = None
        self._tasks: list[asyncio.Task[None]] = []
        self._bg: set[asyncio.Task[None]] = set()
        self._sync_lock = asyncio.Lock()
        self.dropped = 0

    # ------------------------------------------------------------ yaşam döngüsü
    async def start(self) -> None:
        self._client = self.hub.new_internal_client(self._on_msg)
        self._tasks = [asyncio.create_task(self._consume(), name="alerts-consume"),
                       asyncio.create_task(self._maintain(), name="alerts-maintain")]
        await self.reload()

    async def stop(self) -> None:
        for t in self._tasks:
            t.cancel()
        for t in list(self._bg):
            t.cancel()
        for t in self._tasks:
            try:
                await t
            except (asyncio.CancelledError, Exception):
                pass
        if self._client is not None:
            await self.hub.drop_client(self._client)
            self._client = None

    def _spawn(self, coro: Any) -> None:
        async def runner() -> None:
            try:
                await coro
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("Alarm arka plan görevi başarısız")
        t = asyncio.create_task(runner())
        self._bg.add(t)
        t.add_done_callback(self._bg.discard)

    def request_reload(self) -> None:
        """API değişikliklerinden sonra çağrılır (eşzamanlı bağlamdan)."""
        self._spawn(self.reload())

    # ------------------------------------------------------------ alarm kümesi
    async def reload(self) -> None:
        async with self._sync_lock:
            alerts = {a.id: a for a in self.store.list_alerts()}
            for aid, a in alerts.items():
                rt = self._rt.get(aid)
                if rt is None or rt.updated_at != a.updated_at:
                    self._rt[aid] = Runtime(updated_at=a.updated_at, state={"ref": a.state.get("ref")} if a.state.get("ref") else {})
            for aid in list(self._rt):
                if aid not in alerts:
                    del self._rt[aid]
            self._alerts = alerts
            await self._sync_subs()
            await self._prepare_series()

    def _active(self) -> list[Alert]:
        return [a for a in self._alerts.values() if a.active]

    def runtime_info(self, alert_id: str) -> dict[str, Any]:
        rt = self._rt.get(alert_id)
        a = self._alerts.get(alert_id)
        if rt is None or a is None:
            return {"status": "unknown", "message": "", "last_price": None, "bars": 0}
        status = rt.status if a.active else "paused"
        return {"status": status, "message": rt.message, "last_price": rt.last_price, "bars": rt.bars,
                "last_tick": rt.last_tick}

    # ------------------------------------------------------------ abonelikler
    def _desired_subs(self) -> set[tuple[str, str, str, str | None]]:
        want: set[tuple[str, str, str, str | None]] = set()
        for a in self._active():
            want.add((a.exchange, "ticker", a.symbol, None))
            want.add((a.exchange, "candles", a.symbol, "1h"))  # iğne (tepe/dip) takibi
            if self._needs_bars(a) and source_interval(a.timeframe) == "1d":
                want.add((a.exchange, "candles", a.symbol, "1d"))
        return want

    async def _sync_subs(self) -> None:
        want = self._desired_subs()
        for ex, kind, sym, itv in sorted(want - self._subs, key=str):
            await self.hub.handle(self._client, {"op": "subscribe", "exchange": ex, "kind": kind, "symbol": sym, "interval": itv})
        for ex, kind, sym, itv in sorted(self._subs - want, key=str):
            await self.hub.handle(self._client, {"op": "unsubscribe", "exchange": ex, "kind": kind, "symbol": sym, "interval": itv})
        self._subs = want
        for key in [k for k in self._wick if not any((k[0], "candles", k[1], "1h") == s for s in want)]:
            del self._wick[key]

    @staticmethod
    def _needs_bars(a: Alert) -> bool:
        d = CONDITIONS[a.condition]
        return d.kind == "bar" or a.condition == "vp_level" or a.trigger_on == "bar_close"

    def _min_bars(self, a: Alert) -> int:
        return max(CONDITIONS[a.condition].min_bars(_params(a)), 2)

    # ------------------------------------------------------------ veri yükleme
    async def _prepare_series(self) -> None:
        need: dict[tuple[str, str, str], int] = {}
        for a in self._active():
            if not self._needs_bars(a):
                continue
            bars = max(self._min_bars(a) + 20, 60)
            src = min(MAX_SOURCE, bars * _ratio(a.timeframe) + 2 * _ratio(a.timeframe))
            k = (a.exchange, a.symbol, source_interval(a.timeframe))
            need[k] = max(need.get(k, 0), src)
        for k in [k for k in self._series if k not in need]:
            del self._series[k]
        for k, n in need.items():
            sd = self._series.setdefault(k, SeriesData())
            if not sd.loaded or sd.need < n:
                sd.need = max(sd.need, n)
                await self._load(k, sd)
        self._process_all()

    async def _load(self, key: tuple[str, str, str], sd: SeriesData) -> None:
        ex, sym, itv = key
        step = SOURCE_SECONDS[itv]
        affected = [a for a in self._active() if (a.exchange, a.symbol, source_interval(a.timeframe)) == key and self._needs_bars(a)]
        try:
            got: dict[int, Candle] = {}
            end: int | None = None
            while len(got) < sd.need:
                page = await self.adapters[ex].fetch_candles(sym, itv, min(1000, sd.need - len(got)) if end is None else 1000, end)
                if not page:
                    break
                for c in page:
                    got[c.time] = c
                if end is not None and min(c.time for c in page) >= end:
                    break
                end = min(c.time for c in page)
                if len(page) < 2:
                    break
            now = self._clock()
            closed = [c for t, c in sorted(got.items()) if t + step <= now]  # açık (bitmemiş) mum alınmaz
            sd.candles = closed[-MAX_SOURCE:]
            sd.loaded = True
            for a in affected:
                self._rt[a.id].message = ""
        except Exception as exc:  # gizlenmez: alarm durumunda görünür
            sd.loaded = False
            msg = f"Geçmiş veri alınamadı: {getattr(exc, 'message', None) or exc}"
            log.warning("%s/%s %s: %s", ex, sym, itv, msg)
            for a in affected:
                self._rt[a.id].status, self._rt[a.id].message = "error", msg

    async def _maintain(self) -> None:
        """Başarısız yüklemeleri periyodik yeniden dener."""
        while True:
            await asyncio.sleep(30)
            try:
                if any(not sd.loaded for sd in self._series.values()):
                    async with self._sync_lock:
                        for k, sd in self._series.items():
                            if not sd.loaded:
                                await self._load(k, sd)
                        self._process_all()
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("Alarm bakım döngüsü hatası")

    # ------------------------------------------------------------ olay girişi
    def _on_msg(self, msg: dict[str, Any]) -> None:
        try:
            self._queue.put_nowait(msg)
        except asyncio.QueueFull:
            self.dropped += 1
            if self.dropped % 1000 == 1:
                log.warning("Alarm kuyruğu dolu; %d mesaj atıldı", self.dropped)

    async def _consume(self) -> None:
        while True:
            msg = await self._queue.get()
            try:
                await self._handle(msg)
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("Alarm olayı işlenemedi: %s", msg.get("type"))

    async def _handle(self, m: dict[str, Any]) -> None:
        t = m.get("type")
        if t == "ticker":
            await self._on_prices(m["exchange"], m["symbol"], [float(m["price"])], m.get("change_pct"))
        elif t == "candle":
            await self._on_candle(m)
        elif t == "status" and m.get("state") == "connected" and m.get("resync"):
            await self._resync(m["exchange"])

    # ------------------------------------------------------------ fiyat
    async def _on_candle(self, m: dict[str, Any]) -> None:
        ex, sym, itv, c = m["exchange"], m["symbol"], m["interval"], Candle(**m["candle"])
        if itv == "1h":
            prices: list[float] = []
            prev = self._wick.get((ex, sym))
            if prev is not None and prev[0] == c.time:
                if c.high > prev[1]:
                    prices.append(c.high)
                if c.low < prev[2]:
                    prices.append(c.low)
            self._wick[(ex, sym)] = (c.time, max(c.high, prev[1]) if prev and prev[0] == c.time else c.high,
                                     min(c.low, prev[2]) if prev and prev[0] == c.time else c.low)
            prices.append(c.close)
            await self._on_prices(ex, sym, prices, None)
        if m.get("closed"):
            await self._on_closed(ex, sym, itv, c)

    async def _on_prices(self, ex: str, sym: str, prices: list[float], change_pct: float | None) -> None:
        for a in self._active():
            if a.exchange != ex or a.symbol != sym:
                continue
            rt = self._rt[a.id]
            d = CONDITIONS[a.condition]
            rt.last_price, rt.last_tick = prices[-1], self._clock()
            if d.kind != "tick" and a.condition != "vp_level":
                continue
            if a.trigger_on == "bar_close":
                continue  # yalnızca kapanmış mumda değerlendirilir (_process_alert_bars)
            if rt.status == "loading" and not self._needs_bars(a):
                rt.status = "ok"
            if d.evaluate is None:
                continue
            for price in prices:
                params = _params(a)
                before = rt.state.get("ref")
                trig = d.evaluate(params, rt.state, price, {"change_pct": change_pct})
                rt.state["prev"] = price
                if a.condition == "pct_change" and rt.state.get("ref") != before:
                    self.store.save_state(a.id, {"ref": rt.state.get("ref")})
                if trig is not None:
                    await self._fire(a, trig, f"t:{int(self._clock() * 1000)}")
                    break

    # ------------------------------------------------------------ mum
    async def _on_closed(self, ex: str, sym: str, itv: str, c: Candle) -> None:
        sd = self._series.get((ex, sym, itv))
        if sd is None or not sd.loaded:
            return
        step = SOURCE_SECONDS[itv]
        last = sd.candles[-1].time if sd.candles else None
        if last is not None:
            if c.time <= last:
                return  # tekrar eden olay
            if c.time > last + step:  # kaçırılmış mum(lar): REST ile tamamla
                async with self._sync_lock:
                    await self._load((ex, sym, itv), sd)
                self._process_all(only=(ex, sym, itv))
                return
        sd.candles.append(c)
        del sd.candles[:-MAX_SOURCE]
        await self._process_series((ex, sym, itv))

    async def _resync(self, ex: str) -> None:
        async with self._sync_lock:
            for k, sd in self._series.items():
                if k[0] == ex:
                    await self._load(k, sd)
        self._process_all(only_exchange=ex)

    def _process_all(self, only: tuple[str, str, str] | None = None, only_exchange: str | None = None) -> None:
        for a in self._active():
            k = (a.exchange, a.symbol, source_interval(a.timeframe))
            if not self._needs_bars(a) or (only and k != only) or (only_exchange and a.exchange != only_exchange):
                continue
            self._process_alert_bars(a, fire=False)
        # kapanan mumlar için tetiklemeleri asenkron çalıştır
        for a in self._active():
            k = (a.exchange, a.symbol, source_interval(a.timeframe))
            if self._needs_bars(a) and (not only or k == only) and (not only_exchange or a.exchange == only_exchange):
                self._spawn(self._fire_pending(a))

    async def _process_series(self, key: tuple[str, str, str]) -> None:
        for a in self._active():
            if self._needs_bars(a) and (a.exchange, a.symbol, source_interval(a.timeframe)) == key:
                self._process_alert_bars(a, fire=False)
                await self._fire_pending(a)

    # Bekleyen tetiklemeler: _process_alert_bars koşulları değerlendirip rt.pending'e yazar.
    def _process_alert_bars(self, a: Alert, fire: bool) -> None:
        rt = self._rt[a.id]
        sd = self._series.get((a.exchange, a.symbol, source_interval(a.timeframe)))
        if sd is None or not sd.loaded:
            return
        bars = closed_bars(sd.candles, a.timeframe)
        rt.bars = len(bars)
        need = self._min_bars(a)
        if len(bars) < need:
            rt.status = "waiting_data"
            rt.message = f"Yetersiz geçmiş: {len(bars)}/{need} mum (bu zaman diliminde borsada yeterli veri yok)"
            return
        rt.status, rt.message = "ok", ""
        d = CONDITIONS[a.condition]
        params = _params(a)
        if a.condition == "vp_level":
            vp = ind.volume_profile(bars[-params.lookback:], params.rows, params.value_area)
            if vp is not None:
                rt.state["levels"] = {"poc": vp.poc, "vah": vp.vah, "val": vp.val}
            return
        bar_close_tick = d.kind == "tick" and a.trigger_on == "bar_close"
        if (d.kind != "bar" and not bar_close_tick) or d.evaluate is None:
            return
        last_bar = rt.state.get("last_bar")
        if last_bar is None:
            rt.state["last_bar"] = bars[-1].time  # ilk yüklemede geçmiş mumlar için tetikleme yapılmaz
            if bar_close_tick:
                rt.state["prev"] = bars[-1].close
            return
        new_idx = [i for i, b in enumerate(bars) if b.time > last_bar][-MAX_CATCHUP_BARS:]
        pend = rt.state.setdefault("pending", [])
        if a.condition == "vwap_cross":
            rt.state["vwap_period"] = {"1D": "week", "1W": "month"}.get(a.timeframe, "day")
        for i in new_idx:
            if bar_close_tick:
                # Anlık-fiyat koşulu, kapanmış mumun KAPANIŞ fiyatıyla (gelecek mum bilgisi kullanılmaz) değerlendirilir.
                trig = d.evaluate(params, rt.state, bars[i].close, {})
                rt.state["prev"] = bars[i].close
            else:
                trig = d.evaluate(params, bars[: i + 1], rt.state)
            if trig is not None:
                pend.append((trig, f"b:{bars[i].time}", len(new_idx) > 1))
        rt.state["last_bar"] = bars[-1].time

    async def _fire_pending(self, a: Alert) -> None:
        rt = self._rt.get(a.id)
        if rt is None:
            return
        pend = rt.state.pop("pending", [])
        for trig, key, late in pend:
            cur = self._alerts.get(a.id)
            if cur is None or not cur.active:
                break
            await self._fire(cur, trig, key, late=late)

    # ------------------------------------------------------------ tetikleme
    async def _fire(self, a: Alert, trig: Trigger, key: str, late: bool = False) -> None:
        rt = self._rt[a.id]
        now = self._clock()
        cd = max(a.cooldown_sec, MIN_CONTINUOUS_COOLDOWN) if a.repeat == "continuous" else a.cooldown_sec
        if cd and rt.last_fire and now - rt.last_fire < cd:
            return  # kontrolsüz art arda bildirimi önler (sürekli alarmda en az 5 sn)
        now_ms = int(now * 1000)
        d = CONDITIONS[a.condition]
        rule = d.describe(_params(a))
        text = rule if trig.detail in rule else f"{rule} — {trig.detail}"
        msg = format_alert_message(name=a.name, exchange=a.exchange, symbol=a.symbol, timeframe=a.timeframe,
                                   condition=text, price=trig.price, triggered_at_ms=now_ms, note=a.note, late=late)
        entry = self.store.record_trigger(a, condition_text=trig.detail, price=trig.price, triggered_at_ms=now_ms,
                                          trigger_key=key, message=msg, deactivate=a.repeat == "once")
        if entry is None:
            return  # aynı tetiklenme zaten kaydedilmiş
        rt.last_fire = now
        fresh = self.store.get_alert(a.id)
        if fresh is not None:
            self._alerts[a.id] = fresh
            rt.updated_at = fresh.updated_at
        if a.repeat == "once":
            self._spawn(self.reload())
        if a.notify_telegram:
            self._spawn(self._deliver(entry.id, msg))
        else:
            self.store.set_delivery(entry.id, "disabled", None)
        self.hub.broadcast({"type": "alert", "entry": entry.model_dump(), "notify_desktop": a.notify_desktop,
                            "notify_sound": a.notify_sound, "late": late})
        log.info("Alarm tetiklendi: %s %s %s", a.name or a.id, a.symbol, trig.detail)

    async def _deliver(self, history_id: int, text: str) -> None:
        res = await self.notifier.send(text)
        self.store.set_delivery(history_id, res.status, res.error)
        self.hub.broadcast({"type": "alert_delivery", "id": history_id, "telegram": res.status, "error": res.error})


def _params(a: Alert) -> Any:
    return CONDITIONS[a.condition].params.model_validate(a.params)
