# SPDX-License-Identifier: Apache-2.0
"""Alarm veri modelleri."""
from __future__ import annotations

import re
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from .conditions import CONDITIONS, validate_condition
from .timeframes import TIMEFRAMES

SYMBOL_RE = re.compile(r"^[A-Z0-9][A-Z0-9._-]{1,23}$")
Exchange = Literal["binance", "coinbase", "fx", "fxcm", "dukascopy"]
Repeat = Literal["once", "continuous"]
TriggerOn = Literal["tick", "bar_close"]
# "Mum kapanışında kontrol" yalnızca fiyat seviyesi koşullarında anlamlıdır (diğer indikatör koşulları zaten mum kapanışında çalışır).
BAR_CLOSE_OK = ("price_above", "price_below", "price_touch")
MIN_CONTINUOUS_COOLDOWN = 5  # sn; "her temasta" gürültüde bildirim selini önler


class AlertIn(BaseModel):
    """Oluşturma / güncelleme gövdesi (doğrulanmış)."""

    model_config = {"extra": "forbid"}

    name: str = Field(default="", max_length=80)
    exchange: Exchange
    symbol: str
    timeframe: str
    condition: str
    params: dict[str, Any] = Field(default_factory=dict)
    repeat: Repeat = "once"
    # Sürekli alarmda iki tetiklenme arasındaki en kısa süre (sn). Tekrarın sel olmasını önler.
    cooldown_sec: int = Field(default=300, ge=0, le=7 * 86400)
    notify_telegram: bool = True
    notify_desktop: bool = True
    notify_sound: bool = True
    # tick: anlık fiyata göre; bar_close: yalnızca seçili zaman diliminin KAPANMIŞ mumunun kapanış fiyatına göre
    trigger_on: TriggerOn = "tick"
    active: bool = True
    note: str = Field(default="", max_length=300)

    @field_validator("symbol")
    @classmethod
    def _sym(cls, v: str) -> str:
        v = v.strip().upper()
        if not SYMBOL_RE.match(v):
            raise ValueError(f"Geçersiz sembol: {v!r}")
        return v

    @field_validator("timeframe")
    @classmethod
    def _tf(cls, v: str) -> str:
        if v not in TIMEFRAMES:
            raise ValueError(f"Geçersiz zaman dilimi: {v!r} (izinli: {', '.join(TIMEFRAMES)})")
        return v

    @model_validator(mode="after")
    def _cond(self) -> "AlertIn":
        if self.condition not in CONDITIONS:
            raise ValueError(f"Bilinmeyen koşul türü: {self.condition!r}")
        d = CONDITIONS[self.condition]
        self.params = validate_condition(self.condition, self.params).model_dump()
        if d.timeframes is not None and self.timeframe not in d.timeframes:
            raise ValueError(f"{d.label} koşulu {self.timeframe} zaman diliminde desteklenmiyor")
        if self.trigger_on == "bar_close" and self.condition not in BAR_CLOSE_OK:
            raise ValueError("Mum kapanışında kontrol yalnızca fiyat seviyesi koşullarında seçilebilir")
        if not (self.notify_telegram or self.notify_desktop or self.notify_sound):
            raise ValueError("En az bir bildirim yolu (Telegram, masaüstü veya ses) seçilmeli")
        return self


class Alert(AlertIn):
    id: str
    created_at: int  # epoch sn
    updated_at: int
    last_triggered_at: int | None = None
    trigger_count: int = 0
    state: dict[str, Any] = Field(default_factory=dict)  # kalıcı çalışma durumu (ör. yüzde referans fiyatı)


class HistoryEntry(BaseModel):
    id: int
    alert_id: str
    alert_name: str
    exchange: str
    symbol: str
    timeframe: str
    condition_text: str
    price: float
    triggered_at: int  # epoch ms (UTC)
    trigger_key: str
    telegram: Literal["sent", "failed", "disabled", "unconfigured"] = "disabled"
    telegram_error: str | None = None
    message: str = ""
    # Aşama 2: geçmiş paneli için (eski kayıtlarda varsayılan değerler)
    trigger_level: float | None = None   # koşulun seviyesi (varsa); `price` = tetiklenme anındaki gerçekleşen fiyat
    condition_type: str = ""
    repeat: str = "once"
    trigger_on: str = "tick"
    notify_desktop: bool = False
    notify_sound: bool = False
