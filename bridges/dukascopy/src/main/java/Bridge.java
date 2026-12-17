// SPDX-License-Identifier: Apache-2.0
// Dukascopy JForex köprüsü. DOĞRULANMADI: derlenmedi/çalıştırılmadı (bkz. ../../README.md).
// Ortam: DUKASCOPY_USER, DUKASCOPY_PASSWORD, DUKASCOPY_JNLP (varsayılan demo). Yalnızca 127.0.0.1'de dinler.
import com.dukascopy.api.*;
import com.dukascopy.api.system.*;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

public class Bridge {
    static final String[] CATALOG = ("EURUSD GBPUSD USDJPY USDCHF USDCAD AUDUSD NZDUSD EURGBP EURJPY EURCHF EURAUD EURCAD EURNZD GBPJPY GBPCHF GBPCAD GBPAUD GBPNZD "
        + "AUDJPY AUDCAD AUDCHF AUDNZD CADJPY CHFJPY NZDJPY NZDCAD NZDCHF USDTRY EURTRY USDZAR USDMXN USDSEK USDNOK USDSGD USDHKD").split(" ");
    static volatile boolean connected = false;
    static volatile String detail = "başlatılıyor";
    static volatile IContext ctx;
    static final Map<String, double[]> ticks = new ConcurrentHashMap<>();   // sym -> {bid, ask, timeMs}
    static final Map<String, Instrument> inst = new LinkedHashMap<>();

    static String slash(String s) { return s.substring(0, 3) + "/" + s.substring(3); }

    static String json(String s) { return "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\""; }

    // Saatlik orta fiyat (bid+ask)/2 mumları, UTC [from, to)
    static List<double[]> hourly(Instrument in, long fromMs, long toMs) throws JFException {
        IHistory h = ctx.getHistory();
        List<IBar> b = h.getBars(in, Period.ONE_HOUR, OfferSide.BID, Filter.NO_FILTER, fromMs, toMs - 1);
        List<IBar> a = h.getBars(in, Period.ONE_HOUR, OfferSide.ASK, Filter.NO_FILTER, fromMs, toMs - 1);
        List<double[]> out = new ArrayList<>();
        for (int i = 0; i < Math.min(a.size(), b.size()); i++) {
            IBar x = b.get(i), y = a.get(i);
            out.add(new double[]{x.getTime() / 1000, (x.getOpen() + y.getOpen()) / 2, (x.getHigh() + y.getHigh()) / 2,
                (x.getLow() + y.getLow()) / 2, (x.getClose() + y.getClose()) / 2, x.getVolume()});
        }
        return out;
    }

    static String candles(String sym, String interval, int limit, long endSec) throws JFException {
        long end = endSec > 0 ? endSec : System.currentTimeMillis() / 1000 + 3600;
        long step = interval.equals("1h") ? 3600 : 86400;
        List<double[]> h = hourly(inst.get(sym), (end - limit * step - 86400) * 1000, end * 1000);
        List<double[]> rows = new ArrayList<>();
        if (interval.equals("1d")) {   // UTC 00:00'a göre saatlikten birleştir (JForex günlük hizası farklı olabilir)
            TreeMap<Long, double[]> days = new TreeMap<>();
            for (double[] c : h) {
                long d = (long) c[0] / 86400 * 86400;
                double[] cur = days.get(d);
                days.put(d, cur == null ? new double[]{d, c[1], c[2], c[3], c[4], c[5]}
                    : new double[]{d, cur[1], Math.max(cur[2], c[2]), Math.min(cur[3], c[3]), c[4], cur[5] + c[5]});
            }
            rows.addAll(days.values());
        } else rows.addAll(h);
        StringBuilder sb = new StringBuilder("[");
        int from = Math.max(0, rows.size() - limit);
        for (int i = from; i < rows.size(); i++) {
            double[] c = rows.get(i);
            if (c[0] >= end) continue;
            if (sb.length() > 1) sb.append(',');
            sb.append(String.format(Locale.ROOT, "{\"time\":%d,\"open\":%s,\"high\":%s,\"low\":%s,\"close\":%s,\"volume\":%s}", (long) c[0], c[1], c[2], c[3], c[4], c[5]));
        }
        return sb.append(']').toString();
    }

