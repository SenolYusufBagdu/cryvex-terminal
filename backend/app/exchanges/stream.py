# SPDX-License-Identifier: Apache-2.0
"""Otomatik yeniden bağlanan WebSocket istemcisi (üstel geri çekilme + jitter + bayat veri tespiti)."""
from __future__ import annotations

import asyncio
import json
import logging
import random
import time
from typing import Any, Awaitable, Callable

import websockets

from app.models.events import Event, StreamError, StreamStatus

log = logging.getLogger("bgd.stream")

OnOpen = Callable[["ReconnectingStream"], Awaitable[None]]
OnMessage = Callable[[str | bytes], Awaitable[None]]
Emit = Callable[[Event], None]


class ReconnectingStream:
    def __init__(
        self,
        exchange: str,
        url: str,
        *,
        on_open: OnOpen,
        on_message: OnMessage,
        emit: Emit,
        connect: Callable[..., Any] | None = None,
        backoff_base: float = 1.0,
        backoff_max: float = 30.0,
        stale_timeout: float = 45.0,
        healthy_after: float = 10.0,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        jitter: Callable[[], float] = random.random,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.exchange = exchange
        self._url = url
        self._on_open = on_open
        self._on_message = on_message
        self._emit = emit
        self._connect = connect or websockets.connect
        self._base = backoff_base
        self._max = backoff_max
        self._stale = stale_timeout
        self._healthy_after = healthy_after
        self._sleep = sleep
        self._jitter = jitter
        self._clock = clock
        self._ws: Any = None
        self._task: asyncio.Task[None] | None = None
        self._ever_connected = False

    @property
    def connected(self) -> bool:
        return self._ws is not None

    def start(self) -> None:
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._run(), name=f"stream-{self.exchange}")

    async def stop(self) -> None:
        task, self._task = self._task, None
        if task:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        self._ws = None
        self._emit(StreamStatus(self.exchange, "idle"))

    async def send(self, obj: Any) -> None:
        ws = self._ws
        if ws is None:
            return  # bağlı değil: on_open tüm abonelikleri yeniden gönderecek
        await ws.send(json.dumps(obj))

    def backoff_delay(self, failures: int) -> float:
        """failures >= 1. 1s, 2s, 4s ... backoff_max; %50-100 jitter."""
        raw = min(self._max, self._base * (2 ** max(0, failures - 1)))
        return raw * (0.5 + 0.5 * self._jitter())

    async def _run(self) -> None:
        failures = 0
        while True:
            self._emit(StreamStatus(self.exchange, "reconnecting" if failures else "connecting", attempt=failures))
            started = self._clock()
            reason = "bağlantı kapandı"
            try:
                async with self._connect(self._url) as ws:
                    self._ws = ws
                    await self._on_open(self)
                    resync = self._ever_connected
                    self._ever_connected = True
                    self._emit(StreamStatus(self.exchange, "connected", attempt=failures, resync=resync))
                    started = self._clock()
                    while True:
                        try:
                            raw = await asyncio.wait_for(ws.recv(), self._stale)
                        except asyncio.TimeoutError:
                            raise ConnectionError(f"{self._stale:.0f} sn boyunca veri gelmedi") from None
                        await self._on_message(raw)
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # bağlantı/ayrıştırma hataları yeniden bağlanmayı tetikler; gizlenmez
                reason = f"{type(exc).__name__}: {exc}"
                log.warning("%s akışı koptu: %s", self.exchange, reason)
            finally:
                self._ws = None

            healthy = (self._clock() - started) >= self._healthy_after and self._ever_connected
            failures = 1 if healthy else failures + 1
            delay = self.backoff_delay(failures)
            self._emit(StreamError(self.exchange, f"Bağlantı koptu ({reason}); {delay:.1f} sn sonra yeniden denenecek"))
            self._emit(StreamStatus(self.exchange, "reconnecting", detail=reason, attempt=failures))
            await self._sleep(delay)
