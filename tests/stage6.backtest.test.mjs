// Aşama 6: backtest motoru — look-ahead yok, dolum fiyatları, maliyetler, SL/TP, metrikler, veri eksikleri, dışa aktarma.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as E from '../frontend/src/backtest/engine.ts'
import * as R from '../frontend/src/backtest/rules.ts'
import * as D from '../frontend/src/backtest/data.ts'

const H = 3600
const T0 = Math.floor(1_700_000_000 / 86400) * 86400 // UTC gün başı
const NOW = T0 + 400 * 86400
/** [open, close] çiftlerinden mumlar; high/low = gövde ± 0.1 (özel verilirse [o,c,h,l]). */
const mk = (arr, step = H, t0 = T0) => arr.map((a, i) => ({ time: t0 + i * step, open: a[0], close: a[1], high: a[2] ?? Math.max(a[0], a[1]) + 0.1, low: a[3] ?? Math.min(a[0], a[1]) - 0.1, volume: 1 }))
const noCost = { kind: 'crypto', commissionPct: 0, spreadPct: 0, slippagePct: 0 }
const cfg = (o = {}) => ({ startTime: T0, endTime: T0 + 1000 * H, capital: 1000, sizing: { mode: 'percent', value: 100 }, costs: noCost, allowLong: true, allowShort: false, stopLossPct: null, takeProfitPct: null, ...o })
const cross = (left, op, v) => [{ left, op, right: { t: 'const', v } }]
const CL = { t: 'price', f: 'close' }
const lvl = { longEntry: cross(CL, 'crosses_above', 10.5), longExit: cross(CL, 'crosses_below', 11.5), shortEntry: [], shortExit: [] }
const run = (c, rules, cf, tf = '1H') => E.runBacktest(c, rules, cf, { tf, now: NOW })
const UP = [[10, 10], [10, 10], [10, 10], [10, 11], [11.2, 12], [12, 13], [13, 11], [10.8, 10], [10, 10], [10, 10]]

test('sinyal i. kapanışta, emir (i+1). AÇILIŞTA dolar (look-ahead yok); elle hesap', () => {
  const r = run(mk(UP), lvl, cfg())
  assert.equal(r.trades.length, 1)
  const t = r.trades[0]
  assert.equal(t.entryTime, T0 + 4 * H); assert.equal(t.entryPrice, 11.2)   // sinyal 3. mumda, dolum 4. açılışta
  assert.equal(t.exitTime, T0 + 7 * H); assert.equal(t.exitPrice, 10.8)     // sinyal 6. mumda, çıkış 7. açılışta
  assert.ok(Math.abs(t.pnl - (1000 / 11.2) * (10.8 - 11.2)) < 1e-9)
  assert.equal(t.reason, 'signal'); assert.equal(t.side, 'long')
})

test('gelecek mumlar geçmiş kararları ETKİLEMEZ: kesilmiş veri ve bozulmuş gelecek aynı işlemleri üretir', () => {
  // deterministik "rastgele" olmayan dalgalı seri (sin tabanlı) — yalnızca test verisi
  const arr = []; let p = 100
  for (let i = 0; i < 400; i++) { const o = p; p = 100 + 8 * Math.sin(i / 7) + 3 * Math.sin(i / 2.3); arr.push([o, p]) }
  const rules = R.presetRules('ma_cross', { ...R.DEFAULT_PARAMS, fast: 5, slow: 15 })
  const c = mk(arr)
  const cf = cfg({ allowShort: true, stopLossPct: 3, takeProfitPct: 6 })
  const full = run(c, rules, cf)
  assert.ok(full.trades.length > 5, 'yeterli işlem olmalı')
  for (const k of [120, 200, 301]) {
    const cut = run(c.slice(0, k + 1), rules, { ...cf, endTime: T0 + 1000 * H })
    const mut = c.map((x, i) => (i > k ? { ...x, open: x.open * 3 + 7, high: x.high * 3 + 9, low: x.low * 0.2, close: x.close * 0.5 } : x))
    const pert = run(mut, rules, cf)
    const lim = c[k].time
    const pick = (r) => r.trades.filter((t) => t.exitTime < lim && t.reason !== 'end_of_data')
    assert.deepEqual(pick(cut), pick(full), `kesik k=${k}`)
    assert.deepEqual(pick(pert), pick(full), `bozuk gelecek k=${k}`)
    const eq = (r) => r.equity.filter((e) => e.time <= lim)
    assert.deepEqual(eq(pert), eq(full), `özsermaye eğrisi k=${k}`)
  }
})

