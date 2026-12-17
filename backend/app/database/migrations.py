# SPDX-License-Identifier: Apache-2.0
"""Küçük, sürümlü SQLite migration çalıştırıcısı. Her adım tek seferlik ve geriye dönük uyumludur (yalnızca ekleme);
mevcut veriler silinmez/yeniden oluşturulmaz. Uygulanan sürüm `schema_version` tablosunda tutulur."""
from __future__ import annotations

import sqlite3
from typing import Sequence


def migrate(db: sqlite3.Connection, steps: Sequence[str]) -> int:
    db.execute("CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)")
    row = db.execute("SELECT MAX(version) FROM schema_version").fetchone()
    cur = row[0] or 0
    for i, sql in enumerate(steps, start=1):
        if i <= cur:
            continue
        with db:  # adım + sürüm kaydı tek işlemde
            for stmt in [s for s in sql.split(";") if s.strip()]:
                db.execute(stmt)
            db.execute("INSERT INTO schema_version(version) VALUES (?)", (i,))
        cur = i
    return cur
