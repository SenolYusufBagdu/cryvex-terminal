# SPDX-License-Identifier: Apache-2.0
"""Pyth Network adaptörü (bağımsız sağlayıcı; Binance/Coinbase/FX koduna dokunmaz, verisi onlarla ASLA birleştirilmez).

Kaynaklar (resmî Pyth dokümanı, Aralık 2026)
- Canlı fiyat: Hermes REST `GET /v2/updates/price/latest?ids[]=…&parsed=true` (yoklama). 26 Ağu 2026'dan beri Hermes
  `Authorization: Bearer <API anahtarı>` ister (Pyth Terminal; ücretli plan gerekir (ücretsiz katman doğrulanmadı)). Anahtar yoksa adaptör KAPALIDIR.
- Feed keşfi: Hermes `GET /v2/price_feeds` → her feed için kimlik (hex) + `attributes.symbol` (ör. Crypto.BTC/USD).
- Geçmiş OHLC: Pyth REST `GET {history}/{kanal}/history` (TradingView biçimi, yine Bearer). Pyth fiyat akışı OHLC DEĞİLDİR; canlı mumlar
  bu uygulamada fiyat güncellemelerinden yerel olarak kurulur (hacim yok = 0). Geçmiş uç noktası yoksa/reddederse geçmiş UYDURULMAZ:
  yalnızca bağlandıktan sonra gözlenen fiyatlardan kurulan "yerel canlı" mumlar gösterilir ve durum uç noktası bunu açıkça bildirir.
- Fiyat = int(price) × 10^expo; zaman = publish_time (UTC sn). Bid/ask yoktur (Pyth `conf` güven aralığı verir; bid/ask türetilmez).
Sembol eşleme: BGD sembolü = attributes.symbol büyük harf, "/" çıkarılmış (Crypto.BTC/USD → CRYPTO.BTCUSD); 24 karakteri aşanlar
desteklenmez (durumda sayılır). Desteklenmeyen sembol sessizce yutulmaz: ticker hatası + durumda bildirilir.
"""
from __future__ import annotations

import asyncio
import itertools
import logging
import re
import time
from dataclasses import dataclass, field
from typing import Any

from app.models.events import CandleEvent, StreamError, Sub, TickerEvent
from app.models.market import INTERVAL_SECONDS, Candle, SymbolInfo, Ticker, TickersResult
from .base import ExchangeAdapter, ExchangeError
from .candle_builder import LiveCandleBuilder
from .fx import PollingStream

log = logging.getLogger("bgd.pyth")
NAME = "pyth"
MAX_SYMBOL = 24
LICENSE_NOTE = ("Pyth Network: Hermes ve geçmiş API'si API anahtarı ister (API anahtarı ücretli plan (Starter/Pro) gerektirir, ücretsiz katman doğrulanmadı; şartlar Pyth Terminal'de). "
                "Her kullanıcı KENDİ anahtarını kullanır; anahtar yalnızca bu bilgisayarda saklanır, BGD sunucusuna gönderilmez (BGD'nin sunucusu yoktur). "
                "Verinin üçüncü kişilere yeniden dağıtımı için Pyth ile ayrıca şart/lisans gerekir; Apache-2.0 yalnızca yazılım lisansıdır. "
                "Şartlar bu oturumda tam doğrulanmadı: pyth.network/terms-of-use siteye ilişkindir, API/veri şartlarını Pyth Terminal'den okuyun.")


def bgd_symbol(pyth_symbol: str) -> str:
    return pyth_symbol.upper().replace("/", "")


def scaled(price: Any, expo: Any) -> float | None:
    try:
        v = int(price) * (10.0 ** int(expo))
    except (TypeError, ValueError):
        return None
    return v if v > 0 else None


@dataclass
class PythStatus:
    enabled: bool
    reason: str | None
    has_key: bool = False
    has_history_key: bool = False
    hermes_url: str = ""
    history_url: str = ""
    channel: str = ""
    license_note: str = LICENSE_NOTE
    provider: str = "Pyth Network"
    mode: str = "poll"
    env: str = "development"
    license_status: str = "personal-dev"
    # çalışma zamanı (salt-okunur gözlem)
    feeds: int = 0
    groups: dict[str, int] = field(default_factory=dict)
    skipped_long: int = 0
    duplicates: int = 0
    last_poll_ts: float | None = None
    last_publish_ts: float | None = None
    last_error: str | None = None
    history: str = "bilinmiyor"  # bilinmiyor | var | yok: <neden>
    last_prices: dict[str, dict[str, float]] = field(default_factory=dict)
    features: tuple[str, ...] = ("canlı fiyat (Hermes)", "geçmiş OHLC (Pyth REST, anahtar gerekir)", "yerel canlı mum (fiyattan kurulur, hacim yok)")

    def as_dict(self) -> dict[str, Any]:
        now = time.time()
        d = {k: getattr(self, k) for k in ("provider", "mode", "enabled", "reason", "env", "license_status", "license_note", "has_key",
                                           "has_history_key", "hermes_url", "history_url", "channel", "feeds", "groups", "skipped_long",
                                           "duplicates", "last_poll_ts", "last_publish_ts", "last_error", "history")}
        d["features"] = list(self.features)
        d["freshness_s"] = round(now - self.last_publish_ts, 1) if self.last_publish_ts else None
        d["candle_source"] = ("Pyth geçmiş API + yerel canlı mum" if self.history == "var"
                              else "yalnızca yerel canlı mum (Pyth geçmişi yok/erişilemiyor; geçmiş uydurulmaz)")
        d["prices"] = dict(self.last_prices)
        return d


