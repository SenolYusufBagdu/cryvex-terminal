# SPDX-License-Identifier: Apache-2.0
"""Bağlantı durumu izleyicisi (salt-okunur gözlem).

Borsa/sağlayıcı adaptörlerinin iç işleyişine DOKUNMAZ: yalnızca Hub'a akan olayları (akış durumu, mum/ticker/quote/trade)
ve REST uç noktalarının sonuçlarını (süre, hata) gözlemler. Bir sağlayıcının hatası diğerlerinin kaydını etkilemez.
Gizli bilgi tutulmaz: hata metinleri `redact` filtresinden geçmiş log/mesajlardan gelir ve burada ayrıca kırpılır.
Zaman: UTC epoch saniyesi.
"""
from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any, Callable



# Ekranda gösterilen durumlar
CONNECTED = "connected"
CONNECTING = "connecting"
DISCONNECTED = "disconnected"
RECONNECTING = "reconnecting"
AUTH_ERROR = "auth_error"
RATE_LIMITED = "rate_limited"
STALE = "stale"
STATES = (CONNECTED, CONNECTING, DISCONNECTED, RECONNECTING, AUTH_ERROR, RATE_LIMITED, STALE)

# Abonelik varken bu süre fiyat güncellemesi gelmezse veri "bayat" sayılır. FX hafta sonu kapalıdır → daha uzun eşik;
# bayat etiketi "bağlantı koptu" iddiası değildir, yalnızca "yeni veri gelmiyor" bilgisidir.
STALE_AFTER = {"binance": 60.0, "coinbase": 60.0}
STALE_AFTER_DEFAULT = 180.0
REST_OK_FRESH = 300.0  # akış yokken REST başarısı bu süre içindeyse "bağlı" sayılır
MAX_MSG = 300


def _clip(s: str | None) -> str | None:
    return None if s is None else s[:MAX_MSG]


@dataclass
class _Rec:
    stream_state: str | None = None
    stream_detail: str | None = None
    attempt: int = 0
    stream_ts: float | None = None
    last_data_ts: float | None = None       # herhangi bir canlı veri olayı
    last_price_ts: float | None = None      # fiyat içeren olay (ticker/quote/trade/mum)
    last_rest_ok_ts: float | None = None
    rest_latency_ms: float | None = None
    last_error: str | None = None
    last_error_ts: float | None = None
    last_error_status: int | None = None
    rate_limited_until: float = 0.0
    reconnects: int = 0                     # bu oturumda yeniden bağlanma sayısı
    last_reconnect_ts: float | None = None
    latency_samples: list[float] = field(default_factory=list)


def classify_error(status: int | None, message: str) -> str:
    """'auth' | 'rate' | 'other'"""
    m = message.lower()
    if status in (401, 403) or "yetki" in m or "unauthorized" in m or "forbidden" in m or "invalid token" in m or "api key" in m:
        return "auth"
    if status in (418, 429) or "hız sınırı" in m or "rate limit" in m:
        return "rate"
    return "other"