test('SL: seviyede dolar; boşlukta açılışta dolar (imkânsız fiyat yok)', () => {
  const rules = { ...lvl, longExit: [] }
  const base = [[10, 10], [10, 10], [10, 10], [10, 11], [11.2, 11.3]]
  // SL %5 → 11.2*0.95 = 10.64; 5. mumda low 10.0, open 12 → SL seviyesinde
  let r = run(mk([...base, [12, 10.2, 12.1, 10.0], [10, 10]]), rules, cfg({ stopLossPct: 5 }))
  assert.equal(r.trades[0].reason, 'stop'); assert.ok(Math.abs(r.trades[0].exitPrice - 10.64) < 1e-9)
  assert.ok(Math.abs(r.trades[0].r + 1) < 1e-9, 'SL\'ye tam vuruş ≈ -1R')
  // boşluk: açılış 10.0 < SL → 10.0'da dolar
  r = run(mk([...base, [10.0, 9.8, 10.1, 9.7], [10, 10]]), rules, cfg({ stopLossPct: 5 }))
  assert.equal(r.trades[0].exitPrice, 10.0)
})

test('TP: hedefte dolar; aynı mumda hem SL hem TP görülürse SL önce (temkinli)', () => {
  const rules = { ...lvl, longExit: [] }
  const base = [[10, 10], [10, 10], [10, 10], [10, 11], [11.2, 11.3]]
  let r = run(mk([...base, [11.4, 12.5, 12.6, 11.3], [10, 10]]), rules, cfg({ takeProfitPct: 10 }))
  assert.equal(r.trades[0].reason, 'target'); assert.ok(Math.abs(r.trades[0].exitPrice - 11.2 * 1.1) < 1e-9)
  r = run(mk([...base, [11.4, 11.4, 13, 9]]), rules, cfg({ takeProfitPct: 10, stopLossPct: 5 }))
  assert.equal(r.trades[0].reason, 'stop')
})

test('short: giriş/çıkış ve kâr yönü; allowShort kapalıyken short açılmaz', () => {
  const dn = [[10, 10], [10, 10], [10, 10], [10, 9], [8.8, 8], [8, 7], [7, 9], [9.2, 9], [9, 9]]
  const rules = { longEntry: [], longExit: [], shortEntry: cross(CL, 'crosses_below', 9.5), shortExit: cross(CL, 'crosses_above', 8.5) }
  const r = run(mk(dn), rules, cfg({ allowLong: false, allowShort: true }))
  assert.equal(r.trades.length, 1)
  const t = r.trades[0]; assert.equal(t.side, 'short'); assert.equal(t.entryPrice, 8.8); assert.equal(t.exitPrice, 9.2)
  assert.ok(Math.abs(t.pnl - (1000 / 8.8) * (8.8 - 9.2)) < 1e-9)
  assert.throws(() => run(mk(dn), rules, cfg({ allowLong: true, allowShort: false })), /Long giriş/)
  assert.throws(() => run(mk(dn), rules, cfg({ allowLong: false, allowShort: false })), /en az biri/)
})

test('ters sinyal: long → short aynı açılışta devir (reverse)', () => {
  const arr = [[10, 10], [10, 10], [10, 10], [10, 11], [11, 12], [12, 12], [12, 9], [9, 8], [8, 8], [8, 8]]
  const rules = { longEntry: cross(CL, 'crosses_above', 10.5), longExit: [], shortEntry: cross(CL, 'crosses_below', 10.5), shortExit: [] }
  const r = run(mk(arr), rules, cfg({ allowShort: true }))
  assert.deepEqual(r.trades.map((t) => [t.side, t.reason]), [['long', 'reverse'], ['short', 'end_of_data']])
  assert.equal(r.trades[0].exitTime, r.trades[1].entryTime)
})