class PythAdapter(ExchangeAdapter):
    name = NAME
    stream_url = "wss://unused.invalid"  # WebSocket kullanılmaz; yoklama

    def __init__(self, http: Any, limiter: Any, *, key: str | None = None, history_key: str | None = None,
                 hermes_url: str = "https://hermes.pyth.network", history_url: str = "https://pyth.dourolabs.app/v1",
                 channel: str = "fixed_rate@200ms", poll_interval: float = 1.0, **kw: Any) -> None:
        super().__init__(http, limiter, **kw)
        self._poll_interval = poll_interval
        self._ids: dict[str, str] = {}      # BGD sembolü -> feed id (hex, 0x'siz)
        self._psym: dict[str, str] = {}     # BGD sembolü -> Pyth sembolü
        self._builders: dict[tuple[str, str], LiveCandleBuilder] = {}
        self._seeded: set[tuple[str, str]] = set()
        self._local: dict[tuple[str, str], list[Candle]] = {}
        self._last: dict[str, tuple[float, int]] = {}
        self._tid = itertools.count(1)
        self.status = PythStatus(False, None)
        self.configure(key, history_key, hermes_url, history_url, channel)

    # ---------- yapılandırma ----------
    def configure(self, key: str | None, history_key: str | None, hermes_url: str, history_url: str, channel: str) -> None:
        self._key, self._hkey = (key or "").strip() or None, (history_key or "").strip() or None
        self._hermes, self._history, self._channel = hermes_url.rstrip("/"), history_url.rstrip("/"), channel
        custom = self._hermes != "https://hermes.pyth.network"
        reason = None if (self._key or custom) else "Pyth API anahtarı yok: Hermes 26 Ağu 2026'dan beri anahtar ister (Pyth Terminal). Ayarlar → API Yönetim Merkezi → Pyth"
        old = getattr(self, "status", None)
        self.status = PythStatus(reason is None, reason, bool(self._key), bool(self._hkey or self._key), self._hermes, self._history, channel)
        if old is not None:  # çalışma zamanı sayaçlarını koru
            self.status.last_prices = old.last_prices
        self._symbols_cache = None
        self._ids.clear(); self._psym.clear()

    async def reconfigure(self, *a: Any, **k: Any) -> None:
        await self.stop_stream()
        self.configure(*a, **k)
        self._builders.clear(); self._seeded.clear(); self._last.clear()
        for sub in list(self._subs):
            self._on_sub_added(sub)
        if self._subs and self.status.enabled:
            self._ensure_stream()

    def _need(self) -> None:
        if not self.status.enabled:
            raise ExchangeError(NAME, self.status.reason or "Pyth yapılandırılmadı", 503)

    def _auth(self, which: str = "hermes") -> dict[str, str]:
        k = self._key if which == "hermes" else (self._hkey or self._key)
        return {"Authorization": f"Bearer {k}"} if k else {}

    async def _hermes_get(self, path: str, params: dict[str, Any] | None = None) -> Any:
        try:
            return await self._get_json(f"{self._hermes}{path}", params, headers=self._auth())
        except ExchangeError as exc:
            self.status.last_error = exc.message
            raise

    # ---------- feed keşfi / sembol eşleme ----------
    async def _fetch_symbols(self) -> list[SymbolInfo]:
        self._need()
        data = await self._hermes_get("/v2/price_feeds")
        if not isinstance(data, list):
            raise ExchangeError(NAME, f"Pyth price_feeds yanıtı beklenmeyen: {str(data)[:120]}")
        out: list[SymbolInfo] = []
        ids: dict[str, str] = {}
        psym: dict[str, str] = {}
        groups: dict[str, int] = {}
        long_n = dup = 0
        for f in data:
            try:
                fid, a = str(f["id"]).lower().removeprefix("0x"), f["attributes"]
                ps = str(a["symbol"])
            except (KeyError, TypeError):
                continue
            sym = bgd_symbol(ps)
            if not re.match(r"^[A-Z0-9][A-Z0-9._-]{1,23}$", sym):
                long_n += 1
                continue
            if sym in ids:
                dup += 1
                continue
            ids[sym], psym[sym] = fid, ps
            grp = str(a.get("asset_type") or "Diğer")
            groups[grp] = groups.get(grp, 0) + 1
            out.append(SymbolInfo(exchange=NAME, symbol=sym, base=str(a.get("base") or sym).upper(), quote=str(a.get("quote_currency") or "USD").upper(),
                                  asset_class=grp, category=grp.lower(), provider="Pyth Network"))
        self._ids, self._psym = ids, psym
        self.status.feeds, self.status.groups, self.status.skipped_long, self.status.duplicates = len(out), groups, long_n, dup
        out.sort(key=lambda s: (s.asset_class or "", s.symbol))
        return out

    async def _ensure_map(self) -> None:
        if not self._ids:
            await self.get_symbols()

    # ---------- canlı fiyat ----------
    async def _latest(self, syms: list[str]) -> dict[str, tuple[float, int, float | None]]:
        """sembol -> (fiyat, publish_time sn, conf). Yanıtta olmayan/geçersiz sembol atlanır (uydurma yok)."""
        if not syms:
            return {}
        by_id = {self._ids[s]: s for s in syms if s in self._ids}
        data = await self._hermes_get("/v2/updates/price/latest", {"ids[]": list(by_id), "parsed": "true", "encoding": "hex"})
        rows = data.get("parsed") if isinstance(data, dict) else None
        if not isinstance(rows, list):
            raise ExchangeError(NAME, f"Pyth latest yanıtı beklenmeyen: {str(data)[:120]}")
        out: dict[str, tuple[float, int, float | None]] = {}
        for r in rows:
            try:
                sym = by_id.get(str(r["id"]).lower().removeprefix("0x"))
                p = r["price"]
                v = scaled(p["price"], p["expo"])
                if sym and v is not None:
                    conf = scaled(p.get("conf"), p["expo"]) if p.get("conf") not in (None, "0", 0) else None
                    out[sym] = (v, int(p["publish_time"]), conf)
            except (KeyError, TypeError, ValueError):
                continue
        now = time.time()
        self.status.last_poll_ts = now
        if out:
            self.status.last_publish_ts = max(t for _, t, _ in out.values())
            self.status.last_error = None
            for s, (v, t, c) in out.items():
                self.status.last_prices[s] = {"price": v, "publish_time": t, "age_s": round(now - t, 1)}
        return out

    async def fetch_tickers(self, symbols: list[str]) -> TickersResult:
        self._need()
        await self._ensure_map()
        errors = {s: "Pyth'te bu sembol için feed yok (desteklenmiyor)" for s in symbols if s not in self._ids}
        got = await self._latest([s for s in symbols if s in self._ids])
        tickers = []
        for s in symbols:
            if s in got:
                v, t, _ = got[s]
                tickers.append(Ticker(exchange=NAME, symbol=s, price=v, time=t * 1000))
            elif s in self._ids:
                errors[s] = "Pyth bu feed için geçerli fiyat vermedi (piyasa kapalı olabilir)"
        return TickersResult(tickers=tickers, errors=errors)

    # ---------- geçmiş OHLC ----------
    async def fetch_candles(self, symbol: str, interval: str, limit: int = 500, end_time: int | None = None) -> list[Candle]:
        self._need()
        await self._ensure_map()
        if symbol not in self._psym:
            raise ExchangeError(NAME, f"Pyth'te bu sembol için feed yok: {symbol}", 404)
        step = INTERVAL_SECONDS[interval]
        end = end_time if end_time is not None else int(time.time()) + step
        params = {"symbol": self._psym[symbol], "resolution": "60" if interval == "1h" else "D", "from": max(0, end - (limit + 2) * step), "to": end}
        try:
            data = await self._get_json(f"{self._history}/{self._channel}/history", params, headers=self._auth("history"))
        except ExchangeError as exc:
            self.status.history = f"yok: {exc.message[:120]}"
            if end_time is None:   # en güncel istek: yalnızca yerel canlı mumlar (geçmiş uydurulmaz)
                return list(self._local.get((symbol, interval), []))[-limit:]
            raise
        if not isinstance(data, dict) or data.get("s") not in ("ok", "no_data"):
            self.status.history = "yok: beklenmeyen yanıt"
            raise ExchangeError(NAME, f"Pyth history yanıtı beklenmeyen: {str(data)[:120]}")
        self.status.history = "var"
        out: list[Candle] = []
        try:
            ts, o, h, l, c = (data.get(k) or [] for k in ("t", "o", "h", "l", "c"))
            vol = data.get("v") or [0] * len(ts)
            for i, t in enumerate(ts):
                if int(t) >= end:
                    continue
                out.append(Candle(time=int(t), open=float(o[i]), high=float(h[i]), low=float(l[i]), close=float(c[i]), volume=float(vol[i] or 0)))
        except (TypeError, ValueError, IndexError) as exc:
            raise ExchangeError(NAME, "Pyth history satırı beklenmeyen biçimde") from exc
        out.sort(key=lambda x: x.time)
        return out[-limit:]

    # ---------- akış (yoklama) ----------
    def _wire_keys(self, sub: Sub) -> list[str]:
        return [f"px:{sub.symbol}"]

    def _wire_messages(self, action: str, keys: list[str]) -> list[dict[str, Any]]:
        return []

    async def _handle_message(self, raw: str | bytes) -> None:
        return

    def _ensure_stream(self) -> Any:
        self._need()
        if self._stream is None:
            self._stream = PollingStream(NAME, self._poll_once, self._on_stream_open, lambda e: self._emit(e),  # type: ignore[assignment]
                                         interval=self._poll_interval, **{k: v for k, v in self._stream_options.items() if k in ("backoff_max", "backoff_base")})
        self._stream.start()
        return self._stream

    async def add_sub(self, sub: Sub) -> None:
        try:
            self._need()
        except ExchangeError as exc:
            self.emit(StreamError(NAME, exc.message))
            return
        await super().add_sub(sub)

    async def _poll_once(self) -> None:
        await self._ensure_map()
        wired = sorted(k.split(":", 1)[1] for k in self._wire_refs)
        for s in wired:
            if s not in self._ids and self._ids:
                self.emit(StreamError(NAME, f"{s}: Pyth'te feed yok (desteklenmiyor)"))
        for sym, (v, t, _c) in (await self._latest([s for s in wired if s in self._ids])).items():
            self._on_price(sym, v, t)

    def _on_price(self, sym: str, price: float, ts: int) -> None:
        if f"px:{sym}" not in self._wire_refs or self._last.get(sym) == (price, ts):
            return  # yeni yayın yok (ör. piyasa kapalı): sahte güncelleme üretme
        self._last[sym] = (price, ts)
        if Sub("ticker", sym) in self._subs:
            self.emit(TickerEvent(Ticker(exchange=NAME, symbol=sym, price=price, time=ts * 1000)))
        for sub in list(self._subs):
            if sub.kind == "candles" and sub.symbol == sym and sub.interval and (sym, sub.interval) in self._seeded:
                self._on_candle(sym, sub.interval, price, ts)

    def _on_candle(self, sym: str, interval: str, price: float, ts: int) -> None:
        b = self._builders.get((sym, interval))
        res = b.on_trade(price, 0.0, float(ts), next(self._tid)) if b else None
        if res is None:
            return
        loc = self._local.setdefault((sym, interval), [])
        if res.rolled_from is not None:
            loc.append(res.rolled_from)
            del loc[:-500]
        self.emit(CandleEvent(NAME, sym, interval, res.candle, False))

    def _on_sub_added(self, sub: Sub) -> None:
        if sub.kind == "candles" and sub.interval:
            key = (sub.symbol, sub.interval)
            self._builders[key] = LiveCandleBuilder(INTERVAL_SECONDS[sub.interval])
            self._seeded.discard(key)
            if self._stream is not None and self._stream.connected:
                self.spawn(self._seed(*key))

    def _on_sub_removed(self, sub: Sub) -> None:
        if sub.kind == "candles" and sub.interval:
            self._builders.pop((sub.symbol, sub.interval), None)
            self._seeded.discard((sub.symbol, sub.interval))

    async def _on_stream_open(self, stream: Any) -> None:
        for sub in list(self._subs):
            if sub.kind == "candles" and sub.interval:
                self._seeded.discard((sub.symbol, sub.interval))
                self.spawn(self._seed(sub.symbol, sub.interval))

    async def _seed(self, symbol: str, interval: str) -> None:
        builder = self._builders.get((symbol, interval))
        if builder is None:
            return
        try:
            rows = await self.fetch_candles(symbol, interval, limit=1)
        except ExchangeError:
            rows = []  # geçmiş yok: tohumsuz başla (yalnızca gözlenen fiyatlar)
        cur = int(time.time()) // INTERVAL_SECONDS[interval] * INTERVAL_SECONDS[interval]
        if rows and rows[-1].time == cur:  # yalnızca AÇIK mumla tohumlanır
            builder.seed(rows[-1])
        self._seeded.add((symbol, interval))
        last = self._last.get(symbol)   # tohumlanırken gelen yayın kaçmasın (gerçek gözlenen son fiyat)
        if last is not None:
            self._on_candle(symbol, interval, last[0], last[1])
