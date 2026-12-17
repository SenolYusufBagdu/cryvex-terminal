# SPDX-License-Identifier: Apache-2.0
"""Yerel sağlayıcı yöneticisi: kimlik bilgileri, seçim, lisans bilgisi, bağlantı denemesi.
Merkezi sunucu yoktur: her kullanıcı kendi bilgisayarından kendi hesabıyla seçtiği sağlayıcıya bağlanır. Sağlayıcılar birbirinden bağımsızdır;
biri başarısız olunca diğerleri etkilenmez. Sırlar yanıtlarda ASLA dönmez (yalnızca "kayıtlı mı" bilgisi)."""
from __future__ import annotations

import dataclasses
import time
from dataclasses import dataclass, field
from typing import Any

from .config import Settings
from .exchanges.base import ExchangeAdapter, ExchangeError
from .exchanges.pyth import LICENSE_NOTE as PYTH_NOTE, PythAdapter
from .exchanges.fx import DUKASCOPY_NOTE, FXCM_NOTE, FxAdapter, resolve_bridge, resolve_provider
from .secrets_store import SecretStore


@dataclass(frozen=True)
class Field_:
    name: str
    label: str
    secret: bool
    required: bool = True
    choices: tuple[str, ...] = ()


@dataclass(frozen=True)
class License:
    personal: str
    open_source: str
    commercial: str
    redistribution: str
    verified: str  # neyin doğrulandığı / doğrulanmadığı
    url: str | None = None


@dataclass(frozen=True)
class ProviderDef:
    id: str  # oanda | tiingo | fxcm | dukascopy
    label: str
    adapter: str  # fx | fxcm | dukascopy
    fields: tuple[Field_, ...]
    license: License
    setup: str