test('maliyetler: komisyon + spread + slipaj aleyhe işler ve toplam maliyet hesaplanır', () => {
  const c = { kind: 'crypto', commissionPct: 0.1, spreadPct: 0.2, slippagePct: 0.1 }
  const r = run(mk(UP), lvl, cfg({ costs: c }))
  const t = r.trades[0]
  const entry = 11.2 + 11.2 * 0.002 / 2 + 11.2 * 0.001
  const exit = 10.8 - 10.8 * 0.002 / 2 - 10.8 * 0.001
  assert.ok(Math.abs(t.entryPrice - entry) < 1e-9 && Math.abs(t.exitPrice - exit) < 1e-9)
  const q = 1000 / entry
  const comm = q * entry * 0.001 + q * exit * 0.001
  assert.ok(Math.abs(t.costs - comm) < 1e-9)
  assert.ok(Math.abs(t.pnl - (q * (exit - entry) - comm)) < 1e-9)
  assert.ok(t.pnl < (1000 / 11.2) * (10.8 - 11.2), 'maliyetli sonuç maliyetsizden kötü')
})

test('FX maliyet modeli ayrı: pip spread/slipaj; JPY pip 0.01', () => {
  assert.equal(E.pipSizeFor('USDJPY'), 0.01); assert.equal(E.pipSizeFor('EURUSD'), 0.0001); assert.equal(E.pipSizeFor('EUR-JPY'), 0.01)
  assert.equal(E.defaultCosts('fx', 'EURUSD').kind, 'fx'); assert.equal(E.defaultCosts('crypto').kind, 'crypto')
  const arr = UP.map(([o, c]) => [o / 10, c / 10]) // 1.0xx fiyatları
  const c = { kind: 'fx', commissionPct: 0, spreadPips: 2, slippagePips: 1, pipSize: 0.0001 }
  const rules = { ...lvl, longEntry: cross(CL, 'crosses_above', 1.05), longExit: cross(CL, 'crosses_below', 1.15) }
  const r = run(mk(arr), rules, cfg({ costs: c }))
  assert.ok(Math.abs(r.trades[0].entryPrice - (1.12 + 0.0001 + 0.0001)) < 1e-12)  // yarım spread (1 pip) + slipaj (1 pip)
  assert.ok(Math.abs(r.trades[0].exitPrice - (1.08 - 0.0001 - 0.0001)) < 1e-12)
})

test('metrikler elle hesaplanan işlemlerle', () => {
  const tr = (pnl, r) => ({ side: 'long', entryTime: 0, entryPrice: 1, exitTime: 1, exitPrice: 1, qty: 1, pnl, costs: 1, pnlPct: 0, r, reason: 'signal', bars: 1 })
  const trades = [tr(100, 2), tr(-50, -1), tr(30, 0.6), tr(-20, -0.4)]
  const eq = [1000, 1100, 1050, 1000, 1060, 1040].map((e, i) => ({ time: i, equity: e }))
  const m = E.computeMetrics(trades, eq, 1000)
  assert.equal(m.netProfit, 60); assert.equal(m.grossProfit, 130); assert.equal(m.grossLoss, -70)
  assert.equal(m.winRate, 50); assert.ok(Math.abs(m.profitFactor - 130 / 70) < 1e-12)
  assert.equal(m.totalTrades, 4); assert.equal(m.avgWin, 65); assert.equal(m.avgLoss, -35); assert.equal(m.expectancy, 15)
  assert.ok(Math.abs(m.avgR - 0.3) < 1e-12)
  assert.equal(m.maxDrawdown, 100); assert.ok(Math.abs(m.maxDrawdownPct - (100 / 1100) * 100) < 1e-9)
  assert.equal(m.totalCosts, 4); assert.equal(m.finalEquity, 1040)
  // SL'siz işlemde R hesaplanmaz; işlem yoksa oranlar null
  assert.equal(E.computeMetrics([tr(10, null)], [], 1000).avgR, null)
  const z = E.computeMetrics([], [], 1000); assert.equal(z.winRate, null); assert.equal(z.profitFactor, null); assert.equal(z.expectancy, null)
})

test('özsermaye eğrisi gerçekleşmemiş kârı içerir; son pozisyon veri sonunda kapanır', () => {
  const r = run(mk([[10, 10], [10, 10], [10, 10], [10, 11], [11.2, 12], [12, 13]]), lvl, cfg())
  assert.equal(r.trades.length, 1); assert.equal(r.trades[0].reason, 'end_of_data')
  const last = r.equity[r.equity.length - 1]
  assert.ok(last.equity > 1000); assert.ok(Math.abs(last.equity - r.metrics.finalEquity) < 1e-9)
  assert.ok(Math.abs(r.metrics.finalEquity - (1000 + r.metrics.netProfit)) < 1e-6)
})

