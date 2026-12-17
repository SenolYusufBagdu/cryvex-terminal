# SPDX-License-Identifier: Apache-2.0
"""Coinbase Exchange adaptörü (herkese açık REST + WebSocket feed, API anahtarı yok).

Coinbase'in kline akışı yoktur: canlı mum, `matches` kanalındaki işlemlerden üretilir.
Bu yüzden canlı mumun hacmi, REST anlık görüntüsü ile ilk işlem arasındaki kısa aralıkta yaklaşıktır;
bir mum kapanınca REST'ten yetkili değerlerle düzeltilir (`_reconcile`).
"""
from __future__ import annotations

import asyncio
import json
from datetime import datetime, timezone
from typing import Any

from app.models.events import CandleEvent, QuoteEvent, StreamError, Sub, TickerEvent, TradeEvent
from app.models.market import INTERVAL_SECONDS, Candle, SymbolInfo, Ticker, TickersResult
from .base import ExchangeAdapter, ExchangeError, decimals_of
from .candle_builder import LiveCandleBuilder

REST = "https://api.exchange.coinbase.com"
MAX_CANDLES_PER_REQUEST = 300


def _iso(ts: int) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse_time(s: str) -> float:
    return datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp()


def parse_candles(rows: Any) -> list[Candle]:
    """GET /products/{id}/candles satırı: [time(sn), low, high, open, close, volume]."""
    if not isinstance(rows, list):
        raise ExchangeError("coinbase", "candles yanıtı liste değil")
    out: list[Candle] = []
    for row in rows:
        try:
            out.append(Candle(time=int(row[0]), low=float(row[1]), high=float(row[2]),
                              open=float(row[3]), close=float(row[4]), volume=float(row[5])))
        except (IndexError, TypeError, ValueError) as exc:
            raise ExchangeError("coinbase", f"Beklenmeyen candle satırı: {row!r}") from exc
    return out


def _opt_float(v: Any) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if f > 0 else None


def parse_stats(symbol: str, obj: dict[str, Any], now_ms: int) -> Ticker:
    try:
        last, open_ = float(obj["last"]), float(obj["open"])
        return Ticker(exchange="coinbase", symbol=symbol, price=last, open_24h=open_,
                      change_pct=(last - open_) / open_ * 100 if open_ > 0 else None,
                      volume_24h=float(obj["volume"]), time=now_ms)
    except (KeyError, TypeError, ValueError) as exc:
        raise ExchangeError("coinbase", f"Beklenmeyen stats yanıtı ({symbol}): {obj!r}") from exc


