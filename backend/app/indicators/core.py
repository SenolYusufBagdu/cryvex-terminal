# SPDX-License-Identifier: Apache-2.0
"""Alarm motoru için indikatör hesapları (saf fonksiyonlar; I/O yok, arayüzden bağımsız).

Seri değerleri hesaplanamayan yerlerde None döner (ısınma dönemi). Hepsi yalnızca KAPANMIŞ mumlarla
çalışır; bir değer yalnızca kendisinden önceki verilere bağlıdır (yeniden boyama yok).
Supertrend/VWAP/Volume Profile, arayüzdeki TypeScript motorunun birebir portudur (testlerde karşılaştırılır).
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Sequence

from app.models.market import Candle

Series = list[float | None]


def sma(x: Sequence[float | None], n: int) -> Series:
    out: Series = [None] * len(x)
    for i in range(n - 1, len(x)):
        w = x[i - n + 1:i + 1]
        if all(v is not None for v in w):
            out[i] = sum(w) / n  # type: ignore[arg-type]
    return out


def ema(x: Sequence[float | None], n: int) -> Series:
    """İlk değer: ilk n değerin SMA'sı; sonra k=2/(n+1)."""
    out: Series = [None] * len(x)
    k = 2 / (n + 1)
    prev: float | None = None
    buf: list[float] = []
    for i, v in enumerate(x):
        if v is None:
            continue
        if prev is None:
            buf.append(v)
            if len(buf) == n:
                prev = sum(buf) / n
                out[i] = prev
        else:
            prev = v * k + prev * (1 - k)
            out[i] = prev
    return out


def rma(x: Sequence[float | None], n: int) -> Series:
    """Wilder düzeltmesi (RSI/ATR): ilk değer SMA, sonra (prev*(n-1)+v)/n."""
    out: Series = [None] * len(x)
    prev: float | None = None
    buf: list[float] = []
    for i, v in enumerate(x):
        if v is None:
            continue
        if prev is None:
            buf.append(v)
            if len(buf) == n:
                prev = sum(buf) / n
                out[i] = prev
        else:
            prev = (prev * (n - 1) + v) / n
            out[i] = prev
    return out


def rsi(close: Sequence[float], n: int = 14) -> Series:
    gains: Series = [None] * len(close)
    losses: Series = [None] * len(close)
    for i in range(1, len(close)):
        d = close[i] - close[i - 1]
        gains[i] = max(d, 0.0)
        losses[i] = max(-d, 0.0)
    ag, al = rma(gains, n), rma(losses, n)
    out: Series = [None] * len(close)
    for i in range(len(close)):
        if ag[i] is None or al[i] is None:
            continue
        if al[i] == 0:
            out[i] = 100.0 if ag[i] else 50.0  # düz seri: nötr
        else:
            out[i] = 100 - 100 / (1 + ag[i] / al[i])  # type: ignore[operator]
    return out


def macd(close: Sequence[float], fast: int = 12, slow: int = 26, signal: int = 9) -> tuple[Series, Series, Series]:
    ef, es = ema(close, fast), ema(close, slow)
    line: Series = [None if a is None or b is None else a - b for a, b in zip(ef, es)]
    sig = ema(line, signal)
    hist: Series = [None if m is None or s is None else m - s for m, s in zip(line, sig)]
    return line, sig, hist


def true_range(c: Sequence[Candle]) -> list[float]:
    out = [c[0].high - c[0].low] if c else []
    for i in range(1, len(c)):
        out.append(max(c[i].high - c[i].low, abs(c[i].high - c[i - 1].close), abs(c[i].low - c[i - 1].close)))
    return out


def atr(c: Sequence[Candle], n: int) -> Series:
    return rma(true_range(c), n)


