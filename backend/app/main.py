# SPDX-License-Identifier: Apache-2.0
"""CRYVEX TERMINAL backend (FastAPI). Yalnızca loopback üzerinde dinler."""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator, Callable

import httpx
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from app.alerts.engine import AlertEngine
from app.alerts.notifier import TelegramNotifier
from app.alerts.store import AlertStore
from app.api.alerts import router as alerts_router
from app.api.routes import router
from app.config import Settings
from app.database.candle_cache import CandleCache
from app.exchanges.base import ExchangeAdapter
from app.exchanges.binance import BinanceAdapter
from app.exchanges.coinbase import CoinbaseAdapter
from app.exchanges.pyth import PythAdapter
from app.logs import LogManager
from app.api.logs import router as logs_router
from app import redact
from app.api.providers import router as providers_router
from app.api.userdata import router as userdata_router
from app.database.userdata import UserData
from app.providers import ProviderManager
from app.secrets_store import SecretStore
from app.exchanges.fx import FxAdapter, resolve_bridge, resolve_provider
from app.exchanges.ratelimit import AsyncRateLimiter
from app.websocket.hub import Hub
from app.connections import ConnectionMonitor

log = logging.getLogger("bgd")


def build_adapters(http: httpx.AsyncClient, connect: Callable[..., Any] | None = None,
                   settings: Settings | None = None) -> dict[str, ExchangeAdapter]:
    settings = settings or Settings.from_env()
    provider, fx_status = resolve_provider(settings)
    bridges = {k: resolve_bridge(k, settings) for k in ("fxcm", "dukascopy")}
    return {
        # Binance: IP başına dakikada 6000 ağırlık; yarısı (50/sn) kullanılır.
        "binance": BinanceAdapter(http, AsyncRateLimiter(rate=50, burst=100), connect=connect),
        # Coinbase: herkese açık uç noktalar 10 istek/sn (burst 15); 8/sn kullanılır.
        "coinbase": CoinbaseAdapter(http, AsyncRateLimiter(rate=8, burst=12), connect=connect),
        # FX: OANDA v20 (120 istek/sn) veya Tiingo; muhafazakâr 20/sn. Anahtar/lisans yoksa adaptör veri vermez (açık hata).
        "fx": FxAdapter(http, AsyncRateLimiter(rate=20, burst=30), provider=provider, status=fx_status, connect=connect),
        # FXCM / Dukascopy: ayrı adaptörler (veriler hiçbir zaman birleştirilmez); resmî SDK köprüsüne loopback HTTP ile bağlanır.
        # Pyth Network: bağımsız sağlayıcı (Hermes yoklaması); anahtar yoksa kapalı, nedeni durumda yazar.
        "pyth": PythAdapter(http, AsyncRateLimiter(rate=10, burst=20), key=settings.pyth_key, history_key=settings.pyth_history_key,
                            hermes_url=settings.pyth_hermes_url, history_url=settings.pyth_history_url, channel=settings.pyth_channel, connect=connect),
        **{k: FxAdapter(http, AsyncRateLimiter(rate=20, burst=30), provider=p, status=st, name=k, connect=connect) for k, (p, st) in bridges.items()},
    }


def create_app(settings: Settings | None = None, adapters: dict[str, ExchangeAdapter] | None = None,
               alert_store: AlertStore | None = None, telegram_http: httpx.AsyncClient | None = None) -> FastAPI:
    settings = settings or Settings.from_env()
    logging.basicConfig(level=settings.log_level, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        http = httpx.AsyncClient(headers={"User-Agent": "bgd-terminal/0.3"})
        # Yerel sır deposu (anahtar zinciri veya 0600 dosya); depo > .env önceliğiyle etkin ayarlar. Merkezi sunucu yok.
        app.state.providers = ProviderManager(settings, SecretStore(settings.data_dir))
        redact.register(settings.oanda_token, settings.tiingo_key, settings.telegram_token, settings.pyth_key, settings.pyth_history_key)
        redact.install()
        app.state.logs = LogManager(settings.data_dir)
        app.state.logs.start()
        log.info("CRYVEX TERMINAL backend başladı")
        app.state.adapters = adapters or build_adapters(http, settings=app.state.providers.effective())
        app.state.hub = Hub(app.state.adapters)
        app.state.monitor = ConnectionMonitor()
        app.state.hub.monitor = app.state.monitor
        store = alert_store or AlertStore(settings.data_dir / "bgd.sqlite3")
        app.state.alert_store = store
        app.state.userdata = UserData(settings.data_dir / "userdata.sqlite3")
        app.state.candle_cache = CandleCache(settings.data_dir / "history.sqlite3")
        app.state.candle_cache.prune()
        sec = app.state.providers.store
        def tg_token() -> str | None:  # uygulama ayarı (yerel sır deposu) > .env
            return sec.get("telegram").get("token") or settings.telegram_token
        redact.register(tg_token())
        app.state.telegram = TelegramNotifier(
            telegram_http or http, tg_token,
            lambda: store.get_setting("telegram_chat_id") or settings.telegram_chat_id)
        app.state.alert_engine = AlertEngine(app.state.hub, app.state.adapters, store, app.state.telegram)
        await app.state.alert_engine.start()
        try:
            yield
        finally:
            await app.state.alert_engine.stop()
            store.close()
            app.state.candle_cache.close()
            app.state.userdata.close()
            for ad in app.state.adapters.values():
                await ad.shutdown()
            await http.aclose()
            app.state.logs.stop()

    app = FastAPI(title="CRYVEX TERMINAL", version="0.7.0", lifespan=lifespan)
    app.add_middleware(CORSMiddleware, allow_origins=list(settings.allowed_origins), allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["*"])
    app.include_router(router)
    app.include_router(alerts_router)
    app.include_router(providers_router)
    app.include_router(userdata_router)
    app.include_router(logs_router)

    @app.middleware("http")
    async def origin_guard(request, call_next):  # type: ignore[no-untyped-def]
        # Değiştiren isteklerde (POST/PUT/DELETE) yabancı site kaynaklı çağrıları reddet (CSRF).
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            origin = request.headers.get("origin")
            if origin is not None and origin not in settings.allowed_origins:
                from fastapi.responses import JSONResponse
                return JSONResponse({"detail": "İzinsiz origin"}, status_code=403)
        return await call_next(request)

    @app.websocket("/ws")
    async def ws_endpoint(ws: WebSocket) -> None:
        # Tarayıcı kaynaklı bağlantılar yalnızca izinli origin'lerden kabul edilir.
        origin = ws.headers.get("origin")
        if origin is not None and origin not in settings.allowed_origins:
            await ws.close(code=1008)
            return
        await ws.accept()
        hub: Hub = ws.app.state.hub
        client = hub.new_client()

        async def pump() -> None:
            while True:
                await ws.send_json(await client.queue.get())

        import asyncio

        sender = asyncio.create_task(pump())
        try:
            while True:
                try:
                    data = await ws.receive_json()
                except ValueError:
                    client.put({"type": "error", "message": "Geçersiz JSON"})
                    continue
                await hub.handle(client, data)
        except WebSocketDisconnect:
            pass
        finally:
            sender.cancel()
            await hub.drop_client(client)

    return app
