// Part B-3: mıknatıs (kapalı/zayıf/güçlü), nesne stilleri, stil şablonları, metin kutusu geometrisi.
import test from 'node:test'
import assert from 'node:assert/strict'
import { snap, MAGNET_RADIUS } from '../frontend/src/drawings/snap.ts'
import { StyleTemplateStore, BUILTIN_TEMPLATES, STYLE_TEMPLATES_KEY } from '../frontend/src/drawings/styleTemplates.ts'
import { DrawingsStore, validateDrawing, MAGNET_KEY } from '../frontend/src/drawings/store.ts'
import { build } from '../frontend/src/drawings/geometry.ts'
import { defaultStyle } from '../frontend/src/drawings/types.ts'

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m } }
// 10 mum, saat başı; fiyat ekseni: y = 1000 - price (1 fiyat = 1px); x = 10 + index*20 piksel
const T0 = 1_700_000_000
const candles = Array.from({ length: 10 }, (_, i) => ({ time: T0 + i * 3600, open: 100 + i, high: 110 + i, low: 95 + i, close: 105 + i }))
const toX = (t) => 10 + ((t - T0) / 3600) * 20
const toY = (p) => 1000 - p
const base = (o) => ({ mode: 'weak', px: { x: 10, y: 1000 - 100 }, logical: 0, candles, toX, toY, anchors: [], ...o })

test('mıknatıs kapalı: hiçbir şeye yapışmaz', () => assert.equal(snap(base({ mode: 'off' })).kind, 'none'))

test('zayıf: yarıçap içinde OHLC değerine ve muma yapışır', () => {
  const r = snap(base({ px: { x: 12, y: 1000 - 104 } })) // close=105 -> 1px uzakta
  assert.equal(r.kind, 'ohlc'); assert.equal(r.price, 105); assert.equal(r.field, 'close'); assert.equal(r.time, candles[0].time)
})

test('zayıf: yarıçap dışında serbest', () => {
  const far = snap(base({ px: { x: 10, y: 1000 - 110 - 5 - MAGNET_RADIUS.weak } }))
  assert.equal(far.kind, 'none')
  const farX = snap(base({ px: { x: 10 + 15, y: 1000 - 105 }, logical: 0.75 })) // mum 1'e yuvarlanır, x=30'a 5px
  assert.equal(farX.kind, 'ohlc')
})

test('güçlü: zaman her zaman muma, fiyat daha geniş yarıçapta yapışır', () => {
  const px = { x: 19, y: 1000 - 95 + 25 } // low'a 25px (en yakın OHLC)
  assert.equal(snap(base({ px, mode: 'weak', logical: 0.45 })).kind, 'none')
  const s = snap(base({ px, mode: 'strong', logical: 0.45 }))
  assert.equal(s.kind, 'ohlc'); assert.equal(s.price, 95)
  const timeOnly = snap(base({ px: { x: 19, y: 1000 - 500 }, mode: 'strong', logical: 0.45 }))
  assert.equal(timeOnly.kind, 'ohlc'); assert.equal(timeOnly.price, null); assert.equal(timeOnly.time, candles[0].time)
})

test('diğer nesnelerin noktalarına yapışır (OHLC\'den önce)', () => {
  const anchor = { time: T0 + 3 * 3600 + 1800, price: 123.5 }
  const px = { x: toX(anchor.time) + 3, y: toY(anchor.price) - 2 }
  const r = snap(base({ px, logical: 3.5, anchors: [anchor] }))
  assert.equal(r.kind, 'object'); assert.equal(r.time, anchor.time); assert.equal(r.price, anchor.price)
  assert.equal(snap(base({ px: { x: px.x + 200, y: px.y }, logical: 13, anchors: [anchor] })).kind, 'none') // mum dizisi dışı + uzak
})

