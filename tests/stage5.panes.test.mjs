// Aşama 5: sekme/pano modeli — düzenler, bağlantı grupları, boyutlar, doğrulama (saf mantık).
import test from 'node:test'
import assert from 'node:assert/strict'
import * as P from '../frontend/src/charts/panes.ts'

const PR = { exchange: 'Binance', symbol: 'BTCUSDT', base: 'BTC', timeframe: '1H', chartType: 'Candlestick' }
const tab = (layout = '1') => P.setLayout(P.newTab(PR, 'main'), layout)

const linkAll = (t) => t.panes.reduce((x, p) => P.setLink(x, p.id, { linkSymbol: true }), t)

test('düzenler: pano sayısı = sütun×satır; yeni panolar farklı zaman diliminde, hepsi BAĞIMSIZ', () => {
  for (const [id, n] of [['1', 1], ['2x1', 2], ['1x2', 2], ['2x2', 4], ['3x1', 3], ['4x1', 4], ['3x2', 6]]) {
    const t = tab(id); assert.equal(t.panes.length, n, id); assert.equal(t.cols.length * t.rows.length, n)
    assert.equal(new Set(t.panes.map((p) => p.timeframe)).size, n, `${id}: zaman dilimleri farklı`)
    assert.ok(t.panes.every((p) => p.symbol === 'BTCUSDT' && !p.linkSymbol && !p.linkTf && !p.linkCrosshair && !p.linkRange))
    assert.equal(t.panes[0].id, 'main'); assert.equal(new Set(t.panes.map((p) => p.id)).size, n)
  }
})

test('düzen küçülünce ilk panolar korunur; etkin pano kesilecekse başa alınır', () => {
  let t = tab('2x2'); const keep = t.panes[1].id
  t = P.patchPane(t, keep, { symbol: 'ETHUSDT', base: 'ETH' })
  t = { ...t, active: t.panes[3].id }; const act = t.active
  const s = P.setLayout(t, '2x1'); assert.equal(s.panes.length, 2); assert.equal(s.panes[0].id, act); assert.equal(s.active, act)
  const u = P.setLayout(tab('2x2'), '1'); assert.equal(u.panes.length, 1); assert.equal(u.panes[0].id, 'main')
})

test('bağlantı: sembol değişimi yalnızca AYNI gruptaki bağlı panolara yayılır', () => {
  let t = linkAll(tab('2x2')); const [a, b, c, d] = t.panes.map((p) => p.id)
  t = P.setLink(t, c, { group: 'B' }); t = P.setLink(t, d, { group: 'B' })
  t = P.patchPane(t, a, { symbol: 'ETHUSDT', base: 'ETH' })
  const by = Object.fromEntries(t.panes.map((p) => [p.id, p]))
  assert.equal(by[a].symbol, 'ETHUSDT'); assert.equal(by[b].symbol, 'ETHUSDT')
  assert.equal(by[c].symbol, 'BTCUSDT'); assert.equal(by[d].symbol, 'BTCUSDT')   // B grubu etkilenmez
  t = P.patchPane(t, c, { symbol: 'SOLUSDT', base: 'SOL' })
  assert.equal(t.panes.find((p) => p.id === d).symbol, 'SOLUSDT'); assert.equal(t.panes.find((p) => p.id === a).symbol, 'ETHUSDT')
})

test('bağlantı: bağımsız pano değişmez ve yaymaz; zaman dilimi bağı ayrı çalışır', () => {
  let t = linkAll(tab('2x1')); const [a, b] = t.panes.map((p) => p.id)
  t = P.setLink(t, b, { linkSymbol: false })
  t = P.patchPane(t, a, { symbol: 'ETHUSDT', base: 'ETH' }); assert.equal(t.panes[1].symbol, 'BTCUSDT')
  t = P.patchPane(t, b, { symbol: 'SOLUSDT', base: 'SOL' }); assert.equal(t.panes[0].symbol, 'ETHUSDT')
  // zaman dilimi: yalnızca iki taraf da linkTf ise
  t = P.setLink(t, a, { linkTf: true }); t = P.patchPane(t, a, { timeframe: '1D' }); assert.notEqual(t.panes[1].timeframe, '1D')
  t = P.setLink(t, b, { linkTf: true }); assert.equal(t.panes[1].timeframe, '1D')   // bağlanırken gruptaki değeri alır
  t = P.patchPane(t, b, { timeframe: '4H' }); assert.equal(t.panes[0].timeframe, '4H')
})

