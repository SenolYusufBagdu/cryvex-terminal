// Part A (arayüz yenileme): tema, yerleşim, çalışma alanı, bildirim, olay günlüğü, çizim sırası/kilit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ThemeStore, allThemes, resolveActive } from '../frontend/src/theme/store.ts'
import { PRESETS, rgbTriplet, normalizeColors } from '../frontend/src/theme/tokens.ts'
import { UiStore, sanitizeUi, DEFAULT_UI, UI_KEY } from '../frontend/src/layouts/uiStore.ts'
import { WorkspaceStore, BUILTIN_WORKSPACES, WS_KEY } from '../frontend/src/layouts/workspaces.ts'
import { NotificationStore } from '../frontend/src/services/notifications.ts'
import { logEvent, getLog, clearLog } from '../frontend/src/services/eventLog.ts'
import { DrawingsStore } from '../frontend/src/drawings/store.ts'

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m } }
const fakeRoot = () => { const vars = {}; return { vars, style: { setProperty: (k, v) => { vars[k] = v } }, setAttribute() {}, dataset: {} } }

test('4 hazır tema var ve CSS değişkenleri yazılır', () => {
  assert.deepEqual(PRESETS.map((p) => p.name), ['CRYVEX Dark', 'CRYVEX Light', 'Midnight', 'Graphite'])
  const root = fakeRoot(); const s = new ThemeStore(mem(), root)
  assert.equal(root.vars['--bgd-chart'], rgbTriplet('#131722'))
  s.select('graphite')
  assert.equal(root.vars['--bgd-chart'], rgbTriplet(PRESETS[3].colors.chartBg))
})

test('hazır tema değiştirilmez: renk düzenleme özel kopya oluşturur', () => {
  const s = new ThemeStore(mem(), fakeRoot())
  s.patchActive({ accent: '#FF0000' })
  const a = resolveActive(s.getState())
  assert.equal(a.builtin, false); assert.equal(a.colors.accent, '#FF0000')
  assert.equal(PRESETS[0].colors.accent, '#12B8C4')
  assert.equal(allThemes(s.getState()).length, 5)
})

test('özel tema kalıcı, yeniden adlandırılır, silinince varsayılana döner; bozuk renk reddedilir', () => {
  const st = mem(); let s = new ThemeStore(st, fakeRoot())
  const t = s.create('Benim'); s.setDefault(t.id); s.rename(t.id, 'Yeni ad')
  s = new ThemeStore(st, fakeRoot())
  assert.equal(allThemes(s.getState()).find((x) => x.id === t.id).name, 'Yeni ad')
  assert.equal(s.getState().defaultId, t.id)
  s.remove(t.id)
  assert.equal(s.getState().defaultId, 'bgd-dark'); assert.equal(s.getState().activeId, 'bgd-dark')
  assert.equal(normalizeColors({ accent: 'red', up: '#abcdef' }, PRESETS[0].colors).accent, '#12B8C4')
})

test('bozuk kayıtlı tema verisi çökertmez', () => {
  const st = mem(); st.setItem('bgd.theme.v1', '{bozuk')
  assert.doesNotThrow(() => new ThemeStore(st, fakeRoot()))
})

test('yerleşim doğrulaması: sınırlar ve bozuk sekmeler', () => {
  const u = sanitizeUi({ rightW: 99999, bottomH: -5, rightTab: 'yok', bottomTab: 'logs', toolbar: 'x' })
  assert.equal(u.rightW, 640); assert.equal(u.bottomH, 100); assert.equal(u.rightTab, DEFAULT_UI.rightTab); assert.equal(u.bottomTab, 'logs'); assert.equal(u.toolbar, true)
})

test('UiStore kalıcı ve abonelere haber verir', () => {
  const st = mem(); let s = new UiStore(st); let n = 0; s.subscribe(() => n++)
  s.patch({ rightW: 400 }); s.toggle('bottom'); s.openRight('objects'); s.patch({ rightW: 400 })
  assert.equal(n, 3)
  s = new UiStore(st)
  assert.equal(s.getState().rightW, 400); assert.equal(s.getState().bottomOpen, false); assert.equal(s.getState().rightTab, 'objects')
  assert.ok(st.m.has(UI_KEY))
})

test('çalışma alanı: hazır olanlar, kaydet/sil/üzerine yaz, hazır ada izin yok', () => {
  assert.deepEqual(BUILTIN_WORKSPACES.map((w) => w.name), ['Default', 'Minimal', 'Technical Analysis'])
  const st = mem(); let s = new WorkspaceStore(st)
  const w = s.save('Benim', { ui: { ...DEFAULT_UI, rightW: 500 }, themeId: 'graphite', timeframe: '4H', chartType: 'Line' })
  s.save('benim', { ui: DEFAULT_UI, timeframe: '1D' })
  assert.equal(s.all().filter((x) => !x.builtin).length, 1)
  assert.throws(() => s.save('minimal', { ui: DEFAULT_UI }))
  assert.throws(() => s.save('  ', { ui: DEFAULT_UI }))
  s = new WorkspaceStore(st)
  assert.equal(s.all().find((x) => x.id === w.id).timeframe, '1D')
  s.remove(w.id); assert.equal(s.all().length, 3)
  assert.ok(st.m.has(WS_KEY))
})

test('çalışma alanı: geçersiz zaman dilimi/grafik türü atılır', () => {
  const st = mem(); st.setItem(WS_KEY, JSON.stringify([{ id: 'a', name: 'X', ui: {}, timeframe: '5m', chartType: 'Renko' }, { id: 1 }]))
  const s = new WorkspaceStore(st); const c = s.all().filter((x) => !x.builtin)
  assert.equal(c.length, 1); assert.equal(c[0].timeframe, undefined); assert.equal(c[0].chartType, undefined)
})

test('bildirim deposu: aynı id tekrar eklenmez, okundu, temizle, kalıcı', () => {
  const st = mem(); let s = new NotificationStore(st)
  s.add({ id: 'a1', ts: 1, kind: 'alert', title: 'T', body: 'B' }); s.add({ id: 'a1', ts: 2, kind: 'alert', title: 'T', body: 'B' }); s.add({ id: 's1', ts: 3, kind: 'system', title: 'S', body: '' })
  assert.equal(s.getItems().length, 2); assert.equal(s.unread(), 2)
  s.markAllRead(); assert.equal(new NotificationStore(st).unread(), 0)
  s.clear(); assert.equal(s.getItems().length, 0)
})

test('olay günlüğü: art arda aynı mesaj sayaçla birleşir', () => {
  clearLog(); logEvent('warn', 'ws', 'koptu', 1000); logEvent('warn', 'ws', 'koptu', 2000); logEvent('info', 'ws', 'bağlandı', 3000)
  assert.equal(getLog().length, 2); assert.equal(getLog()[1].count, 2)
})

test('çizim deposu: sıra değiştirme, tümünü kilitleme, ad', () => {
  const s = new DrawingsStore(null); s.setScope('t|x')
  const a = s.create('trend', [{ time: 1, price: 1 }, { time: 2, price: 2 }]); const b = s.create('horizontal', [{ time: 1, price: 1 }])
  assert.equal(a.name, ''); s.moveOrder(a.id, 1)
  assert.deepEqual(s.list().map((d) => d.id), [b.id, a.id])
  s.setLockAll(true); assert.ok(s.list().every((d) => d.locked)); s.setLockAll(false); assert.ok(s.list().every((d) => !d.locked))
  s.update(a.id, { name: 'Direnç' }); assert.equal(s.get(a.id).name, 'Direnç')
})
