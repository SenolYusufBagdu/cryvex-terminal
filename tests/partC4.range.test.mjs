import test from 'node:test'
import assert from 'node:assert/strict'
import { rangeStart, logicalRangeFor, QUICK_RANGES } from '../frontend/src/charts/quickRange.ts'
const U = (y, m, d, h = 0) => Date.UTC(y, m - 1, d, h) / 1000
const last = U(2026, 11, 27, 12)
test('başlangıçlar UTC takvimine göre', () => {
  assert.equal(rangeStart(last, '1G'), last - 86400); assert.equal(rangeStart(last, '5G'), last - 5 * 86400)
  assert.equal(rangeStart(last, '1A'), U(2026, 10, 27, 12)); assert.equal(rangeStart(last, '3A'), U(2026, 8, 27, 12))
  assert.equal(rangeStart(last, '6A'), U(2026, 5, 27, 12)); assert.equal(rangeStart(last, 'YB'), U(2026, 1, 1)); assert.equal(rangeStart(last, '1Y'), U(2025, 11, 27, 12))
  assert.equal(rangeStart(last, 'ALL'), null); assert.equal(QUICK_RANGES.length, 8)
})
test('mantıksal aralık: ilk uygun mum, yeterli geçmiş yoksa covered=false', () => {
  const times = Array.from({ length: 100 }, (_, i) => last - (99 - i) * 3600) // saatlik, 100 mum
  const r1 = logicalRangeFor(times, '1G'); assert.equal(r1.covered, true); assert.equal(r1.from, 75 - 0.5) // last-24h = index 75
  assert.equal(r1.to, 99 + 3)
  assert.equal(logicalRangeFor(times, '1A').covered, false)
  assert.equal(logicalRangeFor(times, 'ALL').from, -0.5); assert.equal(logicalRangeFor([], '1G'), null)
})
