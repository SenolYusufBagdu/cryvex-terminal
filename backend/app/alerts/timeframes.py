# SPDX-License-Identifier: Apache-2.0
"""Zaman dilimi motoru (frontend/src/charts/timeframes.ts'in Python portu). Tüm hesaplar UTC.

Kaynak aralıklar yalnızca 1h ve 1d'dir; 2H-12H 1h'den, 1W/1A 1d'den birleştirilir.
Eksik mumlar uydurma fiyatla doldurulmaz.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal, Sequence

from app.models.market import Candle

HOUR = 3600
DAY = 86400

Timeframe = Literal["1H", "2H", "3H", "4H", "7H", "12H", "1D", "1W", "1A"]
TIMEFRAMES: tuple[str, ...] = ("1H", "2H", "3H", "4H", "7H", "12H", "1D", "1W", "1A")

# tf -> (kova saniyesi | None, kaynak aralık, tür)
SPECS: dict[str, tuple[int | None, str, str]] = {
    "1H": (HOUR, "1h", "hour"), "2H": (2 * HOUR, "1h", "hour"), "3H": (3 * HOUR, "1h", "hour"),
    "4H": (4 * HOUR, "1h", "hour"), "7H": (7 * HOUR, "1h", "hour"), "12H": (12 * HOUR, "1h", "hour"),
    "1D": (DAY, "1d", "day"), "1W": (7 * DAY, "1d", "week"), "1A": (None, "1d", "month"),
}
SOURCE_SECONDS = {"1h": HOUR, "1d": DAY}


def source_interval(tf: str) -> str:
    return SPECS[tf][1]


def bucket_start(t: int, tf: str) -> int:
    sec, _, kind = SPECS[tf]
    if kind == "hour":
        day_start = (t // DAY) * DAY
        return day_start + ((t - day_start) // sec) * sec  # type: ignore[operator]
    if kind == "day":
        return (t // DAY) * DAY
    if kind == "week":
        monday0 = 4 * DAY  # 1970-01-05 pazartesi
        return ((t - monday0) // (7 * DAY)) * 7 * DAY + monday0
    d = datetime.fromtimestamp(t, tz=timezone.utc)
    return int(datetime(d.year, d.month, 1, tzinfo=timezone.utc).timestamp())


def bucket_end(start: int, tf: str) -> int:
    sec, _, kind = SPECS[tf]
    if kind == "month":
        d = datetime.fromtimestamp(start, tz=timezone.utc)
        y, m = (d.year + 1, 1) if d.month == 12 else (d.year, d.month + 1)
        return int(datetime(y, m, 1, tzinfo=timezone.utc).timestamp())
    if kind == "hour":
        return min(start + sec, (start // DAY + 1) * DAY)  # type: ignore[operator]
    return start + sec  # type: ignore[operator]


def aggregate(source: Sequence[Candle], tf: str) -> list[Candle]:
    """Artan sıralı, tekrarsız kaynak mumlardan hedef dilim mumları. Aksi halde ValueError."""
    out: list[Candle] = []
    prev = -1
    for c in source:
        if c.time <= prev:
            raise ValueError(f"Mumlar artan sırada ve tekrarsız olmalı (time={c.time}, önceki={prev})")
        prev = c.time
        start = bucket_start(c.time, tf)
        last = out[-1] if out else None
        if last is not None and last.time == start:
            last.high = max(last.high, c.high)
            last.low = min(last.low, c.low)
            last.close = c.close
            last.volume += c.volume
        else:
            out.append(Candle(time=start, open=c.open, high=c.high, low=c.low, close=c.close, volume=c.volume))
    return out


def closes_bucket(source_time: int, tf: str) -> bool:
    """Açılışı `source_time` olan KAPANMIŞ kaynak mum, kendi kovasının son mumu mu?"""
    src = SOURCE_SECONDS[source_interval(tf)]
    start = bucket_start(source_time, tf)
    return source_time + src >= bucket_end(start, tf)


def closed_bars(source: Sequence[Candle], tf: str) -> list[Candle]:
    """Yalnızca KAPANMIŞ hedef mumlar. `source` içindeki tüm mumlar kapalı kabul edilir.
    Son kova henüz bitmediyse (kaynak mumların bitişi kova bitişine ulaşmadıysa) atılır; ilk kova
    eksikse (veri başlangıcı kovanın ortasına denk geliyorsa) o da atılır."""
    if not source:
        return []
    bars = aggregate(source, tf)
    src = SOURCE_SECONDS[source_interval(tf)]
    # son kova tamam mı?
    if source[-1].time + src < bucket_end(bars[-1].time, tf):
        bars = bars[:-1]
    # ilk kova eksik mi?
    if bars and source[0].time > bars[0].time:
        bars = bars[1:]
    return bars
