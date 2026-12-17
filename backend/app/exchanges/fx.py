# SPDX-License-Identifier: Apache-2.0
"""FX (Forex) adaptörü: tek borsa kimliği `fx`, ortamdan seçilen sağlayıcı (OANDA v20 veya Tiingo FX).

Veri ilkeleri
- Bid/Ask yalnızca sağlayıcının bildirdiği gerçek kotadır; yoksa hiç gösterilmez (tahmin/türetme yok).
- "Last Price" = (bid+ask)/2 orta fiyattır (spot FX'te tek bir "son işlem" yoktur); mumlar orta fiyatla kurulur.
- Hacim = tick hacmi (kote değişim sayısı); gerçek işlem hacmi değildir.
- Sağlayıcı yoksa/lisans onayı yoksa adaptör veri vermez ve nedenini açık hata olarak döner.
Sağlayıcı lisansı: bkz. FxStatus.license_note ve README "FX veri lisansı".
"""
from __future__ import annotations

import asyncio
import itertools
import json
import logging
import re
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable

from app.config import Settings
from app.models.events import CandleEvent, QuoteEvent, StreamError, StreamStatus, Sub, TickerEvent
from app.models.market import INTERVAL_SECONDS, Candle, SymbolInfo, Ticker, TickersResult
from .base import ExchangeAdapter, ExchangeError
from .candle_builder import LiveCandleBuilder
from .fx_catalog import CATALOG, FxPair

log = logging.getLogger("bgd.fx")
NAME = "fx"


@dataclass(frozen=True)
class FxQuote:
    """Kote. bid/ask sağlayıcı bildirirse dolu; bildirmiyorsa None (türetilmez). `price` yoksa orta fiyat (bid+ask)/2'dir."""

    bid: float | None
    ask: float | None
    time_ms: int
    bid_size: float | None = None
    ask_size: float | None = None
    price: float | None = None

    @property
    def mid(self) -> float | None:
        if self.price is not None:
            return self.price
        return (self.bid + self.ask) / 2 if self.bid is not None and self.ask is not None else None


@dataclass(frozen=True)
class FxStatus:
    provider: str | None  # "OANDA" | "Tiingo" | None
    mode: str | None  # "poll" | "ws"
    enabled: bool
    reason: str | None
    env: str
    license_status: str  # "personal-dev" | "acknowledged" | "blocked" | "none"
    license_note: str

    def as_dict(self) -> dict[str, Any]:
        return {"provider": self.provider, "mode": self.mode, "enabled": self.enabled, "reason": self.reason, "env": self.env,
                "license_status": self.license_status, "license_note": self.license_note}


def _pos(v: Any) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return f if f > 0 else None


