# SPDX-License-Identifier: Apache-2.0
"""İşlem (trade) akışından canlı mum üretir (Coinbase'in kline akışı yoktur)."""
from __future__ import annotations

from dataclasses import dataclass

from app.models.market import Candle


@dataclass(frozen=True)
class TradeResult:
    candle: Candle
    rolled_from: Candle | None  # yeni kovaya geçildiyse tamamlanan önceki mum


class LiveCandleBuilder:
    def __init__(self, interval_seconds: int) -> None:
        if interval_seconds <= 0:
            raise ValueError("interval_seconds > 0 olmalı")
        self._step = interval_seconds
        self._cur: Candle | None = None
        self._last_trade_id: int | None = None

    @property
    def current(self) -> Candle | None:
        return self._cur

    def seed(self, candle: Candle | None) -> None:
        """REST'ten gelen son mumla başlat; açılış fiyatı ve o ana kadarki hacim korunur."""
        self._cur = candle.model_copy() if candle else None

    def on_trade(self, price: float, size: float, ts: float, trade_id: int | None = None) -> TradeResult | None:
        # Aynı işlem iki kez sayılmaz (yeniden bağlanma sonrası tekrar gelebilir).
        if trade_id is not None:
            if self._last_trade_id is not None and trade_id <= self._last_trade_id:
                return None
            self._last_trade_id = trade_id

        start = int(ts // self._step) * self._step
        cur = self._cur
        if cur is None or start > cur.time:
            self._cur = Candle(time=start, open=price, high=price, low=price, close=price, volume=size)
            return TradeResult(self._cur.model_copy(), cur.model_copy() if cur else None)
        if start < cur.time:
            return None  # geç gelen eski işlem: mevcut mumu bozma
        self._cur = Candle(
            time=cur.time,
            open=cur.open,
            high=max(cur.high, price),
            low=min(cur.low, price),
            close=price,
            volume=cur.volume + size,
        )
        return TradeResult(self._cur.model_copy(), None)
