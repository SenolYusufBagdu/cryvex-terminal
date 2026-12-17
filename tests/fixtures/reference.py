"""Aşama 4 indikatörleri için BAĞIMSIZ Python referansı (TypeScript motorundan ayrı, düz döngülerle yazıldı).
Girdi: deterministik TEST mumları (uygulamada gösterilmez). Çıktı: tests/fixtures/indicators.json
Çalıştırma: python3 tests/fixtures/reference.py
"""
import json, math, random, pathlib

def make_candles(n=300, seed=11):
    r = random.Random(seed); t = 1_700_000_000 - 1_700_000_000 % 3600; p = 100.0; out = []
    for i in range(n):
        o = p; c = o * (1 + r.uniform(-0.02, 0.02)); h = max(o, c) * (1 + r.uniform(0, 0.01)); l = min(o, c) * (1 - r.uniform(0, 0.01))
        out.append(dict(time=t + i * 3600 * 5, open=o, high=h, low=l, close=c, volume=r.uniform(10, 500))); p = c
    return out

def sma(x, n):
    return [None if i < n - 1 or any(v is None for v in x[i-n+1:i+1]) else sum(x[i-n+1:i+1]) / n for i in range(len(x))]

def ema(x, n):
    out = [None]*len(x); k = 2/(n+1); prev = None; buf = []
    for i, v in enumerate(x):
        if v is None: continue
        if prev is None:
            buf.append(v)
            if len(buf) == n: prev = sum(buf)/n; out[i] = prev
        else:
            prev = v*k + prev*(1-k); out[i] = prev
    return out

def rma(x, n):
    out = [None]*len(x); prev = None; buf = []
    for i, v in enumerate(x):
        if v is None: continue
        if prev is None:
            buf.append(v)
            if len(buf) == n: prev = sum(buf)/n; out[i] = prev
        else:
            prev = (prev*(n-1)+v)/n; out[i] = prev
    return out

def win(x, i, n): return x[i-n+1:i+1] if i >= n-1 else None
def hh(x, n): return [max(w) if (w := win(x, i, n)) else None for i in range(len(x))]
def ll(x, n): return [min(w) if (w := win(x, i, n)) else None for i in range(len(x))]

def tr(c):
    return [c[0]['high']-c[0]['low']] + [max(c[i]['high']-c[i]['low'], abs(c[i]['high']-c[i-1]['close']), abs(c[i]['low']-c[i-1]['close'])) for i in range(1, len(c))]

def atr(c, n): return rma(tr(c), n)

def supertrend(c, n, m):
    a = atr(c, n); up = [None]*len(c); dn = [None]*len(c); tre = [None]*len(c)
    pu = pd = None; t = 1
    for i, k in enumerate(c):
        if a[i] is None: continue
        mid = (k['high']+k['low'])/2; u = mid - m*a[i]; d = mid + m*a[i]
        if pu is not None:
            pc = c[i-1]['close']
            if pc > pu: u = max(u, pu)
            if pc < pd: d = min(d, pd)
            if t == -1 and k['close'] > pd: t = 1
            elif t == 1 and k['close'] < pu: t = -1
        pu, pd = u, d; tre[i] = t
        if t == 1: up[i] = u
        else: dn[i] = d
    return up, dn, tre

def stoch(c, k, sk, d):
    H = hh([x['high'] for x in c], k); L = ll([x['low'] for x in c], k)
    raw = [None if H[i] is None or H[i] == L[i] else 100*(c[i]['close']-L[i])/(H[i]-L[i]) for i in range(len(c))]
    kk = sma(raw, sk); return kk, sma(kk, d)

def cci(c, n):
    tp = [(x['high']+x['low']+x['close'])/3 for x in c]; out = [None]*len(c)
    for i in range(n-1, len(c)):
        w = tp[i-n+1:i+1]; m = sum(w)/n; dev = sum(abs(v-m) for v in w)/n
        if dev > 0: out[i] = (tp[i]-m)/(0.015*dev)
    return out

def wr(c, n):
    H = hh([x['high'] for x in c], n); L = ll([x['low'] for x in c], n)
    return [None if H[i] is None or H[i] == L[i] else -100*(H[i]-c[i]['close'])/(H[i]-L[i]) for i in range(len(c))]

def roc(c, n): return [None if i < n else 100*(c[i]['close']-c[i-n]['close'])/c[i-n]['close'] for i in range(len(c))]

