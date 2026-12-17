# SPDX-License-Identifier: Apache-2.0
"""Borsa adaptörü tabanı: HTTP (hız sınırı + hata eşleme) ve abonelik/akış yönetimi.

Her borsa kendi sınıfında tamamen bağımsızdır; adaptörler birbirinin verisini görmez veya birleştirmez.
"""
from __future__ import annotations

import asyncio
import logging
import time
from abc import ABC, abstractmethod
from collections import Counter
from decimal import Decimal
from typing import Any, Callable

import httpx

from app.models.events import Event, StreamStatus, Sub
from app.models.market import Candle, SymbolInfo, Ticker, TickersResult
from .ratelimit import AsyncRateLimiter
from app.redact import redact
from .stream import ReconnectingStream

log = logging.getLogger("bgd.exchange")


class ExchangeError(Exception):
    def __init__(self, exchange: str, message: str, status: int | None = None, retry_after: float | None = None):
        message = redact(message)  # gizli değerler hata metnine sızmaz
        super().__init__(f"[{exchange}] {message}")
        self.exchange = exchange
        self.message = message
        self.status = status
        self.retry_after = retry_after


def decimals_of(increment: str) -> int:
    """'0.01000000' -> 2, '1' -> 0. Fiyat ekseni hassasiyeti için."""
    exp = Decimal(increment).normalize().as_tuple().exponent
    return max(0, -int(exp))


