"""Telegram token'ının .env'siz, ayarlardan girilmesi: yerel saklama, doğrulama, sızıntı yok. (Telegram yanıtları SİMÜLASYON.)"""
import dataclasses
import json
import logging

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import build_adapters, create_app

GOOD = "7123456789:AAHsentinelTELEGRAMtokenValue_0123456789x"
BAD = "7123456789:BBBwrongTOKENwrongTOKENwrongTOKEN_00000"


def handler(req: httpx.Request) -> httpx.Response:
    if f"/bot{GOOD}/" in req.url.path:
        if req.url.path.endswith("/getMe"):
            return httpx.Response(200, json={"ok": True, "result": {"username": "cryvex_bot", "first_name": "Cryvex"}})
        if req.url.path.endswith("/sendMessage"):
            return httpx.Response(200, json={"ok": True, "result": {}})
    return httpx.Response(401, json={"ok": False, "description": f"Unauthorized {req.url.path}"})  # yol (token) yansıtılıyor


@pytest.fixture()
def client(tmp_path):
    s = dataclasses.replace(Settings.from_env(), data_dir=tmp_path, telegram_token=None, telegram_chat_id=None, oanda_token=None, tiingo_key=None)
    http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    app = create_app(s, build_adapters(http, settings=s), telegram_http=http)
    with TestClient(app) as c:
        yield c, tmp_path


def test_token_from_settings_enables_telegram_without_env(client, caplog):
    c, tmp = client
    caplog.set_level(logging.DEBUG)
    st = c.get("/api/telegram/status").json()
    assert st["token_configured"] is False and st["token_source"] is None
    r = c.put("/api/telegram/token", json={"token": GOOD})
    assert r.status_code == 200 and r.json()["bot"]["username"] == "cryvex_bot" and GOOD not in r.text
    st = c.get("/api/telegram/status")
    assert GOOD not in st.text and st.json()["token_configured"] and st.json()["token_source"] == "ayarlar" and st.json()["bot"]["username"] == "cryvex_bot"
    c.put("/api/telegram/chat-id", json={"chat_id": "4242"})
    assert c.post("/api/telegram/test").json() == {"status": "sent"}
    assert GOOD not in caplog.text
    assert GOOD not in (tmp / "bgd.sqlite3").read_bytes().decode("latin1")  # alarm veritabanında token yok
    assert GOOD not in (tmp / "provider_prefs.json").read_text() if (tmp / "provider_prefs.json").exists() else True


def test_invalid_token_not_saved_and_error_masks_it(client):
    c, _ = client
    r = c.put("/api/telegram/token", json={"token": BAD})
    assert r.status_code == 422 and BAD not in r.text and "kaydedilmedi" in r.json()["detail"]
    assert c.get("/api/telegram/status").json()["token_configured"] is False
    assert c.put("/api/telegram/token", json={"token": "abc"}).status_code == 422  # biçim hatalı


def test_failed_replacement_keeps_previous_token(client):
    c, _ = client
    c.put("/api/telegram/token", json={"token": GOOD})
    assert c.put("/api/telegram/token", json={"token": BAD}).status_code == 422
    st = c.get("/api/telegram/status").json()
    assert st["token_configured"] and st["bot"]["username"] == "cryvex_bot"  # eski çalışan token korundu


def test_delete_token(client):
    c, _ = client
    c.put("/api/telegram/token", json={"token": GOOD})
    assert c.delete("/api/telegram/token").json() == {"deleted": True}
    assert c.get("/api/telegram/status").json()["token_configured"] is False


def test_token_endpoints_local_only(tmp_path):
    s = dataclasses.replace(Settings.from_env(), data_dir=tmp_path, telegram_token=None)
    with TestClient(create_app(s, {}), client=("203.0.113.5", 1)) as c:
        assert c.put("/api/telegram/token", json={"token": GOOD}).status_code == 403
        assert c.delete("/api/telegram/token").status_code == 403
