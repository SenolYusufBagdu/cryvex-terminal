# SPDX-License-Identifier: Apache-2.0
"""Yerel mum geçmişi önbelleği (SQLite, kurulum gerektirmez).

Amaç: geçmişe kaydırırken aynı mumları tekrar tekrar indirmemek değil, asıl olarak borsa/sağlayıcı o an
ulaşılamıyorsa GEÇMİŞ (sayfalanmış) mumları yine de gösterebilmek. Kurallar:
- Yalnızca KAPANMIŞ mumlar saklanır (açık mum asla önbelleğe girmez).
- Borsalar birbirinden bağımsızdır: anahtar (exchange, symbol, interval, time); veriler birleştirilmez.
- Önbellek yalnızca `end` (geçmiş sayfalama) isteklerinde ve yalnızca üst kaynak hata verdiğinde kullanılır;
  "en güncel" mum istekleri asla eski veriyle yanıtlanmaz (bayat veri canlı gibi gösterilmez).
- Zaman UTC epoch saniyesi.
PostgreSQL gerekirse aynı arayüzle (`put`/`before`/`prune`) ayrı bir sınıf eklenebilir; masaüstü kurulumda
bir veritabanı sunucusu kurdurmamak için varsayılan SQLite'tır.
"""
from __future__ import annotations

import sqlite3
import threading
import time
from pathlib import Path
from typing import Iterable

from app.models.market import Candle

STEP = {"1h": 3600, "1d": 86400}
MAX_ROWS = 3_000_000


class CandleCache:
    def __init__(self, path: Path | str) -> None:
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(str(path), check_same_thread=False)
        self._lock = threading.Lock()
        with self._lock:
            self._db.execute("PRAGMA journal_mode=WAL")
            self._db.execute("PRAGMA synchronous=NORMAL")
            self._db.execute(
                "CREATE TABLE IF NOT EXISTS candles ("
                "exchange TEXT NOT NULL, symbol TEXT NOT NULL, interval TEXT NOT NULL, time INTEGER NOT NULL,"
                "open REAL NOT NULL, high REAL NOT NULL, low REAL NOT NULL, close REAL NOT NULL, volume REAL NOT NULL,"
                "PRIMARY KEY (exchange, symbol, interval, time)) WITHOUT ROWID")
            # Serinin en son BAŞARILI güncel çekim zamanı (geriye uyumlu: yeni tablo, mevcut veriye dokunmaz)
            self._db.execute(
                "CREATE TABLE IF NOT EXISTS series_meta ("
                "exchange TEXT NOT NULL, symbol TEXT NOT NULL, interval TEXT NOT NULL, updated_at INTEGER NOT NULL,"
                "PRIMARY KEY (exchange, symbol, interval)) WITHOUT ROWID")
            self._db.commit()

    def put(self, exchange: str, symbol: str, interval: str, candles: Iterable[Candle], now: float | None = None,
            latest: bool = False) -> int:
        """Kapanmış mumları yazar; hâlâ açık olabilecek (başlangıç+adım > şimdi) mumu atlar."""
        step = STEP.get(interval)
        if step is None:
            return 0
        t = int(now if now is not None else time.time())
        rows = [(exchange, symbol, interval, c.time, c.open, c.high, c.low, c.close, c.volume)
                for c in candles if c.time + step <= t]
        with self._lock:
            if rows:
                self._db.executemany("INSERT OR REPLACE INTO candles VALUES (?,?,?,?,?,?,?,?,?)", rows)
            if latest:  # güncel uçtan başarılı çekim: tazelik damgası (satır olmasa da)
                self._db.execute("INSERT OR REPLACE INTO series_meta VALUES (?,?,?,?)", (exchange, symbol, interval, t))
            self._db.commit()
        return len(rows)

    def latest(self, exchange: str, symbol: str, interval: str, limit: int) -> tuple[list[Candle], int | None]:
        """Önbellekteki en yeni `limit` KAPANMIŞ mum (eskiden yeniye) + son başarılı güncel çekim zamanı (yoksa None)."""
        with self._lock:
            rows = self._db.execute(
                "SELECT time, open, high, low, close, volume FROM candles "
                "WHERE exchange=? AND symbol=? AND interval=? ORDER BY time DESC LIMIT ?",
                (exchange, symbol, interval, limit)).fetchall()
            meta = self._db.execute(
                "SELECT updated_at FROM series_meta WHERE exchange=? AND symbol=? AND interval=?",
                (exchange, symbol, interval)).fetchone()
        return [Candle(time=r[0], open=r[1], high=r[2], low=r[3], close=r[4], volume=r[5]) for r in reversed(rows)], (meta[0] if meta else None)

    def before(self, exchange: str, symbol: str, interval: str, end: int, limit: int) -> list[Candle]:
        """`end`'den ÖNCEKİ en yeni `limit` mum, eskiden yeniye sıralı."""
        with self._lock:
            cur = self._db.execute(
                "SELECT time, open, high, low, close, volume FROM candles "
                "WHERE exchange=? AND symbol=? AND interval=? AND time<? ORDER BY time DESC LIMIT ?",
                (exchange, symbol, interval, end, limit))
            rows = cur.fetchall()
        return [Candle(time=r[0], open=r[1], high=r[2], low=r[3], close=r[4], volume=r[5]) for r in reversed(rows)]

    def count(self) -> int:
        with self._lock:
            return self._db.execute("SELECT COUNT(*) FROM candles").fetchone()[0]

    def prune(self, max_rows: int = MAX_ROWS) -> int:
        """Satır sınırı aşılırsa en eski %20'yi siler (disk şişmesin)."""
        n = self.count()
        if n <= max_rows:
            return 0
        drop = n - int(max_rows * 0.8)
        with self._lock:
            row = self._db.execute("SELECT time FROM candles ORDER BY time ASC LIMIT 1 OFFSET ?", (drop - 1,)).fetchone()
            if row:
                self._db.execute("DELETE FROM candles WHERE time <= ?", (row[0],))
                self._db.commit()
        return drop

    def close(self) -> None:
        with self._lock:
            self._db.close()
