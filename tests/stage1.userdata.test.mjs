// Aşama 1: çalışma alanı/çizim eşitleme motoru (sahte depolama + sahte API; mantık gerçek).
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectBundle, applyBundle, bootstrap, Syncer, WorkspaceActions, ACTIVE_KEY, DRAWINGS_KEY, BUNDLE_KEYS } from '../frontend/src/userdata/engine.ts'

const mem = (init = {}) => { const m = new Map(Object.entries(init)); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, String(v)), removeItem: (k) => void m.delete(k) } }
function fakeApi() {
  const a = { ws: new Map(), draws: {}, state: {}, calls: [], n: 0 }
  const api = {
    listWorkspaces: async () => [...a.ws.values()],
    createWorkspace: async (name, data) => { const w = { id: `ws-${++a.n}`, name, data, is_default: false, created: a.n, updated: a.n }; a.ws.set(w.id, w); return w },
    updateWorkspace: async (id, name, data) => { a.calls.push(['upd', id]); const w = { ...a.ws.get(id), name, data }; a.ws.set(id, w); return w },
    deleteWorkspace: async (id) => void a.ws.delete(id),
    duplicateWorkspace: async (id) => api.createWorkspace(a.ws.get(id).name + ' (kopya)', a.ws.get(id).data),
    setDefault: async (id) => { for (const w of a.ws.values()) w.is_default = w.id === id },
    drawings: async () => a.draws,
    putDrawings: async (s, items) => { a.calls.push(['draw', s, items.length]); if (items.length) a.draws[s] = items; else delete a.draws[s] },
    getState: async (k) => ({ value: a.state[k] ?? null, updated: 0 }),
    putState: async (k, v) => { a.state[k] = v },
  }
  return { api, a }
}
const D = (id) => ({ id, tool: 'horizontal', points: [{ time: 1, price: 1 }], scope: 'x' })
const drawFile = (scopes) => JSON.stringify({ version: 1, scopes })

test('paket: yalnızca beyaz liste toplanır; uygularken olmayanlar silinir', () => {
  const st = mem({ 'bgd.prefs.v2': '{"a":1}', 'bgd.shortcuts.v1': 'gizli-degil', [DRAWINGS_KEY]: 'x' })
  assert.deepEqual(collectBundle(st), { 'bgd.prefs.v2': '{"a":1}' })
  st.setItem('bgd.ui.v2', 'U')
  applyBundle(st, { 'bgd.prefs.v2': 'P2' })
  assert.equal(st.getItem('bgd.prefs.v2'), 'P2'); assert.equal(st.getItem('bgd.ui.v2'), null)
  assert.equal(st.getItem('bgd.shortcuts.v1'), 'gizli-degil'); assert.equal(st.getItem(DRAWINGS_KEY), 'x') // beyaz liste dışı dokunulmaz
  assert.ok(!BUNDLE_KEYS.includes(DRAWINGS_KEY))
})