REGISTRY: dict[str, ProviderDef] = {
    "oanda": ProviderDef("oanda", "OANDA (v20 REST)", "fx",
        (Field_("token", "API token", True), Field_("account_id", "Hesap no (opsiyonel)", False, False), Field_("env", "Ortam", False, False, ("practice", "live"))),
        License("Ücretsiz practice (demo) hesabıyla API; kendi hesabınızla kişisel kullanım.",
                "Uygulama kodunun açık kaynak olması OANDA verisini dağıtma hakkı vermez; her kullanıcı kendi hesabını kullanır.",
                "Ticari ürün için OANDA ile yazılı anlaşma gerekir (şartlar bu oturumda doğrulanmadı).",
                "Üçüncü kişilere veri dağıtımı izni YOK/doğrulanmadı.", "Şartlar resmî metinden doğrulanmadı.", "https://developer.oanda.com/"),
        "OANDA hesabı açın (practice yeterli) → Hesabım → API erişimi → token oluşturun. Token yalnızca bu bilgisayarda saklanır."),
    "tiingo": ProviderDef("tiingo", "Tiingo FX", "fx",
        (Field_("key", "API anahtarı", True),),
        License("Ücretsiz plan kişisel kullanım içindir.", "Kod lisansı veri lisansı değildir; her kullanıcı kendi anahtarını kullanır.",
                "Ticari kullanım/yeniden dağıtım için Tiingo ticari lisansı gerekir.", "Üçüncü kişilere dağıtım izni YOK (ticari lisans olmadan).",
                "Plan limitleri ve WebSocket izni doğrulanmadı.", "https://www.tiingo.com/"),
        "tiingo.com'da hesap açın → API → token. Anahtar yalnızca bu bilgisayarda saklanır."),
    "fxcm": ProviderDef("fxcm", "FXCM (ForexConnect köprüsü)", "fxcm",
        (Field_("bridge_url", "Köprü adresi (loopback)", False, False),),
        License("ForexConnect, FXCM hesabıyla (demo olabilir) kişisel kullanım için.", "Kod lisansı veri lisansı değildir.",
                "Ticari kullanım FXCM ile yazılı lisans gerektirir.", "Üçüncü kişilere gösterme/yeniden dağıtım için FXCM lisansı gerekir.",
                "SDK 2021'den beri güncellenmedi (Python 3.5–3.7); çalıştığı doğrulanmadı.", "https://github.com/fxcm/ForexConnectAPI"),
        "bridges/README.md: köprüyü kendi FXCM demo hesabınızla bu bilgisayarda çalıştırın (kimlik bilgisi köprünün ortamında kalır)."),
    "dukascopy": ProviderDef("dukascopy", "Dukascopy (JForex köprüsü)", "dukascopy",
        (Field_("bridge_url", "Köprü adresi (loopback)", False, False),),
        License("JForex demo hesabıyla kişisel, bilgi amaçlı kullanım.", "Kod lisansı veri lisansı değildir.",
                "Ticari kullanım için Dukascopy ile yazılı anlaşma gerekir.", "Şartlar §2.2: veri ve API erişimi üçüncü kişilere verilemez (anlaşma yoksa).",
                "§2.2 resmî Şartlar PDF'inden okundu; köprü çalıştırılmadı.", "https://www.dukascopy.com/europe/english/forex/api/jforex-api/"),
        "bridges/README.md: köprüyü kendi Dukascopy demo hesabınızla bu bilgisayarda çalıştırın."),
    "pyth": ProviderDef("pyth", "Pyth Network (Hermes + Pyth REST)", "pyth",
        (Field_("key", "API anahtarı (Hermes)", True), Field_("history_key", "Geçmiş API anahtarı (boşsa aynısı)", True, False),
         Field_("hermes_url", "Hermes adresi (opsiyonel)", False, False), Field_("channel", "Geçmiş kanalı (opsiyonel)", False, False)),
        License("Hermes 26 Ağu 2026'dan beri anahtar ister; Pyth'in duyurusuna göre API anahtarı ücretli plan (Starter/Pro) gerektirir; ücretsiz katman doğrulanmadı. Kendi anahtarınızla kişisel kullanım.",
                "Kod lisansı veri lisansı değildir; her kullanıcı kendi anahtarını kullanır (BGD merkezi sunucusu yok).",
                "Ticari kullanım için Pyth şartları/lisansı gerekir (bu oturumda doğrulanmadı).",
                "Üçüncü kişilere veri dağıtımı izni doğrulanmadı.", PYTH_NOTE.split(". ")[-1], "https://docs.pyth.network/price-feeds/core/upgrade/preparing"),
        "Pyth Terminal'de hesap açın → API anahtarı alın (ücretli plan gerekebilir). Anahtar yalnızca bu bilgisayarda saklanır. Geçmiş OHLC için Pyth REST anahtarı gerekir; yoksa yalnızca yerel canlı mumlar oluşur."),
}
FX_CHOICES = ("oanda", "tiingo")


def _license_dict(l: License) -> dict[str, Any]:
    return dataclasses.asdict(l)