test('kapanmamış son mum teste dahil edilmez ve raporlanır', () => {
  const c = mk(UP)
  const now = c[c.length - 1].time + 100 // son mum hâlâ işliyor
  const r = E.runBacktest(c, lvl, cfg(), { tf: '1H', now })
  assert.ok(r.issues.some((x) => x.kind === 'partial_last'))
  assert.equal(r.lastBar, c[c.length - 2].time)
})

test('tarih aralığı: başlangıç öncesi mumlar yalnızca ısınma içindir, işlem açılmaz', () => {
  const r = run(mk(UP), lvl, cfg({ startTime: T0 + 5 * H }))
  assert.equal(r.trades.length, 0)
  assert.equal(r.firstBar, T0 + 5 * H)
})

test('eksik veri raporu: boşluk, geç başlangıç, boş aralık; FX hafta sonu boşluk sayılmaz', () => {
  const full = mk(UP)
  const gapped = full.filter((_, i) => i !== 5 && i !== 6)
  const r = run(gapped, lvl, cfg())
  assert.ok(r.issues.some((x) => x.kind === 'gap' && /1 veri boşluğu/.test(x.message)))
  assert.ok(run(full, lvl, cfg({ startTime: T0 - 20 * H })).issues.some((x) => x.kind === 'late_start'))
  assert.ok(run(full, lvl, cfg({ startTime: T0 + 900 * H, endTime: T0 + 990 * H })).issues.some((x) => x.kind === 'empty'))
  assert.ok(run([], lvl, cfg()).issues.some((x) => x.kind === 'empty'))
  // FX: Cuma 22:00 → Pazar 22:00 boşluğu normal; kriptoda boşluktur
  const fri = Math.floor(T0 / 86400 / 7) * 7 * 86400 + (1 + 4) * 86400 // epoch Perşembe → +? hafta içi hizası aşağıda doğrulanır
  const d = new Date((fri) * 1000).getUTCDay()
  const friday = fri + ((5 - d + 7) % 7) * 86400 + 20 * H
  const fx = [{ time: friday, open: 1, high: 1.1, low: 0.9, close: 1, volume: 1 }, { time: friday + 49 * H, open: 1, high: 1.1, low: 0.9, close: 1, volume: 1 }]
  const cf = (k) => cfg({ startTime: friday, endTime: friday + 100 * H, costs: k === 'fx' ? E.defaultCosts('fx') : noCost })
  const a = E.assessData(fx, '1H', cf('fx'), 'fx', 0); assert.ok(!a.some((x) => x.kind === 'gap'), 'FX hafta sonu')
  const b = E.assessData(fx, '1H', cf('crypto'), 'crypto', 0); assert.ok(b.some((x) => x.kind === 'gap'), 'kripto boşluk')
})

test('doğrulama: bozuk ayar/koşul reddedilir', () => {
  assert.ok(E.validateConfig(cfg({ capital: 0 })).length)
  assert.ok(E.validateConfig(cfg({ sizing: { mode: 'percent', value: 150 } })).length)
  assert.ok(E.validateConfig(cfg({ stopLossPct: 100 })).length)
  assert.ok(E.validateConfig(cfg({ endTime: T0 })).length)
  assert.ok(E.validateConfig(cfg({ costs: { ...noCost, commissionPct: -1 } })).length)
  assert.deepEqual(E.validateConfig(cfg()), [])
  assert.ok(R.validateRules({ longEntry: cross({ t: 'sma', n: 0 }, 'gt', 1), longExit: [], shortEntry: [], shortExit: [] }, true, false).length)
  assert.ok(R.validateParams('ma_cross', { ...R.DEFAULT_PARAMS, fast: 30, slow: 10 }).length)
  assert.ok(R.validateParams('rsi_levels', { ...R.DEFAULT_PARAMS, oversold: 80, overbought: 70 }).length)
  assert.ok(R.validateParams('level_break', { ...R.DEFAULT_PARAMS, level: 0 }).length)
  assert.deepEqual(R.validateParams('ma_cross', R.DEFAULT_PARAMS), [])
})

