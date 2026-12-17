// Aşama 1: çizimlerde zaman dilimi görünürlüğü, güncelleme zamanı, içe aktarma önizleme/birleştir/değiştir.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DrawingsStore } from '../frontend/src/drawings/store.ts'

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, v) } }
const mk = (scope = 'fx|EURUSD') => { const s = new DrawingsStore(mem()); s.setScope(scope); return s }

test('çizim sembole bağlıdır: zaman dilimi değişince kaybolmaz; kısıt varsa yalnızca seçili dilimlerde görünür', () => {
  const s = mk()
  const d = s.create('horizontal', [{ time: 1000, price: 1.1 }])
  for (const tf of ['1H', '4H', '1D']) { s.setTimeframe(tf); assert.equal(s.list().length, 1); assert.equal(s.isShown(s.list()[0]), true) } // aynı çizim tüm dilimlerde
  s.update(d.id, { timeframes: ['1H', '4H'] })
  s.setTimeframe('1H'); assert.equal(s.isShown(s.get(d.id)), true)
  s.setTimeframe('4H'); assert.equal(s.isShown(s.get(d.id)), true)
  s.setTimeframe('1D'); assert.equal(s.isShown(s.get(d.id)), false); assert.equal(s.list().length, 1) // gizli ama silinmedi
  s.update(d.id, { hidden: true }); s.setTimeframe('1H'); assert.equal(s.isShown(s.get(d.id)), false)
})
test('fiyat ve zaman koordinatları zaman diliminden bağımsız korunur', () => {
  const s = mk(); const d = s.create('trend', [{ time: 1700000000, price: 1.0843 }, { time: 1700086400, price: 1.0911 }])
  s.setTimeframe('1H'); s.setTimeframe('1W')
  assert.deepEqual(s.get(d.id).points, [{ time: 1700000000, price: 1.0843 }, { time: 1700086400, price: 1.0911 }])
})
test('createdAt/updatedAt: güncellemede updatedAt ilerler; kalıcı kayıttan geri gelir; geçersiz dilim atılır', async () => {
  const st = mem(); const s = new DrawingsStore(st); s.setScope('fx|EURUSD')
  const d = s.create('horizontal', [{ time: 1, price: 1 }]); const c0 = d.createdAt
  await new Promise((r) => setTimeout(r, 5)); s.update(d.id, { timeframes: ['1H', 'XX'] })
  assert.ok(s.get(d.id).updatedAt > c0); assert.equal(s.get(d.id).createdAt, c0)
  s.save(); const s2 = new DrawingsStore(st); s2.setScope('fx|EURUSD')
  assert.deepEqual(s2.get(d.id).timeframes, ['1H']); assert.equal(s2.get(d.id).createdAt, c0)
})
const file = (scopes) => JSON.stringify({ version: 1, scopes })
const D = (id, scope, extra = {}) => ({ id, tool: 'horizontal', points: [{ time: 1, price: 2 }], style: {}, text: '', name: '', locked: false, hidden: false, scope, createdAt: 1, ...extra })

test('önizleme: yeni/yinelenen/geçersiz sayılır ve hiçbir şeyi değiştirmez; sembol eşleşmesi işaretlenir', () => {
  const s = mk('fx|EURUSD'); const mine = s.create('horizontal', [{ time: 1, price: 1 }])
  const text = file({ 'fx|EURUSD': [D(mine.id, 'fx|EURUSD'), D('n1', 'fx|EURUSD'), { id: 'bad', tool: 'nope' }], 'binance|BTCUSDT': [D('b1', 'binance|BTCUSDT')] })
  const before = s.exportJSON(); const p = s.previewImport(text)
  assert.equal(s.exportJSON(), before)
  const eur = p.scopes.find((x) => x.scope === 'fx|EURUSD'); const btc = p.scopes.find((x) => x.scope === 'binance|BTCUSDT')
  assert.deepEqual([eur.fresh, eur.duplicates, eur.invalid, eur.current], [1, 1, 1, true]); assert.deepEqual([btc.fresh, btc.current], [1, false])
})
test('geçersiz dosyalar reddedilir', () => {
  const s = mk()
  assert.throws(() => s.previewImport('bu json değil'), SyntaxError)
  assert.throws(() => s.previewImport('{"version":2,"scopes":{}}'), /Geçersiz çizim dosyası/)
  assert.throws(() => s.previewImport('{"version":1,"scopes":[]}'), /Geçersiz çizim dosyası/)
  assert.throws(() => s.previewImport('{"version":1,"scopes":{}}'), /çizim yok/)
  assert.throws(() => s.previewImport('null'), /Geçersiz/)
})
test('birleştir: mevcutlar korunur, yinelenen atlanır; seçilmeyen kapsam alınmaz', () => {
  const s = mk('fx|EURUSD'); const mine = s.create('horizontal', [{ time: 1, price: 1 }])
  const text = file({ 'fx|EURUSD': [D(mine.id, 'fx|EURUSD', { points: [{ time: 9, price: 9 }] }), D('n1', 'fx|EURUSD')], 'binance|BTCUSDT': [D('b1', 'binance|BTCUSDT')] })
  const r = s.importSelected(text, 'merge', ['fx|EURUSD'])
  assert.equal(r.added, 1); assert.equal(s.list().length, 2)
  assert.deepEqual(s.get(mine.id).points, [{ time: 1, price: 1 }])   // üzerine yazılmadı
  s.setScope('binance|BTCUSDT'); assert.equal(s.list().length, 0)    // seçilmedi
})
test('değiştir: seçili kapsam dosyadakiyle değişir ve geri alınabilir', () => {
  const s = mk('fx|EURUSD'); s.create('horizontal', [{ time: 1, price: 1 }]); s.create('vertical', [{ time: 2, price: 1 }])
  const r = s.importSelected(file({ 'fx|EURUSD': [D('only', 'fx|EURUSD')] }), 'replace', ['fx|EURUSD'])
  assert.equal(r.replaced, 2); assert.deepEqual(s.list().map((d) => d.id), ['only'])
  s.undo(); assert.equal(s.list().length, 2)
})
test('dışa → içe aktarma gidiş-dönüş: tüm alanlar korunur', () => {
  const a = mk('fx|EURUSD'); const d = a.create('trend', [{ time: 5, price: 1.2 }, { time: 9, price: 1.3 }], { text: 'not', locked: true })
  a.update(d.id, { timeframes: ['4H'], style: { color: '#ff0000', width: 3, lineStyle: 'dashed', align: 'right' } }); a.save()
  const b = new DrawingsStore(mem()); b.setScope('fx|EURUSD'); b.importSelected(a.exportJSON(), 'merge', ['fx|EURUSD'])
  const g = b.get(d.id); assert.equal(g.locked, true); assert.equal(g.text, 'not'); assert.deepEqual(g.timeframes, ['4H'])
  assert.equal(g.style.color, '#ff0000'); assert.equal(g.style.width, 3); assert.equal(g.style.lineStyle, 'dashed'); assert.equal(g.style.align, 'right'); assert.deepEqual(g.points, d.points)
})