def supertrend(c: Sequence[Candle], n: int = 10, mult: float = 3.0) -> list[int | None]:
    """Yön serisi: 1 yükseliş, -1 düşüş (arayüzdeki Supertrend ile aynı kurallar)."""
    a = atr(c, n)
    trend: list[int | None] = [None] * len(c)
    pu = pd = None
    t = 1
    for i, k in enumerate(c):
        if a[i] is None:
            continue
        mid = (k.high + k.low) / 2
        u = mid - mult * a[i]
        d = mid + mult * a[i]
        if pu is not None and pd is not None:
            pc = c[i - 1].close
            if pc > pu:
                u = max(u, pu)
            if pc < pd:
                d = min(d, pd)
            if t == -1 and k.close > pd:
                t = 1
            elif t == 1 and k.close < pu:
                t = -1
        pu, pd = u, d
        trend[i] = t
    return trend


def _period_key(ts: int, period: str) -> int:
    d = datetime.fromtimestamp(ts, tz=timezone.utc)
    if period == "day":
        return ts // 86400
    if period == "week":
        return (ts - 4 * 86400) // (7 * 86400)
    return d.year * 12 + d.month - 1  # month


def vwap(c: Sequence[Candle], period: str = "day") -> Series:
    """Seans VWAP: UTC gün/hafta/ay başında sıfırlanır; typical price = (H+L+C)/3."""
    out: Series = []
    key = None
    pv = vv = 0.0
    for x in c:
        k = _period_key(x.time, period)
        if k != key:
            key, pv, vv = k, 0.0, 0.0
        pv += (x.high + x.low + x.close) / 3 * x.volume
        vv += x.volume
        out.append(pv / vv if vv > 0 else None)
    return out


@dataclass(frozen=True)
class VolumeProfile:
    poc: float  # POC satırının orta fiyatı (arayüzdeki çizgiyle aynı)
    vah: float
    val: float
    total_volume: float
    candle_count: int


def volume_profile(c: Sequence[Candle], rows: int = 24, value_area_pct: float = 0.70) -> VolumeProfile | None:
    """Arayüzdeki computeVolumeProfile'ın portu. YAKLAŞIK: mum hacmi mum aralığına eşit dağıtılır."""
    if not c:
        return None
    n_rows = max(2, int(rows))
    lo = min(x.low for x in c)
    hi = max(x.high for x in c)
    flat = hi == lo
    step = 1.0 if flat else (hi - lo) / n_rows
    r_low = [lo + i * step for i in range(n_rows)]
    r_high = [lo + (i + 1) * step for i in range(n_rows)]
    total_rows = [0.0] * n_rows

    def idx_of(p: float) -> int:
        return min(n_rows - 1, max(0, int((p - lo) // step)))

    for x in c:
        if x.high == x.low:
            total_rows[idx_of(x.low)] += x.volume
            continue
        rng = x.high - x.low
        for i in range(idx_of(x.low), idx_of(x.high) + 1):
            overlap = min(x.high, r_high[i]) - max(x.low, r_low[i])
            if overlap > 0:
                total_rows[i] += x.volume * overlap / rng
    total = sum(total_rows)
    poc = 0
    for i, v in enumerate(total_rows):
        if v > total_rows[poc]:
            poc = i
    low_i = high_i = poc
    acc = total_rows[poc]
    target = total * value_area_pct
    while acc < target and (low_i > 0 or high_i < n_rows - 1):
        up = total_rows[high_i + 1] + (total_rows[high_i + 2] if high_i + 2 < n_rows else 0) if high_i < n_rows - 1 else -1
        dn = total_rows[low_i - 1] + (total_rows[low_i - 2] if low_i - 2 >= 0 else 0) if low_i > 0 else -1
        if up >= dn:
            high_i += 1
            acc += total_rows[high_i]
        else:
            low_i -= 1
            acc += total_rows[low_i]
    return VolumeProfile(
        poc=(r_low[poc] + r_high[poc]) / 2, vah=r_high[high_i], val=r_low[low_i],
        total_volume=total, candle_count=len(c),
    )
