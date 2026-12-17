"""Yerel sağlayıcı yönetimi: sır depolama, sızıntı koruması, bağımsızlık, loopback koruması. (Tümü SİMÜLASYON; gerçek sağlayıcı bağlantısı değildir.)"""
import dataclasses
import json
import logging
import os
import re
import stat
import sys
import types
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from app import redact
from app.config import Settings
from app.main import build_adapters, create_app
from app.secrets_store import SecretStore

TOKEN = "SENTINEL-OANDA-TOKEN-0123456789"


def base_settings(tmp_path):
    return dataclasses.replace(Settings.from_env(), data_dir=tmp_path, oanda_token=None, tiingo_key=None, fx_provider=None, env="development",
                               oanda_account_id=None, fxcm_license_ack=False)


def handler(req: httpx.Request) -> httpx.Response:
    h = req.url.host
    if h.endswith("oanda.com"):
        if req.headers.get("authorization") != f"Bearer {TOKEN}":
            return httpx.Response(401, text=f"bad auth header={req.headers.get('authorization')}")  # sunucu başlığı yansıtıyor: sızıntı testi
        if req.url.path == "/v3/accounts":
            return httpx.Response(200, json={"accounts": [{"id": "A-1"}]})
        if req.url.path.endswith("/pricing"):
            return httpx.Response(200, json={"prices": [{"instrument": "EUR_USD", "time": "2026-11-26T14:00:00.000000000Z", "bids": [{"price": "1.1"}], "asks": [{"price": "1.1002"}]}]})
        return httpx.Response(200, json={"candles": [{"time": "2026-11-26T13:00:00.000000000Z", "volume": 1, "mid": {"o": "1", "h": "2", "l": "0.5", "c": "1.5"}}]})
    if h.startswith("fxcm.bridge") or h.startswith("dukascopy.bridge"):
        return httpx.Response(200, json={"connected": False, "detail": "oturum kapandı"})
    return httpx.Response(404)


@pytest.fixture()
def client(tmp_path):
    s = base_settings(tmp_path)
    http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    adapters = build_adapters(http, settings=s)
    # köprü adreslerini sahte hostlara çevir (MockTransport yönlendirsin)
    app = create_app(s, adapters)
    with TestClient(app) as c:
        yield c, tmp_path, adapters


# ---------- depo ----------
def test_file_store_roundtrip_perms_and_separation(tmp_path):
    st = SecretStore(tmp_path, use_keyring=False)
    st.set("oanda", {"token": TOKEN, "account_id": "A-1"})
    assert st.get("oanda")["token"] == TOKEN and st.backend == "file"
    f = tmp_path / "provider_secrets.json"
    if os.name == "posix":
        assert stat.S_IMODE(f.stat().st_mode) == 0o600
    st.set_prefs(fx_provider="oanda")
    assert TOKEN not in (tmp_path / "provider_prefs.json").read_text()
    st.delete("oanda")
    assert st.get("oanda") == {}


def test_keyring_backend_used_when_available(tmp_path, monkeypatch):
    mem = {}
    fake = types.SimpleNamespace(get_password=lambda s, k: mem.get((s, k)), set_password=lambda s, k, v: mem.__setitem__((s, k), v),
                                 delete_password=lambda s, k: mem.pop((s, k), None))
    monkeypatch.setattr("app.secrets_store._keyring", lambda: fake)
    st = SecretStore(tmp_path)
    st.set("tiingo", {"key": "TIINGO-KEY-ABCDEF"})
    assert st.backend == "keyring" and st.get("tiingo")["key"] == "TIINGO-KEY-ABCDEF"
    assert not (tmp_path / "provider_secrets.json").exists()  # diskte düz metin yok


def test_redact_filter_and_error_messages(caplog):
    redact.register("TOPSECRET-VALUE-1")
    redact.install()
    with caplog.at_level(logging.INFO):
        logging.getLogger("bgd.test").info("istek token=TOPSECRET-VALUE-1 gitti")
    assert "TOPSECRET" not in caplog.text or "***" in caplog.text
    from app.exchanges.base import ExchangeError
    assert "TOPSECRET" not in str(ExchangeError("fx", "sunucu: TOPSECRET-VALUE-1"))


