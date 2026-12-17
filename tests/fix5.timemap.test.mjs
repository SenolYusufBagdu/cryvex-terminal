// Kesirli mantıksal indeks -> piksel (LWC 5.3 kesirli indekste 0 döndürür; nesneler başka zaman diliminde kayboluyordu)
import test from 'node:test'
import assert from 'node:assert/strict'
import { logicalToX, timeToLogical } from '../frontend/src/drawings/timeMap.ts'
// LWC davranışı: yalnızca tam sayıda doğru, kesirde 0
const lwc = (i) => (Number.isInteger(i) ? 100 + i * 6 : 0)
test('kesirli indeks tam sayı komşular arasında doğrusal çevrilir', () => {
  assert.equal(logicalToX(lwc, 10), 160)
  assert.equal(logicalToX(lwc, 10.5), 163)
  assert.ok(Math.abs(logicalToX(lwc, 235.75) - (100 + 235.75 * 6)) < 1e-9)
  assert.ok(Math.abs(logicalToX(lwc, -2.25) - (100 - 2.25 * 6)) < 1e-9)
})
test('null/NaN güvenli', () => {
  assert.equal(logicalToX(() => null, 3.5), null)
  assert.equal(logicalToX(lwc, NaN), null)
})
test('1H zamanı 4H mumları arasında kesirli indekse düşer ve x 0 olmaz', () => {
  const times = Array.from({ length: 250 }, (_, i) => 1793865600 + i * 14400)   // 4H
  const t1h = 1797260400                                                         // 1H çizim noktası
  const l = timeToLogical(times, t1h)
  assert.ok(!Number.isInteger(l))
  assert.ok(logicalToX(lwc, l) > 1000)
})