def obv(c):
    a = 0; out = []
    for i, x in enumerate(c):
        if i:
            if x['close'] > c[i-1]['close']: a += x['volume']
            elif x['close'] < c[i-1]['close']: a -= x['volume']
        out.append(a)
    return out

def vwap(c, key):
    out = []; cur = None; pv = vv = 0
    for x in c:
        k = key(x['time'])
        if k != cur: cur = k; pv = vv = 0
        pv += (x['high']+x['low']+x['close'])/3*x['volume']; vv += x['volume']; out.append(pv/vv)
    return out

def avwap(c, anchor):
    out = []; pv = vv = 0
    for x in c:
        if x['time'] < anchor: out.append(None); continue
        pv += (x['high']+x['low']+x['close'])/3*x['volume']; vv += x['volume']; out.append(pv/vv)
    return out

def boll(c, n, m):
    cl = [x['close'] for x in c]; b = sma(cl, n); u = []; l = []
    for i in range(len(c)):
        if b[i] is None: u.append(None); l.append(None); continue
        w = cl[i-n+1:i+1]; sd = math.sqrt(sum((v-b[i])**2 for v in w)/n); u.append(b[i]+m*sd); l.append(b[i]-m*sd)
    return u, b, l

def keltner(c, n, m, al):
    b = ema([x['close'] for x in c], n); a = atr(c, al)
    return ([None if b[i] is None or a[i] is None else b[i]+m*a[i] for i in range(len(c))], b,
            [None if b[i] is None or a[i] is None else b[i]-m*a[i] for i in range(len(c))])

def donch(c, n):
    H = hh([x['high'] for x in c], n); L = ll([x['low'] for x in c], n)
    return H, [None if H[i] is None else (H[i]+L[i])/2 for i in range(len(c))], L

def mid(c, n):
    H = hh([x['high'] for x in c], n); L = ll([x['low'] for x in c], n)
    return [None if H[i] is None else (H[i]+L[i])/2 for i in range(len(c))]

# ---- %R Trend Exhaustion (Pine ta.ma türleri) ----
def ema_pine(x, n):
    out = [None]*len(x); k = 2/(n+1); prev = None
    for i, v in enumerate(x):
        if v is None: continue
        prev = v if prev is None else k*v + (1-k)*prev; out[i] = prev
    return out

def wma(x, n):
    out = [None]*len(x); den = n*(n+1)/2
    for i in range(n-1, len(x)):
        w = [x[i-k] for k in range(n)]
        if any(v is None for v in w): continue
        out[i] = sum((n-k)*w[k] for k in range(n))/den
    return out

