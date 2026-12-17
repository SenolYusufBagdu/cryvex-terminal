# SPDX-License-Identifier: Apache-2.0
"""İstemci (arayüz) WebSocket abonelik yöneticisi. Borsa akışlarını istemcilere dağıtır."""
from __future__ import annotations

import asyncio
import logging
from collections import Counter
from dataclasses import dataclass, field
from typing import Any, Callable, Literal

from pydantic import BaseModel, Field, ValidationError

from app.exchanges.base import ExchangeAdapter
from app.models.events import (CandleEvent, Event, StreamError, StreamStatus, QuoteEvent, Sub, TickerEvent, TradeEvent)

log = logging.getLogger("bgd.hub")

SYMBOL_PATTERN = r"^[A-Z0-9][A-Z0-9._-]{1,23}$"
MAX_SUBS_PER_CLIENT = 200


class ClientMessage(BaseModel):
    op: Literal["subscribe", "unsubscribe"]
    exchange: Literal["binance", "coinbase", "fx", "fxcm", "dukascopy", "pyth"]
    kind: Literal["candles", "ticker", "trades", "quote"]
    symbol: str = Field(pattern=SYMBOL_PATTERN)
    interval: Literal["1h", "1d"] | None = None


@dataclass(eq=False)
class Client:
    queue: asyncio.Queue[dict[str, Any]] = field(default_factory=lambda: asyncio.Queue(maxsize=2000))
    subs: set[tuple[str, Sub]] = field(default_factory=set)
    dropped: int = 0
    # İç tüketici (ör. alarm motoru): doluysa kuyruk yerine bu işlev anında çağrılır.
    listener: Callable[[dict[str, Any]], None] | None = None

    def put(self, msg: dict[str, Any]) -> None:
        if self.listener is not None:
            self.listener(msg)
            return
        if self.queue.full():
            # Yavaş istemci: en eski mesajı at. Mum/ticker güncellemeleri "son değer geçerli" türündendir.
            try:
                self.queue.get_nowait()
            except asyncio.QueueEmpty:
                pass
            self.dropped += 1
        self.queue.put_nowait(msg)


class Hub:
    def __init__(self, adapters: dict[str, ExchangeAdapter]) -> None:
        self._adapters = adapters
        self._clients: set[Client] = set()
        self._refs: Counter[tuple[str, Sub]] = Counter()
        self.last_status: dict[str, dict[str, Any]] = {}
        self.monitor: Any = None  # ConnectionMonitor (salt-okunur gözlem), isteğe bağlı
        for ad in adapters.values():
            ad.attach(self._on_event)

    def new_client(self) -> Client:
        c = Client()
        self._clients.add(c)
        for st in self.last_status.values():  # bağlanan istemci mevcut durumu hemen görür
            c.put(st)
        return c

    def new_internal_client(self, listener: Callable[[dict[str, Any]], None]) -> Client:
        """Arayüz olmayan iç tüketici için istemci (abonelikler aynı sayaçla paylaşılır)."""
        c = Client(listener=listener)
        self._clients.add(c)
        for st in self.last_status.values():
            c.put(st)
        return c

    def broadcast(self, msg: dict[str, Any]) -> None:
        """Abonelikten bağımsız olarak bağlı tüm arayüz istemcilerine gönderir (ör. alarm bildirimi)."""
        for c in self._clients:
            if c.listener is None:
                c.put(msg)

    async def drop_client(self, client: Client) -> None:
        self._clients.discard(client)
        for key in list(client.subs):
            await self._unsubscribe(client, key)

    async def handle(self, client: Client, raw: Any) -> None:
        """İstemci mesajını doğrular ve uygular. Geçersiz mesaj {"type":"error"} ile geri bildirilir."""
        try:
            m = ClientMessage.model_validate(raw)
            if m.kind == "candles" and m.interval is None:
                raise ValueError("candles aboneliği için interval gerekli")
        except (ValidationError, ValueError) as exc:
            client.put({"type": "error", "message": f"Geçersiz istemci mesajı: {exc}"})
            return
        key = (m.exchange, Sub(m.kind, m.symbol, m.interval if m.kind == "candles" else None))
        if m.op == "subscribe":
            if key in client.subs:
                return
            if len(client.subs) >= MAX_SUBS_PER_CLIENT:
                client.put({"type": "error", "message": f"En fazla {MAX_SUBS_PER_CLIENT} abonelik"})
                return
            client.subs.add(key)
            self._refs[key] += 1
            if self._refs[key] == 1:
                await self._adapters[m.exchange].add_sub(key[1])
        else:
            await self._unsubscribe(client, key)

    async def _unsubscribe(self, client: Client, key: tuple[str, Sub]) -> None:
        if key not in client.subs:
            return
        client.subs.discard(key)
        self._refs[key] -= 1
        if self._refs[key] <= 0:
            del self._refs[key]
            await self._adapters[key[0]].remove_sub(key[1])

    # ---------- olay dağıtımı ----------
    def subscription_counts(self) -> dict[str, int]:
        out: dict[str, int] = {}
        for (ex, _sub) in self._refs:
            out[ex] = out.get(ex, 0) + 1
        return out

    def _on_event(self, ev: Event) -> None:
        if self.monitor is not None:
            try:
                self.monitor.observe(ev)
            except Exception:  # gözlem hatası veri akışını asla bozmamalı
                log.exception("bağlantı izleyicisi hatası")
        if isinstance(ev, StreamStatus):
            msg = {"type": "status", "exchange": ev.exchange, "state": ev.state, "detail": ev.detail,
                   "attempt": ev.attempt, "resync": ev.resync}
            self.last_status[ev.exchange] = msg
            for c in self._clients:
                c.put(msg)
            return
        if isinstance(ev, StreamError):
            log.warning("%s: %s", ev.exchange, ev.message)
            msg = {"type": "error", "exchange": ev.exchange, "message": ev.message}
            for c in self._clients:
                c.put(msg)
            return
        if isinstance(ev, CandleEvent):
            key = (ev.exchange, Sub("candles", ev.symbol, ev.interval))
            msg = {"type": "candle", "exchange": ev.exchange, "symbol": ev.symbol, "interval": ev.interval,
                   "closed": ev.closed, "candle": ev.candle.model_dump()}
        elif isinstance(ev, TickerEvent):
            key = (ev.ticker.exchange, Sub("ticker", ev.ticker.symbol))
            msg = {"type": "ticker", **ev.ticker.model_dump()}
        elif isinstance(ev, QuoteEvent):
            key = (ev.exchange, Sub("quote", ev.symbol))
            msg = {"type": "quote", "exchange": ev.exchange, "symbol": ev.symbol, "bid": ev.bid, "ask": ev.ask,
                   "bid_size": ev.bid_size, "ask_size": ev.ask_size, "time": ev.time}
        elif isinstance(ev, TradeEvent):
            key = (ev.exchange, Sub("trades", ev.symbol))
            msg = {"type": "trade", "exchange": ev.exchange, "symbol": ev.symbol, "price": ev.price,
                   "size": ev.size, "time": ev.time, "trade_id": ev.trade_id}
        else:
            return
        for c in self._clients:
            if key in c.subs:
                c.put(msg)
