# SPDX-License-Identifier: Apache-2.0
"""Gizli değerlerin (API anahtarı/token/şifre) log ve hata metinlerine sızmasını önler.
Kayıtlı sırlar `register()` ile eklenir; `redact()` metindeki tüm geçişleri '***' yapar; `RedactingFilter` logging'e takılır."""
from __future__ import annotations

import logging
import threading

_LOCK = threading.Lock()
_SECRETS: set[str] = set()


def register(*values: str | None) -> None:
    with _LOCK:
        for v in values:
            if v and len(v) >= 6:  # çok kısa değerler (ör. "1") metni bozar; gerçek anahtarlar uzundur
                _SECRETS.add(v)


def unregister(*values: str | None) -> None:
    with _LOCK:
        for v in values:
            _SECRETS.discard(v or "")


def redact(text: str) -> str:
    with _LOCK:
        secrets = sorted(_SECRETS, key=len, reverse=True)
    for s in secrets:
        if s in text:
            text = text.replace(s, "***")
    return text


class RedactingFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        try:
            msg = record.getMessage()
        except Exception:  # noqa: BLE001
            return True
        red = redact(msg)
        if red != msg:
            record.msg, record.args = red, None
        return True


def install() -> None:
    """Kök logger'ın tüm işleyicilerine ve httpx/uvicorn logger'larına süzgeci ekler (idempotent)."""
    f = RedactingFilter()
    for lg in (logging.getLogger(), logging.getLogger("httpx"), logging.getLogger("httpcore"), logging.getLogger("uvicorn"), logging.getLogger("uvicorn.access")):
        if not any(isinstance(x, RedactingFilter) for x in lg.filters):
            lg.addFilter(f)
        for h in lg.handlers:
            if not any(isinstance(x, RedactingFilter) for x in h.filters):
                h.addFilter(f)
