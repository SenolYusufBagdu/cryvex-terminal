import test from 'node:test'
import assert from 'node:assert/strict'
import { build, fmtDuration } from '../frontend/src/drawings/geometry.ts'
import { defaultStyle, TOOLS } from '../frontend/src/drawings/types.ts'
import { validateDrawing } from '../frontend/src/drawings/store.ts'
const mapper = { toX: (t) => t, toY: (p) => 500 - p, measure: (t, s) => t.length * s * 0.6 }
const view = { w: 1000, h: 500 }
const P = (time, price) => ({ time, price })
const mk = (tool, pts, extra = {}) => ({ id: 'a', tool, points: pts, style: { ...defaultStyle(tool), ...extra }, text: '', name: '', locked: false, hidden: false })
test('yeni araçlar tanımlı ve eksiksiz', () => { for (const id of ['hray', 'cross', 'info', 'angle', 'circle', 'arrowUp', 'arrowDown', 'priceRange', 'dateRange', 'datePrice']) assert.ok(TOOLS.find((t) => t.id === id), id) })
test('yatay ışın başlangıçtan sağ kenara; çapraz çizgi iki doğru', () => {
  const h = build(mk('hray', [P(200, 100)]), mapper, view); assert.equal(h.lines.length, 1); assert.deepEqual([h.lines[0].a.x, h.lines[0].b.x, h.lines[0].a.y], [200, 1000, 400])
  assert.equal(build(mk('cross', [P(200, 100)]), mapper, view).lines.length, 2)
})
test('bilgi çizgisi: gerçek fark/yüzde/süre', () => {
  const b = build(mk('info', [P(0, 100), P(7200, 110)]), mapper, view); const L = b.labels[0].text.split('\n'); assert.equal(L.length, 3); assert.ok(L[0].includes('10.000 (+10.00%)'), L[0]); assert.ok(L[1].includes('2sa'), L[1]); assert.ok(L[2].endsWith('°'))
  const w = build(mk('info', [P(0, 100), P(7200, 110)]), { ...mapper, bars: () => 83 }, view); assert.ok(w.labels[0].text.split('\n')[1].startsWith('83 mum · '))
})
test('trend açısı: 45° ekran eğimi', () => {
  const b = build(mk('angle', [P(100, 100), P(200, 200)]), mapper, view); assert.equal(b.labels[0].text, '45.0°')
})
test('fiyat aralığı: fark ve yüzde; tarih aralığı: süre', () => {
  const p = build(mk('priceRange', [P(100, 100), P(300, 150)]), mapper, view); assert.ok(p.labels[0].text.includes('+50.000 (+50.00%)'))
  const d = build(mk('dateRange', [P(0, 100), P(90000, 100)]), mapper, view); assert.equal(d.labels[0].text, '1g 1sa')
  assert.equal(fmtDuration(3600 * 5 + 60 * 7), '5sa 7dk')
})
test('daire/elips ve ok işaretleri', () => {
  const c = build(mk('circle', [P(100, 100), P(300, 200)]), mapper, view); assert.equal(c.lines.length, 64); assert.equal(c.fills.length, 1)
  const u = build(mk('arrowUp', [P(100, 100)]), mapper, view); assert.ok(u.arrowHead && u.arrowHead.tip.y < u.arrowHead.from.y)
  const dn = build(mk('arrowDown', [P(100, 100)]), mapper, view); assert.ok(dn.arrowHead.tip.y > dn.arrowHead.from.y)
})
test('doğrulama: yeni araçlar kayıttan geri yüklenir', () => {
  const d = { ...mk('priceRange', [P(1, 1), P(2, 2)]), scope: 'x' }; assert.ok(validateDrawing(JSON.parse(JSON.stringify(d))))
})
import { hitTest } from '../frontend/src/drawings/geometry.ts'
test('çakışan nesnelerde hit mesafesi: imlece yakın olan düşük dist döndürür', () => {
  const a = build(mk('trend', [P(100, 100), P(300, 300)]), mapper, view), b = build(mk('trend', [P(100, 300), P(300, 100)]), mapper, view)
  const p = { x: 150, y: 500 - 150 - 3 }
  const ha = hitTest(a, p, { handlesActive: false }), hb = hitTest(b, p, { handlesActive: false })
  assert.ok(ha && ha.dist < 3.5 && (!hb || hb.dist > ha.dist))
})