test('mum dizisi dışında (gelecek) yapışmaz; farklı ölçek/yakınlaştırmada piksel yarıçapı sabit', () => {
  assert.equal(snap(base({ logical: 25, px: { x: 600, y: 900 } })).kind, 'none')
  // yakınlaştırılmış: 1 fiyat = 10px; close'a 8px => zayıf yarıçap (10px) içinde yapışır, yarım fiyat birimi uzaklık
  const z = snap(base({ toY: (p) => 5000 - p * 10, px: { x: 10, y: 5000 - 1050 + 8 } }))
  assert.equal(z.kind, 'ohlc'); assert.equal(z.price, 105)
  // uzaklaştırılmış: 1 fiyat = 0.1px; 8 fiyat uzaktaki bile yapışır (piksel mesafesi 0.8px) -> en yakın OHLC (open=100)
  const o = snap(base({ toY: (p) => 1000 - p * 0.1, px: { x: 10, y: 1000 - 10.2 } }))
  assert.equal(o.kind, 'ohlc'); assert.ok([100, 105].includes(o.price))
})

test('mıknatıs modu kalıcı', () => {
  const m = mem(); const s = new DrawingsStore(m); assert.equal(s.magnetMode, 'weak')
  s.setMagnetMode('strong'); assert.equal(m.m.get(MAGNET_KEY), 'strong')
  assert.equal(new DrawingsStore(m).magnetMode, 'strong')
  s.setMagnet(false); assert.equal(s.magnetMode, 'off'); s.setMagnet(true); assert.equal(s.magnetMode, 'weak')
  m.m.set(MAGNET_KEY, 'bozuk'); assert.equal(new DrawingsStore(m).magnetMode, 'weak')
})

test('eski kayıtlı çizim yeni stil alanlarını varsayılanla alır', () => {
  const old = { id: 'a', tool: 'horizontal', scope: 'x', points: [{ time: 1, price: 2 }], style: { color: '#ff0000', width: 3 }, text: '', name: '', locked: false, hidden: false, createdAt: 1 }
  const d = validateDrawing(old)
  assert.equal(d.style.color, '#ff0000'); assert.equal(d.style.opacity, 1); assert.equal(d.style.label, ''); assert.equal(d.style.bold, false)
})

test('yerleşik şablonlar: 6 adet BGD ve değiştirilemez', () => {
  assert.deepEqual(BUILTIN_TEMPLATES.map((t) => t.name), ['BGD Support', 'BGD Resistance', 'BGD Trendline', 'BGD Fibonacci', 'BGD Supply', 'BGD Demand'])
  const s = new StyleTemplateStore(mem())
  assert.equal(s.remove('bgd-support'), false)
  assert.ok(s.rename('bgd-support', 'x'))
  assert.match(s.save('bgd support', 'horizontal', defaultStyle('horizontal')), /yerleşik/)
})

test('kullanıcı şablonu: oluştur, yeniden adlandır, sil, kalıcılık', () => {
  const m = mem(); const s = new StyleTemplateStore(m)
  const st = { ...defaultStyle('rect'), color: '#123456', fillColor: '#abcdef', fill: 0.3, label: 'Bölge' }
  assert.equal(s.save('Benim Bölgem', 'rect', st), null)
  assert.ok(s.save('', 'rect', st))
  const mine = s.all().find((t) => t.name === 'Benim Bölgem')
  assert.equal(mine.style.fillColor, '#abcdef'); assert.equal(mine.style.label, 'Bölge')
  assert.equal(s.save('benim bölgem', 'rect', { ...st, fill: 0.5 }), null) // aynı ad = üzerine yaz
  assert.equal(s.all().filter((t) => !t.builtin).length, 1)
  const s2 = new StyleTemplateStore(m) // yeniden başlatma
  assert.equal(s2.all().find((t) => t.name === 'Benim Bölgem').style.fill, 0.5)
  assert.equal(s2.rename(mine.id, 'Yeni Ad'), null); assert.equal(s2.get(mine.id).name, 'Yeni Ad')
  assert.equal(s2.remove(mine.id), true); assert.equal(new StyleTemplateStore(m).all().length, 6)
  assert.ok(JSON.parse(m.m.get(STYLE_TEMPLATES_KEY)).length === 0)
})

test('bozuk şablon kaydı yok sayılır', () => {
  const m = mem(); m.setItem(STYLE_TEMPLATES_KEY, JSON.stringify([{ id: 1 }, { id: 'u1', name: 'ok', tool: 'trend', style: { color: '#fff', evil: 1 } }, 'x']))
  const s = new StyleTemplateStore(m)
  assert.equal(s.all().length, 7); assert.equal(s.get('u1').style.evil, undefined)
})

