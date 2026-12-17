# SPDX-License-Identifier: Apache-2.0
"""Sağlayıcı kimlik bilgilerinin YEREL depolanması (merkezi sunucu yok; hiçbir şey ağa gönderilmez).

Öncelik: işletim sistemi anahtar zinciri (`keyring`: Windows Credential Manager / macOS Keychain / Secret Service).
Yoksa: `<data_dir>/provider_secrets.json` (POSIX'te 0600). `data/` git'te yoktur (.gitignore). Değerler API yanıtlarında asla geri dönmez.
Gizli olmayan tercihler (seçili FX sağlayıcısı, OANDA ortamı, köprü adresi) ayrı `provider_prefs.json` dosyasındadır."""
from __future__ import annotations

import json
import logging
import os
from pathlib import Path
from typing import Any

from . import redact

log = logging.getLogger("bgd.secrets")
SERVICE = "cryvex-terminal"


def _keyring() -> Any | None:
    try:
        import keyring  # type: ignore[import-not-found]
        from keyring.backends import fail  # type: ignore[import-not-found]

        if isinstance(keyring.get_keyring(), fail.Keyring):
            return None
        return keyring
    except Exception:  # noqa: BLE001 — paket/arka uç yok: dosyaya düşülür
        return None


class SecretStore:
    def __init__(self, data_dir: Path, use_keyring: bool = True) -> None:
        self._dir = Path(data_dir)
        self._file = self._dir / "provider_secrets.json"
        self._prefs = self._dir / "provider_prefs.json"
        self._kr = _keyring() if use_keyring else None
        for p in self.all_secret_values():
            redact.register(p)

    @property
    def backend(self) -> str:
        return "keyring" if self._kr else "file"

    # ---- sırlar ----
    def _read_file(self) -> dict[str, dict[str, str]]:
        try:
            return json.loads(self._file.read_text("utf-8"))
        except FileNotFoundError:
            return {}
        except (OSError, ValueError) as exc:
            log.error("Sağlayıcı sır dosyası okunamadı (%s); yok sayıldı", type(exc).__name__)
            return {}

    def _write_file(self, data: dict[str, dict[str, str]]) -> None:
        self._dir.mkdir(parents=True, exist_ok=True)
        tmp = self._file.with_suffix(".tmp")
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f)
        os.replace(tmp, self._file)
        try:
            os.chmod(self._file, 0o600)
        except OSError:  # Windows: ACL kullanıcı profiline özeldir
            pass

    def get(self, provider: str) -> dict[str, str]:
        if self._kr:
            raw = self._kr.get_password(SERVICE, provider)
            return json.loads(raw) if raw else {}
        return dict(self._read_file().get(provider, {}))

    def set(self, provider: str, values: dict[str, str]) -> None:
        cur = self.get(provider)
        cur.update({k: v for k, v in values.items() if v})
        redact.register(*cur.values())
        if self._kr:
            self._kr.set_password(SERVICE, provider, json.dumps(cur))
        else:
            data = self._read_file()
            data[provider] = cur
            self._write_file(data)

    def delete(self, provider: str) -> None:
        old = self.get(provider)
        redact.unregister(*old.values())
        if self._kr:
            try:
                self._kr.delete_password(SERVICE, provider)
            except Exception:  # noqa: BLE001 — zaten yok
                pass
        else:
            data = self._read_file()
            data.pop(provider, None)
            self._write_file(data)

    def all_secret_values(self) -> list[str]:
        if self._kr:
            return []  # keyring'te sağlayıcı listesi tutulmaz; get() çağrılarında kaydedilir
        return [v for d in self._read_file().values() for v in d.values()]

    # ---- gizli olmayan tercihler ----
    def prefs(self) -> dict[str, Any]:
        try:
            return json.loads(self._prefs.read_text("utf-8"))
        except (OSError, ValueError):
            return {}

    def set_prefs(self, **kv: Any) -> dict[str, Any]:
        p = self.prefs()
        p.update(kv)
        self._dir.mkdir(parents=True, exist_ok=True)
        self._prefs.write_text(json.dumps(p), "utf-8")
        return p