class CoinbaseAdapter(ExchangeAdapter):
    name = "coinbase"
    stream_url = "wss://ws-feed.exchange.coinbase.com"

    def __init__(self, *a: Any, **kw: Any) -> None:
        super().__init__(*a, **kw)
        self._builders: dict[tuple[str, str], LiveCandleBuilder] = {}
        self._seeded: set[tuple[str, str]] = set()

    async def _fetch_symbols(self) -> list[SymbolInfo]:
        data = await self._get_json(f"{REST}/products")
        if not isinstance(data, list):
            raise ExchangeError(self.name, "products yanıtı liste değil")
        out = [
            SymbolInfo(exchange=self.name, symbol=p["id"], base=p["base_currency"], quote=p["quote_currency"],
                       price_precision=decimals_of(p["quote_increment"]) if p.get("quote_increment") else None)
            for p in data
            if p.get("status") == "online" and not p.get("trading_disabled", False)
        ]
        if not out:
            raise ExchangeError(self.name, "products boş sembol listesi döndürdü")
        return out

    async def fetch_candles(self, symbol: str, interval: str, limit: int = 500, end_time: int | None = None) -> list[Candle]:
        step = INTERVAL_SECONDS[interval]
        end = end_time if end_time is not None else (int(datetime.now(timezone.utc).timestamp()) // step + 1) * step
        collected: dict[int, Candle] = {}
        empty_in_a_row = 0
        while len(collected) < limit and empty_in_a_row < 2:
            chunk = min(MAX_CANDLES_PER_REQUEST, limit - len(collected))
            start = end - chunk * step
            rows = await self._get_json(
                f"{REST}/products/{symbol}/candles",
                {"granularity": step, "start": _iso(start), "end": _iso(end - 1)},
            )
            got = [c for c in parse_candles(rows) if start <= c.time < end]
            empty_in_a_row = 0 if got else empty_in_a_row + 1
            for c in got:
                collected[c.time] = c
            end = start
        return [collected[t] for t in sorted(collected)][-limit:]

    async def fetch_tickers(self, symbols: list[str]) -> TickersResult:
        now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)

        async def one(sym: str) -> tuple[str, Ticker | str]:
            try:
                return sym, parse_stats(sym, await self._get_json(f"{REST}/products/{sym}/stats"), now_ms)
            except ExchangeError as exc:
                return sym, exc.message

        results = await asyncio.gather(*(one(s) for s in symbols))
        tickers = [r for _, r in results if isinstance(r, Ticker)]
        errors = {s: r for s, r in results if isinstance(r, str)}
        return TickersResult(tickers=tickers, errors=errors)

    # ---------- akış ----------
    def _wire_keys(self, sub: Sub) -> list[str]:
        keys = [f"heartbeat:{sub.symbol}"]  # sessiz ürünlerde bağlantının canlı olduğunu kanıtlar
        keys.append(f"ticker:{sub.symbol}" if sub.kind in ("ticker", "quote") else f"matches:{sub.symbol}")
        return keys

    def _wire_messages(self, action: str, keys: list[str]) -> list[dict[str, Any]]:
        by_channel: dict[str, list[str]] = {}
        for k in keys:
            ch, prod = k.split(":", 1)
            by_channel.setdefault(ch, []).append(prod)
        if not by_channel:
            return []
        return [{"type": action, "channels": [{"name": ch, "product_ids": sorted(p)} for ch, p in by_channel.items()]}]

    def _on_sub_added(self, sub: Sub) -> None:
        if sub.kind == "candles" and sub.interval:
            key = (sub.symbol, sub.interval)
            self._builders[key] = LiveCandleBuilder(INTERVAL_SECONDS[sub.interval])
            self._seeded.discard(key)
            if self._stream is not None and self._stream.connected:
                self.spawn(self._seed(sub.symbol, sub.interval))

    def _on_sub_removed(self, sub: Sub) -> None:
        if sub.kind == "candles" and sub.interval:
            key = (sub.symbol, sub.interval)
            self._builders.pop(key, None)
            self._seeded.discard(key)

    async def _on_stream_open(self, stream: Any) -> None:
        await super()._on_stream_open(stream)
        for sub in list(self._subs):
            if sub.kind == "candles" and sub.interval:
                self._seeded.discard((sub.symbol, sub.interval))
                self.spawn(self._seed(sub.symbol, sub.interval))

    async def _seed(self, symbol: str, interval: str) -> None:
        candles = await self.fetch_candles(symbol, interval, limit=1)
        builder = self._builders.get((symbol, interval))
        if builder is None:
            return
        if candles:
            builder.seed(candles[-1])
        self._seeded.add((symbol, interval))

    async def _reconcile(self, symbol: str, interval: str, before: int) -> None:
        """Mum kapandıktan sonra REST'ten yetkili değerleri alıp kapanan mumları düzeltir."""
        await asyncio.sleep(2.0)
        for c in await self.fetch_candles(symbol, interval, limit=3):
            if c.time < before:
                self.emit(CandleEvent(self.name, symbol, interval, c, True))

    async def _handle_message(self, raw: str | bytes) -> None:
        msg = json.loads(raw)
        kind = msg.get("type")
        if kind == "error":
            self.emit(StreamError(self.name, f"Coinbase hata: {msg.get('message')} ({msg.get('reason', '-')})"))
        elif kind == "ticker":
            bid, ask = _opt_float(msg.get("best_bid")), _opt_float(msg.get("best_ask"))
            ts_ms = int(_parse_time(msg["time"]) * 1000) if msg.get("time") else int(datetime.now(timezone.utc).timestamp() * 1000)
            if bid is not None and ask is not None:
                self.emit(QuoteEvent(self.name, msg["product_id"], bid, ask, _opt_float(msg.get("best_bid_size")),
                                     _opt_float(msg.get("best_ask_size")), ts_ms))
            price = float(msg["price"])
            open_ = float(msg["open_24h"]) if msg.get("open_24h") else None
            self.emit(TickerEvent(Ticker(
                exchange=self.name, symbol=msg["product_id"], price=price, open_24h=open_,
                change_pct=(price - open_) / open_ * 100 if open_ else None,
                volume_24h=float(msg["volume_24h"]) if msg.get("volume_24h") else None,
                bid=_opt_float(msg.get("best_bid")), ask=_opt_float(msg.get("best_ask")),
                time=int(_parse_time(msg["time"]) * 1000) if msg.get("time") else int(datetime.now(timezone.utc).timestamp() * 1000),
            )))
        elif kind == "match":  # 'last_match' bilerek yok sayılır: REST anlık görüntüsüyle çift sayılırdı
            sym, price, size = msg["product_id"], float(msg["price"]), float(msg["size"])
            ts, tid = _parse_time(msg["time"]), int(msg["trade_id"])
            for sub in list(self._subs):
                if sub.symbol != sym:
                    continue
                if sub.kind == "trades":
                    self.emit(TradeEvent(self.name, sym, price, size, ts, tid))
                elif sub.kind == "candles" and sub.interval and (sym, sub.interval) in self._seeded:
                    builder = self._builders[(sym, sub.interval)]
                    res = builder.on_trade(price, size, ts, tid)
                    if res is None:
                        continue
                    self.emit(CandleEvent(self.name, sym, sub.interval, res.candle, False))
                    if res.rolled_from is not None:
                        self.spawn(self._reconcile(sym, sub.interval, res.candle.time))
