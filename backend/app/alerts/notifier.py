# SPDX-License-Identifier: Apache-2.0
"""Telegram Bot API bildirimi. Token yerel sır deposundan (uygulama ayarı) veya .env'den gelir; yanıtlara/günlüklere/hata mesajlarına sızmaz."""
from __future__ import annotations

import asyncio
import html
import logging
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Callable

import httpx

log = logging.getLogger("bgd.telegram")
API = "https://api.telegram.org"
MAX_TEXT = 4000  # Telegram sınırı 4096


@dataclass(frozen=True)
class Delivery:
    status: str  # sent | failed | unconfigured
    error: str | None = None


def format_alert_message(*, name: str, exchange: str, symbol: str, timeframe: str, condition: str, price: float,
                         triggered_at_ms: int, note: str = "", late: bool = False) -> str:
    """Telegram (HTML) mesajı: sembol, borsa, zaman dilimi, koşul, tetiklenme fiyatı ve UTC zamanı."""
    t = datetime.fromtimestamp(triggered_at_ms / 1000, tz=timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    e = html.escape
    lines = [
        f"🔔 <b>{e(name or 'BGD alarmı')}</b>",
        f"Sembol: <b>{e(symbol)}</b>",
        f"Borsa: {e(exchange.capitalize())}",
        f"Zaman dilimi: {e(timeframe)}",
        f"Koşul: {e(condition)}",
        f"Tetiklenme fiyatı: <b>{price:.10g}</b>",
        f"Tetiklenme zamanı: {t}",
    ]
    if late:
        lines.append("⚠ Bağlantı kesintisi nedeniyle geç tespit edildi")
    if note:
        lines.append(f"Not: {e(note)}")
    return "\n".join(lines)[:MAX_TEXT]


class TelegramNotifier:
    def __init__(self, http: httpx.AsyncClient, token: str | None | Callable[[], str | None], chat_id: Callable[[], str | None],
                 *, retries: int = 3, sleep: Callable[[float], Any] = asyncio.sleep) -> None:
        self._http = http
        self._token_src = token if callable(token) else (lambda: token)  # çalışma anında değişebilir (ayarlardan girilince)
        self._chat_id = chat_id
        self._retries = retries
        self._sleep = sleep

    @property
    def _token(self) -> str | None:
        return (self._token_src() or "").strip() or None

    @property
    def token_configured(self) -> bool:
        return self._token is not None

    def chat_id(self) -> str | None:
        return (self._chat_id() or "").strip() or None

    def _scrub(self, text: str) -> str:
        if self._token:
            text = text.replace(self._token, "***")
        return re.sub(r"/bot[0-9]+:[A-Za-z0-9_-]+", "/bot***", text)

    async def _call(self, method: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        """Telegram API çağrısı. Başarısızlıkta RuntimeError (token ayıklanmış mesajla)."""
        if not self._token:
            raise RuntimeError("TELEGRAM_BOT_TOKEN ayarlı değil (.env dosyasına ekleyin)")
        url = f"{API}/bot{self._token}/{method}"
        last = "bilinmeyen hata"
        for attempt in range(self._retries):
            try:
                r = await self._http.post(url, json=payload or {}, timeout=15.0)
            except httpx.HTTPError as exc:
                last = f"Bağlantı hatası: {type(exc).__name__}"  # str(exc) token içeren URL taşıyabilir
                await self._sleep(min(2 ** attempt, 8))
                continue
            try:
                data = r.json()
            except ValueError:
                data = {}
            if r.status_code == 200 and data.get("ok"):
                return data
            desc = self._scrub(str(data.get("description") or r.text[:120]))
            last = f"HTTP {r.status_code}: {desc}"
            if r.status_code == 429:
                wait = float((data.get("parameters") or {}).get("retry_after", 2))
                await self._sleep(min(wait, 30))
                continue
            if r.status_code >= 500:
                await self._sleep(min(2 ** attempt, 8))
                continue
            break  # 4xx (yanlış token/chat): yeniden denemek anlamsız
        raise RuntimeError(self._scrub(last))

    async def send(self, text: str) -> Delivery:
        chat = self.chat_id()
        if not self._token or not chat:
            missing = "bot token" if not self._token else "chat ID"
            return Delivery("unconfigured", f"Telegram {missing} ayarlı değil")
        try:
            await self._call("sendMessage", {"chat_id": chat, "text": text, "parse_mode": "HTML", "disable_web_page_preview": True})
            return Delivery("sent")
        except RuntimeError as exc:
            log.warning("Telegram gönderimi başarısız: %s", exc)
            return Delivery("failed", str(exc))

    async def bot_info(self) -> dict[str, Any]:
        return (await self._call("getMe"))["result"]

    async def discover_chats(self) -> list[dict[str, Any]]:
        """Bota yazılmış son mesajlardaki sohbetler (Chat ID bulmak için). Önce bota bir mesaj gönderin."""
        data = await self._call("getUpdates", {"limit": 100, "timeout": 0})
        seen: dict[int, dict[str, Any]] = {}
        for u in data.get("result", []):
            msg = u.get("message") or u.get("channel_post") or u.get("my_chat_member", {})
            chat = msg.get("chat") if isinstance(msg, dict) else None
            if chat and "id" in chat:
                seen[chat["id"]] = {"id": str(chat["id"]), "type": chat.get("type"),
                                    "title": chat.get("title") or chat.get("username") or chat.get("first_name") or ""}
        return list(seen.values())
