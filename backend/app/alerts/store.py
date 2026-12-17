# SPDX-License-Identifier: Apache-2.0
"""Alarm deposu (SQLite, standart kütüphane). Arayüzden ve borsa katmanından bağımsızdır.

Şartname PostgreSQL öngörür; depo arayüzü (AlertStore) küçük tutuldu ve PostgreSQL uyarlaması Aşama 8'de
aynı arayüzle eklenebilir. SQLite, kurulum gerektirmeden yerelde ve ücretsiz bulut sunucularında çalışır.
"""
from __future__ import annotations

import json
import sqlite3
import threading
import time
import uuid
from pathlib import Path
from typing import Any

from .models import Alert, AlertIn, HistoryEntry

SCHEMA_VERSION = 2
HISTORY_LIMIT = 10_000

_SCHEMA = """
CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, exchange TEXT NOT NULL, symbol TEXT NOT NULL, timeframe TEXT NOT NULL,
  condition TEXT NOT NULL, params TEXT NOT NULL, repeat TEXT NOT NULL, cooldown_sec INTEGER NOT NULL,
  notify_telegram INTEGER NOT NULL, notify_desktop INTEGER NOT NULL, active INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, last_triggered_at INTEGER, trigger_count INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX IF NOT EXISTS idx_alerts_active ON alerts(active, exchange, symbol);
CREATE TABLE IF NOT EXISTS alert_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, alert_id TEXT NOT NULL, alert_name TEXT NOT NULL, exchange TEXT NOT NULL,
  symbol TEXT NOT NULL, timeframe TEXT NOT NULL, condition_text TEXT NOT NULL, price REAL NOT NULL,
  triggered_at INTEGER NOT NULL, trigger_key TEXT NOT NULL, telegram TEXT NOT NULL DEFAULT 'disabled',
  telegram_error TEXT, message TEXT NOT NULL DEFAULT '',
  UNIQUE(alert_id, trigger_key)
);
CREATE INDEX IF NOT EXISTS idx_history_time ON alert_history(triggered_at DESC);
CREATE INDEX IF NOT EXISTS idx_history_alert ON alert_history(alert_id, triggered_at DESC);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
"""