def hma(x, n):
    h = wma(x, max(1, n//2)); f = wma(x, n)
    d = [None if h[i] is None or f[i] is None else 2*h[i]-f[i] for i in range(len(x))]
    return wma(d, max(1, int(math.floor(math.sqrt(n)))))

def vwma(x, vol, n):
    pv = sma([None if v is None else v*vol[i] for i, v in enumerate(x)], n); vv = sma(vol, n)
    return [None if pv[i] is None or not vv[i] else pv[i]/vv[i] for i in range(len(x))]

def swma(x):
    return [None if i < 3 or any(v is None for v in x[i-3:i+1]) else (x[i-3]+2*x[i-2]+2*x[i-1]+x[i])/6 for i in range(len(x))]

def highlow(x, n):
    out = [None]*len(x)
    for i in range(n-1, len(x)):
        w = x[i-n+1:i+1]
        if any(v is None for v in w): continue
        out[i] = (max(w)+min(w))/2
    return out

def linreg(x, n):
    out = [None]*len(x)
    for i in range(n-1, len(x)):
        w = x[i-n+1:i+1]
        if any(v is None for v in w): continue
        xs = list(range(n)); mx = sum(xs)/n; my = sum(w)/n
        slope = sum((xs[k]-mx)*(w[k]-my) for k in range(n))/sum((xs[k]-mx)**2 for k in range(n))
        out[i] = my + slope*(n-1-mx)
    return out

def median(x, n):
    out = [None]*len(x)
    for i in range(n-1, len(x)):
        w = x[i-n+1:i+1]
        if any(v is None for v in w): continue
        out[i] = sorted(w)[n//2] if n % 2 else (sorted(w)[n//2-1]+sorted(w)[n//2])/2
    return out

def mom(x, n): return [None if i < n or x[i] is None or x[i-n] is None else x[i]-x[i-n] for i in range(len(x))]

def percentrank(x, n):
    out = [None]*len(x)
    for i in range(n, len(x)):
        w = x[i-n:i]
        if x[i] is None or any(v is None for v in w): continue
        out[i] = 100*sum(1 for v in w if v <= x[i])/n
    return out

def ma_by(x, t, n, vol):
    return {'sma': lambda: sma(x, n), 'ema': lambda: ema_pine(x, n), 'hma': lambda: hma(x, n), 'rma': lambda: rma(x, n),
            'wma': lambda: wma(x, n), 'vwma': lambda: vwma(x, vol, n), 'swma': lambda: swma(x), 'highlow': lambda: highlow(x, n),
            'linreg': lambda: linreg(x, n), 'median': lambda: median(x, n), 'mom': lambda: mom(x, n), 'percentrank': lambda: percentrank(x, n)}[t]()

def wrte(c, p):
    th = p['threshold']; t = p['smoothType']; vol = [x['volume'] for x in c]
    def pr(n):
        H = hh([x['high'] for x in c], n); L = ll([x['low'] for x in c], n)
        return [None if H[i] is None or H[i] == L[i] else 100*(c[i]['close']-H[i])/(H[i]-L[i]) for i in range(len(c))]
    sr, lr = pr(p['fastLength']), pr(p['slowLength'])
    ar = [None if sr[i] is None or lr[i] is None else (sr[i]+lr[i])/2 for i in range(len(c))]
    s = ma_by(sr, t, p['fastSmooth'], vol) if p['fastSmooth'] > 1 else sr
    l = ma_by(lr, t, p['slowSmooth'], vol) if p['slowSmooth'] > 1 else lr
    a = ma_by(ar, t, p['avgSmooth'], vol) if p['avgSmooth'] > 1 else ar
    avg = p['formula'] == 'average'
    ob = []; os_ = []
    for i in range(len(c)):
        if avg:
            ob.append(a[i] is not None and a[i] >= -th); os_.append(a[i] is not None and a[i] <= -100+th)
        else:
            ok = s[i] is not None and l[i] is not None
            ob.append(ok and s[i] >= -th and l[i] >= -th); os_.append(ok and s[i] <= -100+th and l[i] <= -100+th)
    marks = []
    for i in range(len(c)):
        po = i > 0 and ob[i-1]; ps = i > 0 and os_[i-1]
        if not ob[i] and po: marks.append([i, 'obReversal'])
        if not os_[i] and ps: marks.append([i, 'osReversal'])
        if ob[i] and not po: marks.append([i, 'obStart'])
        if os_[i] and not ps: marks.append([i, 'osStart'])
    none = [None]*len(c)
    return {'fast': none if avg else s, 'slow': none if avg else l, 'avg': a if avg else none, 'markers': marks}

WRTE_DEFAULT = {'formula': 'standard', 'threshold': 20, 'smoothType': 'ema', 'fastLength': 21, 'fastSmooth': 7, 'slowLength': 112, 'slowSmooth': 3, 'avgSmooth': 3}

# ---- Pivot Anchored Volume Profile (Pine portunun bağımsız Python karşılığı) ----
def pavp(c, L, rows, vapct):
    n = len(c); profiles = []; x1 = x2 = 0
    def prof(first, p_end_price, vol_to, lo, hi):
        step = (hi-lo)/rows; vols = [0.0]*(rows+1)
        for b in range(first, vol_to+1):
            k = c[b]
            for lv in range(rows+1):
                pl = lo + lv*step
                if k['high'] >= pl and k['low'] < pl + step:
                    vols[lv] += k['volume'] * (1 if k['high']-k['low'] == 0 else step/(k['high']-k['low']))
        poc = vols.index(max(vols)); target = sum(vols)*vapct; va = vols[poc]; ab = be = poc
        while va < target:
            if be == 0 and ab == rows-1: break
            u = vols[ab+1] if ab < rows-1 else 0; d = vols[be-1] if be > 0 else 0
            if u == 0 and d == 0: break
            if u >= d: va += u; ab += 1
            else: va += d; be -= 1
        return step, vols, poc, be, ab
    for i in range(2*L, n):
        p = i-L
        left = c[p-L:p]; right = c[p+1:p+L+1]
        isH = all(c[p]['high'] > k['high'] for k in left+right); isL = all(c[p]['low'] < k['low'] for k in left+right)
        if not (isH or isL): continue
        x1, x2 = x2, i; ln = x2-x1
        if not (c[i]['volume'] > 0) or not (i > ln) or ln <= 0: continue
        first = p-ln
        if first < 0: continue
        hi = max(k['high'] for k in c[first:p+1]); lo = min(k['low'] for k in c[first:p+1])
        if not (hi-lo)/rows > 0: continue
        step, vols, poc, be, ab = prof(first, None, p-1, lo, hi)
        profiles.append({'from': first, 'to': p, 'low': lo, 'high': hi, 'vols': vols, 'poc': poc, 'vaLow': be, 'vaHigh': ab, 'length': ln})
    last = n-1; ln = last - x2 + L; dev = None
    if c[last]['volume'] > 0 and ln > 0 and last-ln >= 0:
        first = last-ln; hi = max(k['high'] for k in c[first:last+1]); lo = min(k['low'] for k in c[first:last+1])
        if hi > lo:
            step, vols, poc, be, ab = prof(first, None, last-1, lo, hi)
            dev = {'from': first, 'to': last, 'low': lo, 'high': hi, 'vols': vols, 'poc': poc, 'vaLow': be, 'vaHigh': ab, 'length': ln}
    return {'profiles': profiles, 'developing': dev}

def main():
    c = make_candles(); v = [x['volume'] for x in c]
    day = lambda t: t // 86400
    anchor = c[120]['time']
    ten, kij = mid(c, 9), mid(c, 26)
    es, el = ema(v, 5), ema(v, 10)
    acc = 0; cum = []
    for x in v: acc += x; cum.append(acc)
    su, sd, st = supertrend(c, 10, 3)
    k, d = stoch(c, 14, 3, 3)
    bu, bb, bl = boll(c, 20, 2); ku, kb, kl = keltner(c, 20, 1.5, 10); du, db, dl = donch(c, 20)
    res = {
        'candles': c, 'anchor': anchor,
        'vwap': {'vwap': vwap(c, day)},
        'avwap': {'avwap': avwap(c, anchor)},
        'supertrend': {'up': su, 'down': sd, 'trend': st},
        'ichimoku': {'tenkan': ten, 'kijun': kij, 'spanA': [None if ten[i] is None or kij[i] is None else (ten[i]+kij[i])/2 for i in range(len(c))], 'spanB': mid(c, 52), 'chikou': [x['close'] for x in c]},
        'bollinger': {'upper': bu, 'basis': bb, 'lower': bl},
        'keltner': {'upper': ku, 'basis': kb, 'lower': kl},
        'donchian': {'upper': du, 'basis': db, 'lower': dl},
        'stochastic': {'k': k, 'd': d},
        'cci': {'cci': cci(c, 20)}, 'williamsR': {'wr': wr(c, 14)}, 'roc': {'roc': roc(c, 9)}, 'atr': {'atr': atr(c, 14)},
        'volume': {'volume': v}, 'volumeMa': {'volume': v, 'ma': sma(v, 20)}, 'obv': {'obv': obv(c)},
        'volumeOsc': {'osc': [None if es[i] is None or el[i] is None else 100*(es[i]-el[i])/el[i] for i in range(len(c))]},
        'cumVolume': {'cum': cum},
        'wrte': wrte(c, WRTE_DEFAULT),
        'pavpRef': {'L': 8, 'rows': 25, 'pct': 68, 'result': pavp(c, 8, 25, 0.68)},
        'wrteVariants': [{'params': {**WRTE_DEFAULT, 'smoothType': t, 'formula': f, 'threshold': 25, 'fastLength': 14, 'slowLength': 60},
                          'expected': wrte(c, {**WRTE_DEFAULT, 'smoothType': t, 'formula': f, 'threshold': 25, 'fastLength': 14, 'slowLength': 60})}
                         for t in ['sma','ema','hma','rma','wma','vwma','swma','highlow','linreg','median','mom','percentrank'] for f in ['standard','average']],
    }
    pathlib.Path(__file__).with_name('indicators.json').write_text(json.dumps(res))
    print('yazıldı', len(c), 'mum')

main()
