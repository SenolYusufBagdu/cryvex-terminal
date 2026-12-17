# SPDX-License-Identifier: Apache-2.0
"""Borsa WebSocket akışlarından gelen iç olaylar."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from .market import Candle, Ticker

SubKind = Literal["candles", "ticker", "trades", "quote"]


@dataclass(frozen=True)
class Sub:
    """Borsa tarafına yapılan tek bir abonelik."""

    kind: SubKind
    symbol: str
    interval: str | None = None


@dataclass(frozen=True)
class CandleEvent:
    exchange: str
    symbol: str
    interval: str
    candle: Candle
    closed: bool


@dataclass(frozen=True)
class TickerEvent:
    ticker: Ticker


@dataclass(frozen=True)
class QuoteEvent:
    """Gerçek en iyi alış/satış (Best Bid/Ask). Son işlem fiyatından türetilmez; yalnızca borsanın bildirdiği değerdir."""

    exchange: str
    symbol: str
    bid: float
    ask: float
    bid_size: float | None
    ask_size: float | None
    time: int  # epoch ms (sunucu alım zamanı veya borsa zamanı)


@dataclass(frozen=True)
class TradeEvent:
    exchange: str
    symbol: str
    price: float
    size: float
    time: float  # epoch saniye
    trade_id: int | None


StreamState = Literal["connecting", "connected", "reconnecting", "idle"]


@dataclass(frozen=True)
class StreamStatus:
    exchange: str
    state: StreamState
    detail: str | None = None
    attempt: int = 0
    # True: bu, ilk bağlantıdan SONRAKİ bir yeniden bağlanmadır; istemci kaçırılan mumları REST ile tamamlamalı.
    resync: bool = False


@dataclass(frozen=True)
class StreamError:
    exchange: str
    message: str


Event = CandleEvent | TickerEvent | QuoteEvent | TradeEvent | StreamStatus | StreamError
