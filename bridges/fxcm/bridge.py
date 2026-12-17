# SPDX-License-Identifier: Apache-2.0
"""FXCM ForexConnect köprüsü (DOĞRULANMADI — bkz. ../README.md). Python 3.5–3.7 + `pip install forexconnect`.
Kimlik bilgileri ortamdan: FXCM_USER, FXCM_PASSWORD, FXCM_URL, FXCM_CONNECTION (Demo|Real). Yalnızca 127.0.0.1'de dinler."""
import json, os, threading, time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

from forexconnect import ForexConnect  # noqa

CATALOG = ("EURUSD GBPUSD USDJPY USDCHF USDCAD AUDUSD NZDUSD EURGBP EURJPY EURCHF EURAUD EURCAD EURNZD GBPJPY GBPCHF GBPCAD GBPAUD GBPNZD "
           "AUDJPY AUDCAD AUDCHF AUDNZD CADJPY CHFJPY NZDJPY NZDCAD NZDCHF USDTRY EURTRY USDZAR USDMXN USDSEK USDNOK USDSGD USDHKD").split()
STATE = {"fx": None, "connected": False, "detail": "başlatılıyor", "offers": {}}
LOCK = threading.Lock()


def slash(sym):  # EURUSD -> EUR/USD
    return sym[:3] + "/" + sym[3:]


def session_loop():
    """Bağlantı kopunca yeniden bağlanır; durum /health ile dışarı verilir (eski veri canlıymış gibi sunulmaz)."""
    while True:
        try:
            fx = ForexConnect()
            fx.login(os.environ["FXCM_USER"], os.environ["FXCM_PASSWORD"], os.environ.get("FXCM_URL", "http://www.fxcorporate.com/Hosts.jsp"),
                     os.environ.get("FXCM_CONNECTION", "Demo"))
            with LOCK:
                STATE.update(fx=fx, connected=True, detail=None)
            while True:  # teklif tablosunu ~1 sn'de bir oku
                table = fx.get_table(ForexConnect.OFFERS)
                snap = {}
                for row in table:
                    t = row.time if getattr(row, "time", None) else datetime.now(timezone.utc)
                    if t.tzinfo is None:
                        t = t.replace(tzinfo=timezone.utc)
                    snap[row.instrument.replace("/", "")] = (float(row.bid), float(row.ask), int(t.timestamp() * 1000))
                with LOCK:
                    STATE["offers"] = snap
                time.sleep(1.0)
        except Exception as exc:  # noqa: BLE001 — gizlenmez, /health detail olarak görünür
            with LOCK:
                STATE.update(connected=False, detail="%s: %s" % (type(exc).__name__, exc))
            try:
                STATE["fx"] and STATE["fx"].logout()
            except Exception:  # noqa: BLE001
                pass
            time.sleep(5)


def hourly(sym, start, end):
    """UTC [start, end) saatlik orta fiyat mumları. get_history alanları: Date, BidOpen..AskClose, Volume (ForexConnect örnekleri)."""
    rows = STATE["fx"].get_history(slash(sym), "H1", start, end)
    out = []
    for r in rows:
        d = r["Date"]
        t = int(d.replace(tzinfo=timezone.utc).timestamp()) if getattr(d, "tzinfo", None) is None else int(d.timestamp())
        out.append({"time": t // 3600 * 3600, "open": (float(r["BidOpen"]) + float(r["AskOpen"])) / 2, "high": (float(r["BidHigh"]) + float(r["AskHigh"])) / 2,
                    "low": (float(r["BidLow"]) + float(r["AskLow"])) / 2, "close": (float(r["BidClose"]) + float(r["AskClose"])) / 2, "volume": float(r["Volume"])})
    return out


def candles(sym, interval, limit, end):
    end_ts = end if end else int(time.time()) + 3600
    span = limit * (3600 if interval == "1h" else 86400) + 86400
    h = hourly(sym, datetime.fromtimestamp(end_ts - span, tz=timezone.utc).replace(tzinfo=None), datetime.fromtimestamp(end_ts, tz=timezone.utc).replace(tzinfo=None))
    h = [c for c in h if c["time"] < end_ts]
    if interval == "1d":  # FXCM günleri 17:00 New York'ta başlar: UTC 00:00'a göre saatlikten birleştir
        days = {}
        for c in h:
            d = c["time"] // 86400 * 86400
            cur = days.get(d)
            days[d] = dict(c, time=d) if cur is None else {"time": d, "open": cur["open"], "high": max(cur["high"], c["high"]), "low": min(cur["low"], c["low"]),
                                                          "close": c["close"], "volume": cur["volume"] + c["volume"]}
        h = [days[k] for k in sorted(days)]
    return h[-limit:]


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _json(self, obj, code=200):
        b = json.dumps(obj).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)

    def do_GET(self):
        u = urlparse(self.path); q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path == "/health":
                return self._json({"connected": STATE["connected"], "detail": STATE["detail"]})
            if not STATE["connected"]:
                return self._json({"error": STATE["detail"]}, 503)
            if u.path == "/symbols":
                have = {s for s in STATE["offers"]}
                return self._json({"symbols": [s for s in CATALOG if s in have]})
            if u.path == "/quotes":
                out = {}
                for s in q["symbols"].split(","):
                    o = STATE["offers"].get(s)
                    if o:
                        out[s] = {"price": (o[0] + o[1]) / 2, "bid": o[0], "ask": o[1], "time_ms": o[2]}
                return self._json({"quotes": out})
            if u.path == "/candles":
                return self._json(candles(q["symbol"], q["interval"], int(q["limit"]), int(q["end"]) if "end" in q else None))
            self._json({"error": "yok"}, 404)
        except Exception as exc:  # noqa: BLE001
            self._json({"error": "%s: %s" % (type(exc).__name__, exc)}, 502)


if __name__ == "__main__":
    threading.Thread(target=session_loop, daemon=True).start()
    ThreadingHTTPServer(("127.0.0.1", int(os.environ.get("PORT", "8791"))), H).serve_forever()