class ConnectionMonitor:
    def __init__(self, clock: Callable[[], float] = time.time) -> None:
        self._clock = clock
        self._recs: dict[str, _Rec] = {}

    def _rec(self, exchange: str) -> _Rec:
        return self._recs.setdefault(exchange, _Rec())

    # ---------- gözlem girişleri ----------
    def observe(self, ev: Any) -> None:
        """Hub olayı: yalnızca okur, hiçbir şeyi değiştirmez."""
        now = self._clock()
        name = type(ev).__name__
        ex = getattr(ev, "exchange", None)
        if name == "TickerEvent":
            ex = getattr(getattr(ev, "ticker", None), "exchange", None)
        if not isinstance(ex, str):
            return
        r = self._rec(ex)
        if name == "StreamStatus":
            if ev.state == "reconnecting" and r.stream_state != "reconnecting":
                r.reconnects += 1
                r.last_reconnect_ts = now
            r.stream_state, r.stream_detail, r.attempt, r.stream_ts = ev.state, _clip(ev.detail), ev.attempt, now
            if ev.state == "connected":
                r.last_error = None  # başarılı bağlantı eski hatayı temizler (ana hata görünür kalır: yeni hata gelene dek)
        elif name == "StreamError":
            self._error(r, None, ev.message, now)
        elif name in ("CandleEvent", "TickerEvent", "QuoteEvent", "TradeEvent"):
            r.last_data_ts = now
            r.last_price_ts = now

    def record_rest(self, exchange: str, ok: bool, latency_ms: float, status: int | None = None,
                    message: str | None = None, retry_after: float | None = None) -> None:
        now = self._clock()
        r = self._rec(exchange)
        if ok:
            r.last_rest_ok_ts = now
            r.rest_latency_ms = round(latency_ms, 1)
            r.latency_samples = (r.latency_samples + [latency_ms])[-20:]
            r.rate_limited_until = 0.0
            if r.last_error_status in (401, 403):
                r.last_error = None  # kimlik doğrulama düzeldi
            return
        self._error(r, status, message or "bilinmeyen hata", now)
        if classify_error(status, message or "") == "rate":
            r.rate_limited_until = now + (retry_after if retry_after else 30.0)

    def _error(self, r: _Rec, status: int | None, message: str, now: float) -> None:
        r.last_error, r.last_error_ts, r.last_error_status = _clip(message), now, status

    # ---------- anlık görüntü ----------
    def snapshot(self, adapters: dict[str, Any], sub_counts: dict[str, int]) -> list[dict[str, Any]]:
        now = self._clock()
        out = []
        for name, ad in adapters.items():
            out.append(self._one(name, ad, sub_counts.get(name, 0), now))
        return out

    def _one(self, name: str, ad: Any, subs: int, now: float) -> dict[str, Any]:
        r = self._rec(name)
        fx = getattr(ad, "status", None)  # FX adaptörleri: yapılandırma/etkin durumu
        detail: str | None = None
        configured = True
        if fx is not None and not getattr(fx, "enabled", True):
            configured = False
        err = r.last_error
        kind = classify_error(r.last_error_status, err or "") if err else None
        last_ok = max([t for t in (r.last_data_ts, r.last_rest_ok_ts) if t is not None], default=None)

        if not configured:
            state, detail = DISCONNECTED, getattr(fx, "reason", None) or "Sağlayıcı yapılandırılmadı"
        elif kind == "auth" and (r.last_rest_ok_ts is None or (r.last_error_ts or 0) >= r.last_rest_ok_ts):
            state, detail = AUTH_ERROR, "Kimlik doğrulama hatası: anahtar/jeton geçersiz veya yetkisiz"
        elif now < r.rate_limited_until or (kind == "rate" and r.stream_state != "connected" and (now - (r.last_error_ts or 0)) < 60):
            state = RATE_LIMITED
            detail = f"Hız sınırı: yaklaşık {max(0, int(r.rate_limited_until - now))} sn sonra yeniden denenecek" if now < r.rate_limited_until else "Hız sınırı"
        elif r.stream_state == "reconnecting":
            state, detail = RECONNECTING, r.stream_detail or f"Yeniden bağlanılıyor (deneme {r.attempt})"
        elif r.stream_state == "connecting":
            state, detail = CONNECTING, r.stream_detail
        elif r.stream_state == "connected":
            limit = STALE_AFTER.get(name, STALE_AFTER_DEFAULT)
            ref = r.last_price_ts or r.stream_ts
            if subs > 0 and ref is not None and now - ref > limit:
                state, detail = STALE, f"{int(now - ref)} sn'dir yeni fiyat gelmiyor" + (" (piyasa kapalı olabilir)" if name not in STALE_AFTER else "")
            else:
                state = CONNECTED
        else:  # akış yok (abonelik yok / henüz başlamadı)
            if r.last_rest_ok_ts is not None and now - r.last_rest_ok_ts < REST_OK_FRESH:
                state, detail = CONNECTED, "REST erişilebilir (canlı akış açık değil)"
            elif err and kind == "other" and r.last_error_ts and now - r.last_error_ts < REST_OK_FRESH:
                state, detail = DISCONNECTED, "Son istek başarısız"
            else:
                state, detail = DISCONNECTED, "Kullanımda değil (henüz bağlanılmadı)"

        lat = r.latency_samples
        return {
            "name": name,
            "state": state,
            "detail": detail,
            "configured": configured,
            "last_success_time": last_ok,
            "last_price_time": r.last_price_ts,
            "latency_ms": r.rest_latency_ms,
            "latency_avg_ms": round(sum(lat) / len(lat), 1) if lat else None,
            "subscriptions": subs,
            "error": err,
            "error_time": r.last_error_ts,
            "reconnect": {"state": r.stream_state, "attempt": r.attempt, "detail": r.stream_detail,
                          "count": r.reconnects, "last_time": r.last_reconnect_ts},
            "stream_state": r.stream_state,
        }