def parse_time(s: str) -> float:
    """RFC3339 (OANDA 9 haneli kesirli, Tiingo +00:00 / Z) -> epoch saniye."""
    m = re.match(r"(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)(\.\d+)?", s)
    if not m:
        raise ValueError(f"Zaman biçimi tanınmadı: {s!r}")
    base = datetime.strptime(f"{m.group(1)}T{m.group(2)}", "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc).timestamp()
    return base + (float(m.group(3)) if m.group(3) else 0.0)


def _iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


GetJson = Callable[..., Awaitable[Any]]


class FxProvider:
    name = ""
    mode = "poll"  # poll | ws
    license_note = ""

    def __init__(self) -> None:
        self.get: GetJson = None  # type: ignore[assignment]  # adaptör tarafından bağlanır (hız sınırı + hata eşleme)

    async def fetch_candles(self, pair: FxPair, interval: str, limit: int, end: int | None) -> list[Candle]:
        raise NotImplementedError

    async def fetch_quotes(self, pairs: list[FxPair]) -> dict[str, FxQuote]:
        raise NotImplementedError

    async def fetch_open_24h(self, pair: FxPair) -> float | None:
        raise NotImplementedError

    async def supported_symbols(self) -> set[str] | None:
        """None: katalogun tamamı. Köprü sağlayıcılar kendi desteklediği paritelerle döner."""
        return None


class OandaProvider(FxProvider):
    name = "OANDA"
    mode = "poll"
    license_note = ("OANDA v20 API: kişisel/geliştirme kullanımı için hesap anahtarıyla. Verinin diğer kullanıcılara "
                    "yeniden dağıtımı için OANDA'dan yazılı izin gerekir.")

    def __init__(self, token: str, account_id: str | None, live: bool) -> None:
        super().__init__()
        self._base = "https://api-fxtrade.oanda.com" if live else "https://api-fxpractice.oanda.com"
        self._headers = {"Authorization": f"Bearer {token}", "Accept-Datetime-Format": "RFC3339"}
        self._account = account_id

    async def _req(self, path: str, params: dict[str, Any] | None = None) -> Any:
        return await self.get(f"{self._base}{path}", params, headers=self._headers)

    async def _account_id(self) -> str:
        if not self._account:
            data = await self._req("/v3/accounts")
            accounts = data.get("accounts") if isinstance(data, dict) else None
            if not accounts:
                raise ExchangeError(NAME, "OANDA: hesap bulunamadı (OANDA_ACCOUNT_ID verin)")
            self._account = accounts[0]["id"]
        return self._account

    async def fetch_candles(self, pair: FxPair, interval: str, limit: int, end: int | None) -> list[Candle]:
        params: dict[str, Any] = {"price": "M", "granularity": "H1" if interval == "1h" else "D", "count": min(5000, limit + (1 if end else 0)),
                                  "smooth": "false"}
        if interval == "1d":
            params.update({"dailyAlignment": 0, "alignmentTimezone": "UTC"})
        if end is not None:
            params["to"] = _iso(end)
        data = await self._req(f"/v3/instruments/{pair.oanda}/candles", params)
        rows = data.get("candles") if isinstance(data, dict) else None
        if not isinstance(rows, list):
            raise ExchangeError(NAME, f"OANDA candles yanıtı beklenmeyen: {str(data)[:120]}")
        out: list[Candle] = []
        for r in rows:
            try:
                m = r["mid"]
                t = int(parse_time(r["time"]))
                if end is not None and t >= end:
                    continue
                out.append(Candle(time=t, open=float(m["o"]), high=float(m["h"]), low=float(m["l"]), close=float(m["c"]),
                                  volume=float(r.get("volume", 0))))
            except (KeyError, TypeError, ValueError) as exc:
                raise ExchangeError(NAME, f"OANDA beklenmeyen mum satırı: {r!r}") from exc
        out.sort(key=lambda c: c.time)
        return out[-limit:]

    async def fetch_quotes(self, pairs: list[FxPair]) -> dict[str, FxQuote]:
        acc = await self._account_id()
        data = await self._req(f"/v3/accounts/{acc}/pricing", {"instruments": ",".join(p.oanda for p in pairs)})
        prices = data.get("prices") if isinstance(data, dict) else None
        if not isinstance(prices, list):
            raise ExchangeError(NAME, f"OANDA pricing yanıtı beklenmeyen: {str(data)[:120]}")
        by_inst = {p.oanda: p.symbol for p in pairs}
        out: dict[str, FxQuote] = {}
        for pr in prices:
            sym = by_inst.get(pr.get("instrument", ""))
            try:
                bid, ask = _pos(pr["bids"][0]["price"]), _pos(pr["asks"][0]["price"])
            except (KeyError, IndexError, TypeError):
                continue  # kote yok (ör. kapalı piyasa): uydurma yok, atla
            if sym and bid and ask:
                out[sym] = FxQuote(bid, ask, int(parse_time(pr["time"]) * 1000), _pos(pr["bids"][0].get("liquidity")),
                                   _pos(pr["asks"][0].get("liquidity")))
        return out

    async def fetch_open_24h(self, pair: FxPair) -> float | None:
        """24 sa önceki saatlik mumun açılışı (hafta sonu: kapanıştan önceki son uygun mum)."""
        rows = await self.fetch_candles(pair, "1h", 30, None)
        target = (int(time.time()) - 86400) // 3600 * 3600
        older = [c for c in rows if c.time <= target]
        return older[-1].open if older else (rows[0].open if rows else None)


class TiingoProvider(FxProvider):
    name = "Tiingo"
    mode = "ws"
    license_note = ("Tiingo FX: hesap planının kullanım şartlarına tabidir (kişisel kullanım); verinin diğer kullanıcılara "
                    "yeniden dağıtımı için Tiingo ile ticari lisans gerekir.")
    ws_url = "wss://api.tiingo.com/fx"

    def __init__(self, key: str) -> None:
        super().__init__()
        self._key = key
        self._headers = {"Authorization": f"Token {key}", "Content-Type": "application/json"}

    async def _req(self, path: str, params: dict[str, Any] | None = None) -> Any:
        return await self.get(f"https://api.tiingo.com{path}", params, headers=self._headers)

    async def fetch_candles(self, pair: FxPair, interval: str, limit: int, end: int | None) -> list[Candle]:
        step = INTERVAL_SECONDS[interval]
        end_ts = end if end is not None else int(time.time()) + 3600
        # UTC hizası garanti olsun diye günlük mumlar saatlikten UTC'de birleştirilir.
        start_ts = end_ts - limit * step - 3600
        rows = await self._req(f"/tiingo/fx/{pair.tiingo}/prices", {
            "startDate": datetime.fromtimestamp(start_ts, tz=timezone.utc).strftime("%Y-%m-%d"),
            "endDate": datetime.fromtimestamp(end_ts, tz=timezone.utc).strftime("%Y-%m-%d"),
            "resampleFreq": "1hour",
        })
        if not isinstance(rows, list):
            raise ExchangeError(NAME, f"Tiingo prices yanıtı beklenmeyen: {str(rows)[:120]}")
        hourly: list[Candle] = []
        for r in rows:
            try:
                t = int(parse_time(r["date"]))
                if t < end_ts:
                    hourly.append(Candle(time=t, open=float(r["open"]), high=float(r["high"]), low=float(r["low"]),
                                         close=float(r["close"]), volume=0.0))
            except (KeyError, TypeError, ValueError) as exc:
                raise ExchangeError(NAME, f"Tiingo beklenmeyen mum satırı: {r!r}") from exc
        hourly.sort(key=lambda c: c.time)
        if interval == "1h":
            return hourly[-limit:]
        days: dict[int, Candle] = {}
        for c in hourly:
            d = c.time // 86400 * 86400
            cur = days.get(d)
            days[d] = c.model_copy(update={"time": d}) if cur is None else Candle(
                time=d, open=cur.open, high=max(cur.high, c.high), low=min(cur.low, c.low), close=c.close, volume=0.0)
        return [days[k] for k in sorted(days)][-limit:]

    async def fetch_quotes(self, pairs: list[FxPair]) -> dict[str, FxQuote]:
        rows = await self._req("/tiingo/fx/top", {"tickers": ",".join(p.tiingo for p in pairs)})
        if not isinstance(rows, list):
            raise ExchangeError(NAME, f"Tiingo top yanıtı beklenmeyen: {str(rows)[:120]}")
        out: dict[str, FxQuote] = {}
        for r in rows:
            bid, ask = _pos(r.get("bidPrice")), _pos(r.get("askPrice"))
            if r.get("ticker") and bid and ask:
                out[str(r["ticker"]).upper()] = FxQuote(bid, ask, int(parse_time(r["quoteTimestamp"]) * 1000),
                                                        _pos(r.get("bidSize")), _pos(r.get("askSize")))
        return out

    async def fetch_open_24h(self, pair: FxPair) -> float | None:
        rows = await self.fetch_candles(pair, "1h", 30, None)
        target = (int(time.time()) - 86400) // 3600 * 3600
        older = [c for c in rows if c.time <= target]
        return older[-1].open if older else (rows[0].open if rows else None)

    def ws_subscribe(self, symbols: list[str]) -> dict[str, Any]:
        # Anahtar URL'de değil, abonelik mesajında gider (loglara sızmaz).
        return {"eventName": "subscribe", "authorization": self._key,
                "eventData": {"thresholdLevel": 5, "tickers": [s.lower() for s in symbols]}}


class BridgeProvider(FxProvider):
    """FXCM / Dukascopy: resmî SDK'lar (ForexConnect, JForex) yerel süreçlerdir; bu yüzden her biri ayrı bir yan süreçte (köprü) çalışır
    ve burada yalnızca loopback HTTP/JSON ile konuşulur. Kimlik bilgileri yalnızca yan sürecin ortamındadır (backend'e girmez).

    Köprü sözleşmesi (bkz. bridges/README.md):
      GET /health   -> {"connected": bool, "detail": str|null}
      GET /symbols  -> {"symbols": ["EURUSD", ...]}                       (sağlayıcının desteklediği katalog pariteleri)
      GET /quotes?symbols=A,B -> {"quotes": {"EURUSD": {"price": f, "bid": f|null, "ask": f|null, "time_ms": int}}}
      GET /candles?symbol=EURUSD&interval=1h|1d&limit=N[&end=epoch_sn] -> [{"time","open","high","low","close","volume"}]  (UTC, artan)
    """

    mode = "poll"

    def __init__(self, name: str, base_url: str, license_note: str) -> None:
        super().__init__()
        self.name = name
        self.license_note = license_note
        self._base = base_url.rstrip("/")

    async def _req(self, path: str, params: dict[str, Any] | None = None) -> Any:
        return await self.get(f"{self._base}{path}", params)

    async def _ensure_connected(self) -> None:
        h = await self._req("/health")
        if not isinstance(h, dict) or not h.get("connected"):
            raise ExchangeError(NAME, f"{self.name} bağlantısı kesildi" + (f": {h.get('detail')}" if isinstance(h, dict) and h.get("detail") else ""), 503)

    async def supported_symbols(self) -> set[str] | None:
        await self._ensure_connected()
        d = await self._req("/symbols")
        syms = d.get("symbols") if isinstance(d, dict) else None
        if not isinstance(syms, list):
            raise ExchangeError(NAME, f"{self.name} köprüsü /symbols yanıtı beklenmeyen")
        return {str(x).upper() for x in syms}

    async def fetch_quotes(self, pairs: list[FxPair]) -> dict[str, FxQuote]:
        await self._ensure_connected()
        d = await self._req("/quotes", {"symbols": ",".join(p.symbol for p in pairs)})
        qs = d.get("quotes") if isinstance(d, dict) else None
        if not isinstance(qs, dict):
            raise ExchangeError(NAME, f"{self.name} köprüsü /quotes yanıtı beklenmeyen")
        out: dict[str, FxQuote] = {}
        for sym, q in qs.items():
            price, bid, ask = _pos(q.get("price")), _pos(q.get("bid")), _pos(q.get("ask"))
            try:
                t = int(q["time_ms"])
            except (KeyError, TypeError, ValueError):
                continue  # zaman damgası olmayan kote kabul edilmez (güncellik doğrulanamaz)
            if price is None and bid and ask:
                price = (bid + ask) / 2
            if price is not None and sym in CATALOG:
                out[sym] = FxQuote(bid, ask, t, price=price)
        return out

    async def fetch_candles(self, pair: FxPair, interval: str, limit: int, end: int | None) -> list[Candle]:
        await self._ensure_connected()
        params: dict[str, Any] = {"symbol": pair.symbol, "interval": interval, "limit": limit}
        if end is not None:
            params["end"] = end
        rows = await self._req("/candles", params)
        if not isinstance(rows, list):
            raise ExchangeError(NAME, f"{self.name} köprüsü /candles yanıtı beklenmeyen")
        out: list[Candle] = []
        for r in rows:
            try:
                c = Candle(time=int(r["time"]), open=float(r["open"]), high=float(r["high"]), low=float(r["low"]), close=float(r["close"]),
                           volume=float(r.get("volume", 0)))
            except (KeyError, TypeError, ValueError) as exc:
                raise ExchangeError(NAME, f"{self.name} beklenmeyen mum satırı: {r!r}") from exc
            if end is None or c.time < end:
                out.append(c)
        out.sort(key=lambda c: c.time)
        return out[-limit:]

    async def fetch_open_24h(self, pair: FxPair) -> float | None:
        rows = await self.fetch_candles(pair, "1h", 30, None)
        target = (int(time.time()) - 86400) // 3600 * 3600
        older = [c for c in rows if c.time <= target]
        return older[-1].open if older else (rows[0].open if rows else None)


FXCM_NOTE = ("FXCM ForexConnect: FXCM EULA'sı kapsamında KİŞİSEL kullanım için ücretsiz; verinin üçüncü kişilere gösterilmesi/yeniden dağıtımı "
             "için FXCM ile yazılı lisans gerekir. SDK 2021'den beri güncellenmemiş (Python 3.5–3.7).")
DUKASCOPY_NOTE = ("Dukascopy JForex: Şartlar §2.2 verinin ve API erişiminin üçüncü kişilere verilmesini yasaklar (anlaşma yoksa); veri yalnızca "
                  "müşterinin kendi işlemleriyle ilgili bilgi amaçlıdır. Çok kullanıcılı dağıtım için Dukascopy ile yazılı anlaşma gerekir.")


def resolve_bridge(kind: str, settings: Settings) -> tuple[FxProvider, FxStatus]:
    """kind: fxcm | dukascopy. Köprü adresi loopback olmalıdır; üretimde lisans onayı olmadan kapalıdır."""
    label, note, url, ack = (("FXCM", FXCM_NOTE, settings.fxcm_bridge_url, settings.fxcm_license_ack) if kind == "fxcm"
                             else ("Dukascopy", DUKASCOPY_NOTE, settings.dukascopy_bridge_url, settings.dukascopy_license_ack))
    prov = BridgeProvider(label, url, note)
    host = url.split("://", 1)[-1].split("/", 1)[0].rsplit(":", 1)[0]
    if host not in ("127.0.0.1", "localhost", "::1", "[::1]"):
        return prov, FxStatus(label, "poll", False, f"{label} köprü adresi yalnızca loopback olabilir ({url})", settings.env, "none", note)
    if settings.env == "production" and not ack:
        return prov, FxStatus(label, "poll", False, f"Üretim modunda {label} verisi, sağlayıcıyla yazılı lisans alınıp onaylanmadan açılmaz "
                              f"(BGD_{kind.upper()}_LICENSE_ACK=1)", settings.env, "blocked", note)
    return prov, FxStatus(label, "poll", True, None, settings.env, "acknowledged" if ack else "personal-dev", note)


def resolve_provider(settings: Settings) -> tuple[FxProvider | None, FxStatus]:
    """Ortamdan sağlayıcıyı ve lisans kapısını belirler."""
    want = settings.fx_provider
    prov: FxProvider | None = None
    reason: str | None = None
    if want in (None, "oanda") and settings.oanda_token:
        prov = OandaProvider(settings.oanda_token, settings.oanda_account_id, settings.oanda_env == "live")
    elif want in (None, "tiingo") and settings.tiingo_key:
        prov = TiingoProvider(settings.tiingo_key)
    elif want not in (None, "oanda", "tiingo"):
        reason = f"BGD_FX_PROVIDER={want!r} geçersiz (oanda | tiingo)"
    else:
        reason = "FX sağlayıcı anahtarı yok: .env içine OANDA_API_TOKEN (veya TIINGO_API_KEY) ekleyin"
    if prov is None:
        return None, FxStatus(None, None, False, reason, settings.env, "none", "FX verisi için sağlayıcı anahtarı gerekir.")
    if settings.env == "production" and not settings.fx_license_ack:
        return None, FxStatus(prov.name, prov.mode, False,
                              "Üretim modunda FX verisi, sağlayıcıdan yeniden-dağıtım lisansı alınıp BGD_FX_LICENSE_ACK=1 "
                              "ile onaylanmadan açılmaz", settings.env, "blocked", prov.license_note)
    lic = "acknowledged" if settings.fx_license_ack else "personal-dev"
    return prov, FxStatus(prov.name, prov.mode, True, None, settings.env, lic, prov.license_note)


class PollingStream:
    """ReconnectingStream ile aynı arayüz; WebSocket'i olmayan sağlayıcılar için REST kote yoklaması."""

    def __init__(self, exchange: str, poll: Callable[[], Awaitable[None]], on_open: Callable[[Any], Awaitable[None]],
                 emit: Callable[[Any], None], interval: float = 1.0, backoff_max: float = 15.0, backoff_base: float = 1.0,
                 sleep: Callable[[float], Awaitable[None]] = asyncio.sleep) -> None:
        self.exchange, self._poll, self._on_open, self._emit = exchange, poll, on_open, emit
        self._interval, self._max, self._base, self._sleep = interval, backoff_max, backoff_base, sleep
        self._task: asyncio.Task[None] | None = None
        self._ok = False
        self._ever = False

    @property
    def connected(self) -> bool:
        return self._ok

    def start(self) -> None:
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._run(), name="stream-fx-poll")

    async def stop(self) -> None:
        task, self._task = self._task, None
        if task:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        self._ok = False
        self._emit(StreamStatus(self.exchange, "idle"))

    async def send(self, obj: Any) -> None:  # abonelik yoklama listesinden okunur
        return

    async def _run(self) -> None:
        failures = 0
        while True:
            self._emit(StreamStatus(self.exchange, "reconnecting" if failures else "connecting", attempt=failures))
            try:
                await self._poll()
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # gizlenmez: kullanıcıya hata olarak iletilir
                failures += 1
                delay = min(self._max, self._base * 2 ** (failures - 1))
                self._emit(StreamError(self.exchange, f"FX kote yoklaması başarısız ({exc}); {delay:.0f} sn sonra yeniden denenecek"))
                self._emit(StreamStatus(self.exchange, "reconnecting", detail=str(exc), attempt=failures))
                await self._sleep(delay)
                continue
            self._ok = True
            await self._on_open(self)
            self._emit(StreamStatus(self.exchange, "connected", attempt=failures, resync=self._ever))
            self._ever, failures = True, 0
            while True:
                await self._sleep(self._interval)
                try:
                    await self._poll()
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    self._ok = False
                    self._emit(StreamError(self.exchange, f"FX kote yoklaması koptu ({exc})"))
                    failures = 1
                    break


