# SPDX-License-Identifier: Apache-2.0
"""Kullanıcı verisi deposu (SQLite): çalışma alanları, çizimler, oturum anlık görüntüsü.
Veriler yalnızca bu bilgisayarda saklanır. Zaman damgaları UTC epoch milisaniyesidir."""
from __future__ import annotations

import json
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any

from .migrations import migrate

MIGRATIONS = [
    # v1
    """CREATE TABLE workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, data TEXT NOT NULL,
        is_default INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, updated INTEGER NOT NULL);
       CREATE TABLE drawings (id TEXT PRIMARY KEY, scope TEXT NOT NULL, data TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL);
       CREATE INDEX idx_drawings_scope ON drawings(scope);
       CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated INTEGER NOT NULL)""",
]
KV_KEYS = {"session", "active_workspace", "prefs"}
MAX_DRAWINGS_PER_SCOPE = 2000
MAX_WORKSPACES = 100


class UserDataError(ValueError):
    pass


def _now() -> int:
    return int(time.time() * 1000)


class UserData:
    def __init__(self, path: Path | str) -> None:
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(str(path), check_same_thread=False)
        self._lock = threading.Lock()
        with self._lock:
            self._db.execute("PRAGMA journal_mode=WAL")
            self.version = migrate(self._db, MIGRATIONS)

    # ---- çalışma alanları ----
    def _ws(self, r: tuple) -> dict[str, Any]:
        return {"id": r[0], "name": r[1], "data": json.loads(r[2]), "is_default": bool(r[3]), "created": r[4], "updated": r[5]}

    def list_workspaces(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._db.execute("SELECT id,name,data,is_default,created,updated FROM workspaces ORDER BY created").fetchall()
        return [self._ws(r) for r in rows]

    def get_workspace(self, wid: str) -> dict[str, Any] | None:
        with self._lock:
            r = self._db.execute("SELECT id,name,data,is_default,created,updated FROM workspaces WHERE id=?", (wid,)).fetchone()
        return self._ws(r) if r else None

    def upsert_workspace(self, wid: str, name: str, data: dict[str, Any]) -> dict[str, Any]:
        name = name.strip()
        if not name or len(name) > 40:
            raise UserDataError("Ad 1-40 karakter olmalı")
        t = _now()
        with self._lock:
            clash = self._db.execute("SELECT id FROM workspaces WHERE name=? AND id<>?", (name, wid)).fetchone()
            if clash:
                raise UserDataError("Bu adda bir çalışma alanı zaten var")
            exists = self._db.execute("SELECT 1 FROM workspaces WHERE id=?", (wid,)).fetchone()
            if not exists and self._db.execute("SELECT COUNT(*) FROM workspaces").fetchone()[0] >= MAX_WORKSPACES:
                raise UserDataError("Çalışma alanı sınırı doldu")
            with self._db:
                if exists:
                    self._db.execute("UPDATE workspaces SET name=?, data=?, updated=? WHERE id=?", (name, json.dumps(data), t, wid))
                else:
                    self._db.execute("INSERT INTO workspaces(id,name,data,is_default,created,updated) VALUES (?,?,?,0,?,?)", (wid, name, json.dumps(data), t, t))
        return self.get_workspace(wid)  # type: ignore[return-value]

    def delete_workspace(self, wid: str) -> bool:
        with self._lock, self._db:
            return self._db.execute("DELETE FROM workspaces WHERE id=?", (wid,)).rowcount > 0

    def set_default(self, wid: str | None) -> None:
        with self._lock, self._db:
            self._db.execute("UPDATE workspaces SET is_default=0")
            if wid is not None:
                if self._db.execute("UPDATE workspaces SET is_default=1 WHERE id=?", (wid,)).rowcount == 0:
                    raise UserDataError("Çalışma alanı bulunamadı")

    # ---- çizimler (sembole/kapsama bağlı; zaman diliminden bağımsız) ----
    def drawings(self) -> dict[str, list[dict[str, Any]]]:
        with self._lock:
            rows = self._db.execute("SELECT scope,data FROM drawings ORDER BY scope, created, rowid").fetchall()
        out: dict[str, list[dict[str, Any]]] = {}
        for scope, data in rows:
            out.setdefault(scope, []).append(json.loads(data))
        return out

    def replace_scope(self, scope: str, items: list[dict[str, Any]]) -> int:
        if len(items) > MAX_DRAWINGS_PER_SCOPE:
            raise UserDataError(f"Bir sembolde en fazla {MAX_DRAWINGS_PER_SCOPE} çizim")
        ids = [d.get("id") for d in items]
        if any(not isinstance(i, str) or not i for i in ids) or len(set(ids)) != len(ids):
            raise UserDataError("Çizim kimlikleri geçersiz veya yinelenen")
        t = _now()
        with self._lock, self._db:
            old = {r[0]: r[1] for r in self._db.execute("SELECT id,created FROM drawings WHERE scope=?", (scope,))}
            if any(self._db.execute("SELECT 1 FROM drawings WHERE id=? AND scope<>?", (i, scope)).fetchone() for i in ids):
                raise UserDataError("Çizim kimliği başka bir sembolde kullanılıyor")
            self._db.execute("DELETE FROM drawings WHERE scope=?", (scope,))
            for d in items:
                self._db.execute("INSERT INTO drawings(id,scope,data,created,updated) VALUES (?,?,?,?,?)",
                                 (d["id"], scope, json.dumps(d), old.get(d["id"], t), t))
        return len(items)

    # ---- anahtar/değer (oturum anlık görüntüsü vb.) ----
    def kv_get(self, key: str) -> Any | None:
        if key not in KV_KEYS:
            raise UserDataError("Bilinmeyen anahtar")
        with self._lock:
            r = self._db.execute("SELECT value,updated FROM kv WHERE key=?", (key,)).fetchone()
        return {"value": json.loads(r[0]), "updated": r[1]} if r else None

    def kv_set(self, key: str, value: Any) -> None:
        if key not in KV_KEYS:
            raise UserDataError("Bilinmeyen anahtar")
        with self._lock, self._db:
            self._db.execute("INSERT OR REPLACE INTO kv(key,value,updated) VALUES (?,?,?)", (key, json.dumps(value), _now()))

    def close(self) -> None:
        with self._lock:
            self._db.close()
