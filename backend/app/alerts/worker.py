# SPDX-License-Identifier: Apache-2.0
"""Başsız (arayüzsüz, HTTP'siz) alarm işçisi. Bulut/sunucu çalıştırması için:  python -m app.alerts.worker

Aynı motoru (AlertEngine) ve aynı SQLite deposunu kullanır; alarmlar veritabanından okunur, Telegram'a gönderilir.
Alarm eklemek/değiştirmek için ya veritabanı dosyası (BGD_DATA_DIR/bgd.sqlite3) yerelden kopyalanır ya da
tam backend (uvicorn) çalıştırılır. İşçi, depodaki değişiklikleri RELOAD_SECONDS aralığıyla yeniden okur.
"""
from __future__ import annotations

import asyncio
import logging
import signal

import httpx

from app.alerts.engine import AlertEngine
from app.alerts.notifier import TelegramNotifier
from app.alerts.store import AlertStore
from app.config import Settings
from app.main import build_adapters
from app.websocket.hub import Hub

RELOAD_SECONDS = 30
log = logging.getLogger("bgd.worker")


async def run(settings: Settings, stop: asyncio.Event) -> None:
    async with httpx.AsyncClient(headers={"User-Agent": "bgd-terminal-worker/0.7"}) as http:
        adapters = build_adapters(http)
        hub = Hub(adapters)
        store = AlertStore(settings.data_dir / "bgd.sqlite3")
        notifier = TelegramNotifier(http, settings.telegram_token, lambda: store.get_setting("telegram_chat_id") or settings.telegram_chat_id)
        if not notifier.token_configured or not notifier.chat_id():
            log.warning("Telegram ayarlı değil (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID): bildirimler gönderilemez")
        engine = AlertEngine(hub, adapters, store, notifier)
        await engine.start()
        log.info("Alarm işçisi çalışıyor; %d alarm", len(store.list_alerts()))
        try:
            while not stop.is_set():
                try:
                    await asyncio.wait_for(stop.wait(), RELOAD_SECONDS)
                except asyncio.TimeoutError:
                    await engine.reload()  # dışarıdan değişen alarmları al
        finally:
            await engine.stop()
            for ad in adapters.values():
                await ad.shutdown()
            store.close()


def main() -> None:
    settings = Settings.from_env()
    logging.basicConfig(level=settings.log_level, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

    async def runner() -> None:
        stop = asyncio.Event()
        loop = asyncio.get_running_loop()
        for sig in (signal.SIGINT, signal.SIGTERM):
            try:
                loop.add_signal_handler(sig, stop.set)
            except NotImplementedError:  # Windows
                pass
        await run(settings, stop)

    asyncio.run(runner())


if __name__ == "__main__":
    main()