test('sembol bağı: borsa da birlikte yayılır (veriler birleştirilmez, her pano kendi borsasını gösterir)', () => {
  let t = linkAll(tab('2x1')); const [a] = t.panes.map((p) => p.id)
  t = P.patchPane(t, a, { exchange: 'Coinbase', symbol: 'ETH-USD', base: 'ETH' })
  assert.deepEqual(t.panes.map((p) => [p.exchange, p.symbol]), [['Coinbase', 'ETH-USD'], ['Coinbase', 'ETH-USD']])
})

test('grup değişince pano yeni grubun sembolünü alır', () => {
  let t = linkAll(tab('2x2')); const [a, b, c] = t.panes.map((p) => p.id)
  t = P.setLink(t, a, { group: 'B' }); t = P.patchPane(t, a, { symbol: 'ETHUSDT', base: 'ETH' })
  t = P.setLink(t, c, { group: 'B' }); assert.equal(t.panes.find((p) => p.id === c).symbol, 'ETHUSDT')
  assert.equal(t.panes.find((p) => p.id === b).symbol, 'BTCUSDT')
})

test('boyut: sınır kaydırma, en az MIN_FR, toplam 1', () => {
  let f = P.equalFr(3); f = P.resizeFr(f, 0, 0.1)
  assert.ok(Math.abs(f[0] - (1 / 3 + 0.1)) < 1e-9 && Math.abs(f.reduce((x, y) => x + y) - 1) < 1e-9)
  f = P.resizeFr(f, 0, 5); assert.ok(f[1] >= P.MIN_FR - 1e-9 && f[0] <= 1 - P.MIN_FR - f[2] + 1e-9)
  f = P.resizeFr(P.equalFr(2), 0, -5); assert.ok(f[0] >= P.MIN_FR - 1e-9); assert.equal(P.resizeFr([1], 0, 0.2).length, 1)
})

test('sekmeler: ekle/kapat/taşı/döngü; son sekme kapatılamaz; üst sınır', () => {
  let s = P.initialState(PR); assert.equal(s.tabs.length, 1)
  s = P.closeTab(s, s.active); assert.equal(s.tabs.length, 1)
  s = P.addTab(s, { ...PR, symbol: 'ETHUSDT', base: 'ETH' }); s = P.addTab(s, { ...PR, symbol: 'SOLUSDT', base: 'SOL' })
  assert.equal(s.tabs.length, 3); assert.equal(P.activePane(P.activeTab(s)).symbol, 'SOLUSDT')
  s = P.moveTab(s, 2, 0); assert.equal(P.activePane(s.tabs[0]).symbol, 'SOLUSDT')
  const mid = s.tabs[1].id; s = { ...s, active: mid }; s = P.closeTab(s, mid); assert.equal(s.tabs.length, 2); assert.ok(s.tabs.some((t) => t.id === s.active))
  s = P.cycleTab(s, 1); const a1 = s.active; s = P.cycleTab(s, 1); assert.notEqual(a1, s.active); s = P.cycleTab(s, -1); assert.equal(s.active, a1)
  let big = P.initialState(PR); for (let i = 0; i < 30; i++) big = P.addTab(big, PR); assert.equal(big.tabs.length, P.MAX_TABS)
})

test('doğrulama: geçersiz/bozuk kayıtlar elenir, geçerli olanlar korunur, oranlar normalize edilir', () => {
  assert.equal(P.sanitizeTabs(null, PR), null); assert.equal(P.sanitizeTabs({ tabs: [] }, PR), null); assert.equal(P.sanitizeTabs({ tabs: 'x' }, PR), null)
  const good = P.addTab(P.initialState(PR), PR)
  const round = P.sanitizeTabs(JSON.parse(JSON.stringify(good)), PR); assert.deepEqual(round, good)
  const t4 = tab('2x2')
  const bad = { tabs: [{ ...t4, panes: t4.panes.slice(0, 3) }, { ...tab('2x1'), layout: 'zzz' }, { ...tab('2x1'), cols: [0.9, 0.9], rows: 'x', panes: [{ ...tab('2x1').panes[0], timeframe: '5m', group: 'Z' }, tab('2x1').panes[1]] }], active: 'yok' }
  const r = P.sanitizeTabs(bad, PR); assert.equal(r.tabs.length, 1)
  const t = r.tabs[0]; assert.equal(t.panes[0].timeframe, PR.timeframe); assert.equal(t.panes[0].group, 'A')
  assert.ok(Math.abs(t.cols.reduce((x, y) => x + y) - 1) < 1e-9); assert.deepEqual(t.rows, [1]); assert.equal(r.active, r.tabs[0].id)
})