class ProviderManager:
    def __init__(self, base: Settings, store: SecretStore) -> None:
        self._base = base
        self.store = store

    # ---- etkin ayarlar: depo > .env ----
    def effective(self) -> Settings:
        s, prefs = self._base, self.store.prefs()
        o, t = self.store.get("oanda"), self.store.get("tiingo")
        return dataclasses.replace(
            s,
            oanda_token=o.get("token") or s.oanda_token, oanda_account_id=o.get("account_id") or s.oanda_account_id,
            oanda_env=prefs.get("oanda_env") or s.oanda_env, tiingo_key=t.get("key") or s.tiingo_key,
            fx_provider=prefs.get("fx_provider") or s.fx_provider,
            fxcm_bridge_url=prefs.get("fxcm_bridge_url") or s.fxcm_bridge_url,
            dukascopy_bridge_url=prefs.get("dukascopy_bridge_url") or s.dukascopy_bridge_url,
            pyth_key=self.store.get("pyth").get("key") or s.pyth_key,
            pyth_history_key=self.store.get("pyth").get("history_key") or s.pyth_history_key,
            pyth_hermes_url=(prefs.get("pyth_hermes_url") or s.pyth_hermes_url).rstrip("/"),
            pyth_channel=prefs.get("pyth_channel") or s.pyth_channel,
        )

    def _resolve(self, adapter: str):  # type: ignore[no-untyped-def]
        eff = self.effective()
        return resolve_provider(eff) if adapter == "fx" else resolve_bridge(adapter, eff)

    async def apply(self, adapters: dict[str, ExchangeAdapter], adapter: str) -> None:
        ad = adapters.get(adapter)
        if isinstance(ad, PythAdapter):
            e = self.effective()
            await ad.reconfigure(e.pyth_key, e.pyth_history_key, e.pyth_hermes_url, e.pyth_history_url, e.pyth_channel)
            return
        if isinstance(ad, FxAdapter):
            prov, st = self._resolve(adapter)
            await ad.reconfigure(prov if st.enabled else (prov if adapter != "fx" else None), st)

    # ---- görünüm (sır içermez) ----
    def describe(self, adapters: dict[str, ExchangeAdapter]) -> list[dict[str, Any]]:
        eff, prefs = self.effective(), self.store.prefs()
        selected = eff.fx_provider
        out = []
        for d in REGISTRY.values():
            sec = self.store.get(d.id)
            env_set = {"oanda": bool(self._base.oanda_token), "tiingo": bool(self._base.tiingo_key)}.get(d.id, False)
            fields = []
            if d.id == "pyth":
                env_set = bool(self._base.pyth_key)
            for f in d.fields:
                if f.secret:
                    fields.append({"name": f.name, "label": f.label, "secret": True, "set": bool(sec.get(f.name)) or (env_set if f.name == "key" else False), "required": f.required})
                else:
                    cur = ({"hermes_url": eff.pyth_hermes_url, "channel": eff.pyth_channel}.get(f.name) if d.id == "pyth" else
                           {"env": eff.oanda_env, "bridge_url": eff.fxcm_bridge_url if d.id == "fxcm" else eff.dukascopy_bridge_url}.get(f.name) if f.name in ("env", "bridge_url") else sec.get(f.name))
                    fields.append({"name": f.name, "label": f.label, "secret": False, "value": cur, "required": f.required, "choices": list(f.choices)})
            ad = adapters.get(d.adapter)
            status = ad.status.as_dict() if isinstance(ad, (FxAdapter, PythAdapter)) else None
            is_active = (d.adapter != "fx") or (status is not None and status.get("provider") == ("OANDA" if d.id == "oanda" else "Tiingo"))
            out.append({"id": d.id, "label": d.label, "adapter": d.adapter, "fields": fields, "license": _license_dict(d.license), "setup": d.setup,
                        "configured": (d.adapter not in ("fx", "pyth")) or any(x["set"] for x in fields if x["secret"] and x["name"] in ("token", "key")),
                        "selected": (selected == d.id) if d.adapter == "fx" else None,
                        "active": is_active, "status": status if is_active else None, "secret_storage": self.store.backend})
        return out

    async def configure(self, adapters: dict[str, ExchangeAdapter], pid: str, values: dict[str, str], select: bool | None) -> None:
        d = REGISTRY[pid]
        secrets, prefs = {}, {}
        for f in d.fields:
            v = (values.get(f.name) or "").strip()
            if not v:
                continue
            if f.choices and v not in f.choices:
                raise ValueError(f"{f.label}: geçersiz değer")
            if pid == "pyth" and f.name in ("hermes_url", "channel"):
                if f.name == "hermes_url" and not v.startswith("https://") and not v.startswith("http://127.0.0.1") and not v.startswith("http://localhost"):
                    raise ValueError("Hermes adresi https:// ile başlamalı")
                prefs[f"pyth_{f.name}"] = v.rstrip("/")
            elif f.name == "bridge_url":
                prefs[f"{pid}_bridge_url"] = v
            elif f.name == "env":
                prefs["oanda_env"] = v
            else:
                secrets[f.name] = v
        if secrets:
            self.store.set(pid, secrets)
        if prefs:
            self.store.set_prefs(**prefs)
        if d.adapter == "fx" and select is not False:
            self.store.set_prefs(fx_provider=pid)  # son girilen/seçilen FX sağlayıcısı etkin olur
        await self.apply(adapters, d.adapter)

    async def clear(self, adapters: dict[str, ExchangeAdapter], pid: str) -> None:
        d = REGISTRY[pid]
        self.store.delete(pid)
        if d.adapter == "fx" and self.store.prefs().get("fx_provider") == pid:
            self.store.set_prefs(fx_provider=None)
        await self.apply(adapters, d.adapter)

    async def test(self, adapters: dict[str, ExchangeAdapter], pid: str) -> dict[str, Any]:
        """GERÇEK bağlantı denemesi (kullanıcı tıklayınca): sağlayıcıdan bir EURUSD kotası alır. Simülasyon değildir."""
        d = REGISTRY[pid]
        ad = adapters.get(d.adapter)
        if isinstance(ad, PythAdapter):
            return await self._test_pyth(ad)
        if not isinstance(ad, FxAdapter):
            return {"ok": False, "detail": "adaptör yok"}
        if d.adapter == "fx" and not ad.status.enabled:
            return {"ok": False, "detail": ad.status.reason or "FX sağlayıcı etkin değil"}
        t0 = time.monotonic()
        try:
            r = await ad.fetch_tickers(["EURUSD"])
        except ExchangeError as exc:
            return {"ok": False, "detail": exc.message}
        except Exception as exc:  # noqa: BLE001
            return {"ok": False, "detail": f"{type(exc).__name__}"}
        if not r.tickers:
            return {"ok": False, "detail": "; ".join(r.errors.values()) or "kota yok"}
        t = r.tickers[0]
        return {"ok": True, "detail": f"{ad.status.provider}: EURUSD {t.price}", "price": t.price, "time_ms": t.time,
                "latency_ms": int((time.monotonic() - t0) * 1000), "provider": ad.status.provider}

    async def _test_pyth(self, ad: PythAdapter) -> dict[str, Any]:
        """GERÇEK deneme: Hermes'ten feed listesi + BTC/USD son fiyatı (+ yayın zamanı) ve geçmiş OHLC erişimi. Simülasyon değildir."""
        if not ad.status.enabled:
            return {"ok": False, "detail": ad.status.reason or "Pyth etkin değil"}
        t0 = time.monotonic()
        try:
            syms = await ad.get_symbols(ttl=0)
            r = await ad.fetch_tickers(["CRYPTO.BTCUSD"])
        except ExchangeError as exc:
            return {"ok": False, "detail": exc.message}
        except Exception as exc:  # noqa: BLE001
            return {"ok": False, "detail": type(exc).__name__}
        if not r.tickers:
            return {"ok": False, "detail": "; ".join(r.errors.values()) or "fiyat yok", "feeds": len(syms)}
        t = r.tickers[0]
        hist = "bilinmiyor"
        try:
            await ad.fetch_candles("CRYPTO.BTCUSD", "1h", 2, int(time.time()))
            hist = "var" if ad.status.history == "var" else ad.status.history
        except ExchangeError as exc:
            hist = f"yok: {exc.message[:100]}"
        return {"ok": True, "detail": f"Pyth: {len(syms)} feed; BTC/USD {t.price} (yayın {int(time.time() - t.time / 1000)} sn önce); geçmiş OHLC: {hist}",
                "price": t.price, "time_ms": t.time, "feeds": len(syms), "history": hist,
                "latency_ms": int((time.monotonic() - t0) * 1000), "provider": "Pyth Network"}
