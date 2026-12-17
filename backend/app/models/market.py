# SPDX-License-Identifier: Apache-2.0
"""Borsadan bağımsız ortak piyasa veri modelleri."""
from __future__ import annotations

from typing import Literal

from pydantic import BaseModel

# Kaynak aralıkları: yalnızca 1h ve 1d. Her iki borsada da bulunur; diğer zaman dilimleri
# (2H, 3H, 4H, 7H, 12H -> 1h'den; 1W, 1A -> 1d'den) istemcide UTC kovalarıyla birleştirilir.
Interval = Literal["1h", "1d"]
INTERVAL_SECONDS: dict[str, int] = {"1h": 3600, "1d": 86400}
ExchangeName = Literal["binance", "coinbase", "fx", "fxcm", "dukascopy", "pyth"]


class Candle(BaseModel):
    """OHLCV mumu. `time` mumun AÇILIŞ zamanı, UTC epoch saniyesi."""

    time: int
    open: float
    high: float
    low: float
    close: float
    volume: float


class Ticker(BaseModel):
    exchange: str
    symbol: str
    price: float
    open_24h: float | None = None
    change_pct: float | None = None
    volume_24h: float | None = None  # temel varlık cinsinden
    # En iyi alış/satış (yalnızca borsa bildirirse; yoksa None — asla türetilmez/uydurulmaz)
    bid: float | None = None
    ask: float | None = None
    time: int  # epoch milisaniye


class SymbolInfo(BaseModel):
    exchange: str
    symbol: str  # borsanın kendi yazımı: BTCUSDT (Binance), BTC-USD (Coinbase)
    base: str
    quote: str
    price_precision: int | None = None
    # Yalnızca FX (diğer borsalarda None): enstrüman özellikleri
    asset_class: str | None = None
    category: str | None = None  # major | minor | exotic
    pip_size: float | None = None
    pip_precision: int | None = None
    tick_size: float | None = None
    session: str | None = None
    provider: str | None = None


class TickersResult(BaseModel):
    tickers: list[Ticker]
    errors: dict[str, str] = {}
