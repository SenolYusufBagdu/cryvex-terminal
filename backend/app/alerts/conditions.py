# SPDX-License-Identifier: Apache-2.0
"""Alarm koşulları: parametre doğrulama, değerlendirme ve açıklama metni.

İki değerlendirme türü vardır:
  * tick: canlı fiyat gözlemiyle (fiyat alarmları, POC/VAH/VAL seviyesine ulaşma)
  * bar : yalnızca KAPANMIŞ zaman dilimi mumuyla (indikatör ve hacim alarmları) -> yeniden boyama yok
Geçiş (cross) koşulları kenar tetiklidir: durum değişince bir kez tetiklenir, durum sürdüğü için tekrar tetiklenmez.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable, Literal

from pydantic import BaseModel, Field, model_validator

from app.indicators import core as ind
from app.models.market import Candle

Direction = Literal["up", "down", "any"]


@dataclass(frozen=True)
class Trigger:
    price: float
    detail: str  # koşulun o anki durumunu açıklayan kısa Türkçe metin


# ------------------------------------------------------------------ parametre modelleri
class _P(BaseModel):
    model_config = {"extra": "forbid"}


class PriceLevel(_P):
    level: float = Field(gt=0)


class PctChange(_P):
    percent: float = Field(gt=0, le=1000)
    direction: Direction = "any"
    ref: Literal["creation", "24h"] = "creation"


class RsiLevel(_P):
    period: int = Field(default=14, ge=2, le=200)
    level: float = Field(ge=0, le=100)
    direction: Direction = "any"


class MaCross(_P):
    against: Literal["ma", "price"] = "ma"
    fast: int = Field(default=9, ge=1, le=500)
    slow: int = Field(default=21, ge=2, le=500)
    direction: Direction = "any"

    @model_validator(mode="after")
    def _check(self) -> "MaCross":
        if self.against == "ma" and self.fast >= self.slow:
            raise ValueError("Hızlı periyot yavaş periyottan küçük olmalı")
        return self


class MacdCross(_P):
    fast: int = Field(default=12, ge=2, le=200)
    slow: int = Field(default=26, ge=3, le=400)
    signal: int = Field(default=9, ge=2, le=200)
    against: Literal["signal", "zero"] = "signal"
    direction: Direction = "any"

    @model_validator(mode="after")
    def _check(self) -> "MacdCross":
        if self.fast >= self.slow:
            raise ValueError("MACD hızlı periyodu yavaş periyottan küçük olmalı")
        return self


class VwapCross(_P):
    direction: Direction = "any"


class SupertrendFlip(_P):
    period: int = Field(default=10, ge=2, le=100)
    multiplier: float = Field(default=3.0, gt=0, le=20)
    direction: Direction = "any"


class VolumeSurge(_P):
    multiplier: float = Field(default=2.0, gt=1, le=100)
    period: int = Field(default=20, ge=2, le=500)


class VolumeMaClose(_P):
    period: int = Field(default=20, ge=2, le=500)
    mode: Literal["cross", "every"] = "cross"


class VpLevel(_P):
    level: Literal["poc", "vah", "val"]
    lookback: int = Field(default=100, ge=10, le=1000)
    rows: int = Field(default=24, ge=4, le=200)
    value_area: float = Field(default=0.70, gt=0.1, lt=1.0)


# ------------------------------------------------------------------ yardımcılar
def _crossed(prev: float, cur: float, level: float, direction: Direction) -> bool:
    up = prev < level <= cur
    down = prev > level >= cur
    return up if direction == "up" else down if direction == "down" else (up or down)


def _diff_cross(prev: float, cur: float, direction: Direction) -> bool:
    """İki serinin farkının işaret değiştirmesi (prev/cur = seri1 - seri2)."""
    up = prev <= 0 < cur
    down = prev >= 0 > cur
    return up if direction == "up" else down if direction == "down" else (up or down)


_DIR_TR = {"up": "yukarı", "down": "aşağı", "any": "herhangi bir yönde"}
_DIR_NOUN = {"up": "yukarı kesti", "down": "aşağı kesti", "any": "kesti"}


def fmt(v: float) -> str:
    return f"{v:.8g}" if abs(v) < 1 else f"{v:,.4f}".rstrip("0").rstrip(".").replace(",", "")


# ------------------------------------------------------------------ koşul tanımı
@dataclass(frozen=True)
class ConditionDef:
    type: str
    label: str
    group: Literal["price", "indicator", "volume"]
    params: type[BaseModel]
    kind: Literal["tick", "bar"]
    describe: Callable[[Any], str]
    min_bars: Callable[[Any], int] = lambda p: 0
    # tick: (p, state, price, ctx) -> Trigger | None ; bar: (p, bars, state) -> Trigger | None
    evaluate: Callable[..., Trigger | None] | None = None
    timeframes: tuple[str, ...] | None = None  # None = hepsi


def _eval_price(direction: Direction):
    def run(p: PriceLevel, state: dict, price: float, ctx: dict) -> Trigger | None:
        prev = state.get("prev")
        if prev is None:
            return None
        if _crossed(prev, price, p.level, direction):
            word = {"up": "üzerine çıktı", "down": "altına indi", "any": "seviyesine ulaştı"}[direction]
            return Trigger(price, f"Fiyat {fmt(p.level)} {word}")
        return None
    return run


def _eval_pct(p: PctChange, state: dict, price: float, ctx: dict) -> Trigger | None:
    if p.ref == "24h":
        chg = ctx.get("change_pct")
        if chg is None:
            return None
        prev = state.get("prev_chg")
        state["prev_chg"] = chg
        if prev is None:
            return None
        def hit(v: float) -> bool:
            return v >= p.percent if p.direction == "up" else v <= -p.percent if p.direction == "down" else abs(v) >= p.percent
        if hit(chg) and not hit(prev):
            return Trigger(price, f"24 saatlik değişim %{chg:+.2f}")
        return None
    ref = state.get("ref")
    if ref is None or ref <= 0:
        state["ref"] = price  # alarm kurulduğu andaki (veya son tetiklenmedeki) fiyat
        return None
    chg = (price / ref - 1) * 100
    ok = chg >= p.percent if p.direction == "up" else chg <= -p.percent if p.direction == "down" else abs(chg) >= p.percent
    if ok:
        state["ref"] = price  # sürekli alarmda yeniden kurulur
        return Trigger(price, f"Referans {fmt(ref)} fiyatından %{chg:+.2f} değişti")
    return None


def _last2(values: list[float | None]) -> tuple[float, float] | None:
    if len(values) < 2 or values[-1] is None or values[-2] is None:
        return None
    return values[-2], values[-1]  # type: ignore[return-value]


def _eval_rsi(p: RsiLevel, bars: list[Candle], state: dict) -> Trigger | None:
    pair = _last2(ind.rsi([b.close for b in bars], p.period))
    if pair and _crossed(pair[0], pair[1], p.level, p.direction):
        return Trigger(bars[-1].close, f"RSI({p.period}) {fmt(p.level)} seviyesini {_DIR_NOUN[p.direction] if p.direction != 'any' else 'kesti'} (RSI={pair[1]:.2f})")
    return None


def _ma_series(kind: str, closes: list[float], n: int) -> list[float | None]:
    return ind.ema(closes, n) if kind == "ema" else ind.sma(closes, n)


def _eval_ma(kind: str):
    name = kind.upper()

    def run(p: MaCross, bars: list[Candle], state: dict) -> Trigger | None:
        closes = [b.close for b in bars]
        if p.against == "ma":
            a, b = _ma_series(kind, closes, p.fast), _ma_series(kind, closes, p.slow)
            label = f"{name}({p.fast}) / {name}({p.slow})"
        else:
            a, b = closes, _ma_series(kind, closes, p.slow)
            label = f"Kapanış / {name}({p.slow})"
        diff: list[float | None] = [None if x is None or y is None else x - y for x, y in zip(a, b)]
        pair = _last2(diff)
        if pair and _diff_cross(pair[0], pair[1], p.direction):
            way = "yukarı" if pair[1] > 0 else "aşağı"
            return Trigger(bars[-1].close, f"{label} {way} kesişti")
        return None
    return run


def _eval_macd(p: MacdCross, bars: list[Candle], state: dict) -> Trigger | None:
    line, sig, _ = ind.macd([b.close for b in bars], p.fast, p.slow, p.signal)
    diff = line if p.against == "zero" else [None if m is None or s is None else m - s for m, s in zip(line, sig)]
    pair = _last2(diff)
    if pair and _diff_cross(pair[0], pair[1], p.direction):
        what = "sıfır çizgisini" if p.against == "zero" else "sinyal çizgisini"
        way = "yukarı" if pair[1] > 0 else "aşağı"
        return Trigger(bars[-1].close, f"MACD({p.fast},{p.slow},{p.signal}) {what} {way} kesti")
    return None


def _eval_vwap(p: VwapCross, bars: list[Candle], state: dict) -> Trigger | None:
    period = state.get("vwap_period", "day")
    v = ind.vwap(bars, period)
    diff: list[float | None] = [None if x is None else b.close - x for b, x in zip(bars, v)]
    # seans başında VWAP sıfırlanır; sıfırlanan ilk mumda önceki mumla karşılaştırma anlamsızdır
    if len(bars) >= 2 and ind._period_key(bars[-1].time, period) != ind._period_key(bars[-2].time, period):
        return None
    pair = _last2(diff)
    if pair and _diff_cross(pair[0], pair[1], p.direction):
        way = "yukarı" if pair[1] > 0 else "aşağı"
        return Trigger(bars[-1].close, f"Kapanış VWAP'ı {way} kesti (VWAP={fmt(v[-1] or 0)})")
    return None


def _eval_supertrend(p: SupertrendFlip, bars: list[Candle], state: dict) -> Trigger | None:
    t = ind.supertrend(bars, p.period, p.multiplier)
    if len(t) < 2 or t[-1] is None or t[-2] is None or t[-1] == t[-2]:
        return None
    to = "up" if t[-1] == 1 else "down"
    if p.direction != "any" and p.direction != to:
        return None
    return Trigger(bars[-1].close, f"Supertrend({p.period},{p.multiplier:g}) yönü {'yükselişe' if to == 'up' else 'düşüşe'} döndü")


def _eval_vol_surge(p: VolumeSurge, bars: list[Candle], state: dict) -> Trigger | None:
    if len(bars) < p.period + 1:
        return None
    base = sum(b.volume for b in bars[-p.period - 1:-1]) / p.period  # mevcut mum ortalamaya katılmaz
    if base > 0 and bars[-1].volume >= p.multiplier * base:
        return Trigger(bars[-1].close, f"Hacim {fmt(bars[-1].volume)} = ortalamanın {bars[-1].volume / base:.2f} katı (önceki {p.period} mum)")
    return None


def _eval_vol_ma(p: VolumeMaClose, bars: list[Candle], state: dict) -> Trigger | None:
    ma = ind.sma([b.volume for b in bars], p.period)
    if ma[-1] is None or bars[-1].volume <= ma[-1]:
        return None
    if p.mode == "cross" and ma[-2] is not None and bars[-2].volume > ma[-2]:
        return None  # zaten üstündeydi: yalnızca alttan üste geçişte
    return Trigger(bars[-1].close, f"Hacim {fmt(bars[-1].volume)}, Volume MA({p.period})={fmt(ma[-1])} üzerinde kapandı")


def _eval_vp(p: VpLevel, state: dict, price: float, ctx: dict) -> Trigger | None:
    prev = state.get("prev")
    level = state.get("levels", {}).get(p.level)
    if prev is None or level is None:
        return None
    if _crossed(prev, price, level, "any"):
        return Trigger(price, f"Fiyat {p.level.upper()} seviyesine ulaştı ({fmt(level)})")
    return None


_TYPE_TR = {"poc": "POC", "vah": "VAH", "val": "VAL"}

CONDITIONS: dict[str, ConditionDef] = {}


def _reg(d: ConditionDef) -> None:
    CONDITIONS[d.type] = d


_reg(ConditionDef("price_above", "Fiyat seviyenin üzerine çıktığında", "price", PriceLevel, "tick",
                  lambda p: f"Fiyat {fmt(p.level)} üzerine çıkarsa", evaluate=_eval_price("up")))
_reg(ConditionDef("price_below", "Fiyat seviyenin altına indiğinde", "price", PriceLevel, "tick",
                  lambda p: f"Fiyat {fmt(p.level)} altına inerse", evaluate=_eval_price("down")))
_reg(ConditionDef("price_touch", "Fiyat seviyeye ulaştığında", "price", PriceLevel, "tick",
                  lambda p: f"Fiyat {fmt(p.level)} seviyesine ulaşırsa", evaluate=_eval_price("any")))
_reg(ConditionDef("pct_change", "Yüzdesel fiyat değişimi", "price", PctChange, "tick",
                  lambda p: f"Fiyat {'24 saatte' if p.ref == '24h' else 'referanstan'} {_pct_dir(p)} %{p.percent:g} değişirse", evaluate=_eval_pct))
_reg(ConditionDef("rsi_level", "RSI seviyeye ulaştığında", "indicator", RsiLevel, "bar",
                  lambda p: f"RSI({p.period}) {fmt(p.level)} seviyesini {_DIR_TR[p.direction]} keserse", lambda p: p.period * 3 + 2, _eval_rsi))
_reg(ConditionDef("ema_cross", "EMA kesişimi", "indicator", MaCross, "bar",
                  lambda p: _ma_desc("EMA", p), lambda p: p.slow * 3 + 2, _eval_ma("ema")))
_reg(ConditionDef("sma_cross", "SMA kesişimi", "indicator", MaCross, "bar",
                  lambda p: _ma_desc("SMA", p), lambda p: p.slow + 2, _eval_ma("sma")))
_reg(ConditionDef("macd_cross", "MACD kesişimi", "indicator", MacdCross, "bar",
                  lambda p: f"MACD({p.fast},{p.slow},{p.signal}) {'sıfır çizgisini' if p.against == 'zero' else 'sinyal çizgisini'} {_DIR_TR[p.direction]} keserse",
                  lambda p: p.slow * 3 + p.signal + 2, _eval_macd))
_reg(ConditionDef("vwap_cross", "VWAP kesişimi", "indicator", VwapCross, "bar",
                  lambda p: f"Kapanış VWAP'ı {_DIR_TR[p.direction]} keserse", lambda p: 3, _eval_vwap,
                  timeframes=("1H", "2H", "3H", "4H", "7H", "12H", "1D", "1W")))
_reg(ConditionDef("supertrend_flip", "Supertrend yön değişimi", "indicator", SupertrendFlip, "bar",
                  lambda p: f"Supertrend({p.period},{p.multiplier:g}) yönü {'yükselişe' if p.direction == 'up' else 'düşüşe' if p.direction == 'down' else 'herhangi bir yöne'} dönerse",
                  lambda p: p.period * 3 + 2, _eval_supertrend))
_reg(ConditionDef("volume_surge", "Volume artışı", "volume", VolumeSurge, "bar",
                  lambda p: f"Hacim, önceki {p.period} mumun ortalamasının {p.multiplier:g} katına ulaşırsa", lambda p: p.period + 2, _eval_vol_surge))
_reg(ConditionDef("volume_ma_close", "Volume MA üzerinde kapanış", "volume", VolumeMaClose, "bar",
                  lambda p: f"Mum hacmi Volume MA({p.period}) üzerinde kapanırsa" + (" (alttan üste geçişte)" if p.mode == "cross" else " (her mumda)"),
                  lambda p: p.period + 2, _eval_vol_ma))
_reg(ConditionDef("vp_level", "POC / VAH / VAL seviyesine ulaşıldığında", "volume", VpLevel, "tick",
                  lambda p: f"Fiyat son {p.lookback} mumluk profilin {_TYPE_TR[p.level]} seviyesine ulaşırsa", lambda p: min(p.lookback, 20), evaluate=_eval_vp))


def _pct_dir(p: PctChange) -> str:
    return {"up": "yukarı", "down": "aşağı", "any": "herhangi bir yönde"}[p.direction]


def _ma_desc(name: str, p: MaCross) -> str:
    if p.against == "price":
        return f"Kapanış {name}({p.slow}) çizgisini {_DIR_TR[p.direction]} keserse"
    return f"{name}({p.fast}) / {name}({p.slow}) {_DIR_TR[p.direction]} kesişirse"


def validate_condition(ctype: str, params: dict[str, Any]) -> BaseModel:
    d = CONDITIONS.get(ctype)
    if d is None:
        raise ValueError(f"Bilinmeyen koşul türü: {ctype}")
    return d.params.model_validate(params)
