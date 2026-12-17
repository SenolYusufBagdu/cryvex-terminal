# SPDX-License-Identifier: Apache-2.0
"""Alarm REST uç noktaları. Doğrulama hataları 422 ile açıklayıcı döner; hiçbir hata gizlenmez."""
from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, Field

from app.alerts.conditions import CONDITIONS
from app.alerts.engine import AlertEngine
from app.alerts.models import Alert, AlertIn, HistoryEntry
from app import redact
from app.alerts.notifier import TelegramNotifier
from app.alerts.store import AlertStore
from app.alerts.timeframes import TIMEFRAMES

router = APIRouter(prefix="/api")


def _store(r: Request) -> AlertStore:
    return r.app.state.alert_store


def _engine(r: Request) -> AlertEngine:
    return r.app.state.alert_engine


def _tg(r: Request) -> TelegramNotifier:
    return r.app.state.telegram


class AlertOut(Alert):
    runtime: dict[str, Any] = {}
    description: str = ""


def _out(r: Request, a: Alert) -> AlertOut:
    d = CONDITIONS[a.condition]
    data = a.model_dump()
    data.pop("state", None)
    return AlertOut(**data, state={}, runtime=_engine(r).runtime_info(a.id), description=d.describe(d.params.model_validate(a.params)))


@router.get("/alerts/meta")
async def meta() -> dict[str, Any]:
    return {
        "timeframes": list(TIMEFRAMES),
        "conditions": [{"type": d.type, "label": d.label, "group": d.group, "kind": d.kind, "timeframes": d.timeframes,
                        "defaults": d.params().model_dump() if _all_default(d.params) else None}
                       for d in CONDITIONS.values()],
    }


def _all_default(model: type[BaseModel]) -> bool:
    try:
        model()
        return True
    except Exception:
        return False


@router.get("/alerts")
async def list_alerts(request: Request) -> list[AlertOut]:
    return [_out(request, a) for a in _store(request).list_alerts()]


@router.post("/alerts", status_code=201)
async def create_alert(request: Request, body: AlertIn) -> AlertOut:
    a = _store(request).create_alert(body)
    await _engine(request).reload()
    return _out(request, a)


@router.get("/alerts/history")
async def history(request: Request, limit: Annotated[int, Query(ge=1, le=1000)] = 200, alert_id: str | None = None) -> list[HistoryEntry]:
    return _store(request).list_history(limit, alert_id)


@router.delete("/alerts/history")
async def clear_history(request: Request) -> dict[str, int]:
    return {"deleted": _store(request).clear_history()}


@router.get("/alerts/{alert_id}")
async def get_alert(request: Request, alert_id: str) -> AlertOut:
    a = _store(request).get_alert(alert_id)
    if a is None:
        raise HTTPException(404, "Alarm bulunamadı")
    return _out(request, a)


@router.put("/alerts/{alert_id}")
async def update_alert(request: Request, alert_id: str, body: AlertIn) -> AlertOut:
    a = _store(request).update_alert(alert_id, body)
    if a is None:
        raise HTTPException(404, "Alarm bulunamadı")
    await _engine(request).reload()
    return _out(request, a)


class ActiveBody(BaseModel):
    active: bool


@router.post("/alerts/{alert_id}/active")
async def set_active(request: Request, alert_id: str, body: ActiveBody) -> AlertOut:
    a = _store(request).set_active(alert_id, body.active)
    if a is None:
        raise HTTPException(404, "Alarm bulunamadı")
    await _engine(request).reload()
    return _out(request, a)


@router.delete("/alerts/{alert_id}")
async def delete_alert(request: Request, alert_id: str) -> dict[str, bool]:
    if not _store(request).delete_alert(alert_id):
        raise HTTPException(404, "Alarm bulunamadı")
    await _engine(request).reload()
    return {"deleted": True}


# ---------------------------------------------------------------- Telegram
@router.get("/telegram/status")
async def telegram_status(request: Request) -> dict[str, Any]:
    tg = _tg(request)
    stored = bool(request.app.state.providers.store.get("telegram").get("token"))
    out: dict[str, Any] = {"token_configured": tg.token_configured, "token_source": "ayarlar" if stored else ("env" if tg.token_configured else None),
                           "secret_storage": request.app.state.providers.store.backend, "chat_id": tg.chat_id(),
                           "chat_id_source": "ayarlar" if _store(request).get_setting("telegram_chat_id") else ("env" if tg.chat_id() else None),
                           "bot": None, "error": None}
    if tg.token_configured:
        try:
            info = await tg.bot_info()
            out["bot"] = {"username": info.get("username"), "name": info.get("first_name")}
        except RuntimeError as exc:
            out["error"] = str(exc)
    return out


@router.post("/telegram/test")
async def telegram_test(request: Request) -> dict[str, Any]:
    res = await _tg(request).send("✅ CRYVEX TERMINAL test mesajı: Telegram bildirimi çalışıyor.")
    if res.status != "sent":
        raise HTTPException(502 if res.status == "failed" else 409, res.error or "Gönderilemedi")
    return {"status": "sent"}


class ChatIdBody(BaseModel):
    chat_id: str | None = Field(default=None, max_length=64, pattern=r"^(-?\d{1,20}|@[A-Za-z0-9_]{4,64})?$")


_LOCAL = {"127.0.0.1", "::1", "localhost", "testclient"}
TOKEN_RE = r"^\d{5,12}:[A-Za-z0-9_-]{30,60}$"


class TokenBody(BaseModel):
    token: str = Field(max_length=128, pattern=TOKEN_RE)


def _local_only(request: Request) -> None:
    if (request.client.host if request.client else None) not in _LOCAL:
        raise HTTPException(403, "Telegram anahtarı yalnızca yerel makineden değiştirilebilir")


@router.put("/telegram/token")
async def set_token(request: Request, body: TokenBody) -> dict[str, Any]:
    """Bot token'ı arayüzden girilir ve YALNIZCA yerelde saklanır (anahtar zinciri / 0600 dosya); geri döndürülmez, loglanmaz.
    Kaydedilmeden önce Telegram'a (getMe) doğrulatılır: geçersiz token saklanmaz."""
    _local_only(request)
    sec = request.app.state.providers.store
    old = sec.get("telegram")
    redact.register(body.token)
    sec.set("telegram", {"token": body.token})
    try:
        info = await _tg(request).bot_info()
    except RuntimeError as exc:
        if old.get("token"):
            sec.set("telegram", {"token": old["token"]})
        else:
            sec.delete("telegram")
        redact.unregister(body.token)
        raise HTTPException(422, f"Token doğrulanamadı, kaydedilmedi: {exc}") from exc
    return {"saved": True, "bot": {"username": info.get("username"), "name": info.get("first_name")}}


@router.delete("/telegram/token")
async def delete_token(request: Request) -> dict[str, bool]:
    _local_only(request)
    request.app.state.providers.store.delete("telegram")
    return {"deleted": True}


@router.put("/telegram/chat-id")
async def set_chat_id(request: Request, body: ChatIdBody) -> dict[str, Any]:
    """Chat ID gizli değildir; arayüzden kaydedilir ve .env'deki değerin önüne geçer. Token ASLA arayüzden alınmaz."""
    _store(request).set_setting("telegram_chat_id", (body.chat_id or "").strip() or None)
    return {"chat_id": _tg(request).chat_id()}


@router.get("/telegram/discover")
async def telegram_discover(request: Request) -> list[dict[str, Any]]:
    try:
        return await _tg(request).discover_chats()
    except RuntimeError as exc:
        raise HTTPException(502, str(exc)) from exc
