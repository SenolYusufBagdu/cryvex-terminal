# SPDX-License-Identifier: Apache-2.0
"""GERÇEK bağlantı doğrulaması (simülasyon değildir). Kullanıcı kendi bilgisayarında, kendi hesabıyla çalıştırır:

    cd backend && .venv/bin/python -m tools.verify_provider oanda --seconds 60

Anahtarlar uygulamayla aynı yerden okunur (Ayarlar'dan girilen yerel depo, yoksa .env). Rapor `data/live_verification_<id>.md` dosyasına yazılır
(anahtar içermez). Çıkış kodu: tümü geçtiyse 0."""
from __future__ import annotations

import argparse
import asyncio
import time
from datetime import datetime, timezone

import httpx

from app import redact
from app.config import Settings
from app.exchanges.fx import FxAdapter
from app.exchanges.fx_catalog import CATALOG
from app.main import build_adapters
from app.models.events import CandleEvent, QuoteEvent, StreamError, StreamStatus, Sub, TickerEvent
from app.providers import REGISTRY, ProviderManager
from app.secrets_store import SecretStore


async def run(pid: str, seconds: int) -> tuple[list[tuple[str, bool, str]], FxAdapter | None]:
    s = Settings.from_env()
    mgr = ProviderManager(s, SecretStore(s.data_dir))
    eff = mgr.effective()
    redact.register(eff.oanda_token, eff.tiingo_key)
    redact.install()
    res: list[tuple[str, bool, str]] = []

    def check(name: str, ok: bool, detail: str = "") -> bool:
        res.append((name, ok, detail))
        print(("PASS " if ok else "FAIL ") + name + (f" — {detail}" if detail else ""))
        return ok

    async with httpx.AsyncClient(headers={"User-Agent": "bgd-terminal-verify"}) as http:
        adapters = build_adapters(http, settings=eff)
        ad = adapters[REGISTRY[pid].adapter]
        assert isinstance(ad, FxAdapter)
        if REGISTRY[pid].adapter == "fx":
            want = {"oanda": "OANDA", "tiingo": "Tiingo"}[pid]
            if not check("etkin sağlayıcı seçili", ad.status.provider == want and ad.status.enabled, ad.status.reason or ""):
                return res, ad
        elif not check("köprü etkin", ad.status.enabled, ad.status.reason or ""):
            return res, ad
        try:
            syms = await ad.get_symbols()
        except Exception as exc:  # noqa: BLE001
            check("sembol listesi", False, str(exc)); return res, ad
        sup = sorted(x.symbol for x in syms)
        check(f"desteklenen pariteler ({len(sup)}/35)", len(sup) > 0, ", ".join(sup))
        # 35 parite: kota
        t = await ad.fetch_tickers(sup)
        got = {x.symbol for x in t.tickers}
        check(f"kota alınan pariteler ({len(got)}/{len(sup)})", got == set(sup), "; ".join(f"{k}: {v}" for k, v in t.errors.items())[:300])
        stale = [x.symbol for x in t.tickers if abs(time.time() * 1000 - x.time) > 5 * 60_000]
        check("kota zaman damgaları taze (≤5 dk; hafta sonu kapalı olabilir)", not stale, ",".join(stale[:8]))
        for sym in ("EURUSD", "USDJPY"):
            if sym not in sup:
                continue
            for iv in ("1h", "1d"):
                try:
                    c = await ad.fetch_candles(sym, iv, 100)
                except Exception as exc:  # noqa: BLE001
                    check(f"{sym} {iv} geçmiş mum", False, str(exc)); continue
                step = 3600 if iv == "1h" else 86400
                good = len(c) >= 50 and all(a.time < b.time for a, b in zip(c, c[1:])) and all(x.time % step == 0 for x in c) \
                    and all(x.low <= min(x.open, x.close) and x.high >= max(x.open, x.close) for x in c)
                check(f"{sym} {iv} geçmiş mum ({len(c)}; sıralı, UTC hizalı, OHLC tutarlı)", good)
        # canlı akış
        ev: list = []
        ad.attach(ev.append)
        for sub in (Sub("ticker", "EURUSD"), Sub("candles", "EURUSD", "1h")):
            await ad.add_sub(sub)
        t0 = time.monotonic()
        await asyncio.sleep(seconds)
        await ad.shutdown()
        ticks = [e for e in ev if isinstance(e, TickerEvent)]
        candles = [e for e in ev if isinstance(e, CandleEvent)]
        errs = [e for e in ev if isinstance(e, StreamError)]
        states = [e.state for e in ev if isinstance(e, StreamStatus)]
        check(f"canlı akış {seconds} sn: bağlandı", "connected" in states, " → ".join(states[:8]))
        check(f"canlı fiyat güncellemesi ({len(ticks)} adet; piyasa kapalıysa 0 olabilir)", len(ticks) > 0)
        check(f"canlı mum güncellemesi ({len(candles)} adet)", len(candles) > 0 or not ticks)
        if ticks:
            ts = [e.ticker.time for e in ticks]
            check("güncelleme zamanı ilerliyor", ts[-1] >= ts[0], f"ilk={ts[0]} son={ts[-1]}")
        check("akış hatası yok", not errs, "; ".join(e.message for e in errs[:3]))
        res.append(("_elapsed", True, f"{time.monotonic() - t0:.0f}"))
    return res, ad


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("provider", choices=list(REGISTRY))
    ap.add_argument("--seconds", type=int, default=60, help="canlı akış izleme süresi (uzun süreli test için 3600+)")
    a = ap.parse_args()
    res, _ = asyncio.run(run(a.provider, a.seconds))
    rows = [r for r in res if r[0] != "_elapsed"]
    s = Settings.from_env()
    out = s.data_dir / f"live_verification_{a.provider}.md"
    out.parent.mkdir(parents=True, exist_ok=True)
    lines = [f"# GERÇEK bağlantı doğrulaması — {REGISTRY[a.provider].label}", "", f"Tarih (UTC): {datetime.now(timezone.utc):%Y-%m-%d %H:%M:%S}", "",
             "Bu rapor sağlayıcıya gerçek bağlantıyla üretilmiştir (simülasyon değil).", "", "| Kontrol | Sonuç | Ayrıntı |", "|---|---|---|"]
    lines += [f"| {n} | {'GEÇTİ' if ok else 'BAŞARISIZ'} | {d.replace('|', '/')} |" for n, ok, d in rows]
    out.write_text("\n".join(lines) + "\n", "utf-8")
    print(f"\nRapor: {out}")
    return 0 if rows and all(ok for _, ok, _ in rows) else 1


if __name__ == "__main__":
    raise SystemExit(main())
