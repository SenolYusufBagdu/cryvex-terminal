# SPDX-License-Identifier: Apache-2.0
"""Ortam yapılandırması. Gizli bilgiler yalnızca .env / ortam değişkenlerinden okunur."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[2]
load_dotenv(PROJECT_ROOT / ".env")

_LOOPBACK = {"127.0.0.1", "localhost", "::1"}

# Electron'un dosyadan yüklenen sayfası "null" veya "file://" origin'i gönderebilir;
# geliştirme modunda Vite http://127.0.0.1:5173 kullanır.
_DEFAULT_ORIGINS = "http://127.0.0.1:5173,http://localhost:5173,null,file://"


@dataclass(frozen=True)
class Settings:
    host: str
    port: int
    allowed_origins: tuple[str, ...]
    log_level: str
    data_dir: Path
    telegram_token: str | None
    telegram_chat_id: str | None
    # --- FX (Forex) sağlayıcı yapılandırması: anahtarlar yalnızca .env'den ---
    env: str = "development"  # development | production
    fx_provider: str | None = None  # oanda | tiingo | None (otomatik: anahtarı olan)
    fx_license_ack: bool = False  # ticari yeniden dağıtım lisansı alındı mı (production'da zorunlu)
    oanda_token: str | None = None
    oanda_account_id: str | None = None
    oanda_env: str = "practice"  # practice | live
    tiingo_key: str | None = None
    # FXCM / Dukascopy köprüleri (yan süreçler; kimlik bilgileri yalnızca köprünün ortamındadır)
    fxcm_bridge_url: str = "http://127.0.0.1:8791"
    dukascopy_bridge_url: str = "http://127.0.0.1:8792"
    fxcm_license_ack: bool = False
    dukascopy_license_ack: bool = False
    # Pyth Network (bağımsız sağlayıcı): Hermes 26 Ağu 2026'dan beri API anahtarı ister; anahtar yalnızca yerelde saklanır
    pyth_key: str | None = None
    pyth_history_key: str | None = None  # boşsa pyth_key kullanılır
    pyth_hermes_url: str = "https://hermes.pyth.network"
    pyth_history_url: str = "https://pyth.dourolabs.app/v1"
    pyth_channel: str = "fixed_rate@200ms"

    @staticmethod
    def from_env() -> "Settings":
        host = os.environ.get("BACKEND_HOST", "127.0.0.1")
        if host not in _LOOPBACK:
            # Güvenlik: backend yalnızca yerel makineden erişilebilir olmalı.
            raise RuntimeError(
                f"BACKEND_HOST={host!r} geçersiz: yalnızca loopback adreslerine (127.0.0.1/localhost) izin verilir."
            )
        origins = os.environ.get("BACKEND_ALLOWED_ORIGINS", _DEFAULT_ORIGINS)
        return Settings(
            host=host,
            port=int(os.environ.get("BACKEND_PORT", "8000")),
            allowed_origins=tuple(o.strip() for o in origins.split(",") if o.strip()),
            log_level=os.environ.get("BACKEND_LOG_LEVEL", "INFO").upper(),
            data_dir=Path(os.environ.get("BGD_DATA_DIR") or PROJECT_ROOT / "data"),
            telegram_token=os.environ.get("TELEGRAM_BOT_TOKEN") or None,
            telegram_chat_id=os.environ.get("TELEGRAM_CHAT_ID") or None,
            env=os.environ.get("BGD_ENV", "development").strip().lower(),
            fx_provider=(os.environ.get("BGD_FX_PROVIDER") or "").strip().lower() or None,
            fx_license_ack=os.environ.get("BGD_FX_LICENSE_ACK", "").strip().lower() in ("1", "true", "yes"),
            oanda_token=os.environ.get("OANDA_API_TOKEN") or None,
            oanda_account_id=os.environ.get("OANDA_ACCOUNT_ID") or None,
            oanda_env=os.environ.get("OANDA_ENV", "practice").strip().lower(),
            tiingo_key=os.environ.get("TIINGO_API_KEY") or None,
            fxcm_bridge_url=os.environ.get("FXCM_BRIDGE_URL") or "http://127.0.0.1:8791",
            dukascopy_bridge_url=os.environ.get("DUKASCOPY_BRIDGE_URL") or "http://127.0.0.1:8792",
            fxcm_license_ack=os.environ.get("BGD_FXCM_LICENSE_ACK", "").strip().lower() in ("1", "true", "yes"),
            dukascopy_license_ack=os.environ.get("BGD_DUKASCOPY_LICENSE_ACK", "").strip().lower() in ("1", "true", "yes"),
            pyth_key=os.environ.get("PYTH_API_KEY") or None,
            pyth_history_key=os.environ.get("PYTH_HISTORY_API_KEY") or None,
            pyth_hermes_url=(os.environ.get("PYTH_HERMES_URL") or "https://hermes.pyth.network").rstrip("/"),
            pyth_history_url=(os.environ.get("PYTH_HISTORY_URL") or "https://pyth.dourolabs.app/v1").rstrip("/"),
            pyth_channel=os.environ.get("PYTH_CHANNEL") or "fixed_rate@200ms",
        )