test('RSI (Wilder): sürekli yükselişte 100, sürekli düşüşte 0, sabitte 50; 0..100 aralığı', () => {
  const up = Array.from({ length: 30 }, (_, i) => 10 + i)
  assert.equal(R.rsiSeries(up, 14)[29], 100)
  assert.equal(R.rsiSeries(up.slice().reverse(), 14)[29], 0)
  assert.equal(R.rsiSeries(new Array(30).fill(5), 14)[29], 50)
  assert.equal(R.rsiSeries(up, 14)[13], null); assert.notEqual(R.rsiSeries(up, 14)[14], null)
  const wav = Array.from({ length: 100 }, (_, i) => 50 + 10 * Math.sin(i / 3))
  for (const v of R.rsiSeries(wav, 14)) if (v !== null) assert.ok(v >= 0 && v <= 100)
})

test('hazır stratejiler: MA kesişimi, RSI, seviye kırılımı işlem üretir; özel koşullar çalışır', () => {
  const arr = []; let p = 100
  for (let i = 0; i < 500; i++) { const o = p; p = 100 + 10 * Math.sin(i / 9) + 2 * Math.sin(i / 2); arr.push([o, p]) }
  const c = mk(arr)
  const P = { ...R.DEFAULT_PARAMS, fast: 5, slow: 20, level: 100, rsiPeriod: 7, oversold: 35, overbought: 65 }
  for (const id of ['ma_cross', 'rsi_levels', 'level_break']) {
    const r = run(c, R.presetRules(id, P), cfg({ allowShort: true }))
    assert.ok(r.trades.length > 3, id)
    assert.ok(r.trades.every((t) => t.exitTime >= t.entryTime && t.entryTime >= T0))
    assert.equal(r.equity.length, r.barsUsed)
  }
  // özel: RSI < 40 VE kapanış > SMA(50)
  const custom = { longEntry: [{ left: { t: 'rsi', n: 7 }, op: 'lt', right: { t: 'const', v: 40 } }, { left: CL, op: 'gt', right: { t: 'sma', n: 50 } }], longExit: cross({ t: 'rsi', n: 7 }, 'crosses_above', 60), shortEntry: [], shortExit: [] }
  assert.ok(run(c, custom, cfg()).trades.length >= 1)
})

test('dışa aktarma: JSON ve CSV (UTC, uyarı metni, işlem satırları)', () => {
  const r = run(mk(UP), lvl, cfg())
  const j = JSON.parse(E.resultToJson(r, cfg(), lvl, { symbol: 'X', exchange: 'Binance', timeframe: '1H', strategy: 'özel', params: {}, generatedAt: 1 }))
  assert.match(j.disclaimer, /garanti/); assert.match(j.disclaimer, /Tick/); assert.equal(j.trades.length, 1); assert.equal(j.metrics.totalTrades, 1)
  const csv = E.tradesToCsv(r).trim().split('\n')
  assert.equal(csv.length, 2); assert.match(csv[1], /^long,\d{4}-\d\d-\d\dT.*Z,11\.2,/)
})

test('veri yükleme: geriye sayfalama, tekrarsız, sınır ve tükenme bildirimi', async () => {
  const all = mk(Array.from({ length: 2500 }, (_, i) => [100 + i, 100 + i]))
  const fetchPage = async (end) => { const src = end === undefined ? all : all.filter((x) => x.time < end); return src.slice(-D.PAGE_LIMIT) }
  let r = await D.loadSource(fetchPage, all[0].time, 10)
  assert.equal(r.candles.length, 2500); assert.ok(r.exhausted && !r.capped); assert.equal(r.pages, 3)
  r = await D.loadSource(fetchPage, all[2400].time, 10)
  assert.equal(r.pages, 1); assert.ok(!r.exhausted && !r.capped)
  r = await D.loadSource(fetchPage, 0, 2)
  assert.ok(r.capped && !r.exhausted && r.candles.length === 2000)
  for (let i = 1; i < r.candles.length; i++) assert.ok(r.candles[i].time > r.candles[i - 1].time)
  // tf birleştirme: veri bitmediyse eksik başlangıç kovası atılır
  const src = mk(Array.from({ length: 30 }, (_, i) => [1, 1]), H, T0 + 2 * H) // 02:00'den başlar → 4H ilk kova (00-04) eksik
  assert.equal(D.prepareCandles(src, '4H', false)[0].time, T0 + 4 * H)
  assert.equal(D.prepareCandles(src, '4H', true)[0].time, T0)
  const ac = new AbortController(); ac.abort()
  await assert.rejects(D.loadSource(fetchPage, 0, 5, ac.signal), /abort/)
})
