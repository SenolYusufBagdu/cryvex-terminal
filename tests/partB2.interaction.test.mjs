// Part B-2: kısayol sistemi, çoklu seçim/pano, sağ tık menüsü içeriği ve konum sıkıştırma.
import test from 'node:test'
import assert from 'node:assert/strict'
import { comboFromEvent, validateAssignment, ShortcutStore, ACTIONS, SHORTCUTS_KEY } from '../frontend/src/shortcuts/shortcuts.ts'
import { DrawingsStore } from '../frontend/src/drawings/store.ts'
import { buildChartMenu } from '../frontend/src/charts/chartMenu.ts'
import { clampPosition } from '../frontend/src/components/menuPos.ts'

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m } }
const ev = (key, o = {}) => ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...o })

test('comboFromEvent: Ctrl+Z, Delete, Escape, Ctrl+Shift+Z', () => {
  assert.equal(comboFromEvent(ev('z', { ctrlKey: true })), 'Ctrl+Z')
  assert.equal(comboFromEvent(ev('Z', { ctrlKey: true, shiftKey: true })), 'Ctrl+Shift+Z')
  assert.equal(comboFromEvent(ev('Delete')), 'Delete')
  assert.equal(comboFromEvent(ev('Escape')), 'Escape')
  assert.equal(comboFromEvent(ev('Control', { ctrlKey: true })), null)
})

test('kısayol: varsayılanlar spesifikasyondakiyle aynı', () => {
  const s = new ShortcutStore(null)
  const want = { undo: 'Ctrl+Z', redo: 'Ctrl+Y', copy: 'Ctrl+C', paste: 'Ctrl+V', cut: 'Ctrl+X', selectAll: 'Ctrl+A', delete: 'Delete', cancel: 'Escape', saveLayout: 'Ctrl+S', duplicate: 'Ctrl+D' }
  for (const [id, c] of Object.entries(want)) assert.equal(s.get(id), c, id)
  assert.equal(s.match(ev('z', { ctrlKey: true }), ['undo']), 'undo')
  assert.equal(s.match(ev('Z', { ctrlKey: true, shiftKey: true })), 'redo')
  assert.equal(s.match(ev('Backspace')), 'delete')
})

test('kısayol: çakışma ve rezerve tuş reddedilir; kalıcılık', () => {
  const m = mem()
  const s = new ShortcutStore(m)
  assert.match(s.set('copy', 'Ctrl+Z'), /zaten/)
  assert.match(s.set('copy', 'Ctrl+W'), /kullanılıyor/)
  assert.match(s.set('copy', 'F5'), /kullanılıyor/)
  assert.ok(s.set('copy', 'kötü'))
  assert.equal(s.set('copy', 'Ctrl+Shift+K'), null)
  assert.equal(s.get('copy'), 'Ctrl+Shift+K')
  assert.equal(s.match(ev('c', { ctrlKey: true })), null) // eski tuş artık çalışmaz
  const s2 = new ShortcutStore(m) // "yeniden başlatma"
  assert.equal(s2.get('copy'), 'Ctrl+Shift+K')
  assert.equal(s2.reset('copy'), null)
  assert.equal(JSON.parse(m.m.get(SHORTCUTS_KEY)).copy, undefined)
})

test('kısayol: bozuk kayıt varsayılana döner', () => {
  const m = mem(); m.setItem(SHORTCUTS_KEY, JSON.stringify({ undo: 'Ctrl+C', copy: 'x!!', cut: 'Ctrl+W' }))
  const s = new ShortcutStore(m)
  assert.equal(s.get('undo'), 'Ctrl+Z')
  assert.equal(s.get('copy'), 'Ctrl+C')
  assert.equal(s.get('cut'), 'Ctrl+X')
  assert.equal(validateAssignment(s.all(), 'cut', 'Ctrl+X'), null)
  assert.ok(ACTIONS.length >= 14)
})

const P = (t, p) => ({ time: t, price: p })
function store() { const s = new DrawingsStore(null); s.setScope('T|X'); return s }

test('çoklu seçim, toplu silme tek geri alma adımı, kilitli korunur', () => {
  const s = store()
  const a = s.create('horizontal', [P(1, 10)]); const b = s.create('vertical', [P(2, 10)]); const c = s.create('horizontal', [P(3, 12)])
  s.update(c.id, { locked: true })
  s.selectAll()
  assert.equal(s.selectionIds.length, 3)
  assert.equal(s.removeSelected(), 2)
  assert.deepEqual(s.list().map((d) => d.id), [c.id])
  s.undo()
  assert.equal(s.list().length, 3)
  assert.ok(a && b)
})

test('kopyala/yapıştır/kes/çoğalt', () => {
  const s = store()
  const a = s.create('trend', [P(100, 10), P(200, 20)])
  s.select(a.id)
  assert.equal(s.copy(), 1)
  assert.equal(s.paste(60), 1)
  assert.equal(s.list().length, 2)
  const pasted = s.list()[1]
  assert.deepEqual(pasted.points.map((p) => p.time), [160, 260])
  assert.notEqual(pasted.id, a.id)
  assert.ok(s.isSelected(pasted.id) && !s.isSelected(a.id))
  s.duplicateSelected(); assert.equal(s.list().length, 3)
  s.cut(); assert.equal(s.list().length, 2)
  assert.equal(s.paste(0), 1); assert.equal(s.list().length, 3)
  s.undo(); assert.equal(s.list().length, 2)
})

test('boş panoya yapıştırma hiçbir şey eklemez', () => {
  const s = store(); assert.equal(s.paste(), 0); assert.equal(s.list().length, 0)
})

