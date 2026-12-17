# SPDX-License-Identifier: Apache-2.0
"""Binance Spot adaptörü (yalnızca herkese açık uç noktalar, API anahtarı yok)."""
from __future__ import annotations

import itertools
import json
from datetime import datetime, timezone
from typing import Any

from app.models.events import CandleEvent, QuoteEvent, StreamError, Sub, TickerEvent, TradeEvent
from app.models.market import Candle, SymbolInfo, Ticker, TickersResult
from .base import ExchangeAdapter, ExchangeError, decimals_of

REST = "https://api.binance.com"


def parse_klines(rows: Any) -> list[Candle]:
    """GET /api/v3/klines satırı: [openTime(ms), open, high, low, close, volume, closeTime, ...]."""
    if not isinstance(rows, list):
        raise ExchangeError("binance", "klines yanıtı liste değil")
    out: list[Candle] = []
    for row in rows:
        try:
            out.append(
                Candle(time=int(row[0]) // 1000, open=float(row[1]), high=float(row[2]),
                       low=float(row[3]), close=float(row[4]), volume=float(row[5]))
            )
        except (IndexError, TypeError, ValueError) as exc:
            raise ExchangeError("binance", f"Beklenmeyen kline satırı: {row!r}") from exc
    return out


def _opt_price(v: Any) -> float | None:
    """Borsa geçerli bir fiyat bildirdiyse float, aksi halde None (0 ve boş değer 'bilinmiyor' demektir)."""
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if f > 0 else None


def parse_ticker_24h(obj: dict[str, Any]) -> Ticker:
    try:
        return Ticker(
            exchange="binance", symbol=obj["symbol"], price=float(obj["lastPrice"]),
            open_24h=float(obj["openPrice"]), change_pct=float(obj["priceChangePercent"]),
            volume_24h=float(obj["volume"]), time=int(obj["closeTime"]),
            bid=_opt_price(obj.get("bidPrice")), ask=_opt_price(obj.get("askPrice")),
        )
    except (KeyError, TypeError, ValueError) as exc:
        raise ExchangeError("binance", f"Beklenmeyen ticker yanıtı: {obj!r}") from exc


class BinanceAdapter(ExchangeAdapter):
    name = "binance"
    stream_url = "wss://stream.binance.com:9443/stream"

    def __init__(self, *a: Any, **kw: Any) -> None:
        super().__init__(*a, **kw)
        self._ids = itertools.count(1)

    async def _fetch_symbols(self) -> list[SymbolInfo]:
        data = await self._get_json(f"{REST}/api/v3/exchangeInfo", cost=20)
        out: list[SymbolInfo] = []
        for s in data.get("symbols", []):
            if s.get("status") != "TRADING" or not s.get("isSpotTradingAllowed", True):
                continue
            tick = next((f["tickSize"] for f in s.get("filters", []) if f.get("filterType") == "PRICE_FILTER"), None)
            out.append(SymbolInfo(exchange=self.name, symbol=s["symbol"], base=s["baseAsset"], quote=s["quoteAsset"],
                                  price_precision=decimals_of(tick) if tick else None))
        if not out:
            raise ExchangeError(self.name, "exchangeInfo boş sembol listesi döndürdü")
        return out

    async def fetch_candles(self, symbol: str, interval: str, limit: int = 500, end_time: int | None = None) -> list[Candle]:
        params: dict[str, Any] = {"symbol": symbol, "interval": interval, "limit": max(1, min(limit, 1000))}
        if end_time is not None:
            params["endTime"] = end_time * 1000 - 1  # end_time hariç
        candles = parse_klines(await self._get_json(f"{REST}/api/v3/klines", params, cost=2))
        by_time = {c.time: c for c in candles}
        return [by_time[t] for t in sorted(by_time)]

    async def fetch_tickers(self, symbols: list[str]) -> TickersResult:
        tickers: list[Ticker] = []
        for i in range(0, len(symbols), 100):
            chunk = symbols[i : i + 100]
            data = await self._get_json(
                f"{REST}/api/v3/ticker/24hr", {"symbols": json.dumps(chunk, separators=(",", ":"))},
                cost=2 if len(chunk) <= 20 else 40,
            )
            if not isinstance(data, list):
                raise ExchangeError(self.name, "24hr ticker yanıtı liste değil")
            tickers.extend(parse_ticker_24h(o) for o in data)
        return TickersResult(tickers=tickers)

    # ---------- akış ----------
    def _wire_keys(self, sub: Sub) -> list[str]:
        s = sub.symbol.lower()
        if sub.kind == "candles":
            return [f"{s}@kline_{sub.interval}"]
        if sub.kind == "ticker":
            return [f"{s}@ticker"]
        if sub.kind == "quote":
            return [f"{s}@bookTicker"]  # gerçek zamanlı en iyi alış/satış (her emir defteri değişiminde)
        return [f"{s}@aggTrade"]

    def _wire_messages(self, action: str, keys: list[str]) -> list[dict[str, Any]]:
        method = "SUBSCRIBE" if action == "subscribe" else "UNSUBSCRIBE"
        return [
            {"method": method, "params": keys[i : i + 100], "id": next(self._ids)}
            for i in range(0, len(keys), 100)
        ]

    async def _handle_message(self, raw: str | bytes) -> None:
        msg = json.loads(raw)
        if not isinstance(msg, dict):
            return
        if "result" in msg and "id" in msg:  # SUBSCRIBE/UNSUBSCRIBE onayı
            return
        if "code" in msg and "msg" in msg:
            self.emit(StreamError(self.name, f"Binance hata {msg['code']}: {msg['msg']}"))
            return
        data = msg.get("data", msg)  # /stream birleşik akışı {"stream","data"} ile sarar
        event = data.get("e")
        if event is None and "u" in data and "b" in data and "a" in data and "s" in data:  # bookTicker olay alanı taşımaz
            bid, ask = _opt_price(data.get("b")), _opt_price(data.get("a"))
            if bid is not None and ask is not None:
                self.emit(QuoteEvent(self.name, data["s"], bid, ask, _opt_price(data.get("B")), _opt_price(data.get("A")),
                                     int(datetime.now(timezone.utc).timestamp() * 1000)))
            return
        if event == "kline":
            k = data["k"]
            candle = Candle(time=int(k["t"]) // 1000, open=float(k["o"]), high=float(k["h"]),
                            low=float(k["l"]), close=float(k["c"]), volume=float(k["v"]))
            self.emit(CandleEvent(self.name, k["s"], k["i"], candle, bool(k["x"])))
        elif event == "24hrTicker":
            self.emit(TickerEvent(Ticker(
                exchange=self.name, symbol=data["s"], price=float(data["c"]), open_24h=float(data["o"]),
                change_pct=float(data["P"]), volume_24h=float(data["v"]), time=int(data["E"]),
                bid=_opt_price(data.get("b")), ask=_opt_price(data.get("a")),
            )))
        elif event == "aggTrade":
            self.emit(TradeEvent(self.name, data["s"], float(data["p"]), float(data["q"]),
                                 int(data["T"]) / 1000, int(data["a"])))
