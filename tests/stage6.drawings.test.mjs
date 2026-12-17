// Aşama 6: çizim motoru (zaman eşleme, geometri, hit-test, Fibonacci, pozisyon, depo/geri al/kalıcılık).
import test from 'node:test'
import assert from 'node:assert/strict'
import { timeToLogical, logicalToTime } from '../frontend/src/drawings/timeMap.ts'
import { build, clipLine, hitTest, fibRetrPrice, fibExtPrice, positionMetrics, distPointSegment, pointInPolygon, withAlpha } from '../frontend/src/drawings/geometry.ts'
import { DrawingsStore, validateDrawing, STORAGE_KEY_DRAWINGS } from '../frontend/src/drawings/store.ts'
import { defaultStyle, TOOLS } from '../frontend/src/drawings/types.ts'

const view = { w: 1000, h: 500 }
const m = { toX: (t) => t, toY: (p) => 500 - p, measure: (t, s) => t.length * s * 0.6 }
const mk = (tool, pts, extra = {}) => ({ id: 'x', tool, points: pts.map(([time, price]) => ({ time, price })), style: { ...defaultStyle(tool), ...(extra.style ?? {}) }, text: extra.text ?? '', locked: false, hidden: false, scope: 's', createdAt: 0 })
const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`)

test('23 araç tanımlı (13 temel + 10 yeni) ve tıklama sayıları doğru', () => {
  assert.deepEqual(TOOLS.map((t) => t.id).sort(), ['angle', 'arrow', 'arrowDown', 'arrowUp', 'channel', 'circle', 'cross', 'datePrice', 'dateRange', 'extended', 'fibExt', 'fibRetr', 'horizontal', 'hray', 'info', 'long', 'priceRange', 'ray', 'rect', 'short', 'text', 'trend', 'vertical'])
  assert.equal(TOOLS.find((t) => t.id === 'channel').clicks, 3)
  assert.equal(TOOLS.find((t) => t.id === 'fibExt').clicks, 3)
})

test('zaman <-> mantıksal indeks: iç, geçmiş ve gelecek bölgeleri gidiş-dönüş', () => {
  const times = [1000, 1060, 1120, 1300, 1360] // düzensiz aralık
  for (const t of [1000, 1030, 1060, 1200, 1299, 1360]) close(logicalToTime(times, timeToLogical(times, t)), t, 1e-6)
  for (const t of [-5000, 400, 1500, 9999]) close(logicalToTime(times, timeToLogical(times, t)), t, 1e-6)
  assert.equal(timeToLogical(times, 1120), 2)
  close(timeToLogical(times, 1360 + 120), 4 + 2) // gelecek: son aralık (60 sn) ile uzatılır
  close(timeToLogical(times, 1000 - 60), -1)
  assert.equal(timeToLogical([], 5), 0)
  assert.equal(logicalToTime([], 5), 0)
  assert.ok(Number.isFinite(timeToLogical([1000], 2000)))
})

test('clipLine: sınırlı, uzatılmış, dışarıda, dikey/yatay', () => {
  const seg = clipLine({ x: 100, y: 100 }, { x: 200, y: 200 }, view, false, false)
  assert.deepEqual(seg, { a: { x: 100, y: 100 }, b: { x: 200, y: 200 } })
  const ray = clipLine({ x: 100, y: 100 }, { x: 200, y: 200 }, view, false, true)
  close(ray.b.x, 500); close(ray.b.y, 500) // alt kenara çarpar (h=500)
  assert.equal(ray.a.x, 100)
  const ext = clipLine({ x: 100, y: 100 }, { x: 200, y: 100 }, view, true, true)
  assert.deepEqual(ext, { a: { x: 0, y: 100 }, b: { x: 1000, y: 100 } })
  assert.equal(clipLine({ x: 100, y: 600 }, { x: 200, y: 700 }, view, false, false), null)
  const vert = clipLine({ x: 300, y: 10 }, { x: 300, y: 20 }, view, true, true)
  assert.deepEqual(vert, { a: { x: 300, y: 0 }, b: { x: 300, y: 500 } })
  assert.equal(clipLine({ x: 5, y: 5 }, { x: 5, y: 5 }, view, true, true), null)
})

test('Fibonacci Retracement: 0 bitiş noktasında, 1 başlangıçta (yükseliş ve düşüş)', () => {
  close(fibRetrPrice(100, 200, 0), 200); close(fibRetrPrice(100, 200, 1), 100); close(fibRetrPrice(100, 200, 0.618), 138.2)
  close(fibRetrPrice(200, 100, 0.618), 161.8); close(fibRetrPrice(200, 100, 0), 100)
  close(fibRetrPrice(100, 200, 1.618), 38.2) // 1'in ötesi
})

test('Fibonacci Extension: seviyeler C noktasından, A->B hareketiyle ölçülür', () => {
  close(fibExtPrice(100, 200, 150, 0), 150); close(fibExtPrice(100, 200, 150, 1), 250); close(fibExtPrice(100, 200, 150, 0.618), 211.8)
  close(fibExtPrice(200, 100, 150, 1.618), 150 - 161.8) // düşüş hareketi
})

test('Fib çizimi: yalnızca açık seviyeler, doğru y, dolgular ve tutamaçlar', () => {
  const d = mk('fibRetr', [[100, 100], [300, 300]])
  const b = build(d, m, view)
  const on = d.style.fibLevels.filter((l) => l.on).length
  assert.equal(on, 7)
  assert.equal(b.labels.length, 7)
  assert.equal(b.fills.length, 6)
  const l0 = b.labels.find((l) => l.text.startsWith('0 '))
  close(l0.y, 500 - 300) // 0 seviyesi B fiyatında
  const l618 = b.labels.find((l) => l.text.startsWith('0.618'))
  close(l618.y, 500 - fibRetrPrice(100, 300, 0.618))
  assert.deepEqual(b.handles.map((h) => h.id), ['p0', 'p1'])
  d.style.fibLevels.find((l) => l.value === 1.618).on = true
  assert.equal(build(d, m, view).labels.length, 8)
  const e = build(mk('fibExt', [[100, 100], [200, 200], [300, 150]]), m, view)
  assert.equal(e.handles.length, 3)
  assert.ok(e.labels.some((l) => l.text.startsWith('1 ') && Math.abs(l.y - (500 - 250)) < 1e-9))
})

test('Parallel Channel: paralel çizgi 3. noktadan geçer ve eğim aynıdır', () => {
  const b = build(mk('channel', [[100, 100], [300, 200], [200, 250]]), m, view)
  const [base, par] = b.lines
  const slope = (l) => (l.b.y - l.a.y) / (l.b.x - l.a.x)
  close(slope(base), slope(par))
  // 3. nokta (200, 250) -> y=250 piksel 250; paralel çizgi x=200'de y=250 olmalı
  const yAt = (l, x) => l.a.y + slope(l) * (x - l.a.x)
  close(yAt(par, 200), 500 - 250)
  assert.equal(b.handles.length, 3)
})

test('Trend/Ray/Extended uzatma kuralları', () => {
  const pts = [[100, 100], [200, 150]]
  const t = build(mk('trend', pts), m, view).lines[0]
  assert.equal(t.b.x, 200)
  const r = build(mk('ray', pts), m, view).lines[0]
  assert.equal(r.a.x, 100); assert.ok(r.b.x > 200)
  const e = build(mk('extended', pts), m, view).lines[0]
  assert.ok(e.a.x < 100 && e.b.x > 200)
  const t2 = build(mk('trend', pts, { style: { extendRight: true } }), m, view).lines[0]
  assert.ok(t2.b.x > 200)
})

test('Yatay/Dikey çizgi tüm görünümü kaplar, yatayda fiyat etiketi vardır', () => {
  const h = build(mk('horizontal', [[100, 321]]), m, view)
  assert.deepEqual([h.lines[0].a.x, h.lines[0].b.x], [0, 1000])
  assert.equal(h.labels[0].text, '321.000')
  const v = build(mk('vertical', [[400, 10]]), m, view)
  assert.deepEqual([v.lines[0].a.y, v.lines[0].b.y], [0, 500])
})

test('Long/Short pozisyon: R:R ve yüzdeler, tutamaçlar', () => {
  const r = positionMetrics(100, 102, 99)
  close(r.rewardPct, 2); close(r.riskPct, 1); close(r.rr, 2)
  assert.equal(positionMetrics(100, 110, 100).rr, Infinity)
  const d = mk('long', [[100, 100], [300, 102], [300, 99]])
  const b = build(d, m, view)
  assert.deepEqual(b.handles.map((h) => h.id), ['entry', 'target', 'stop', 'right'])
  assert.ok(b.labels.some((l) => l.text.includes('Risk/Ödül 2.00')))
  assert.equal(b.fills.length, 2)
  const s = build(mk('short', [[100, 100], [300, 98], [300, 101]]), m, view)
  assert.ok(s.labels.some((l) => l.text.includes('Hedef') && l.text.includes('+2.00%') === false && l.text.includes('−2.00%')))
})

test('Eksik/NaN koordinat: çizim null döner, çökmez', () => {
  const bad = { ...m, toX: () => null }
  assert.equal(build(mk('trend', [[1, 1], [2, 2]]), bad, view), null)
  assert.equal(build(mk('rect', [[1, 1], [2, 2]]), { ...m, toY: () => NaN }, view), null)
})

test('hit-test: çizgiye yakınlık, tutamaç önceliği, dikdörtgen içi, uzak nokta', () => {
  const b = build(mk('trend', [[100, 100], [300, 100]]), m, view)
  assert.deepEqual(hitTest(b, { x: 200, y: 400 + 4 }, { handlesActive: false }), { kind: 'body', dist: 4 })
  assert.equal(hitTest(b, { x: 200, y: 400 + 20 }, { handlesActive: false }), null)
  const h = hitTest(b, { x: 102, y: 401 }, { handlesActive: true })
  assert.equal(h.kind, 'handle'); assert.equal(h.handle.id, 'p0')
  assert.equal(hitTest(b, { x: 102, y: 401 }, { handlesActive: false }).kind, 'body') // tutamaç yoksa gövde
  const r = build(mk('rect', [[100, 100], [300, 200]]), m, view)
  assert.equal(hitTest(r, { x: 200, y: 350 }, { handlesActive: false }).kind, 'body') // iç
  const rNoFill = build(mk('rect', [[100, 100], [300, 200]], { style: { fill: 0 } }), m, view)
  assert.equal(hitTest(rNoFill, { x: 200, y: 350 }, { handlesActive: false }), null) // dolgu yok -> iç seçilmez
  assert.equal(hitTest(rNoFill, { x: 200, y: 400 }, { handlesActive: false }).kind, 'body') // kenar
})

test('yardımcılar: nokta-doğru uzaklığı, çokgen içi, renk', () => {
  close(distPointSegment({ x: 5, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 0 }), 5)
  close(distPointSegment({ x: -3, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 }), 5)
  assert.ok(pointInPolygon({ x: 5, y: 5 }, [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]))
  assert.ok(!pointInPolygon({ x: 15, y: 5 }, [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]))
  assert.equal(withAlpha('#ff0000', 0.5), 'rgba(255,0,0,0.5)')
})

// ---- depo ----
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), map: m } }

test('depo: oluştur, güncelle, sil, geri al / yinele, kapsam ayrımı', () => {
  const s = new DrawingsStore(null)
  s.setScope('Binance|BTCUSDT')
  const a = s.create('trend', [{ time: 1, price: 1 }, { time: 2, price: 2 }])
  s.create('horizontal', [{ time: 1, price: 5 }])
  assert.equal(s.list().length, 2)
  s.update(a.id, { locked: true, style: { color: '#ff0000', width: 4 } })
  assert.equal(s.get(a.id).style.width, 4); assert.equal(s.get(a.id).style.lineStyle, 'solid') // kısmi stil birleşir
  s.undo(); assert.equal(s.get(a.id).locked, false)
  s.redo(); assert.equal(s.get(a.id).locked, true)
  s.remove(a.id); assert.equal(s.list().length, 1)
  s.undo(); assert.equal(s.list().length, 2)
  s.setScope('Coinbase|ETH-USD')
  assert.equal(s.list().length, 0) // başka sembolde görünmez
  assert.equal(s.canUndo(), false)
  s.setScope('Binance|BTCUSDT')
  assert.equal(s.list().length, 2)
})

test('depo: sürükleme tek geri al adımıdır (snapshot + kayıtsız güncelleme)', () => {
  const s = new DrawingsStore(null); s.setScope('a')
  const d = s.create('trend', [{ time: 1, price: 1 }, { time: 2, price: 2 }])
  s.snapshot()
  for (let i = 0; i < 20; i++) s.update(d.id, { points: [{ time: 1 + i, price: 1 }, { time: 2 + i, price: 2 }] }, false)
  assert.equal(s.get(d.id).points[0].time, 20)
  s.undo()
  assert.equal(s.get(d.id).points[0].time, 1)
})

test('depo: kalıcılık (kaydet/yükle), kilit/gizle/stil korunur, geçersiz kayıt uyarı verir', () => {
  const st = memStorage()
  const s = new DrawingsStore(st); s.setScope('Coinbase|ETH-USD')
  const d = s.create('fibRetr', [{ time: 10, price: 100 }, { time: 20, price: 200 }])
  s.update(d.id, { locked: true, hidden: true, text: 'not', style: { color: '#123456' } })
  s.save()
  assert.ok(st.map.get(STORAGE_KEY_DRAWINGS))
  const s2 = new DrawingsStore(st); s2.setScope('Coinbase|ETH-USD')
  const r = s2.get(d.id)
  assert.deepEqual(r.points, d.points); assert.equal(r.locked, true); assert.equal(r.hidden, true); assert.equal(r.text, 'not'); assert.equal(r.style.color, '#123456')
  assert.equal(r.style.fibLevels.length, 11)
  // bozuk veri
  const bad = JSON.parse(st.map.get(STORAGE_KEY_DRAWINGS))
  bad.scopes['Coinbase|ETH-USD'].push({ id: 'z', scope: 'x', tool: 'trend', points: [{ time: 'a', price: 1 }] })
  st.setItem(STORAGE_KEY_DRAWINGS, JSON.stringify(bad))
  const origWarn = console.warn; const warns = []; console.warn = (...a) => warns.push(a.join(' '))
  const s3 = new DrawingsStore(st); console.warn = origWarn
  assert.equal(s3.loadWarnings.length, 1); assert.equal(warns.length, 1)
  s3.setScope('Coinbase|ETH-USD'); assert.equal(s3.list().length, 1)
  // tamamen bozuk JSON
  st.setItem(STORAGE_KEY_DRAWINGS, '{bozuk'); console.warn = () => {}
  const s4 = new DrawingsStore(st); console.warn = origWarn
  assert.equal(s4.loadWarnings.length, 1)
})

test('depo: dışa/içe aktarma, çoğaltma, hepsini gizle, kapsam temizleme', () => {
  const s = new DrawingsStore(null); s.setScope('k')
  const d = s.create('rect', [{ time: 1, price: 1 }, { time: 2, price: 2 }])
  const copy = s.duplicate(d.id)
  assert.notEqual(copy.id, d.id); assert.equal(s.list().length, 2)
  const json = s.exportJSON()
  const t = new DrawingsStore(null); t.setScope('k')
  assert.deepEqual(t.importJSON(json), { added: 2, skipped: 0 })
  assert.deepEqual(t.importJSON(json), { added: 0, skipped: 0 }) // aynı kimlikler tekrar eklenmez
  assert.throws(() => t.importJSON('{"version":2}'))
  s.setHideAll(true); assert.equal(s.hideAll, true)
  s.clearScope(); assert.equal(s.list().length, 0); s.undo(); assert.equal(s.list().length, 2)
})

test('validateDrawing: araç başına nokta sayısı ve sayısallık denetimi', () => {
  const ok = { id: 'a', scope: 's', tool: 'long', points: [{ time: 1, price: 1 }, { time: 2, price: 2 }, { time: 2, price: 0.5 }] }
  assert.ok(validateDrawing(ok))
  assert.equal(validateDrawing({ ...ok, points: ok.points.slice(0, 2) }), null)
  assert.equal(validateDrawing({ ...ok, tool: 'bilinmeyen' }), null)
  assert.equal(validateDrawing({ ...ok, points: [{ time: NaN, price: 1 }, ok.points[1], ok.points[2]] }), null)
})