function env(s, over = {}) {
  const calls = []
  return { calls, e: {
    store: s, pt: P(1700000000, 123.45), drawing: null,
    fmtPrice: (p) => p.toFixed(2), fmtTime: (t) => String(t),
    copyText: (t, w) => calls.push(['copy', t, w]), say: (m) => calls.push(['say', m]),
    addAlertAt: (p) => calls.push(['alert', p]), openSettings: (id) => calls.push(['settings', id]), rename: () => {},
    resetView: () => calls.push(['reset']), saveLayout: () => calls.push(['save']), confirmDeleteAll: () => calls.push(['delall']), sc: () => '', ...over,
  } }
}
const labels = (items) => items.filter((i) => i.label).map((i) => i.label)
const find = (items, re) => items.find((i) => i.label && re.test(i.label))

test('genel menü: 16 spesifikasyon maddesi mevcut', () => {
  const s = store(); const { e } = env(s)
  const l = labels(buildChartMenu(e)).join('|')
  for (const w of ['Alarm ekle', 'Çizim araçları', 'Nesne ayarları', 'Metin ekle', 'Yatay çizgi ekle', 'Dikey çizgi ekle', 'Trend çizgisi ekle', 'Fibonacci ekle', 'Fiyatı kopyala', 'Zamanı kopyala', 'Grafiği sıfırla', 'Görünümü kaydet', 'Nesneleri gizle', 'Nesneleri kilitle', 'Seçili nesneyi sil', 'Tüm nesneleri sil']) assert.ok(l.includes(w), w)
})

test('menü eylemleri: yatay çizgi tıklanan fiyatta, alarm, kopyala, kilitle/gizle', () => {
  const s = store(); const { e, calls } = env(s)
  find(buildChartMenu(e), /^Yatay çizgi ekle/).onClick()
  assert.equal(s.list()[0].tool, 'horizontal'); assert.equal(s.list()[0].points[0].price, 123.45)
  find(buildChartMenu(e), /^Dikey çizgi ekle/).onClick(); assert.equal(s.list()[1].points[0].time, 1700000000)
  find(buildChartMenu(e), /^Metin ekle/).onClick(); assert.equal(s.list()[2].tool, 'text')
  find(buildChartMenu(e), /^Alarm ekle/).onClick(); find(buildChartMenu(e), /^Fiyatı kopyala/).onClick(); find(buildChartMenu(e), /^Zamanı kopyala/).onClick()
  assert.deepEqual(calls.filter((c) => c[0] === 'alert'), [['alert', 123.45]])
  assert.deepEqual(calls.filter((c) => c[0] === 'copy').map((c) => c[1]), ['123.45', '1700000000'])
  find(buildChartMenu(e), /^Nesneleri kilitle/).onClick(); assert.ok(s.list().every((d) => d.locked))
  find(buildChartMenu(e), /^Nesneleri gizle/).onClick(); assert.equal(s.hideAll, true)
  find(buildChartMenu(e), /^Trend çizgisi/).onClick(); assert.equal(s.tool, 'trend')
  find(buildChartMenu(e), /^Fibonacci/).onClick(); assert.equal(s.tool, 'fibRetr')
})

test('menü: nesne dışı noktada fiyat/zaman maddeleri devre dışı, boşken silme devre dışı', () => {
  const s = store(); const { e } = env(s, { pt: null })
  const m = buildChartMenu(e)
  assert.ok(find(m, /^Alarm ekle/).disabled && find(m, /^Fiyatı kopyala/).disabled && find(m, /^Yatay/).disabled)
  assert.ok(find(m, /^Tüm nesneleri sil/).disabled && find(m, /^Seçili nesneyi sil/).disabled)
})

test('nesneye özel menü: yatay çizgide alarm, silme, kilitli nesne silinemez', () => {
  const s = store(); const h = s.create('horizontal', [P(1, 55)]); const { e, calls } = env(s, { drawing: h })
  const m = buildChartMenu(e)
  assert.ok(find(m, /Nesne ayarları/) && find(m, /Çoğalt/) && find(m, /Öne getir/) && find(m, /Kes/))
  find(m, /alarm ekle/).onClick(); assert.deepEqual(calls.at(-1), ['alert', 55])
  s.update(h.id, { locked: true }); s.select(h.id)
  const m2 = buildChartMenu({ ...e, drawing: s.get(h.id) })
  assert.ok(find(m2, /^Seçili nesneyi sil/).disabled)
  assert.ok(find(m2, /Kilidi aç/))
  find(buildChartMenu({ ...e, drawing: s.get(h.id) }), /^Kilidi aç/).onClick(); assert.equal(s.get(h.id).locked, false)
  find(buildChartMenu({ ...e, drawing: s.get(h.id) }), /^Seçili nesneyi sil/).onClick(); assert.equal(s.list().length, 0)
})

test('menü konumu ekran dışına taşmaz', () => {
  const vw = 1000, vh = 700
  assert.deepEqual(clampPosition(100, 100, 220, 300, vw, vh), { left: 100, top: 100 })
  const r = clampPosition(950, 650, 220, 400, vw, vh)
  assert.ok(r.left + 220 <= vw && r.top + 400 <= vh && r.left >= 0 && r.top >= 0)
  assert.equal(r.left, 730) // sağa sığmazsa imlecin soluna açılır
  const tiny = clampPosition(5, 5, 2000, 2000, 300, 300)
  assert.ok(tiny.left >= 0 && tiny.top >= 0)
})
