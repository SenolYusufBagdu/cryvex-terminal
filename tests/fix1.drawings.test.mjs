// Aşama 7 öncesi düzeltme 1-2: metin kutusu (satır kaydırma, yazı tipi, genişlik), kalıcı stil, şablon/varsayılan/örnek ayrımı.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DrawingsStore } from '../frontend/src/drawings/store.ts'
import { DrawDefaults, drawDefaults } from '../frontend/src/drawings/defaults.ts'
import { BUILTIN_TEMPLATES, StyleTemplateStore } from '../frontend/src/drawings/styleTemplates.ts'
import { build, wrapText } from '../frontend/src/drawings/geometry.ts'
import { defaultStyle } from '../frontend/src/drawings/types.ts'
import { capabilities } from '../frontend/src/drawings/capabilities.ts'

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m } }
const meas = (s) => s.length * 8
const mapper = { toX: (t) => t, toY: (p) => p, measure: (t, size) => t.length * size * 0.5 }
const view = { w: 1000, h: 600 }
const text = (style = {}, t = 'merhaba dünya bu çok uzun bir metin kutusu örneğidir ve satır kaydırmalıdır') =>
  ({ id: 'a', tool: 'text', points: [{ time: 100, price: 300 }], style: { ...defaultStyle('text'), ...style }, text: t, name: '', locked: false, hidden: false, scope: 's', createdAt: 0 })

test('wrapText: sözcük bazlı, genişliği aşmaz, açık satır sonunu korur, uzun sözcüğü böler', () => {
  const L = wrapText('aaa bbb ccc ddd', 8 * 7, meas)
  assert.deepEqual(L, ['aaa bbb', 'ccc ddd'])
  assert.ok(L.every((l) => meas(l) <= 56))
  assert.deepEqual(wrapText('ab\ncd', 800, meas), ['ab', 'cd'])
  const W = wrapText('x'.repeat(30), 8 * 10, meas)
  assert.ok(W.length === 3 && W.every((l) => meas(l) <= 80))
  assert.deepEqual(wrapText('', 100, meas), [''])
})

test('metin kutusu: boxWidth satır kaydırır, kutu genişliği = boxWidth, sağ kenar tutamacı var, yazı tipi etikete geçer', () => {
  const auto = build(text(), mapper, view)
  assert.equal(auto.labels.length, 1)
  assert.ok(!auto.handles.some((h) => h.id === 'bw') === false, 'bw tutamacı her zaman var')
  const fixed = build(text({ boxWidth: 160, fontFamily: 'mono', align: 'left' }), mapper, view)
  assert.ok(fixed.labels.length > 1, 'uzun metin birden çok satıra bölündü')
  assert.ok(fixed.labels.every((l) => l.family === 'mono'))
  const box = fixed.fills.find((f) => f.hit).pts
  assert.equal(Math.round(box[1].x - box[0].x), 160)
  assert.ok(fixed.labels.every((l) => mapper.measure(l.text, 12) <= 160 - 10 + 1e-6))
  const bw = fixed.handles.find((h) => h.id === 'bw')
  assert.ok(Math.abs(bw.x - box[1].x) < 1e-9)
  // hizalama: sağ hizada kutu x0'ın soluna uzanır
  const r = build(text({ boxWidth: 160, align: 'right' }), mapper, view)
  assert.ok(r.fills.find((f) => f.hit).pts[1].x <= 100 + 5 + 1e-6)
})

test('yeni nesne varsayılanı: yalnızca açıkça "varsayılan yap" denince; mevcut nesneleri ve yerleşik şablonları değiştirmez', () => {
  const dd = new DrawDefaults(mem())
  assert.equal(dd.has('rect'), false)
  assert.equal(dd.styleFor('rect').color, defaultStyle('rect').color)
  const st = { ...defaultStyle('rect'), color: '#808080', fillColor: '#aa00aa', fill: 0.4, width: 4, label: 'özel etiket' }
  dd.set('rect', st)
  const n = dd.styleFor('rect')
  assert.equal(n.color, '#808080'); assert.equal(n.fillColor, '#aa00aa'); assert.equal(n.fill, 0.4); assert.equal(n.width, 4)
  assert.equal(n.label, '', 'etiket nesneye özgüdür, varsayılana alınmaz')
  assert.equal(dd.styleFor('trend').color, defaultStyle('trend').color, 'diğer araçlar etkilenmez')
  dd.clear('rect'); assert.equal(dd.styleFor('rect').color, defaultStyle('rect').color)
})

test('varsayılan kalıcıdır (yeniden başlatma) ve bozuk kayıt güvenle yok sayılır', () => {
  const m = mem(); const a = new DrawDefaults(m)
  a.set('rect', { ...defaultStyle('rect'), color: '#123456' })
  assert.equal(new DrawDefaults(m).styleFor('rect').color, '#123456')
  m.setItem('bgd.drawDefaults.v1', '{bozuk')
  assert.equal(new DrawDefaults(m).styleFor('rect').color, defaultStyle('rect').color)
})

