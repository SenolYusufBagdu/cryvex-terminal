// Metin hizalama: her nesnede sol/orta/sağ, bağımsız, eski nesnelerle uyumlu, zoom/pan'de bağlı kalır.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DrawingsStore, validateDrawing } from '../frontend/src/drawings/store.ts'
import { build } from '../frontend/src/drawings/geometry.ts'
import { defaultStyle } from '../frontend/src/drawings/types.ts'

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) } }
const P = (time, price) => ({ time, price })
const mapper = { toX: (t) => t, toY: (p) => 500 - p, measure: (t, size) => t.length * size * 0.6 }
const view = { w: 1000, h: 500 }
const lab = (d, m = mapper) => build(d, m, view).labels.find((l) => l.text === 'X')
const mk = (tool, pts, extra) => ({ id: 'a', tool, points: pts, style: { ...defaultStyle(tool), ...extra }, text: '', name: '', locked: false, hidden: false })

test('eski nesne (textAlign yok): yerleşim aynen korunur', () => {
  const r = mk('rect', [P(100, 100), P(300, 200)]); r.text = 'X'
  const l = lab(r); assert.equal(l.align, 'center'); assert.equal(l.x, 200)
  const a = mk('arrow', [P(100, 100), P(300, 200)]); a.text = 'X'
  assert.equal(lab(a).align, 'left'); assert.equal(lab(a).x, 100)
  const t = mk('trend', [P(100, 100), P(300, 200)], { label: 'X' }); assert.equal(lab(t).x, 106)
})

test('rect metni: sol/orta/sağ nesne kutusuna göre', () => {
  const mkr = (ta) => { const r = mk('rect', [P(300, 100), P(100, 200)], { textAlign: ta }); r.text = 'X'; return lab(r) }
  assert.deepEqual([mkr('left').align, mkr('left').x], ['left', 106])
  assert.deepEqual([mkr('center').align, mkr('center').x], ['center', 200])
  assert.deepEqual([mkr('right').align, mkr('right').x], ['right', 294])
})

test('etiket (style.label) her araçta hizalanır; yatay çizgi tüm genişliğe göre', () => {
  for (const tool of ['trend', 'rect', 'arrow']) {
    const g = (ta) => lab(mk(tool, [P(100, 100), P(300, 200)], { label: 'X', textAlign: ta }))
    assert.ok(g('left').x < g('center').x && g('center').x < g('right').x, tool)
    assert.deepEqual([g('left').align, g('center').align, g('right').align], ['left', 'center', 'right'])
  }
  const h = (ta) => lab(mk('horizontal', [P(100, 100)], { label: 'X', textAlign: ta }))
  assert.equal(h('left').x, 6); assert.equal(h('center').x, 500); assert.equal(h('right').x, 994)
})

test('zoom/pan: hizalı metin nesneyle birlikte kayar/ölçeklenir', () => {
  const r = mk('rect', [P(100, 100), P(300, 200)], { textAlign: 'right' }); r.text = 'X'
  const panned = { ...mapper, toX: (t) => t + 50 }; assert.equal(lab(r, panned).x, lab(r).x + 50)
  const zoomed = { ...mapper, toX: (t) => t * 2 }; assert.equal(lab(r, zoomed).x, 600 - 6)
})

test('nesneler bağımsız; kalıcı (kaydet/yükle) ve geçersiz değer güvenli', () => {
  const m = mem(); const s = new DrawingsStore(m); s.setScope('t')
  const a = s.create('rect', [P(1, 10), P(2, 20)]); const b = s.create('rect', [P(3, 10), P(4, 20)])
  s.update(a.id, { style: { textAlign: 'right' } }); s.save()
  assert.equal(s.get(a.id).style.textAlign, 'right'); assert.equal(s.get(b.id).style.textAlign, undefined)
  const s2 = new DrawingsStore(m); s2.setScope('t'); assert.equal(s2.get(a.id).style.textAlign, 'right')
  const bad = mk('rect', [P(100, 100), P(300, 200)], { textAlign: 'zzz' }); bad.text = 'X'
  assert.equal(lab(bad).align, 'center')
})
