# SPDX-License-Identifier: Apache-2.0
"""FX parite kataloğu: sabit sembol özellikleri (piyasa verisi DEĞİL, enstrüman tanımıdır).

Pip: JPY kotalı paritelerde 0.01, diğerlerinde 0.0001. Fiyat hassasiyeti (gösterilen ondalık):
JPY kotalı 3, diğerleri 5 (sağlayıcıların 'fractional pip' / 'pipette' gösterimi). Asgari fiyat adımı = 10^-hassasiyet.
Sembol yazımı dahili olarak "EURUSD" biçimindedir; sağlayıcıya özel yazım (EUR_USD, eurusd) adaptörde üretilir.
"""
from __future__ import annotations

from dataclasses import dataclass

from app.models.market import SymbolInfo

# Haftalık seans: Pazar ~22:00 UTC'den Cuma ~22:00 UTC'ye (ABD yaz saatinde 21:00). Sağlayıcıya göre birkaç dakika oynar.
FX_SESSION = "Pzr 22:00 – Cum 22:00 UTC (24 saat, hafta sonu kapalı; ABD yaz saatinde 21:00)"

MAJORS = ["EURUSD", "GBPUSD", "USDJPY", "USDCHF", "USDCAD", "AUDUSD", "NZDUSD"]
MINORS = [
    "EURGBP", "EURJPY", "EURCHF", "EURAUD", "EURCAD", "EURNZD",
    "GBPJPY", "GBPCHF", "GBPCAD", "GBPAUD", "GBPNZD",
    "AUDJPY", "AUDCAD", "AUDCHF", "AUDNZD",
    "CADJPY", "CHFJPY", "NZDJPY", "NZDCAD", "NZDCHF",
]
EXOTICS = ["USDTRY", "EURTRY", "USDZAR", "USDMXN", "USDSEK", "USDNOK", "USDSGD", "USDHKD"]

CATEGORY_LABEL = {"major": "Majör", "minor": "Minör / Çapraz", "exotic": "Egzotik"}


@dataclass(frozen=True)
class FxPair:
    symbol: str
    base: str
    quote: str
    category: str  # major | minor | exotic

    @property
    def pip_size(self) -> float:
        return 0.01 if self.quote == "JPY" else 0.0001

    @property
    def pip_precision(self) -> int:
        return 2 if self.quote == "JPY" else 4

    @property
    def price_precision(self) -> int:
        return 3 if self.quote == "JPY" else 5

    @property
    def tick_size(self) -> float:
        return 10.0 ** -self.price_precision

    @property
    def oanda(self) -> str:
        return f"{self.base}_{self.quote}"

    @property
    def tiingo(self) -> str:
        return self.symbol.lower()

    def info(self, provider: str | None, exchange: str = "fx") -> SymbolInfo:
        return SymbolInfo(
            exchange=exchange, symbol=self.symbol, base=self.base, quote=self.quote, price_precision=self.price_precision,
            asset_class="fx", category=self.category, pip_size=self.pip_size, pip_precision=self.pip_precision,
            tick_size=self.tick_size, session=FX_SESSION, provider=provider,
        )


def _build() -> dict[str, FxPair]:
    out: dict[str, FxPair] = {}
    for cat, names in (("major", MAJORS), ("minor", MINORS), ("exotic", EXOTICS)):
        for s in names:
            out[s] = FxPair(s, s[:3], s[3:], cat)
    return out


CATALOG: dict[str, FxPair] = _build()