class FxAdapter(ExchangeAdapter):
    name = NAME  # örnek başına ezilir: fx | fxcm | dukascopy
    stream_url = TiingoProvider.ws_url

    def __init__(self, http: Any, limiter: Any, *, provider: FxProvider | None = None, status: FxStatus | None = None,
                 poll_interval: float = 1.0, name: str = NAME, **kw: Any) -> None:
        super().__init__(http, limiter, **kw)
        self.name = name
        self.provider = provider
        self.status = status or FxStatus(None, None, False, "FX sağlayıcı yapılandırılmadı", "development", "none", "")
        if provider is not None:
            provider.get = self._get_json
        self._poll_interval = poll_interval
        self._builders: dict[tuple[str, str], LiveCandleBuilder] = {}
        self._seeded: set[tuple[str, str]] = set()
        self._open24: dict[str, tuple[float, float | None]] = {}
        self._last_quote: dict[str, tuple[float, float, int]] = {}
        self._tid = itertools.count(1)

    async def reconfigure(self, provider: FxProvider | None, status: FxStatus) -> None:
        """Çalışma anında sağlayıcıyı/durumu değiştirir (ayarlardan anahtar girilince). Yalnızca bu adaptörü etkiler;
        diğer borsalar/sağlayıcılar kesintisiz sürer. Açık abonelikler yeni sağlayıcıyla yeniden kurulur."""
        await self.stop_stream()
        self.provider, self.status = provider, status
        if provider is not None:
            provider.get = self._get_json
        self._builders.clear(); self._seeded.clear(); self._open24.clear(); self._last_quote.clear()
        self._symbols_cache = None
        for sub in list(self._subs):
            self._on_sub_added(sub)
        if self._subs and status.enabled:
            self._ensure_stream()
        else:
            self.emit(StreamError(self.name, status.reason or "FX sağlayıcı yapılandırılmadı"))

    def _need(self) -> FxProvider:
        if self.provider is None or not self.status.enabled:
            raise ExchangeError(self.name, self.status.reason or "FX sağlayıcı yok", 503)
        return self.provider

    def _pair(self, symbol: str) -> FxPair:
        p = CATALOG.get(symbol)
        if p is None:
            raise ExchangeError(self.name, f"Bilinmeyen FX paritesi: {symbol}", 404)
        return p

    # ---------- REST ----------
    async def _fetch_symbols(self) -> list[SymbolInfo]:
        # Katalog sabit enstrüman tanımıdır; veri erişimi ayrıca sağlayıcıya bağlıdır (status uç noktası).
        # Köprü sağlayıcıları (FXCM/Dukascopy) yalnızca kendi desteklediği pariteleri döndürür.
        supported = await self.provider.supported_symbols() if self.provider is not None and self.status.enabled else None
        return [p.info(self.status.provider, self.name) for p in CATALOG.values() if supported is None or p.symbol in supported]

    async def fetch_candles(self, symbol: str, interval: str, limit: int = 500, end_time: int | None = None) -> list[Candle]:
        prov = self._need()
        return await prov.fetch_candles(self._pair(symbol), interval, limit, end_time)

    async def _open_for(self, pair: FxPair, ttl: float = 120.0) -> float | None:
        hit = self._open24.get(pair.symbol)
        if hit and time.monotonic() - hit[0] < ttl:
            return hit[1]
        val = await self._need().fetch_open_24h(pair)
        self._open24[pair.symbol] = (time.monotonic(), val)
        return val

    def _ticker(self, sym: str, q: FxQuote, open_: float | None) -> Ticker:
        mid = q.mid
        assert mid is not None
        return Ticker(exchange=self.name, symbol=sym, price=mid, open_24h=open_, change_pct=(mid - open_) / open_ * 100 if open_ else None,
                      volume_24h=None, bid=q.bid, ask=q.ask, time=q.time_ms)

    async def fetch_tickers(self, symbols: list[str]) -> TickersResult:
        prov = self._need()
        pairs, errors = [], {}
        for s in symbols:
            (pairs.append(CATALOG[s]) if s in CATALOG else errors.__setitem__(s, "Bilinmeyen FX paritesi"))
        quotes = await prov.fetch_quotes(pairs) if pairs else {}
        tickers: list[Ticker] = []
        for p in pairs:
            q = quotes.get(p.symbol)
            if q is None:
                errors[p.symbol] = "Sağlayıcı bu parite için kote vermedi"
                continue
            try:
                open_ = await self._open_for(p)
            except ExchangeError as exc:
                open_ = None
                errors[p.symbol] = f"24s değişim alınamadı: {exc.message}"
            tickers.append(self._ticker(p.symbol, q, open_))
        return TickersResult(tickers=tickers, errors=errors)

    # ---------- akış ----------
    def _wire_keys(self, sub: Sub) -> list[str]:
        return [f"px:{sub.symbol}"]  # ticker/quote/candles hepsi aynı kote akışından beslenir

    def _wire_messages(self, action: str, keys: list[str]) -> list[dict[str, Any]]:
        if not isinstance(self.provider, TiingoProvider) or action != "subscribe" or not keys:
            return []  # Tiingo'da abonelik iptali yerel süzülür (aboneliksiz sembol olayları atılır)
        return [self.provider.ws_subscribe([k.split(":", 1)[1] for k in keys])]

    def _ensure_stream(self) -> Any:
        self._need()
        if self._stream is None:
            if self.provider is not None and self.provider.mode == "poll":
                self._stream = PollingStream(self.name, self._poll_once, self._on_stream_open, lambda e: self._emit(e),  # type: ignore[assignment]
                                             interval=self._poll_interval, **{k: v for k, v in self._stream_options.items() if k in ("backoff_max", "backoff_base")})
                self._stream.start()
                return self._stream
        return super()._ensure_stream()

    async def add_sub(self, sub: Sub) -> None:
        try:
            self._need()
        except ExchangeError as exc:
            self.emit(StreamError(self.name, exc.message))
            return
        await super().add_sub(sub)

    def _symbols_wired(self) -> list[str]:
        return sorted(k.split(":", 1)[1] for k in self._wire_refs)

    async def _poll_once(self) -> None:
        syms = [s for s in self._symbols_wired() if s in CATALOG]
        if not syms:
            return
        quotes = await self._need().fetch_quotes([CATALOG[s] for s in syms])
        for sym, q in quotes.items():
            self._on_quote(sym, q)

    def _on_quote(self, sym: str, q: FxQuote) -> None:
        if f"px:{sym}" not in self._wire_refs:
            return
        mid = q.mid
        has_ba = q.bid is not None and q.ask is not None
        if mid is None or not mid > 0 or (has_ba and not (0 < q.bid <= q.ask)):  # type: ignore[operator]
            self.emit(StreamError(self.name, f"{sym}: geçersiz kote (bid={q.bid}, ask={q.ask}, fiyat={q.price}) atıldı"))
            return
        sig = (q.bid, q.ask, q.price, q.time_ms)
        if self._last_quote.get(sym) == sig:
            return  # yeni kote yok (ör. piyasa kapalı): sahte güncelleme üretme
        self._last_quote[sym] = sig
        if has_ba and Sub("quote", sym) in self._subs:
            self.emit(QuoteEvent(self.name, sym, q.bid, q.ask, q.bid_size, q.ask_size, q.time_ms))
        if Sub("ticker", sym) in self._subs:
            hit = self._open24.get(sym)
            self.emit(TickerEvent(self._ticker(sym, q, hit[1] if hit else None)))
        for sub in list(self._subs):
            if sub.kind == "candles" and sub.symbol == sym and sub.interval and (sym, sub.interval) in self._seeded:
                res = self._builders[(sym, sub.interval)].on_trade(mid, 1.0, q.time_ms / 1000, next(self._tid))
                if res is None:
                    continue
                self.emit(CandleEvent(self.name, sym, sub.interval, res.candle, False))
                if res.rolled_from is not None:
                    self.spawn(self._reconcile(sym, sub.interval, res.candle.time))

    def _on_sub_added(self, sub: Sub) -> None:
        if sub.kind == "candles" and sub.interval:
            key = (sub.symbol, sub.interval)
            self._builders[key] = LiveCandleBuilder(INTERVAL_SECONDS[sub.interval])
            self._seeded.discard(key)
            if self._stream is not None and self._stream.connected:
                self.spawn(self._seed(sub.symbol, sub.interval))
        elif sub.kind == "ticker" and sub.symbol in CATALOG:
            self.spawn(self._open_for(CATALOG[sub.symbol]))

    def _on_sub_removed(self, sub: Sub) -> None:
        if sub.kind == "candles" and sub.interval:
            self._builders.pop((sub.symbol, sub.interval), None)
            self._seeded.discard((sub.symbol, sub.interval))
        self._last_quote.pop(sub.symbol, None) if not any(s.symbol == sub.symbol for s in self._subs) else None

    async def _on_stream_open(self, stream: Any) -> None:
        await super()._on_stream_open(stream)
        for sub in list(self._subs):
            if sub.kind == "candles" and sub.interval:
                self._seeded.discard((sub.symbol, sub.interval))
                self.spawn(self._seed(sub.symbol, sub.interval))
            elif sub.kind == "ticker" and sub.symbol in CATALOG:
                self._open24.pop(sub.symbol, None)
                self.spawn(self._open_for(CATALOG[sub.symbol]))

    async def _seed(self, symbol: str, interval: str) -> None:
        candles = await self.fetch_candles(symbol, interval, limit=1)
        builder = self._builders.get((symbol, interval))
        if builder is None:
            return
        if candles:
            builder.seed(candles[-1])
        self._seeded.add((symbol, interval))

    async def _reconcile(self, symbol: str, interval: str, before: int) -> None:
        await asyncio.sleep(2.0)
        for c in await self.fetch_candles(symbol, interval, limit=3):
            if c.time < before:
                self.emit(CandleEvent(self.name, symbol, interval, c, True))

    async def _handle_message(self, raw: str | bytes) -> None:
        """Tiingo FX WebSocket: ["Q", ticker, tarih, bidSize, bid, mid, askSize, ask]."""
        msg = json.loads(raw)
        kind = msg.get("messageType")
        if kind == "E":
            self.emit(StreamError(self.name, f"Tiingo hata: {msg.get('response') or msg.get('data')}"))
        elif kind == "A":
            d = msg.get("data") or []
            if len(d) < 8 or d[0] != "Q":
                return
            try:
                q = FxQuote(float(d[4]), float(d[7]), int(parse_time(d[2]) * 1000), _pos(d[3]), _pos(d[6]))
            except (TypeError, ValueError):
                self.emit(StreamError(self.name, f"Tiingo beklenmeyen kote: {d!r}"))
                return
            self._on_quote(str(d[1]).upper(), q)
