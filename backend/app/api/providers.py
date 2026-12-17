# SPDX-License-Identifier: Apache-2.0
"""Yerel sağlayıcı ayarları. Yalnızca loopback istemcilerden (masaüstü uygulaması) erişilir; sırlar yazma-yalnızdır, geri dönmez."""
from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from app.providers import REGISTRY, ProviderManager

router = APIRouter(prefix="/api/providers")
_LOCAL = {"127.0.0.1", "::1", "localhost", "testclient"}


def _mgr(r: Request) -> ProviderManager:
    if (r.client.host if r.client else None) not in _LOCAL:
        raise HTTPException(403, "Sağlayıcı ayarlarına yalnızca yerel makineden erişilir")
    return r.app.state.providers


class ConfigIn(BaseModel):
    values: dict[str, str] = Field(default_factory=dict, max_length=8)
    select: bool | None = None


def _known(pid: str) -> None:
    if pid not in REGISTRY:
        raise HTTPException(404, f"Bilinmeyen sağlayıcı: {pid}")


@router.get("")
async def list_providers(request: Request) -> list[dict[str, Any]]:
    return _mgr(request).describe(request.app.state.adapters)


@router.put("/{pid}")
async def configure(pid: str, body: ConfigIn, request: Request) -> list[dict[str, Any]]:
    _known(pid)
    m = _mgr(request)
    try:
        await m.configure(request.app.state.adapters, pid, {k: v[:512] for k, v in body.values.items()}, body.select)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return m.describe(request.app.state.adapters)


@router.delete("/{pid}")
async def clear(pid: str, request: Request) -> list[dict[str, Any]]:
    _known(pid)
    m = _mgr(request)
    await m.clear(request.app.state.adapters, pid)
    return m.describe(request.app.state.adapters)


@router.post("/{pid}/test")
async def test(pid: str, request: Request) -> dict[str, Any]:
    _known(pid)
    return await _mgr(request).test(request.app.state.adapters, pid)