const P = (t, p) => ({ time: t, price: p })
function store() { const s = new DrawingsStore(null); s.setScope('T|X'); return s }

test('şablon uygulama: tek geri alma adımı, kilitli atlanır, layout düzeyinde tür filtresi', () => {
  const s = store()
  const a = s.create('rect', [P(1, 10), P(2, 20)]); const b = s.create('rect', [P(3, 10), P(4, 20)]); const c = s.create('horizontal', [P(1, 5)])
  s.update(b.id, { locked: true })
  const demand = BUILTIN_TEMPLATES.find((t) => t.id === 'bgd-demand')
  const n = s.applyStyle(s.list().filter((d) => d.tool === demand.tool).map((d) => d.id), demand.style)
  assert.equal(n, 1)
  assert.equal(s.get(a.id).style.fillColor, '#26a69a'); assert.notEqual(s.get(b.id).style.fillColor, '#26a69a'); assert.notEqual(s.get(c.id).style.color, '#26a69a')
  s.undo(); assert.equal(s.get(a.id).style.fillColor, '')
})

const mapper = { toX: (t) => t, toY: (p) => 500 - p, measure: (t, size) => t.length * size * 0.6 }
const view = { w: 1000, h: 500 }

test('dolgu rengi ve metin kutusu stili geometriye yansır', () => {
  const s = store(); const r = s.create('rect', [P(100, 100), P(300, 200)], { style: { ...defaultStyle('rect'), color: '#111111', fillColor: '#222222', fill: 0.3 } })
  const b = build(r, mapper, view)
  assert.equal(b.fills[0].color, '#222222'); assert.equal(b.lines[0].color, '#111111')
})

test('metin: çok satır, hizalama, kenarlık, arka plan ve yeniden boyutlandırma tutamacı', () => {
  const s = store()
  const t = s.create('text', [P(400, 100)], { text: 'Satır 1\nDaha uzun satır 2', style: { ...defaultStyle('text'), align: 'center', borderWidth: 2, borderColor: '#ff0000', bgColor: '#00ff00', bgOpacity: 0.5, bold: true, fontSize: 16 } })
  const b = build(t, mapper, view)
  assert.equal(b.labels.length, 2); assert.ok(b.labels.every((l) => l.align === 'center' && l.bold))
  assert.equal(b.labels[0].x, b.labels[1].x); assert.ok(b.labels[1].y > b.labels[0].y)
  assert.equal(b.fills[0].color, '#00ff00'); assert.equal(b.fills[0].alpha, 0.5)
  assert.equal(b.lines.length, 4); assert.equal(b.lines[0].color, '#ff0000')
  assert.ok(b.handles.some((h) => h.id === 'fs')) && assert.ok(b.handles.some((h) => h.id === 'p0'))
  // metin (zaman, fiyat) koordinatına bağlı: zaman/fiyat değişince piksel konumu eşlemeyle birlikte hareket eder
  const b2 = build({ ...t, points: [P(600, 150)] }, { ...mapper, toX: (x) => x * 2 }, view)
  assert.ok(b2.handles.find((h) => h.id === 'p0').x === 1200)
})

test('nesneye bağlı etiket: her çizimde ve noktayla birlikte', () => {
  const s = store()
  const h = s.create('horizontal', [P(100, 100)], { style: { ...defaultStyle('horizontal'), label: 'Destek', textColor: '#00ff00' } })
  const b = build(h, mapper, view)
  const lb = b.labels.find((l) => l.text === 'Destek'); assert.ok(lb); assert.equal(lb.color, '#00ff00')
  const tr = s.create('trend', [P(100, 100), P(200, 150)], { style: { ...defaultStyle('trend'), label: 'Trend A' } })
  const bt = build(tr, mapper, view); const l1 = bt.labels.find((l) => l.text === 'Trend A')
  const bt2 = build({ ...tr, points: [P(150, 100), P(200, 150)] }, mapper, view)
  assert.ok(bt2.labels.find((l) => l.text === 'Trend A').x > l1.x)
})
