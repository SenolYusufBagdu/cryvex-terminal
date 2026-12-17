// Part B-4: watchlist yönetimi (çoklu liste, grup, sürükle-sırala, sütun/sıralama, kalıcılık, v1 geçişi) ve alarm seviyesi yardımcıları.
import test from 'node:test'
import assert from 'node:assert/strict'
import { WatchlistsStore, loadState, viewRows, WATCHLISTS_KEY, defaultState } from '../frontend/src/watchlist/lists.ts'
import { withLevel, toAlertInput, conditionMark, priceLineLevel } from '../frontend/src/alerts/forms.ts'

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m } }
const names = (s, ex = 'binance') => s.symbols(ex)
const tk = (o) => new Map(Object.entries(o).map(([k, v]) => [k, { price: v[0], change_pct: v[1], volume_24h: v[2] }]))

test('varsayılan: her borsada Ana liste ve 10 sembol; Binance/Coinbase ayrı', () => {
  const s = new WatchlistsStore(mem())
  assert.equal(names(s).length, 10); assert.ok(names(s)[0].endsWith('USDT')); assert.ok(names(s, 'coinbase')[0].endsWith('-USD'))
})

test('ekle/çıkar, tekrar eklenmez; liste oluştur/yeniden adlandır/sil', () => {
  const s = new WatchlistsStore(mem())
  s.add('binance', 'PEPEUSDT'); s.add('binance', 'PEPEUSDT'); assert.equal(names(s).filter((x) => x === 'PEPEUSDT').length, 1)
  s.remove('binance', 'PEPEUSDT'); assert.ok(!names(s).includes('PEPEUSDT'))
  assert.equal(s.createList('binance', 'Scalp'), null)
  assert.match(s.createList('binance', 'scalp'), /zaten/); assert.ok(s.createList('binance', '  '))
  assert.equal(s.active('binance').name, 'Scalp'); assert.deepEqual(names(s), [])
  s.add('binance', 'BTCUSDT'); assert.deepEqual(names(s), ['BTCUSDT'])
  assert.equal(s.renameList('binance', s.active('binance').id, 'Swing'), null)
  assert.ok(s.renameList('binance', s.active('binance').id, 'Ana liste'))
  const id = s.active('binance').id
  assert.equal(s.deleteList('binance', id), null); assert.equal(s.active('binance').name, 'Ana liste')
  assert.match(s.deleteList('binance', s.active('binance').id), /Son liste/)
  assert.equal(names(s, 'coinbase').length, 10) // diğer borsa etkilenmez
})

test('elle sıralama: move (sürükle-bırak) ve sınır kontrolü', () => {
  const s = new WatchlistsStore(mem())
  const before = names(s)
  s.move('binance', 0, 3); assert.deepEqual(names(s).slice(0, 4), [before[1], before[2], before[3], before[0]])
  s.move('binance', 3, 0); assert.deepEqual(names(s), before)
  s.move('binance', 0, 99); s.move('binance', -1, 2); assert.deepEqual(names(s), before)
})

test('gruplar: ekle, taşı, daralt, sil (semboller kalır)', () => {
  const s = new WatchlistsStore(mem())
  assert.equal(s.addGroup('binance', 'Majörler'), null); assert.ok(s.addGroup('binance', ''))
  const gid = s.active('binance').items.find((i) => i.k === 'g').id
  s.moveToGroup('binance', 'SOLUSDT', gid)
  let rows = viewRows(s.active('binance'), s.state.sort, new Map(), false, [])
  const gi = rows.findIndex((r) => r.kind === 'group')
  assert.equal(rows[gi].count, 1); assert.equal(rows[gi + 1].symbol, 'SOLUSDT')
  s.toggleGroup('binance', gid)
  rows = viewRows(s.active('binance'), s.state.sort, new Map(), false, [])
  assert.ok(!rows.some((r) => r.symbol === 'SOLUSDT') && rows.find((r) => r.kind === 'group').collapsed)
  s.moveToGroup('binance', 'SOLUSDT', null) // grupsuz bölüme geri
  assert.equal(viewRows(s.active('binance'), s.state.sort, new Map(), false, []).find((r) => r.kind === 'group').count, 0)
  s.moveToGroup('binance', 'SOLUSDT', gid); s.removeGroup('binance', gid)
  assert.ok(names(s).includes('SOLUSDT') && !s.active('binance').items.some((i) => i.k === 'g'))
})

