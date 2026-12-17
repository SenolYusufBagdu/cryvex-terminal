"""Çalışma alanı / çizim / oturum deposu (gerçek SQLite; borsa verisi gerekmez) + migration + loopback."""
import dataclasses
import sqlite3

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.database.migrations import migrate
from app.database.userdata import MIGRATIONS, UserData, UserDataError
from app.main import build_adapters, create_app


def test_migration_is_idempotent_and_keeps_data(tmp_path):
    p = tmp_path / "u.sqlite3"
    a = UserData(p)
    a.upsert_workspace("ws-aaa", "Scalp", {"x": 1})
    a.close()
    b = UserData(p)  # yeniden açma: migration tekrar çalışmaz, veri durur
    assert b.version == len(MIGRATIONS) and b.get_workspace("ws-aaa")["data"] == {"x": 1}
    db = sqlite3.connect(":memory:")
    assert migrate(db, ["CREATE TABLE a(x)", "CREATE TABLE b(y)"]) == 2
    assert migrate(db, ["CREATE TABLE a(x)", "CREATE TABLE b(y)", "CREATE TABLE c(z)"]) == 3  # yalnızca yeni adım


def test_workspace_crud_unique_names_default():
    u = UserData(":memory:")
    u.upsert_workspace("ws-1", "Scalp", {})
    u.upsert_workspace("ws-2", "Swing", {})
    with pytest.raises(UserDataError):
        u.upsert_workspace("ws-3", "scalp", {})  # büyük/küçük harf duyarsız benzersiz
    u.upsert_workspace("ws-2", "Swing 2", {"k": "v"})
    u.set_default("ws-2")
    assert [w["is_default"] for w in u.list_workspaces()] == [False, True]
    u.set_default("ws-1")
    assert [w["is_default"] for w in u.list_workspaces()] == [True, False]
    assert u.delete_workspace("ws-1") and not u.delete_workspace("ws-1")


def d(i, p=1.0):
    return {"id": i, "tool": "horizontal", "points": [{"time": 1, "price": p}]}


def test_drawings_replace_scope_isolated_and_validated():
    u = UserData(":memory:")
    u.replace_scope("binance|BTCUSDT", [d("a"), d("b")])
    u.replace_scope("fx|EURUSD", [d("c")])
    u.replace_scope("binance|BTCUSDT", [d("a", 2.0)])  # b silindi, a güncellendi
    got = u.drawings()
    assert [x["id"] for x in got["binance|BTCUSDT"]] == ["a"] and got["binance|BTCUSDT"][0]["points"][0]["price"] == 2.0
    assert [x["id"] for x in got["fx|EURUSD"]] == ["c"]
    with pytest.raises(UserDataError):
        u.replace_scope("fx|EURUSD", [d("a")])  # başka kapsamın kimliği
    with pytest.raises(UserDataError):
        u.replace_scope("x", [d("z"), d("z")])
    with pytest.raises(UserDataError):
        u.replace_scope("x", [{"tool": "no-id"}])


@pytest.fixture()
def client(tmp_path):
    s = dataclasses.replace(Settings.from_env(), data_dir=tmp_path)
    http = httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(503)))
    with TestClient(create_app(s, build_adapters(http, settings=s))) as c:
        yield c, tmp_path


def test_api_workspace_flow_and_persistence_across_restart(client):
    c, tmp = client
    w = c.post("/api/workspaces", json={"name": "Intraday", "data": {"keys": {"bgd.prefs.v2": "{}"}}}).json()
    assert c.post("/api/workspaces", json={"name": "intraday"}).status_code == 422
    dup = c.post(f"/api/workspaces/{w['id']}/duplicate").json()
    assert dup["name"] == "Intraday (kopya)" and dup["data"] == w["data"] and dup["id"] != w["id"]
    assert c.put("/api/workspaces-default", json={"id": w["id"]}).status_code == 200
    assert c.put(f"/api/workspaces/{dup['id']}", json={"name": "Macro", "data": {}}).json()["name"] == "Macro"
    assert c.put("/api/workspaces/../x", json={"name": "x"}).status_code in (404, 405, 422)
    assert c.put("/api/workspaces/a!b", json={"name": "x"}).status_code == 422
    assert c.put("/api/drawings", params={"scope": "fx|EURUSD"}, json=[d("a")]).json() == {"count": 1}
    assert c.put("/api/state/session", json={"value": {"keys": {"a": "b"}}}).status_code == 200
    assert c.put("/api/state/evil", json={"value": 1}).status_code == 404
    assert c.delete(f"/api/workspaces/{dup['id']}").status_code == 200 and c.delete(f"/api/workspaces/{dup['id']}").status_code == 404
    # uygulamayı yeniden başlat: veri aynı klasörden gelir
    s = dataclasses.replace(Settings.from_env(), data_dir=tmp)
    http = httpx.AsyncClient(transport=httpx.MockTransport(lambda r: httpx.Response(503)))
    with TestClient(create_app(s, build_adapters(http, settings=s))) as c2:
        ws = c2.get("/api/workspaces").json()
        assert [x["name"] for x in ws] == ["Intraday"] and ws[0]["is_default"] is True
        assert c2.get("/api/drawings").json()["fx|EURUSD"][0]["id"] == "a"
        assert c2.get("/api/state/session").json()["value"] == {"keys": {"a": "b"}}


def test_not_loopback_rejected(client):
    c, _ = client
    r = c.get("/api/workspaces", headers={}, extensions=None)
    assert r.status_code == 200
    from starlette.requests import Request
    from app.api.userdata import _db
    scope = {"type": "http", "client": ("10.1.2.3", 5), "app": c.app, "headers": [], "method": "GET", "path": "/"}
    with pytest.raises(Exception) as e:
        _db(Request(scope))
    assert "403" in str(e.value) or "yerel" in str(e.value)