class ExchangeAdapter(ABC):
    name: str
    stream_url: str

    def __init__(
        self,
        http: httpx.AsyncClient,
        limiter: AsyncRateLimiter,
        *,
        connect: Callable[..., Any] | None = None,
        stream_options: dict[str, Any] | None = None,
    ) -> None:
        self._http = http
        self._limiter = limiter
        self._connect = connect
        self._stream_options = stream_options or {}
        self._blocked_until = 0.0
        self._symbols_cache: tuple[float, list[SymbolInfo]] | None = None
        self._symbols_lock = asyncio.Lock()
        # akış durumu
        self._emit: Callable[[Event], None] = lambda e: None
        self._subs: set[Sub] = set()
        self._wire_refs: Counter[str] = Counter()
        self._stream: ReconnectingStream | None = None
        self._tasks: set[asyncio.Task[None]] = set()

    # ---------- REST ----------
    async def _get_json(self, url: str, params: dict[str, Any] | None = None, cost: float = 1,
                        headers: dict[str, str] | None = None) -> Any:
        now = time.monotonic()
        if now < self._blocked_until:
            wait = self._blocked_until - now
            raise ExchangeError(self.name, f"Hız sınırı aşıldı; {wait:.0f} sn beklenmeli", 429, wait)
        await self._limiter.acquire(cost)
        try:
            r = await self._http.get(url, params=params, headers=headers, timeout=15.0)
        except httpx.HTTPError as exc:
            raise ExchangeError(self.name, f"Bağlantı hatası: {type(exc).__name__}: {exc}") from exc
        if r.status_code in (418, 429):
            try:
                retry = float(r.headers.get("Retry-After", "30"))
            except ValueError:
                retry = 30.0
            self._blocked_until = time.monotonic() + retry
            raise ExchangeError(self.name, f"Hız sınırı aşıldı (HTTP {r.status_code}); {retry:.0f} sn beklenmeli", r.status_code, retry)
        if r.status_code == 451:
            raise ExchangeError(self.name, "Bölgesel erişim kısıtı (HTTP 451): bu borsa bulunduğunuz konumdan veri vermiyor", 451)
        if r.status_code >= 400:
            raise ExchangeError(self.name, f"HTTP {r.status_code}: {r.text[:200]}", r.status_code)
        try:
            return r.json()
        except ValueError as exc:
            raise ExchangeError(self.name, "Yanıt JSON değil") from exc

    @abstractmethod
    async def _fetch_symbols(self) -> list[SymbolInfo]: ...

    @abstractmethod
    async def fetch_candles(self, symbol: str, interval: str, limit: int = 500, end_time: int | None = None) -> list[Candle]:
        """Artan sıralı, tekrarsız mumlar. `end_time` (epoch sn, HARİÇ) verilirse ondan önceki mumlar."""

    @abstractmethod
    async def fetch_tickers(self, symbols: list[str]) -> TickersResult: ...

    async def get_symbols(self, ttl: float = 3600.0) -> list[SymbolInfo]:
        async with self._symbols_lock:
            if self._symbols_cache and time.monotonic() - self._symbols_cache[0] < ttl:
                return self._symbols_cache[1]
            symbols = await self._fetch_symbols()
            self._symbols_cache = (time.monotonic(), symbols)
            return symbols

    # ---------- WebSocket abonelikleri ----------
    @abstractmethod
    def _wire_keys(self, sub: Sub) -> list[str]:
        """Aboneliğin borsa tarafında gerektirdiği (paylaşılabilir) kanal anahtarları."""

    @abstractmethod
    def _wire_messages(self, action: str, keys: list[str]) -> list[dict[str, Any]]:
        """action: 'subscribe' | 'unsubscribe'."""

    @abstractmethod
    async def _handle_message(self, raw: str | bytes) -> None: ...

    def _on_sub_added(self, sub: Sub) -> None:  # kanca
        pass

    def _on_sub_removed(self, sub: Sub) -> None:  # kanca
        pass

    async def _on_stream_open(self, stream: ReconnectingStream) -> None:
        for msg in self._wire_messages("subscribe", list(self._wire_refs)):
            await stream.send(msg)

    def attach(self, emit: Callable[[Event], None]) -> None:
        self._emit = emit

    def emit(self, event: Event) -> None:
        self._emit(event)

    def spawn(self, coro: Any) -> None:
        """Arka plan görevi; hata olursa gizlenmez, StreamError olarak iletilir."""

        async def runner() -> None:
            try:
                await coro
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                from app.models.events import StreamError

                log.exception("%s arka plan görevi başarısız", self.name)
                self.emit(StreamError(self.name, f"{type(exc).__name__}: {exc}"))

        task = asyncio.create_task(runner())
        self._tasks.add(task)
        task.add_done_callback(self._tasks.discard)

    def _ensure_stream(self) -> ReconnectingStream:
        if self._stream is None:
            self._stream = ReconnectingStream(
                self.name,
                self.stream_url,
                on_open=self._on_stream_open,
                on_message=self._handle_message,
                emit=lambda e: self._emit(e),
                connect=self._connect,
                **self._stream_options,
            )
        self._stream.start()
        return self._stream

    async def add_sub(self, sub: Sub) -> None:
        if sub in self._subs:
            return
        self._subs.add(sub)
        new: list[str] = []
        for key in self._wire_keys(sub):
            self._wire_refs[key] += 1
            if self._wire_refs[key] == 1:
                new.append(key)
        self._on_sub_added(sub)
        stream = self._ensure_stream()
        if new and stream.connected:
            for msg in self._wire_messages("subscribe", new):
                await stream.send(msg)

    async def remove_sub(self, sub: Sub) -> None:
        if sub not in self._subs:
            return
        self._subs.discard(sub)
        gone: list[str] = []
        for key in self._wire_keys(sub):
            self._wire_refs[key] -= 1
            if self._wire_refs[key] <= 0:
                del self._wire_refs[key]
                gone.append(key)
        self._on_sub_removed(sub)
        stream = self._stream
        if not self._subs:
            await self.stop_stream()
        elif gone and stream and stream.connected:
            for msg in self._wire_messages("unsubscribe", gone):
                await stream.send(msg)

    async def stop_stream(self) -> None:
        stream, self._stream = self._stream, None
        if stream:
            await stream.stop()
        for t in list(self._tasks):
            t.cancel()

    async def shutdown(self) -> None:
        self._subs.clear()
        self._wire_refs.clear()
        await self.stop_stream()


__all__ = ["ExchangeAdapter", "ExchangeError", "decimals_of", "StreamStatus", "Ticker"]