test('açılış: yerel depo boşsa etkin çalışma alanından geri yükler (uygulama kapat-aç)', async () => {
  const { api, a } = fakeApi()
  const w = await api.createWorkspace('Scalp', { keys: { 'bgd.prefs.v2': 'SCALP' } }); a.state.active_workspace = w.id
  a.state.session = { keys: { 'bgd.prefs.v2': 'SESSION' } }
  const st = mem()
  const r = await bootstrap(st, api)
  assert.equal(r.online, true); assert.equal(r.restored, 'workspace')
  assert.equal(st.getItem('bgd.prefs.v2'), 'SCALP'); assert.equal(st.getItem(ACTIVE_KEY), w.id)
})
test('açılış: etkin yoksa oturum, o da yoksa varsayılan; yerel veri varsa dokunmaz', async () => {
  const { api, a } = fakeApi()
  const w = await api.createWorkspace('Macro', { keys: { 'bgd.prefs.v2': 'MACRO' } }); await api.setDefault(w.id)
  let st = mem(); assert.equal((await bootstrap(st, api)).restored, 'default'); assert.equal(st.getItem('bgd.prefs.v2'), 'MACRO')
  a.state.session = { keys: { 'bgd.prefs.v2': 'S' } }
  st = mem(); assert.equal((await bootstrap(st, api)).restored, 'session'); assert.equal(st.getItem('bgd.prefs.v2'), 'S')
  st = mem({ 'bgd.prefs.v2': 'LOCAL' }); assert.equal((await bootstrap(st, api)).restored, 'none'); assert.equal(st.getItem('bgd.prefs.v2'), 'LOCAL')
})
test('açılış: arka uç yoksa hata bildirilir, yerel veri bozulmaz', async () => {
  const { api } = fakeApi(); api.listWorkspaces = async () => { throw new Error('Backend\'e ulaşılamıyor') }
  const st = mem({ 'bgd.prefs.v2': 'LOCAL', [DRAWINGS_KEY]: drawFile({ 'fx|EURUSD': [D('a')] }) })
  const r = await bootstrap(st, api)
  assert.equal(r.online, false); assert.match(r.error, /ulaşılamıyor/); assert.equal(st.getItem('bgd.prefs.v2'), 'LOCAL')
  assert.ok(JSON.parse(st.getItem(DRAWINGS_KEY)).scopes['fx|EURUSD'])
})
test('çizim göçü: yalnızca yerelde olan kapsam arka uca taşınır, arka uç kapsamı kazanır', async () => {
  const { api, a } = fakeApi(); a.draws = { 'binance|BTCUSDT': [D('remote')] }
  const st = mem({ [DRAWINGS_KEY]: drawFile({ 'binance|BTCUSDT': [D('local-old')], 'fx|EURUSD': [D('e1'), D('e2')] }) })
  const r = await bootstrap(st, api)
  assert.equal(r.drawingsMigrated, 2); assert.equal(r.drawingsFromBackend, 1)
  const s = JSON.parse(st.getItem(DRAWINGS_KEY)).scopes
  assert.deepEqual(s['binance|BTCUSDT'].map((d) => d.id), ['remote']); assert.equal(s['fx|EURUSD'].length, 2)
  assert.equal(a.draws['fx|EURUSD'].length, 2)
})

