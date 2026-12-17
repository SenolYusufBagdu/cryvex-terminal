# SPDX-License-Identifier: Apache-2.0
"""Çalışma alanları, çizimler ve oturum anlık görüntüsü API'si. Yalnızca loopback (masaüstü uygulaması)."""
from __future__ import annotations

import re
import secrets
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from app.database.userdata import UserData, UserDataError

router = APIRouter(prefix="/api")
_LOCAL = {"127.0.0.1", "::1", "localhost", "testclient"}
ID_RE = re.compile(r"^[A-Za-z0-9_-]{3,40}$")
MAX_BLOB = 1_500_000  # bayt; tek çalışma alanı / oturum belgesi sınırı


def _db(r: Request) -> UserData:
    if (r.client.host if r.client else None) not in _LOCAL:
        raise HTTPException(403, "Kullanıcı verisine yalnızca yerel makineden erişilir")
    return r.app.state.userdata


def _wrap(exc: UserDataError) -> HTTPException:
    return HTTPException(422, str(exc))


def _size(obj: Any) -> None:
    import json
    if len(json.dumps(obj)) > MAX_BLOB:
        raise HTTPException(413, "Veri çok büyük")


class WorkspaceIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    data: dict[str, Any] = Field(default_factory=dict)


@router.get("/workspaces")
async def list_workspaces(request: Request) -> list[dict[str, Any]]:
    return _db(request).list_workspaces()


@router.post("/workspaces")
async def create_workspace(body: WorkspaceIn, request: Request) -> dict[str, Any]:
    _size(body.data)
    try:
        return _db(request).upsert_workspace("ws-" + secrets.token_hex(6), body.name, body.data)
    except UserDataError as exc:
        raise _wrap(exc) from exc


@router.put("/workspaces/{wid}")
async def update_workspace(wid: str, body: WorkspaceIn, request: Request) -> dict[str, Any]:
    if not ID_RE.match(wid):
        raise HTTPException(422, "Geçersiz kimlik")
    _size(body.data)
    try:
        return _db(request).upsert_workspace(wid, body.name, body.data)
    except UserDataError as exc:
        raise _wrap(exc) from exc


@router.delete("/workspaces/{wid}")
async def delete_workspace(wid: str, request: Request) -> dict[str, bool]:
    if not _db(request).delete_workspace(wid):
        raise HTTPException(404, "Çalışma alanı bulunamadı")
    return {"ok": True}


@router.post("/workspaces/{wid}/duplicate")
async def duplicate_workspace(wid: str, request: Request) -> dict[str, Any]:
    db = _db(request)
    src = db.get_workspace(wid)
    if not src:
        raise HTTPException(404, "Çalışma alanı bulunamadı")
    names = {w["name"].lower() for w in db.list_workspaces()}
    base, n = f"{src['name'][:30]} (kopya)", 1
    name = base
    while name.lower() in names:
        n += 1
        name = f"{base} {n}"
    try:
        return db.upsert_workspace("ws-" + secrets.token_hex(6), name, src["data"])
    except UserDataError as exc:
        raise _wrap(exc) from exc


class DefaultIn(BaseModel):
    id: str | None = None


@router.put("/workspaces-default")
async def set_default(body: DefaultIn, request: Request) -> dict[str, bool]:
    try:
        _db(request).set_default(body.id)
    except UserDataError as exc:
        raise HTTPException(404, str(exc)) from exc
    return {"ok": True}


@router.get("/drawings")
async def all_drawings(request: Request) -> dict[str, list[dict[str, Any]]]:
    return _db(request).drawings()


@router.put("/drawings")
async def replace_drawings(scope: str, body: list[dict[str, Any]], request: Request) -> dict[str, int]:
    if not scope or len(scope) > 60:
        raise HTTPException(422, "Geçersiz kapsam")
    _size(body)
    try:
        return {"count": _db(request).replace_scope(scope, body)}
    except UserDataError as exc:
        raise _wrap(exc) from exc


@router.get("/state/{key}")
async def get_state(key: str, request: Request) -> dict[str, Any]:
    try:
        r = _db(request).kv_get(key)
    except UserDataError as exc:
        raise HTTPException(404, str(exc)) from exc
    return r or {"value": None, "updated": 0}


@router.put("/state/{key}")
async def put_state(key: str, body: dict[str, Any], request: Request) -> dict[str, bool]:
    _size(body)
    try:
        _db(request).kv_set(key, body.get("value"))
    except UserDataError as exc:
        raise HTTPException(404, str(exc)) from exc
    return {"ok": True}
