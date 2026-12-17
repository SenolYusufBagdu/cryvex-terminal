# SPDX-License-Identifier: Apache-2.0
"""REST uç noktaları. Hatalar gizlenmez: borsa hatası 502 + açıklayıcı mesajla döner."""
from __future__ import annotations

import re
import time
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, Request, Response

from app.exchanges.base import ExchangeAdapter, ExchangeError
from app.models.market import Candle, SymbolInfo, TickersResult

router = APIRouter(prefix="/api")

SYMBOL_RE = re.compile(r"^[A-Z0-9][A-Z0-9._-]{1,23}$")
Exchange = Literal["binance", "coinbase", "fx", "fxcm", "dukascopy", "pyth"]


def _adapter(request: Request, exchange: str) -> ExchangeAdapter:
    return request.app.state.adapters[exchange]


def _symbol(value: str) -> str:
    if not SYMBOL_RE.match(value):
        raise HTTPException(422, f"Geçersiz sembol: {value!r}")
    return value


def _wrap(exc: ExchangeError) -> HTTPException:
    status = 429 if exc.status in (418, 429) else 502
    headers = {"Retry-After": str(int(exc.retry_after))} if exc.retry_after else None
    return HTTPException(status, exc.message, headers=headers)


def _mon(request: Request):  # type: ignore[no-untyped-def]
    return getattr(request.app.state, "monitor", None)


def _note_ok(request: Request, exchange: str, t0: float) -> None:
    m = _mon(request)
    if m is not None:
        m.record_rest(exchange, True, (time.perf_counter() - t0) * 1000)


def _note_err(request: Request, exchange: str, t0: float, exc: ExchangeError) -> None:
    m = _mon(request)
    if m is not None:
        m.record_rest(exchange, False, (time.perf_counter() - t0) * 1000, exc.status, exc.message, exc.retry_after)


@router.get("/connections")
async def connections(request: Request) -> dict[str, object]:
    """Sağlayıcı bağlantı durumları (salt-okunur; gizli bilgi içermez)."""
    m = _mon(request)
    if m is None:
        raise HTTPException(503, "Bağlantı izleyicisi yok")
    return {"time": time.time(), "providers": m.snapshot(request.app.state.adapters, request.app.state.hub.subscription_counts())}


@router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


def _status(request: Request, exchange: str) -> dict[str, object]:
    """FX kaynağı durumu: sağlayıcı, etkin mi, lisans durumu/nedeni (anahtar değerleri asla döndürülmez)."""
    status = getattr(request.app.state.adapters.get(exchange), "status", None)
    if status is None:
        raise HTTPException(404, f"{exchange} için sağlayıcı durumu yok")
    return status.as_dict()


@router.get("/fx/status")
async def fx_status(request: Request) -> dict[str, object]:
    return _status(request, "fx")


@router.get("/fxcm/status")
async def fxcm_status(request: Request) -> dict[str, object]:
    return _status(request, "fxcm")


@router.get("/dukascopy/status")
async def dukascopy_status(request: Request) -> dict[str, object]:
    return _status(request, "dukascopy")


@router.get("/pyth/status")
async def pyth_status(request: Request) -> dict[str, object]:
    return _status(request, "pyth")


@router.get("/{exchange}/symbols")
async def symbols(
    request: Request, exchange: Exchange,
    q: Annotated[str, Query(max_length=24)] = "", limit: Annotated[int, Query(ge=1, le=5000)] = 500,
) -> list[SymbolInfo]:
    t0 = time.perf_counter()
    try:
        items = await _adapter(request, exchange).get_symbols()
    except ExchangeError as exc:
        _note_err(request, exchange, t0, exc)
        raise _wrap(exc) from exc
    _note_ok(request, exchange, t0)
    needle = q.strip().upper()
    if needle:
        items = [s for s in items if needle in s.symbol or needle in s.base]
    return items[:limit]


@router.get("/{exchange}/candles")
async def candles(
    request: Request, response: Response, exchange: Exchange, symbol: str, interval: Literal["1h", "1d"],
    limit: Annotated[int, Query(ge=1, le=1000)] = 500,
    end: Annotated[int | None, Query(ge=0, description="Epoch sn; bu zamandan ÖNCEKİ mumlar (sayfalama)")] = None,
) -> list[Candle]:
    sym = _symbol(symbol)
    cache = getattr(request.app.state, "candle_cache", None)
    t0 = time.perf_counter()
    try:
        data = await _adapter(request, exchange).fetch_candles(sym, interval, limit, end)
        _note_ok(request, exchange, t0)
    except ExchangeError as exc:
        _note_err(request, exchange, t0, exc)
        # Yalnızca GEÇMİŞ sayfalamada önbellek devreye girer; en güncel mumlar bayat veriyle asla yanıtlanmaz.
        if cache is not None and end is not None:
            old = cache.before(exchange, sym, interval, end, limit)
            if old:
                response.headers["X-BGD-Source"] = "cache"
                return old
        raise _wrap(exc) from exc
    if cache is not None:
        try:
            cache.put(exchange, sym, interval, data, latest=end is None)
        except Exception:  # önbellek hatası veri akışını bozmamalı
            pass
    return data


@router.get("/{exchange}/candles/cached")
async def candles_cached(
    request: Request, exchange: Exchange, symbol: str, interval: Literal["1h", "1d"],
    limit: Annotated[int, Query(ge=1, le=1000)] = 500,
) -> dict[str, object]:
    """Hızlı açılış için YEREL önbellek (üst kaynağa istek atmaz). Yalnızca kapanmış mumlar; açık mum yoktur.
    `updated_at` = bu serinin son başarılı güncel çekimi (UTC sn). Bayat veri canlı gibi sunulmaz: istemci
    `source:"cache"` ile gösterir ve arka planda taze veriyi çekip birleştirir."""
    sym = _symbol(symbol)
    cache = getattr(request.app.state, "candle_cache", None)
    rows, updated = cache.latest(exchange, sym, interval, limit) if cache is not None else ([], None)
    now = int(time.time())
    return {"source": "cache", "exchange": exchange, "symbol": sym, "interval": interval,
            "candles": rows, "updated_at": updated, "age_seconds": (now - updated) if updated is not None else None}


@router.get("/{exchange}/tickers")
async def tickers(
    request: Request, exchange: Exchange, symbols: Annotated[str, Query(max_length=2000)],
) -> TickersResult:
    names = [_symbol(s) for s in symbols.split(",") if s]
    if not names or len(names) > 100:
        raise HTTPException(422, "1-100 sembol gerekli")
    t0 = time.perf_counter()
    try:
        res = await _adapter(request, exchange).fetch_tickers(names)
    except ExchangeError as exc:
        _note_err(request, exchange, t0, exc)
        raise _wrap(exc) from exc
    _note_ok(request, exchange, t0)
    return res
