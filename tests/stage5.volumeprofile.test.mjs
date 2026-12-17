// Volume Profile motoru: elle doğrulanabilir küçük örnekler + korunum değişmezleri.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { computeVolumeProfile } from '../frontend/src/volume-profile/engine.ts'

const c = (time, open, high, low, close, volume) => ({ time, open, high, low, close, volume })

test('tek mum: hacim aralığa eşit dağılır, POC ve value area', () => {
  const vp = computeVolumeProfile([c(1, 10, 20, 10, 20, 100)], 0, Infinity, { rows: 10 })
  assert.equal(vp.rows.length, 10)
  vp.rows.forEach((r) => assert.ok(Math.abs(r.total - 10) < 1e-9))
  assert.equal(vp.totalVolume, 100)
  assert.ok(vp.rows.every((r) => r.down === 0)) // yükselen mum
  assert.equal(vp.val <= vp.vah, true)
})

test('iki mum: yukarı/aşağı ayrımı ve POC', () => {
  const vp = computeVolumeProfile([c(1, 10, 12, 10, 12, 30), c(2, 12, 12, 10, 10, 90)], 0, 10, { rows: 2 })
  // satır0 [10,11], satır1 [11,12]; her mum yarı yarıya dağılır
  assert.ok(Math.abs(vp.rows[0].up - 15) < 1e-9 && Math.abs(vp.rows[0].down - 45) < 1e-9)
  assert.ok(Math.abs(vp.rows[1].up - 15) < 1e-9 && Math.abs(vp.rows[1].down - 45) < 1e-9)
})

test('düz mum (high==low) tek satıra yazılır; tüm mumlar düzse çökmez', () => {
  const vp = computeVolumeProfile([c(1, 5, 5, 5, 5, 7)], 0, 9, { rows: 4 })
  assert.equal(vp.totalVolume, 7)
})

test('aralık dışı mumlar sayılmaz; boş aralık null', () => {
  const cs = [c(1, 1, 2, 1, 2, 5), c(5, 1, 2, 1, 2, 5), c(9, 1, 2, 1, 2, 5)]
  assert.equal(computeVolumeProfile(cs, 4, 6).totalVolume, 5)
  assert.equal(computeVolumeProfile(cs, 100, 200), null)
  assert.equal(computeVolumeProfile(cs, 5, Infinity).candleCount, 2)
})

test('korunum: toplam hacim girdiye eşit; value area >= %70; POC en büyük satır (rastgele test mumları)', () => {
  const cs = JSON.parse(readFileSync(new URL('./fixtures/indicators.json', import.meta.url))).candles
  const vp = computeVolumeProfile(cs, cs[50].time, cs[250].time, { rows: 48 })
  const sum = cs.slice(50, 251).reduce((s, k) => s + k.volume, 0)
  assert.ok(Math.abs(vp.totalVolume - sum) < 1e-6 * sum)
  const va = vp.rows.slice(vp.vaLowIdx, vp.vaHighIdx + 1).reduce((s, r) => s + r.total, 0)
  assert.ok(va >= 0.7 * sum - 1e-6)
  assert.ok(vp.rows.every((r) => r.total <= vp.rows[vp.poc].total))
  assert.ok(vp.poc >= vp.vaLowIdx && vp.poc <= vp.vaHighIdx)
})

test('no-repaint: çapalı profil, çapadan önceki muma bağlı değildir', () => {
  const cs = JSON.parse(readFileSync(new URL('./fixtures/indicators.json', import.meta.url))).candles
  const a = computeVolumeProfile(cs, cs[100].time, Infinity, { rows: 24 })
  const b = computeVolumeProfile(cs.slice(60), cs[100].time, Infinity, { rows: 24 })
  assert.deepEqual(a.rows, b.rows)
})

// ---- Pivot Anchored Volume Profile ----
import { computePivotProfiles } from '../frontend/src/volume-profile/pivot.ts'
const fxp = JSON.parse(readFileSync(new URL('./fixtures/indicators.json', import.meta.url)))
const closeTo = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b))

test('PAVP: Python referansıyla eşleşir (profil sayısı, aralıklar, satır hacimleri, POC, VA)', () => {
  const { L, rows, pct, result } = fxp.pavpRef
  const r = computePivotProfiles(fxp.candles, { pivotLength: L, rows, valueAreaPct: pct })
  assert.ok(result.profiles.length >= 5, 'yeterli profil üretilmeli')
  assert.equal(r.profiles.length, result.profiles.length)
  r.profiles.forEach((p, i) => {
    const e = result.profiles[i]
    assert.equal(p.from, e.from); assert.equal(p.to, e.to); assert.equal(p.poc, e.poc)
    assert.equal(p.vaLow, e.vaLow); assert.equal(p.vaHigh, e.vaHigh); assert.equal(p.length, e.length)
    assert.ok(closeTo(p.low, e.low) && closeTo(p.high, e.high))
    p.vols.forEach((v, k) => assert.ok(closeTo(v, e.vols[k]), `profil ${i} satır ${k}`))
  })
  assert.ok(r.developing && result.developing)
  assert.equal(r.developing.from, result.developing.from)
  r.developing.vols.forEach((v, k) => assert.ok(closeTo(v, result.developing.vols[k])))
})

test('PAVP: repaint yok — önek hesabındaki kesinleşmiş profiller tam hesapla aynıdır', () => {
  const cs = fxp.candles
  const full = computePivotProfiles(cs, { pivotLength: 8, rows: 25, valueAreaPct: 68 })
  const part = computePivotProfiles(cs.slice(0, 200), { pivotLength: 8, rows: 25, valueAreaPct: 68 })
  assert.ok(part.profiles.length > 0)
  part.profiles.forEach((p, i) => assert.deepEqual(p, full.profiles[i]))
})

test('PAVP: boş/kısa girdi çökmez', () => {
  assert.doesNotThrow(() => computePivotProfiles([], { pivotLength: 20, rows: 25, valueAreaPct: 68 }))
  assert.doesNotThrow(() => computePivotProfiles(fxp.candles.slice(0, 10), { pivotLength: 20, rows: 25, valueAreaPct: 68 }))
})