class AlertStore:
    def __init__(self, path: str | Path = ":memory:") -> None:
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(str(path), check_same_thread=False)
        self._db.row_factory = sqlite3.Row
        self._lock = threading.RLock()
        with self._lock:
            ver = self._db.execute("PRAGMA user_version").fetchone()[0]
            if ver > SCHEMA_VERSION:
                raise RuntimeError(f"Veritabanı şeması ({ver}) bu sürümden yeni; uygulamayı güncelleyin")
            self._db.executescript(_SCHEMA)
            self._migrate(ver)
            self._db.execute(f"PRAGMA user_version={SCHEMA_VERSION}")
            self._db.commit()

    def _cols(self, table: str) -> set[str]:
        return {r[1] for r in self._db.execute(f"PRAGMA table_info({table})")}

    def _migrate(self, ver: int) -> None:
        """Geriye dönük uyumlu, yalnızca ekleyen migration (mevcut alarm/geçmiş verisi korunur)."""
        if ver < 2:
            adds = {
                "alerts": [("trigger_on", "TEXT NOT NULL DEFAULT 'tick'"), ("notify_sound", "INTEGER NOT NULL DEFAULT 1")],
                "alert_history": [("trigger_level", "REAL"), ("condition_type", "TEXT NOT NULL DEFAULT ''"), ("repeat", "TEXT NOT NULL DEFAULT 'once'"),
                                  ("trigger_on", "TEXT NOT NULL DEFAULT 'tick'"), ("notify_desktop", "INTEGER NOT NULL DEFAULT 0"),
                                  ("notify_sound", "INTEGER NOT NULL DEFAULT 0")],
            }
            for table, cols in adds.items():
                have = self._cols(table)
                for name, decl in cols:
                    if name not in have:
                        self._db.execute(f"ALTER TABLE {table} ADD COLUMN {name} {decl}")

    def close(self) -> None:
        with self._lock:
            self._db.close()

    # ---------- alarmlar ----------
    @staticmethod
    def _alert(r: sqlite3.Row) -> Alert:
        return Alert(
            id=r["id"], name=r["name"], exchange=r["exchange"], symbol=r["symbol"], timeframe=r["timeframe"],
            condition=r["condition"], params=json.loads(r["params"]), repeat=r["repeat"], cooldown_sec=r["cooldown_sec"],
            notify_telegram=bool(r["notify_telegram"]), notify_desktop=bool(r["notify_desktop"]),
            notify_sound=bool(r["notify_sound"]), trigger_on=r["trigger_on"], active=bool(r["active"]),
            note=r["note"], created_at=r["created_at"], updated_at=r["updated_at"], last_triggered_at=r["last_triggered_at"],
            trigger_count=r["trigger_count"], state=json.loads(r["state"]),
        )

    def list_alerts(self) -> list[Alert]:
        with self._lock:
            rows = self._db.execute("SELECT * FROM alerts ORDER BY created_at DESC, id").fetchall()
        return [self._alert(r) for r in rows]

    def get_alert(self, alert_id: str) -> Alert | None:
        with self._lock:
            r = self._db.execute("SELECT * FROM alerts WHERE id=?", (alert_id,)).fetchone()
        return self._alert(r) if r else None

    def create_alert(self, a: AlertIn) -> Alert:
        now = int(time.time())
        aid = uuid.uuid4().hex[:12]
        with self._lock:
            self._db.execute(
                "INSERT INTO alerts(id,name,exchange,symbol,timeframe,condition,params,repeat,cooldown_sec,notify_telegram,"
                "notify_desktop,notify_sound,trigger_on,active,note,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (aid, a.name, a.exchange, a.symbol, a.timeframe, a.condition, json.dumps(a.params), a.repeat, a.cooldown_sec,
                 int(a.notify_telegram), int(a.notify_desktop), int(a.notify_sound), a.trigger_on, int(a.active), a.note, now, now),
            )
            self._db.commit()
        got = self.get_alert(aid)
        assert got is not None
        return got

    def update_alert(self, alert_id: str, a: AlertIn) -> Alert | None:
        with self._lock:
            old = self.get_alert(alert_id)
            if old is None:
                return None
            # Koşul/sembol/dilim değişirse çalışma durumu (referans fiyat) geçersizdir.
            same = (old.exchange, old.symbol, old.timeframe, old.condition, old.params, old.trigger_on) == (a.exchange, a.symbol, a.timeframe, a.condition, a.params, a.trigger_on)
            self._db.execute(
                "UPDATE alerts SET name=?,exchange=?,symbol=?,timeframe=?,condition=?,params=?,repeat=?,cooldown_sec=?,"
                "notify_telegram=?,notify_desktop=?,notify_sound=?,trigger_on=?,active=?,note=?,updated_at=?,state=? WHERE id=?",
                (a.name, a.exchange, a.symbol, a.timeframe, a.condition, json.dumps(a.params), a.repeat, a.cooldown_sec,
                 int(a.notify_telegram), int(a.notify_desktop), int(a.notify_sound), a.trigger_on, int(a.active), a.note, int(time.time()),
                 json.dumps(old.state if same else {}), alert_id),
            )
            self._db.commit()
        return self.get_alert(alert_id)

    def set_active(self, alert_id: str, active: bool) -> Alert | None:
        with self._lock:
            # Yeniden etkinleştirilen alarm temiz başlar (eski referans fiyat bayat olabilir).
            self._db.execute("UPDATE alerts SET active=?, updated_at=?, state=CASE WHEN ?=1 THEN '{}' ELSE state END WHERE id=?",
                             (int(active), int(time.time()), int(active), alert_id))
            self._db.commit()
        return self.get_alert(alert_id)

    def save_state(self, alert_id: str, state: dict[str, Any]) -> None:
        with self._lock:
            self._db.execute("UPDATE alerts SET state=? WHERE id=?", (json.dumps(state), alert_id))
            self._db.commit()

    def delete_alert(self, alert_id: str) -> bool:
        with self._lock:
            cur = self._db.execute("DELETE FROM alerts WHERE id=?", (alert_id,))
            self._db.commit()
            return cur.rowcount > 0

    # ---------- geçmiş ----------
    def record_trigger(self, alert: Alert, *, condition_text: str, price: float, triggered_at_ms: int, trigger_key: str,
                       message: str, deactivate: bool) -> HistoryEntry | None:
        """Tetiklenmeyi geçmişe yazar ve alarm sayaçlarını günceller. Aynı (alarm, anahtar) ikinci kez yazılmaz -> None."""
        lv = alert.params.get("level") if isinstance(alert.params, dict) else None
        level = float(lv) if isinstance(lv, (int, float)) and not isinstance(lv, bool) else None
        with self._lock:
            try:
                cur = self._db.execute(
                    "INSERT INTO alert_history(alert_id,alert_name,exchange,symbol,timeframe,condition_text,price,triggered_at,trigger_key,message,"
                    "trigger_level,condition_type,repeat,trigger_on,notify_desktop,notify_sound) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (alert.id, alert.name, alert.exchange, alert.symbol, alert.timeframe, condition_text, price, triggered_at_ms, trigger_key, message,
                     level, alert.condition, alert.repeat, alert.trigger_on, int(alert.notify_desktop), int(alert.notify_sound)),
                )
            except sqlite3.IntegrityError:
                return None
            self._db.execute(
                "UPDATE alerts SET last_triggered_at=?, trigger_count=trigger_count+1, active=CASE WHEN ?=1 THEN 0 ELSE active END WHERE id=?",
                (triggered_at_ms // 1000, int(deactivate), alert.id),
            )
            # eski kayıtları buda
            self._db.execute("DELETE FROM alert_history WHERE id <= (SELECT id FROM alert_history ORDER BY id DESC LIMIT 1 OFFSET ?)", (HISTORY_LIMIT,))
            self._db.commit()
            row = self._db.execute("SELECT * FROM alert_history WHERE id=?", (cur.lastrowid,)).fetchone()
        return self._hist(row)

    def set_delivery(self, history_id: int, status: str, error: str | None) -> None:
        with self._lock:
            self._db.execute("UPDATE alert_history SET telegram=?, telegram_error=? WHERE id=?", (status, error, history_id))
            self._db.commit()

    @staticmethod
    def _hist(r: sqlite3.Row) -> HistoryEntry:
        d = {k: r[k] for k in r.keys()}
        d["notify_desktop"], d["notify_sound"] = bool(d["notify_desktop"]), bool(d["notify_sound"])
        return HistoryEntry(**d)

    def list_history(self, limit: int = 200, alert_id: str | None = None) -> list[HistoryEntry]:
        q, args = "SELECT * FROM alert_history", []
        if alert_id:
            q += " WHERE alert_id=?"
            args.append(alert_id)
        q += " ORDER BY triggered_at DESC, id DESC LIMIT ?"
        args.append(limit)
        with self._lock:
            rows = self._db.execute(q, args).fetchall()
        return [self._hist(r) for r in rows]

    def clear_history(self) -> int:
        with self._lock:
            cur = self._db.execute("DELETE FROM alert_history")
            self._db.commit()
            return cur.rowcount

    # ---------- ayarlar ----------
    def get_setting(self, key: str) -> str | None:
        with self._lock:
            r = self._db.execute("SELECT value FROM settings WHERE key=?", (key,)).fetchone()
        return r["value"] if r else None

    def set_setting(self, key: str, value: str | None) -> None:
        with self._lock:
            if value is None:
                self._db.execute("DELETE FROM settings WHERE key=?", (key,))
            else:
                self._db.execute("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", (key, value))
            self._db.commit()
