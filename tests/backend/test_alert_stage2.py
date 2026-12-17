"""Aşama 2: mum kapanışında kontrol, sürekli alarmda asgari bekleme, bildirim kanalları, geçmiş alanları, migration.
Borsa/Telegram yanıtları SİMÜLASYON; motor ve SQLite gerçektir. Env/yardımcılar mevcut motor testlerinden alınır."""
import os
import sqlite3
import sys

import pytest
from pydantic import ValidationError

sys.path.insert(0, os.path.dirname(__file__))
from app.alerts.models import AlertIn
from app.alerts.store import AlertStore
from test_alert_engine import Env, H, START, boot, candle  # noqa: F401

@pytest.fixture
async def env():
    e = Env()
    yield e
    await e.engine.stop()


def hist(n=40, close=99.0):
    return [candle(i, close) for i in range(n)]


async def feed_close(env, i, price):
    c = candle(i, price)
    env.now[0] = c.time + H
    env.kline(c, closed=True)
    await env.settle()


async def test_bar_close_ignores_intrabar_spike_and_fires_on_closed_bar(env):
    env.ad.history["1h"] = hist()
    a = env.add(trigger_on="bar_close", params={"level": 100.0}, repeat="continuous", cooldown_sec=0)
    await boot(env)
    # mum içinde fiyat seviyenin üstüne fırlar ve geri döner: anlık fiyat alarmı tetiklerdi, kapanış alarmı TETİKLEMEZ
    env.tick(99); env.tick(105); env.tick(98); await env.settle()
    assert env.store.list_history() == []
    await feed_close(env, 40, 98.0)                 # kapanış seviyenin altında
    assert env.store.list_history() == []
    await feed_close(env, 41, 101.0)                # kapanış seviyeyi yukarı geçti
    h = env.store.list_history()
    assert len(h) == 1 and h[0].price == 101.0 and h[0].trigger_key == f"b:{candle(41, 1).time}"
    assert h[0].trigger_on == "bar_close" and h[0].condition_type == "price_above" and h[0].trigger_level == 100.0
    await feed_close(env, 41, 101.0)                # aynı kapanış olayı tekrar gelirse yinelenmez
    assert len(env.store.list_history()) == 1


async def test_bar_close_history_bars_do_not_fire_on_load_and_no_lookahead(env):
    # geçmişte zaten yukarı geçiş var; yüklemede tetiklenmemeli
    env.ad.history["1h"] = [candle(i, 99.0 if i < 20 else 105.0) for i in range(40)]
    env.add(trigger_on="bar_close", params={"level": 100.0})
    await boot(env)
    assert env.store.list_history() == []


async def test_tick_alert_still_works_and_sound_flag_broadcast(env):
    a = env.add(params={"level": 100.0}, notify_sound=False, notify_desktop=True)
    await boot(env)
    env.tick(99); env.tick(101); await env.settle()
    m = env.ui_msgs("alert")[0]
    assert m["notify_sound"] is False and m["notify_desktop"] is True
    h = env.store.list_history()[0]
    assert (h.notify_sound, h.notify_desktop, h.repeat, h.trigger_on) == (False, True, "once", "tick")


async def test_continuous_every_touch_has_minimum_cooldown(env):
    a = env.add(repeat="continuous", cooldown_sec=0)       # "her temasta"
    await boot(env)
    for _ in range(6):                                      # seviye etrafında gürültü
        env.tick(99); env.tick(101)
    await env.settle()
    assert len(env.store.list_history()) == 1               # 5 sn içinde ikinci bildirim yok
    env.now[0] += 6
    env.tick(99); env.tick(101); await env.settle()
    assert len(env.store.list_history()) == 2 and env.store.get_alert(a.id).active is True


def test_validation_rules():
    base = dict(exchange="binance", symbol="BTCUSDT", timeframe="1H", condition="price_above", params={"level": 1.0})
    AlertIn(**base, trigger_on="bar_close")
    with pytest.raises(ValidationError):
        AlertIn(**{**base, "condition": "pct_change", "params": {"percent": 3.0, "direction": "up", "ref": "24h"}}, trigger_on="bar_close")
    with pytest.raises(ValidationError):
        AlertIn(**base, trigger_on="bogus")
    with pytest.raises(ValidationError):
        AlertIn(**base, notify_telegram=False, notify_desktop=False, notify_sound=False)
    AlertIn(**base, notify_telegram=False, notify_desktop=False, notify_sound=True)  # yalnızca ses geçerli


def test_migration_from_v1_keeps_alerts_and_history(tmp_path):
    p = tmp_path / "a.sqlite3"
    db = sqlite3.connect(p)
    db.executescript("""
    CREATE TABLE alerts (id TEXT PRIMARY KEY, name TEXT NOT NULL, exchange TEXT NOT NULL, symbol TEXT NOT NULL, timeframe TEXT NOT NULL,
      condition TEXT NOT NULL, params TEXT NOT NULL, repeat TEXT NOT NULL, cooldown_sec INTEGER NOT NULL, notify_telegram INTEGER NOT NULL,
      notify_desktop INTEGER NOT NULL, active INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      last_triggered_at INTEGER, trigger_count INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL DEFAULT '{}');
    CREATE TABLE alert_history (id INTEGER PRIMARY KEY AUTOINCREMENT, alert_id TEXT NOT NULL, alert_name TEXT NOT NULL, exchange TEXT NOT NULL,
      symbol TEXT NOT NULL, timeframe TEXT NOT NULL, condition_text TEXT NOT NULL, price REAL NOT NULL, triggered_at INTEGER NOT NULL,
      trigger_key TEXT NOT NULL, telegram TEXT NOT NULL DEFAULT 'disabled', telegram_error TEXT, message TEXT NOT NULL DEFAULT '',
      UNIQUE(alert_id, trigger_key));
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT INTO alerts VALUES('a1','Eski','binance','BTCUSDT','1H','price_above','{"level": 5.0}','once',300,1,1,1,'',1,1,NULL,0,'{}');
    INSERT INTO alert_history(alert_id,alert_name,exchange,symbol,timeframe,condition_text,price,triggered_at,trigger_key) VALUES('a1','Eski','binance','BTCUSDT','1H','x',6.0,1000,'t:1');
    PRAGMA user_version=1;""")
    db.commit(); db.close()
    s = AlertStore(p)                                   # açılışta v1 → v2
    a = s.get_alert("a1"); h = s.list_history()
    assert a.name == "Eski" and a.trigger_on == "tick" and a.notify_sound is True
    assert len(h) == 1 and h[0].price == 6.0 and h[0].trigger_level is None and h[0].repeat == "once" and h[0].notify_sound is False
    s.close()
    s2 = AlertStore(p)                                  # ikinci açılış: migration tekrar çalışsa da hata/veri kaybı yok
    assert s2.get_alert("a1") is not None and sqlite3.connect(p).execute("PRAGMA user_version").fetchone()[0] == 2
