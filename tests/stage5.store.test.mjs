// Aşama 5: sekme deposu (kalıcılık, eski tercihlerden geçiş, prefs yansıması), istek paylaşımı, çizim görünümleri.
import test from 'node:test'
import assert from 'node:assert/strict'
import { TabsStore, TABS_KEY, PREFS_KEY } from '../frontend/src/charts/tabsStore.ts'
import { dedupe, inflightCount } from '../frontend/src/services/dedupe.ts'
import { DrawingsStore } from '../frontend/src/drawings/store.ts'
import { activePane, activeTab } from '../frontend/src/charts/panes.ts'

const mem = (init = {}) => { const m = new Map(Object.entries(init)); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) } }
const PR = { exchange: 'Binance', symbol: 'BTCUSDT', base: 'BTC', timeframe: '4H', chartType: 'Candlestick' }

test('eski kullanıcı: yalnızca bgd.prefs.v2 varsa tek sekme/tek grafik oluşur', () => {
  const st = mem({ [PREFS_KEY]: JSON.stringify(PR) }); const s = new TabsStore(st); const t = activeTab(s.getState())
  assert.equal(s.getState().tabs.length, 1); assert.equal(t.panes.length, 1); assert.equal(activePane(t).timeframe, '4H'); assert.equal(activePane(t).id, 'main')
  assert.ok(st.m.has(TABS_KEY))
})

test('kalıcılık gidiş-dönüş; etkin pano tercihleri bgd.prefs.v2\'ye yansır', () => {
  const st = mem({ [PREFS_KEY]: JSON.stringify(PR) }); const s = new TabsStore(st)
  s.setLayout('2x2'); const second = activeTab(s.getState()).panes[1].id
  s.setActivePane(second); s.setActivePrefs({ ...PR, symbol: 'ETHUSDT', base: 'ETH', timeframe: '1D' })
  assert.equal(JSON.parse(st.m.get(PREFS_KEY)).symbol, 'ETHUSDT')
  const s2 = new TabsStore(st); const t = activeTab(s2.getState())
  assert.equal(t.layout, '2x2'); assert.equal(t.active, second); assert.deepEqual(t.panes.map((p) => p.symbol), ['BTCUSDT', 'ETHUSDT', 'BTCUSDT', 'BTCUSDT'])  // bağımsız: yalnızca değiştirilen pano
})

test('bozuk kayıt: sessizce tercihlere dönülür, çökme yok', () => {
  const st = mem({ [PREFS_KEY]: JSON.stringify(PR), [TABS_KEY]: '{"tabs":[{"id":1}]' })
  const s = new TabsStore(st); assert.equal(s.getState().tabs.length, 1)
})

test('boyutlandırma: sürükleme sırasında yazmaz, commit() yazar', () => {
  const st = mem({ [PREFS_KEY]: JSON.stringify(PR) }); const s = new TabsStore(st); s.setLayout('2x1')
  const before = st.m.get(TABS_KEY); s.resize('cols', 0, 0.2)
  assert.equal(st.m.get(TABS_KEY), before); s.commit(); assert.notEqual(st.m.get(TABS_KEY), before)
  assert.ok(Math.abs(activeTab(s.getState()).cols[0] - 0.7) < 1e-9)
})

test('dedupe: eşzamanlı özdeş istekler tek çağrı; iptal yalnızca çağıranı ayırır', async () => {
  let calls = 0; let release
  const run = () => { calls++; return new Promise((r) => { release = () => r('ok') }) }
  const c = new AbortController()
  const a = dedupe('k', run); const b = dedupe('k', run, c.signal)
  assert.equal(calls, 1); assert.equal(inflightCount(), 1)
  c.abort(); await assert.rejects(b, { name: 'AbortError' })
  release(); assert.equal(await a, 'ok'); assert.equal(inflightCount(), 0)
  const d = dedupe('k', async () => { calls++; return 'yeni' }); assert.equal(await d, 'yeni'); assert.equal(calls, 2)  // bitince yeni istek
})

test('dedupe: hata tüm bekleyenlere yayılır ve kayıt temizlenir', async () => {
  const run = () => Promise.reject(new Error('x'))
  await Promise.all([assert.rejects(dedupe('e', run)), assert.rejects(dedupe('e', run))])
  assert.equal(inflightCount(), 0)
})

test('çizim görünümleri: veri paylaşılır, kapsam/seçim/araç ayrıdır, değişiklik kardeşleri bilgilendirir', () => {
  const st = mem(); const root = new DrawingsStore(st); const a = root.fork(); const b = root.fork()
  a.setScope('Binance|BTCUSDT'); b.setScope('Binance|BTCUSDT'); const other = root.fork(); other.setScope('Binance|ETHUSDT')
  let bumps = 0; b.subscribe(() => bumps++)
  a.setTool('horizontal'); assert.equal(b.tool, null)
  const d = a.create('horizontal', [{ time: 1, price: 10 }])
  assert.equal(a.list().length, 1); assert.equal(b.list().length, 1); assert.equal(other.list().length, 0); assert.ok(bumps >= 1)
  a.select(a.list()[0].id); assert.equal(b.selectedId, null)
  assert.equal(root.clipboard, a.clipboard)
  a.dispose(); a.save(); assert.ok(JSON.parse(st.m.get('bgd.drawings.v1')).scopes['Binance|BTCUSDT'].length === 1)
  void d
})

test('kayıt linksV ile işaretlenir ve yeniden yüklemede kullanıcının bağlantı seçimi korunur', () => {
  const st = mem({ [PREFS_KEY]: JSON.stringify(PR) }); const s = new TabsStore(st)
  s.setLayout('2x1'); const t0 = activeTab(s.getState()); s.setLink(t0.panes[0].id, { linkSymbol: true }); s.setLink(t0.panes[1].id, { linkSymbol: true, linkCrosshair: true })
  assert.equal(JSON.parse(st.m.get(TABS_KEY)).linksV, 2)
  const t = activeTab(new TabsStore(st).getState())
  assert.deepEqual(t.panes.map((p) => [p.linkSymbol, p.linkCrosshair]), [[true, false], [true, true]])
})