test('store.create varsayılanı kullanır; var olan nesnenin stili ve yükleme varsayılandan etkilenmez', () => {
  const m = mem()
  const s = new DrawingsStore(m); s.setScope('T|X')
  const old = s.create('rect', [{ time: 1, price: 1 }, { time: 2, price: 2 }])
  assert.equal(old.style.color, defaultStyle('rect').color)
  drawDefaults().set('rect', { ...defaultStyle('rect'), color: '#00ff00' })
  const fresh = s.create('rect', [{ time: 1, price: 1 }, { time: 2, price: 2 }])
  assert.equal(fresh.style.color, '#00ff00')
  assert.equal(s.get(old.id).style.color, defaultStyle('rect').color, 'eski nesne değişmedi')
  s.update(fresh.id, { style: { color: '#ff0000' } })
  assert.equal(drawDefaults().styleFor('rect').color, '#00ff00', 'nesne düzenlemesi varsayılanı değiştirmez')
  drawDefaults().clear('rect')
})

test('nesne stili her değişiklikte otomatik kaydedilir; yeniden seçim/yeniden başlatma sonrası aynı', async () => {
  const m = mem()
  const s = new DrawingsStore(m); s.setScope('T|X')
  const d = s.create('rect', [{ time: 1, price: 1 }, { time: 2, price: 2 }])
  s.update(d.id, { style: { color: '#808080', fillColor: '#aa00aa', fill: 0.33, width: 3, lineStyle: 'dashed' } })
  s.select(null); s.select(d.id); s.select(null); s.select(d.id)  // seç / bırak / yeniden seç
  assert.deepEqual([s.get(d.id).style.color, s.get(d.id).style.fillColor, s.get(d.id).style.fill, s.get(d.id).style.width], ['#808080', '#aa00aa', 0.33, 3])
  await new Promise((r) => setTimeout(r, 400))                    // otomatik kayıt (debounce)
  const s2 = new DrawingsStore(m); s2.setScope('T|X')               // uygulama yeniden başladı
  const r = s2.get(d.id)
  assert.deepEqual([r.style.color, r.style.fillColor, r.style.fill, r.style.width, r.style.lineStyle], ['#808080', '#aa00aa', 0.33, 3, 'dashed'])
  s2.select(d.id); s2.select(null); s2.select(d.id)
  assert.equal(s2.get(d.id).style.color, '#808080')
})

test('şablonlar nesne örneklerinden bağımsız: şablon uygulamak yalnızca o nesneyi değiştirir, nesne düzenlemek şablonu değiştirmez', () => {
  const before = JSON.stringify(BUILTIN_TEMPLATES)
  const s = new DrawingsStore(null); s.setScope('T|X')
  const a = s.create('rect', [{ time: 1, price: 1 }, { time: 2, price: 2 }])
  const b = s.create('rect', [{ time: 3, price: 1 }, { time: 4, price: 2 }])
  s.applyStyle([a.id], BUILTIN_TEMPLATES.find((t) => t.id === 'bgd-supply').style)
  assert.equal(s.get(a.id).style.color, '#ef5350'); assert.equal(s.get(b.id).style.color, defaultStyle('rect').color)
  s.update(a.id, { style: { color: '#000000', fill: 0.5 } })
  assert.equal(JSON.stringify(BUILTIN_TEMPLATES), before, 'yerleşik şablon değişmedi')
  const ts = new StyleTemplateStore(null); ts.save('Benim', 'rect', s.get(a.id).style)
  s.update(a.id, { style: { color: '#111111' } })
  assert.equal(ts.all().find((t) => t.name === 'Benim').style.color, '#000000', 'kayıtlı şablon, sonradan düzenlenen nesneden etkilenmez')
  assert.equal(s.get(b.id).style.color, defaultStyle('rect').color, 'başka örnek etkilenmedi')
})

test('metin alanları şablona/varsayılana dahil (yazı tipi, kutu genişliği, iç boşluk)', () => {
  const dd = new DrawDefaults(null)
  dd.set('text', { ...defaultStyle('text'), fontFamily: 'serif', boxWidth: 220, padding: 9, bgOpacity: 0.8 })
  const n = dd.styleFor('text'); assert.deepEqual([n.fontFamily, n.boxWidth, n.padding, n.bgOpacity], ['serif', 220, 9, 0.8])
})

test('nesne türüne göre ayar yetenekleri: gereksiz seçenek yok', () => {
  assert.deepEqual([capabilities('text').line, capabilities('text').fill, capabilities('text').textBox], [false, false, true])
  assert.deepEqual([capabilities('rect').line, capabilities('rect').fill, capabilities('rect').extend, capabilities('rect').textField], [true, true, false, true])
  assert.deepEqual([capabilities('horizontal').fill, capabilities('horizontal').extend, capabilities('horizontal').textField], [false, false, false])
  assert.equal(capabilities('fibRetr').fib, true); assert.equal(capabilities('trend').extend, true); assert.equal(capabilities('trend').changeLabel, true)
  assert.equal(capabilities('long').twoColors, true); assert.equal(capabilities('long').line, false)
})
