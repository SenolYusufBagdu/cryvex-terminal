# SPDX-License-Identifier: Apache-2.0
"""Yerel hata/olay günlüğü (Aşama 7). Dosyalar YALNIZCA bu bilgisayarda `data/logs/` altındadır; hiçbir yere otomatik gönderilmez
(telemetri/harici hata raporlama yoktur). Boyut sınırı (döndürme) + saklama süresi (gün) vardır; kullanıcı elle dışa aktarır.
API anahtarı/token/şifre kayıt öncesinde ve dışa aktarmada maskelenir."""
from __future__ import annotations

import io
import json
import logging
import re
import time
import zipfile
from logging.handlers import RotatingFileHandler
from pathlib import Path
from typing import Any

from app import redact

LOGGER_NAME = "bgd"
FILE = "bgd.log"
DEFAULTS: dict[str, Any] = {"enabled": True, "max_mb": 5, "backups": 3, "retention_days": 14, "level": "INFO"}
LIMITS = {"max_mb": (1, 50), "backups": (1, 10), "retention_days": (1, 90)}
_PATTERNS = (
    (re.compile(r"(?i)(authorization\s*[:=]\s*bearer\s+)[^\s\"',;]+"), r"\1***"),
    (re.compile(r"(?i)\b(api[_-]?key|apikey|access[_-]?token|token|secret|password|passwd|private[_-]?key)(\"?\s*[:=]\s*\"?)[^\s\"',;&]{4,}"), r"\1\2***"),
    (re.compile(r"(?i)([?&](?:key|token|apikey|api_key|access_token)=)[^&\s]+"), r"\1***"),
)


def scrub(text: str) -> str:
    """Kayıtlı sırlar + yaygın anahtar/token kalıpları maskelenir."""
    text = redact.redact(text)
    for rx, rep in _PATTERNS:
        text = rx.sub(rep, text)
    return text


class _ScrubFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        try:
            msg = record.getMessage()
        except Exception:  # noqa: BLE001
            return True
        s = scrub(msg)
        if s != msg:
            record.msg, record.args = s, None
        if record.exc_info:  # yığın izi de maskelenir
            record.exc_text = scrub(logging.Formatter().formatException(record.exc_info))
            record.exc_info = None
        return True


class LogManager:
    def __init__(self, data_dir: Path) -> None:
        self.dir = Path(data_dir) / "logs"
        self.cfg_path = self.dir / "config.json"
        self._handler: RotatingFileHandler | None = None
        self.cfg = self._load()

    # ---- ayar ----
    def _load(self) -> dict[str, Any]:
        cfg = dict(DEFAULTS)
        try:
            cfg.update(json.loads(self.cfg_path.read_text("utf-8")))
        except (OSError, ValueError):
            pass
        return self._clean(cfg)

    @staticmethod
    def _clean(cfg: dict[str, Any]) -> dict[str, Any]:
        out = dict(DEFAULTS)
        out["enabled"] = bool(cfg.get("enabled", True))
        for k, (lo, hi) in LIMITS.items():
            try:
                out[k] = min(hi, max(lo, int(cfg.get(k, DEFAULTS[k]))))
            except (TypeError, ValueError):
                out[k] = DEFAULTS[k]
        out["level"] = cfg.get("level") if cfg.get("level") in ("DEBUG", "INFO", "WARNING", "ERROR") else "INFO"
        return out

    def update(self, patch: dict[str, Any]) -> dict[str, Any]:
        self.cfg = self._clean({**self.cfg, **{k: v for k, v in patch.items() if k in DEFAULTS}})
        self.dir.mkdir(parents=True, exist_ok=True)
        self.cfg_path.write_text(json.dumps(self.cfg), "utf-8")
        self.start()
        return self.cfg

    # ---- işleyici ----
    def start(self) -> None:
        self.stop()
        self.dir.mkdir(parents=True, exist_ok=True)
        self.prune()
        if not self.cfg["enabled"]:
            return
        h = RotatingFileHandler(self.dir / FILE, maxBytes=self.cfg["max_mb"] * 1024 * 1024, backupCount=self.cfg["backups"], encoding="utf-8")
        h.setFormatter(logging.Formatter("%(asctime)sZ %(levelname)s %(name)s: %(message)s", "%Y-%m-%dT%H:%M:%S"))
        h.formatter.converter = time.gmtime  # type: ignore[union-attr]
        h.setLevel(self.cfg["level"])
        h.addFilter(_ScrubFilter())
        for name in (LOGGER_NAME, "uvicorn.error"):   # uygulama + sunucu (yakalanmamış istek hataları) günlükleri
            lg = logging.getLogger(name)
            lg.addHandler(h)
            lg.setLevel(min(lg.getEffectiveLevel(), logging.getLevelName(self.cfg["level"])))
        self._handler = h

    def stop(self) -> None:
        if self._handler is not None:
            for name in (LOGGER_NAME, "uvicorn.error"):
                logging.getLogger(name).removeHandler(self._handler)
            self._handler.close()
            self._handler = None

    def prune(self) -> int:
        """Saklama süresini aşan döndürülmüş dosyaları siler (etkin dosya hariç)."""
        n, limit = 0, time.time() - self.cfg["retention_days"] * 86400
        for p in [*self.dir.glob(FILE + ".*"), *self.dir.glob("electron.log.*")]:
            try:
                if p.stat().st_mtime < limit:
                    p.unlink(); n += 1
            except OSError:
                pass
        return n

    # ---- istemci (arayüz) kayıtları: yalnızca yerel dosyaya ----
    def client(self, level: str, message: str, source: str = "ui") -> None:
        lg = logging.getLogger(f"{LOGGER_NAME}.client")
        lvl = getattr(logging, level.upper(), logging.ERROR) if level.upper() in ("DEBUG", "INFO", "WARNING", "ERROR") else logging.ERROR
        lg.log(lvl, "[%s] %s", source[:20], message[:2000])

    # ---- bilgi / dışa aktarma ----
    def files(self) -> list[Path]:
        return sorted([*self.dir.glob(FILE + "*"), *self.dir.glob("electron.log*")])   # backend + Electron ana süreç günlüğü

    def info(self) -> dict[str, Any]:
        fs = self.files()
        return {"dir": str(self.dir), "config": self.cfg, "limits": {k: list(v) for k, v in LIMITS.items()},
                "files": [{"name": p.name, "bytes": p.stat().st_size, "modified": int(p.stat().st_mtime)} for p in fs],
                "total_bytes": sum(p.stat().st_size for p in fs),
                "note": "Günlükler yalnızca bu bilgisayarda tutulur; otomatik gönderilmez. Dışa aktarmada anahtar/token maskelenir."}

    def export_zip(self) -> bytes:
        for h in logging.getLogger(LOGGER_NAME).handlers:
            h.flush()
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            for p in self.files():
                if p.name == "config.json":
                    continue
                z.writestr(p.name, scrub(p.read_text("utf-8", errors="replace")))
        return buf.getvalue()

    def clear(self) -> int:
        self.stop()
        n = 0
        for p in self.files():
            try:
                p.unlink(); n += 1
            except OSError:
                pass
        self.start()
        return n
