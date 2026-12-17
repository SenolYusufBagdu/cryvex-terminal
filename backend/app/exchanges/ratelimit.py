# SPDX-License-Identifier: Apache-2.0
"""Basit asenkron token-bucket hız sınırlayıcı (borsa rate limit kurallarına uymak için)."""
from __future__ import annotations

import asyncio
import time
from typing import Awaitable, Callable


class AsyncRateLimiter:
    """Saniyede `rate` jeton üretir, en fazla `burst` jeton biriktirir."""

    def __init__(
        self,
        rate: float,
        burst: int,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        if rate <= 0 or burst < 1:
            raise ValueError("rate > 0 ve burst >= 1 olmalı")
        self._rate = rate
        self._burst = burst
        self._clock = clock
        self._sleep = sleep
        self._tokens = float(burst)
        self._last = clock()
        self._lock = asyncio.Lock()

    async def acquire(self, cost: float = 1) -> None:
        """`cost` jeton harcar (Binance'te istek ağırlığı). cost > burst ise hata verir."""
        if cost > self._burst:
            raise ValueError(f"cost={cost} burst={self._burst} değerini aşamaz")
        async with self._lock:
            while True:
                now = self._clock()
                self._tokens = min(self._burst, self._tokens + (now - self._last) * self._rate)
                self._last = now
                if self._tokens >= cost:
                    self._tokens -= cost
                    return
                await self._sleep((cost - self._tokens) / self._rate)