    static void reply(com.sun.net.httpserver.HttpExchange ex, int code, String body) throws java.io.IOException {
        byte[] b = body.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().add("Content-Type", "application/json");
        ex.sendResponseHeaders(code, b.length);
        ex.getResponseBody().write(b);
        ex.close();
    }

    static Map<String, String> query(String q) {
        Map<String, String> m = new HashMap<>();
        if (q != null) for (String kv : q.split("&")) { String[] p = kv.split("=", 2); if (p.length == 2) m.put(p[0], p[1]); }
        return m;
    }

    public static void main(String[] args) throws Exception {
        for (String s : CATALOG) { try { inst.put(s, Instrument.fromString(slash(s))); } catch (Exception ignored) { /* desteklenmiyor */ } }
        IClient client = ClientFactory.getDefaultInstance();
        client.setSystemListener(new ISystemListener() {
            public void onStart(long id) {}
            public void onStop(long id) {}
            public void onConnect() { connected = true; detail = null; }
            public void onDisconnect() { connected = false; detail = "bağlantı kesildi"; }   // yeniden bağlanma aşağıdaki döngüde
        });
        HttpServer srv = HttpServer.create(new InetSocketAddress("127.0.0.1", Integer.parseInt(System.getenv().getOrDefault("PORT", "8792"))), 0);
        srv.createContext("/", ex -> {
            try {
                String p = ex.getRequestURI().getPath();
                Map<String, String> q = query(ex.getRequestURI().getQuery());
                if (p.equals("/health")) { reply(ex, 200, "{\"connected\":" + connected + ",\"detail\":" + (detail == null ? "null" : json(detail)) + "}"); return; }
                if (!connected || ctx == null) { reply(ex, 503, "{\"error\":" + json(String.valueOf(detail)) + "}"); return; }
                if (p.equals("/symbols")) {
                    StringJoiner j = new StringJoiner(",", "{\"symbols\":[", "]}");
                    for (String s : inst.keySet()) j.add(json(s));
                    reply(ex, 200, j.toString());
                } else if (p.equals("/quotes")) {
                    StringJoiner j = new StringJoiner(",", "{\"quotes\":{", "}}");
                    for (String s : q.getOrDefault("symbols", "").split(",")) {
                        double[] t = ticks.get(s);
                        if (t != null) j.add(json(s) + String.format(Locale.ROOT, ":{\"price\":%s,\"bid\":%s,\"ask\":%s,\"time_ms\":%d}", (t[0] + t[1]) / 2, t[0], t[1], (long) t[2]));
                    }
                    reply(ex, 200, j.toString());
                } else if (p.equals("/candles")) {
                    reply(ex, 200, candles(q.get("symbol"), q.get("interval"), Integer.parseInt(q.get("limit")), Long.parseLong(q.getOrDefault("end", "0"))));
                } else reply(ex, 404, "{\"error\":\"yok\"}");
            } catch (Exception e) { reply(ex, 502, "{\"error\":" + json(e.toString()) + "}"); }
        });
        srv.start();

        String jnlp = System.getenv().getOrDefault("DUKASCOPY_JNLP", "https://www.dukascopy.com/client/demo/jclient/jforex.jnlp");
        while (true) {   // bağlantı kopunca yeniden dene
            try {
                if (!client.isConnected()) client.connect(jnlp, System.getenv("DUKASCOPY_USER"), System.getenv("DUKASCOPY_PASSWORD"));
                int wait = 10; while (wait-- > 0 && !client.isConnected()) Thread.sleep(1000);
                if (client.isConnected()) {
                    client.setSubscribedInstruments(new HashSet<>(inst.values()));
                    client.startStrategy(new IStrategy() {
                        public void onStart(IContext c) { ctx = c; }
                        public void onTick(Instrument i, ITick t) { ticks.put(i.name().replace("/", ""), new double[]{t.getBid(), t.getAsk(), t.getTime()}); }
                        public void onBar(Instrument i, Period p, IBar a, IBar b) {}
                        public void onMessage(IMessage m) {}
                        public void onAccount(IAccount a) {}
                        public void onStop() {}
                    });
                    while (client.isConnected()) Thread.sleep(2000);
                }
            } catch (Exception e) { connected = false; detail = e.toString(); }
            Thread.sleep(5000);
        }
    }
}