# ---------- API ----------
def test_list_never_returns_secrets_and_put_activates_provider(client, caplog):
    c, tmp, adapters = client
    caplog.set_level(logging.DEBUG)
    lst = c.get("/api/providers").json()
    ids = {p["id"] for p in lst}
    assert ids == {"oanda", "tiingo", "fxcm", "dukascopy", "pyth"}
    assert next(p for p in lst if p["id"] == "oanda")["configured"] is False
    assert all(p["license"]["redistribution"] and p["license"]["open_source"] for p in lst)  # lisanslar belgeli, kod≠veri lisansı
    r = c.put("/api/providers/oanda", json={"values": {"token": TOKEN, "env": "practice"}})
    assert r.status_code == 200 and TOKEN not in r.text
    o = next(p for p in r.json() if p["id"] == "oanda")
    assert o["configured"] and o["selected"] and o["active"] and o["status"]["enabled"] and o["secret_storage"] in ("file", "keyring")
    assert next(f for f in o["fields"] if f["name"] == "token") == {"name": "token", "label": "API token", "secret": True, "set": True, "required": True}
    assert adapters["fx"].status.provider == "OANDA"
    t = c.post("/api/providers/oanda/test").json()
    assert t["ok"] and t["price"] == pytest.approx(1.1001) and "latency_ms" in t and TOKEN not in json.dumps(t)
    assert TOKEN not in caplog.text and TOKEN not in c.get("/api/providers").text
    assert TOKEN not in (tmp / "provider_prefs.json").read_text()
    assert TOKEN not in (tmp / "bgd.sqlite3").read_bytes().decode("latin1")


def test_wrong_token_error_does_not_echo_secret(client):
    c, _, _ = client
    c.put("/api/providers/oanda", json={"values": {"token": "WRONG-TOKEN-0000000"}})
    t = c.post("/api/providers/oanda/test").json()
    assert not t["ok"] and "WRONG-TOKEN" not in t["detail"]  # sunucu başlığı yansıtsa da maskelenir


def test_delete_clears_and_disables(client):
    c, _, adapters = client
    c.put("/api/providers/oanda", json={"values": {"token": TOKEN}})
    r = c.delete("/api/providers/oanda").json()
    assert not next(p for p in r if p["id"] == "oanda")["configured"] and adapters["fx"].status.enabled is False


def test_unknown_provider_and_invalid_choice(client):
    c, _, _ = client
    assert c.put("/api/providers/nope", json={"values": {}}).status_code == 404
    assert c.put("/api/providers/oanda", json={"values": {"env": "evil"}}).status_code == 422


def test_non_loopback_client_rejected(tmp_path):
    app = create_app(base_settings(tmp_path), {})
    with TestClient(app, client=("203.0.113.9", 5555)) as c:
        assert c.get("/api/providers").status_code == 403
        assert c.put("/api/providers/oanda", json={"values": {"token": TOKEN}}).status_code == 403


def test_foreign_origin_cannot_change_providers(client):
    c, _, _ = client
    r = c.put("/api/providers/oanda", json={"values": {"token": TOKEN}}, headers={"Origin": "https://evil.example"})
    assert r.status_code == 403


def test_providers_are_independent(client):
    c, _, adapters = client
    c.put("/api/providers/oanda", json={"values": {"token": TOKEN}})
    import asyncio
    # FXCM köprüsü kapalı/ulaşılamaz: bu yalnızca fxcm'i etkiler
    with pytest.raises(Exception):
        asyncio.run(adapters["fxcm"].fetch_candles("EURUSD", "1h"))
    assert c.post("/api/providers/oanda/test").json()["ok"]  # OANDA etkilenmedi
    assert {"binance", "coinbase", "fx", "fxcm", "dukascopy"} <= set(adapters)
    # bir sağlayıcıyı silmek diğerlerinin durumunu bozmaz
    st_before = adapters["dukascopy"].status.as_dict()
    c.delete("/api/providers/oanda")
    assert adapters["dukascopy"].status.as_dict() == st_before


def test_no_secrets_committed_in_repo():
    root = Path(__file__).resolve().parents[2]
    pats = [re.compile(r"OANDA_API_TOKEN[ \t]*=[ \t]*\S+"), re.compile(r"TIINGO_API_KEY[ \t]*=[ \t]*\S+"), re.compile(r"\b[0-9a-f]{32}-[0-9a-f]{32}\b"),
            re.compile(r"TELEGRAM_BOT_TOKEN[ \t]*=[ \t]*\d+:\S+")]
    skip = {"node_modules", ".venv", "data", "dist", "release", "__pycache__", ".git", ".pytest_cache"}
    hits = []
    for p in root.rglob("*"):
        if p.is_file() and not (set(p.relative_to(root).parts) & skip) and p.suffix in (".py", ".ts", ".tsx", ".md", ".json", ".cjs", ".mjs", ".example", ".txt", ".java", ".xml") and p.name != "test_providers.py":
            t = p.read_text("utf-8", "ignore")
            hits += [str(p.relative_to(root)) for pt in pats if pt.search(t)]
    assert not hits, hits
    gi = (root / ".gitignore").read_text()
    assert ".env" in gi and "data/" in gi
