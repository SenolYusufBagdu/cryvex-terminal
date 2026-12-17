import dataclasses
import io
import logging
import os
import time
import zipfile

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.logs import LogManager, scrub
from app.main import create_app

SECRET = "sk-live-ABCDEF0123456789SECRET"


def test_scrub_patterns():
    assert SECRET not in scrub(f"Authorization: Bearer {SECRET}")
    assert SECRET not in scrub(f'{{"api_key": "{SECRET}"}}')
    assert SECRET not in scrub(f"GET /x?token={SECRET}&a=1")
    assert "a=1" in scrub(f"GET /x?token={SECRET}&a=1")


def test_rotation_retention_and_redaction(tmp_path):
    lm = LogManager(tmp_path); lm.update({"max_mb": 1, "backups": 2, "retention_days": 1})
    lg = logging.getLogger("bgd.test")
    lg.error("anahtar: api_key=%s", SECRET)
    big = "x" * 4000
    for _ in range(1200):
        lg.error(big)
    lm.stop(); lm.start()
    names = {p.name for p in lm.files()}
    assert "bgd.log" in names and "bgd.log.1" in names and "bgd.log.3" not in names      # döndürme + yedek sınırı
    assert all(SECRET not in p.read_text("utf-8", errors="replace") for p in lm.files() if p.name != "config.json")
    old = tmp_path / "logs" / "bgd.log.2"
    if old.exists():
        os.utime(old, (time.time() - 3 * 86400,) * 2)
    lm.prune()
    assert not old.exists()                                                               # saklama süresi
    lm.stop()


def test_limits_clamped_and_disable(tmp_path):
    lm = LogManager(tmp_path)
    c = lm.update({"max_mb": 9999, "backups": 0, "retention_days": "abc", "level": "TRACE"})
    assert c["max_mb"] == 50 and c["backups"] == 1 and c["retention_days"] == 14 and c["level"] == "INFO"
    lm.update({"enabled": False}); logging.getLogger("bgd").error("kapalıyken yazılmaz")
    assert not any("kapalıyken" in p.read_text("utf-8", errors="replace") for p in lm.files() if p.suffix != ".json")
    lm.stop()


def test_api_flow(tmp_path):
    s = dataclasses.replace(Settings.from_env(), data_dir=tmp_path)
    app = create_app(s, adapters={})
    with TestClient(app) as c:
        assert c.get("/api/logs").json()["config"]["enabled"] is True
        assert c.post("/api/logs/client", json={"level": "ERROR", "message": f"UI hata token={SECRET}", "source": "ui"}).status_code == 204
        z = c.get("/api/logs/export")
        assert z.status_code == 200 and z.headers["content-type"] == "application/zip"
        txt = b"".join(zipfile.ZipFile(io.BytesIO(z.content)).read(n) for n in zipfile.ZipFile(io.BytesIO(z.content)).namelist()).decode()
        assert "UI hata" in txt and SECRET not in txt and "backend başladı" in txt
        assert c.put("/api/logs/settings", json={"retention_days": 7, "max_mb": 2}).json()["config"]["max_mb"] == 2
        assert c.delete("/api/logs").json()["deleted"] >= 1
