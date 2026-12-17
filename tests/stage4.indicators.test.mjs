// Aşama 4: indikatörler, bağımsız Python referansıyla karşılaştırılır; ayrıca no-repaint (önek) testi.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { computeIndicator, INDICATORS } from '../frontend/src/indicators/engine.ts'

const fx = JSON.parse(readFileSync(new URL('./fixtures/indicators.json', import.meta.url)))
const candles = fx.candles
const params = { avwap: { anchorTime: fx.anchor } }

function close(a, b) {
  if (a === null || b === null) return a === b
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b))
}

for (const id of Object.keys(INDICATORS)) {
  test(`${id}: Python referansıyla eşleşir`, () => {
    const r = computeIndicator(id, candles, params[id])
    const ref = fx[id]
    for (const [name, exp] of Object.entries(ref)) {
      if (name === 'trend') { assert.deepEqual(r.trend, exp); continue }
      if (name === 'markers') { assert.deepEqual(r.markers.map((m) => [m.index, m.kind]), exp); continue }
      const line = r.lines.find((l) => l.id === name)
      assert.ok(line, `${id}.${name} yok`)
      assert.equal(line.values.length, exp.length)
      exp.forEach((e, i) => assert.ok(close(line.values[i], e), `${id}.${name}[${i}] ${line.values[i]} != ${e}`))
    }
  })
  test(`${id}: repaint yok (i. değer yalnızca 0..i mumlarına bağlı)`, () => {
    const full = computeIndicator(id, candles, params[id])
    for (const cut of [60, 150, 299]) {
      const part = computeIndicator(id, candles.slice(0, cut), params[id])
      part.lines.forEach((l, li) => l.values.forEach((v, i) => assert.ok(close(v, full.lines[li].values[i]), `${id} ${l.id}[${i}] cut=${cut}`)))
    }
  })
}

test('boş ve kısa girdi çökmez', () => {
  for (const id of Object.keys(INDICATORS)) {
    assert.doesNotThrow(() => computeIndicator(id, []))
    assert.doesNotThrow(() => computeIndicator(id, candles.slice(0, 3)))
  }
})

test('Supertrend yön değiştirir ve her barda tek taraf dolu', () => {
  const r = computeIndicator('supertrend', candles)
  const [u, d] = [r.lines[0].values, r.lines[1].values]
  r.trend.forEach((t, i) => { if (t !== null) assert.ok((u[i] === null) !== (d[i] === null)) })
  assert.ok(new Set(r.trend.filter((t) => t !== null)).size === 2)
})

test('%R Trend Exhaustion: tüm yumuşatma türleri x formül, Python referansıyla eşleşir', () => {
  assert.equal(fx.wrteVariants.length, 24)
  for (const v of fx.wrteVariants) {
    const r = computeIndicator('wrte', candles, v.params)
    for (const name of ['fast', 'slow', 'avg']) {
      const line = r.lines.find((l) => l.id === name)
      v.expected[name].forEach((e, i) => assert.ok(close(line.values[i], e), `${v.params.smoothType}/${v.params.formula} ${name}[${i}]: ${line.values[i]} != ${e}`))
    }
    assert.deepEqual(r.markers.map((m) => [m.index, m.kind]), v.expected.markers, `${v.params.smoothType}/${v.params.formula} işaretler`)
  }
})

test('%R Trend Exhaustion: kutular bölge süresiyle tutarlı', () => {
  const r = computeIndicator('wrte', candles, { threshold: 35, fastLength: 10, slowLength: 30, fastSmooth: 2, slowSmooth: 2 })
  assert.ok(r.boxes.length > 0)
  for (const b of r.boxes) {
    assert.ok(b.end >= b.start && b.top >= b.bottom)
    const seg = candles.slice(Math.max(b.start + 1, 0), b.end + 1)
    if (seg.length) assert.ok(b.top >= Math.max(...seg.map((k) => k.high)) - 1e-9)
  }
})