test('sıralama: ad/fiyat/hacim/değişim, artan/azalan; bilinmeyen sonda; grup içinde', () => {
  const s = new WatchlistsStore(mem())
  const l = { id: 'x', name: 'x', items: [{ k: 's', s: 'B' }, { k: 's', s: 'A' }, { k: 's', s: 'C' }, { k: 'g', id: 'g1', name: 'G', collapsed: false }, { k: 's', s: 'Z' }, { k: 's', s: 'Y' }] }
  const t = tk({ A: [10, 1, 500], B: [30, -2, 100], Y: [5, 9, 7] }) // C, Z: ticker yok
  const order = (key, dir) => viewRows(l, { key, dir }, t, false, []).filter((r) => r.kind === 'symbol').map((r) => r.symbol).join('')
  assert.equal(order('manual', 'asc'), 'BACZY')
  assert.equal(order('name', 'asc'), 'ABCYZ'); assert.equal(order('name', 'desc'), 'CBAZY')
  assert.equal(order('price', 'asc'), 'ABCYZ'.replace('ABC', 'ABC')) // A10<B30; C(yok) sonda; grup2: Y(5), Z(yok)
  assert.equal(order('price', 'desc'), 'BACYZ')
  assert.equal(order('volume', 'desc'), 'ABCYZ')
  assert.equal(order('change', 'desc'), 'ABCYZ'); assert.equal(order('change', 'asc'), 'BACYZ')
  assert.equal(viewRows(l, { key: 'manual', dir: 'asc' }, t, true, ['A']).filter((r) => r.kind === 'symbol').map((r) => r.symbol).join(''), 'A')
  s.setSort('price'); assert.equal(s.state.sort.key, 'price'); s.setSort('price'); assert.equal(s.state.sort.dir, 'asc')
})

test('sütunlar ve ayarların kalıcılığı + favoriler', () => {
  const m = mem(); const s = new WatchlistsStore(m)
  s.setColumns({ volume: false }); s.setSort('change', 'desc'); s.toggleFavorite('binance', 'BTCUSDT'); s.createList('binance', 'Liste 2'); s.add('binance', 'ETHUSDT'); s.addGroup('binance', 'G')
  const s2 = new WatchlistsStore(m) // yeniden başlatma
  assert.deepEqual(s2.state.columns, { price: true, change: true, volume: false })
  assert.deepEqual(s2.state.sort, { key: 'change', dir: 'desc' })
  assert.deepEqual(s2.state.ex.binance.favorites, ['BTCUSDT'])
  assert.equal(s2.active('binance').name, 'Liste 2'); assert.deepEqual(names(s2), ['ETHUSDT']); assert.equal(s2.active('binance').items.length, 2)
})

test('eski v1 kaydı yeni biçime taşınır; bozuk kayıt varsayılana döner', () => {
  const m = mem(); m.setItem('bgd.watchlist.v1', JSON.stringify({ lists: { binance: ['BTCUSDT', 'XRPUSDT', 'BTCUSDT'], coinbase: ['ETH-USD'] }, favorites: { binance: ['XRPUSDT'], coinbase: [] } }))
  const s = new WatchlistsStore(m)
  assert.deepEqual(names(s), ['BTCUSDT', 'XRPUSDT']); assert.deepEqual(names(s, 'coinbase'), ['ETH-USD']); assert.deepEqual(s.state.ex.binance.favorites, ['XRPUSDT'])
  const bad = mem(); bad.setItem(WATCHLISTS_KEY, '{bozuk')
  assert.equal(loadState(bad).ex.binance.lists[0].items.length, defaultState().ex.binance.lists[0].items.length)
  const bad2 = mem(); bad2.setItem(WATCHLISTS_KEY, JSON.stringify({ ex: { binance: { lists: [{ id: 'a', name: 'A', items: [{ k: 's', s: 'X' }, { k: 'zz' }, 5] }], activeId: 'yok' } }, sort: { key: 'hack' } }))
  const l2 = loadState(bad2)
  assert.equal(l2.ex.binance.activeId, 'a'); assert.equal(l2.ex.binance.lists[0].items.length, 1); assert.equal(l2.sort.key, 'manual')
})

test('alarm seviyesi: withLevel yalnızca fiyat alarmında, diğer alanlar korunur', () => {
  const a = { id: 'x', name: 'n', exchange: 'binance', symbol: 'BTCUSDT', timeframe: '1H', condition: 'price_above', params: { level: 100 }, repeat: 'once', cooldown_sec: 5, notify_telegram: false, notify_desktop: true, active: true, note: 'k', trigger_count: 3 }
  const i = withLevel(a, 123.5)
  assert.equal(i.params.level, 123.5); assert.equal(a.params.level, 100); assert.equal(i.name, 'n'); assert.equal(i.cooldown_sec, 5); assert.ok(!('trigger_count' in i) && !('id' in i))
  assert.equal(withLevel(a, -1), null); assert.equal(withLevel(a, NaN), null)
  assert.equal(withLevel({ ...a, condition: 'rsi_level', params: { level: 30 } }, 40), null)
  assert.equal(priceLineLevel(a), 100); assert.deepEqual(toAlertInput(a).params, { level: 100 })
  assert.equal(conditionMark('price_above').mark, '▲'); assert.equal(conditionMark('price_below').mark, '▼'); assert.equal(conditionMark('price_touch').mark, '◆')
})