test('eşitleyici: değişiklik arka uca yazılır; değişmeyen tekrar yazılmaz; silinen kapsam boşaltılır', async () => {
  const { api, a } = fakeApi()
  const st = mem({ 'bgd.prefs.v2': 'P1', [DRAWINGS_KEY]: drawFile({ 'fx|EURUSD': [D('a')] }) })
  const sy = new Syncer(st, api, () => 123); sy.seed({}, {})
  await sy.tick()
  assert.deepEqual(a.state.session, { keys: { 'bgd.prefs.v2': 'P1' } }); assert.equal(a.draws['fx|EURUSD'].length, 1); assert.equal(sy.state.online, true)
  const n = a.calls.length; await sy.tick(); assert.equal(a.calls.length, n) // değişiklik yok
  st.setItem(DRAWINGS_KEY, drawFile({})) // çizim silindi
  await sy.tick(); assert.equal(a.draws['fx|EURUSD'], undefined)
})
test('eşitleyici: arka uç hatasında çevrimdışı işaretlenir ve sonra yeniden dener', async () => {
  const { api, a } = fakeApi(); const orig = api.putState; let fail = true
  api.putState = async (k, v) => { if (fail) throw new Error('kapalı'); return orig(k, v) }
  const st = mem({ 'bgd.prefs.v2': 'P' }); const sy = new Syncer(st, api); sy.seed({}, {})
  await sy.tick(); assert.equal(sy.state.online, false); assert.equal(sy.state.lastError, 'kapalı')
  fail = false; await sy.tick(); assert.equal(sy.state.online, true); assert.deepEqual(a.state.session, { keys: { 'bgd.prefs.v2': 'P' } })
})
test('otomatik kayıt: etkin çalışma alanı güncellenir; kapalıyken güncellenmez', async () => {
  const { api, a } = fakeApi(); const st = mem({ 'bgd.prefs.v2': 'P1' })
  const sy = new Syncer(st, api); const wa = new WorkspaceActions(st, api, sy, () => {})
  const w = await wa.create('Scalp'); sy.seed({}, collectBundle(st))
  st.setItem('bgd.prefs.v2', 'P2'); await sy.tick()
  assert.equal(a.ws.get(w.id).data.keys['bgd.prefs.v2'], 'P2')
  st.setItem('bgd.wsAutosave', '0'); st.setItem('bgd.prefs.v2', 'P3'); await sy.tick()
  assert.equal(a.ws.get(w.id).data.keys['bgd.prefs.v2'], 'P2'); assert.equal(a.state.session.keys['bgd.prefs.v2'], 'P3') // oturum yine kaydedilir
})
test('çalışma alanları bağımsız: geçiş eskisini kaydeder, yenisini uygular, sayfayı yeniler', async () => {
  const { api, a } = fakeApi(); const st = mem({ 'bgd.prefs.v2': 'SCALP-STATE' }); let reloads = 0
  const sy = new Syncer(st, api); const wa = new WorkspaceActions(st, api, sy, () => { reloads++ })
  const scalp = await wa.create('Scalp')
  st.setItem('bgd.prefs.v2', 'SWING-STATE'); st.setItem(ACTIVE_KEY, ''); st.removeItem(ACTIVE_KEY)
  const swing = await wa.create('Swing')            // etkin = Swing
  st.setItem('bgd.prefs.v2', 'SWING-EDITED')
  await wa.switchTo(scalp.id)
  assert.equal(a.ws.get(swing.id).data.keys['bgd.prefs.v2'], 'SWING-EDITED')   // ayrılırken kaydedildi
  assert.equal(st.getItem('bgd.prefs.v2'), 'SCALP-STATE'); assert.equal(st.getItem(ACTIVE_KEY), scalp.id); assert.equal(reloads, 1)
  assert.equal(a.state.active_workspace, scalp.id)
})
test('çalışma alanı: yeniden adlandır, kopyala, sil (etkin silinirse etkin temizlenir), varsayılan', async () => {
  const { api, a } = fakeApi(); const st = mem({ 'bgd.prefs.v2': 'P' })
  const sy = new Syncer(st, api); const wa = new WorkspaceActions(st, api, sy, () => {})
  const w = await wa.create('Intraday'); await wa.rename(w.id, 'Day'); assert.equal(a.ws.get(w.id).name, 'Day')
  const c = await wa.duplicate(w.id); assert.equal(c.name, 'Day (kopya)'); assert.deepEqual(c.data, a.ws.get(w.id).data)
  await wa.setDefault(c.id); assert.equal(a.ws.get(c.id).is_default, true)
  await wa.remove(w.id); assert.equal(a.ws.has(w.id), false); assert.equal(wa.activeId(), null)
  await assert.rejects(wa.switchTo('yok'), /bulunamadı/)
})

test('yerel depo silinirse eşitleyici arka uçtaki sağlam kaydı boşla EZMEZ', async () => {
  const { api, a } = fakeApi(); const st = mem({ 'bgd.prefs.v2': 'P' })
  const sy = new Syncer(st, api); const wa = new WorkspaceActions(st, api, sy, () => {})
  const w = await wa.create('Scalp'); await sy.tick()
  st.m.clear()                       // depo silindi
  await sy.tick()
  assert.deepEqual(a.state.session, { keys: { 'bgd.prefs.v2': 'P' } }); assert.equal(a.state.active_workspace, w.id)
  const fresh = mem(); const r = await bootstrap(fresh, api)
  assert.equal(r.restored, 'workspace'); assert.equal(fresh.getItem('bgd.prefs.v2'), 'P')
})
test('boş oturum kaydı geri yükleme sayılmaz (varsayılana düşer)', async () => {
  const { api, a } = fakeApi(); const w = await api.createWorkspace('Macro', { keys: { 'bgd.prefs.v2': 'M' } }); await api.setDefault(w.id)
  a.state.session = { keys: {} }; const st = mem()
  assert.equal((await bootstrap(st, api)).restored, 'default'); assert.equal(st.getItem('bgd.prefs.v2'), 'M')
})
