# SPDX-License-Identifier: Apache-2.0
"""Yerel günlük API'si (yalnızca loopback). Dışa aktarma kullanıcı eylemidir; otomatik gönderim yoktur."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/logs")
_LOCAL = {"127.0.0.1", "::1", "localhost", "testclient"}


def _lm(r: Request):  # type: ignore[no-untyped-def]
    if (r.client.host if r.client else None) not in _LOCAL:
        raise HTTPException(403, "Günlüklere yalnızca yerel makineden erişilir")
    return r.app.state.logs


class ClientEntry(BaseModel):
    level: str = Field("ERROR", max_length=10)
    message: str = Field(..., max_length=4000)
    source: str = Field("ui", max_length=20)


class Settings(BaseModel):
    enabled: bool | None = None
    max_mb: int | None = None
    backups: int | None = None
    retention_days: int | None = None
    level: str | None = None


@router.get("")
async def info(request: Request) -> dict[str, Any]:
    return _lm(request).info()


@router.put("/settings")
async def settings(body: Settings, request: Request) -> dict[str, Any]:
    _lm(request).update(body.model_dump(exclude_none=True))
    return _lm(request).info()


@router.post("/client", status_code=204)
async def client(body: ClientEntry, request: Request) -> Response:
    _lm(request).client(body.level, body.message, body.source)
    return Response(status_code=204)


@router.get("/export")
async def export(request: Request) -> Response:
    data = _lm(request).export_zip()
    return Response(data, media_type="application/zip", headers={"Content-Disposition": 'attachment; filename="cryvex-logs.zip"'})


@router.delete("")
async def clear(request: Request) -> dict[str, int]:
    return {"deleted": _lm(request).clear()}