test('prefsOf / paneFromPrefs gidiş-dönüş', () => {
  assert.deepEqual(P.prefsOf(P.paneFromPrefs(PR, 'x')), PR)
})

test('VARSAYILAN BAĞIMSIZLIK: bir panoda sembol/zaman dilimi değişince diğerleri değişmez (2x2: EURUSD/XAUUSD/BTCUSDT/USDJPY)', () => {
  let t = tab('2x2'); const ids = t.panes.map((p) => p.id)
  const set = [['EURUSD', 'EUR', '1H'], ['XAUUSD', 'XAU', '4H'], ['BTCUSDT', 'BTC', '1D'], ['USDJPY', 'USD', '12H']]
  ids.forEach((id, i) => { t = P.patchPane(t, id, { symbol: set[i][0], base: set[i][1], timeframe: set[i][2] }) })
  assert.deepEqual(t.panes.map((p) => [p.symbol, p.timeframe]), set.map((x) => [x[0], x[2]]))
  t = P.patchPane(t, ids[0], { symbol: 'GBPUSD', base: 'GBP', timeframe: '2H' })
  assert.deepEqual(t.panes.map((p) => [p.symbol, p.timeframe]), [['GBPUSD', '2H'], ['XAUUSD', '4H'], ['BTCUSDT', '1D'], ['USDJPY', '12H']])
})

test('bağlantı bayrakları yalnızca KULLANICI açarsa etkinleşir; crosshair/aralık bayrakları sembolü etkilemez', () => {
  let t = tab('2x1'); const [a, b] = t.panes.map((p) => p.id)
  t = P.setLink(t, a, { linkCrosshair: true }); t = P.setLink(t, b, { linkCrosshair: true, linkRange: true })
  t = P.patchPane(t, a, { symbol: 'ETHUSDT', base: 'ETH', timeframe: '1D' })
  assert.equal(t.panes[1].symbol, 'BTCUSDT'); assert.notEqual(t.panes[1].timeframe, '1D')
  assert.deepEqual([t.panes[0].linkCrosshair, t.panes[0].linkRange, t.panes[1].linkRange], [true, false, true])
  t = P.setLink(t, a, { linkSymbol: false, linkTf: false, linkCrosshair: false, linkRange: false })
  assert.deepEqual([t.panes[0].linkSymbol, t.panes[0].linkTf, t.panes[0].linkCrosshair, t.panes[0].linkRange], [false, false, false, false])
})

test('eski kayıtlar: linksV yoksa eski varsayılan sembol bağı sıfırlanır; linksV=2 ise kullanıcının seçimi korunur', () => {
  const mk = (extra) => ({ ...extra, tabs: [{ id: 't1', layout: '2x1', active: 'main', cols: [0.5, 0.5], rows: [1], panes: [
    { id: 'main', exchange: 'Binance', symbol: 'BTCUSDT', base: 'BTC', timeframe: '1H', chartType: 'Candlestick', group: 'A', linkSymbol: true, linkTf: true },
    { id: 'p2', exchange: 'Binance', symbol: 'BTCUSDT', base: 'BTC', timeframe: '4H', chartType: 'Candlestick', group: 'A', linkSymbol: true, linkTf: false }] }], active: 't1' })
  const old = P.sanitizeTabs(mk({}), PR)
  assert.ok(old.tabs[0].panes.every((p) => !p.linkSymbol && !p.linkTf), 'eski kayıt bağımsıza döner')
  assert.deepEqual(old.tabs[0].panes.map((p) => p.timeframe), ['1H', '4H'], 'düzen/sembol/zaman dilimi korunur')
  const cur = P.sanitizeTabs(mk({ linksV: P.LINKS_VERSION }), PR)
  assert.deepEqual(cur.tabs[0].panes.map((p) => [p.linkSymbol, p.linkTf]), [[true, true], [true, false]])
})
