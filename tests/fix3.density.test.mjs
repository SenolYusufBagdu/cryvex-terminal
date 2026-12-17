// Düzeltme 3: mum yoğunluğu (başlangıç aralığı, sıkışık görünümde kenarlık).
import test from 'node:test'
import assert from 'node:assert/strict'
import { startBarSpacing, spacingFromRange, isDense, MIN_START_SPACING, DENSE_SPACING, VISIBLE_BARS } from '../frontend/src/charts/density.ts'

test('başlangıç mum aralığı: dar panelde mumlar ezilmez (≥6px), geniş panelde üst sınır', () => {
  assert.equal(startBarSpacing(420), MIN_START_SPACING)       // dar çoklu-grafik paneli: eskiden ≈2.3px idi
  assert.equal(startBarSpacing(300), MIN_START_SPACING)
  assert.ok(startBarSpacing(1500) > 9 && startBarSpacing(1500) < 10.5)
  assert.equal(startBarSpacing(10000), 30)
  // dar panelde gösterilen mum sayısı azalır, geniş panelde VISIBLE_BARS'a yakın kalır
  assert.ok((420 - 80) / startBarSpacing(420) < 60)
  assert.ok(Math.abs((1500 - 80) / startBarSpacing(1500) - VISIBLE_BARS) < 1)
})

test('aralıktan gerçek mum aralığı ve sıkışıklık eşiği', () => {
  assert.equal(spacingFromRange(900, 0, 150), 6)
  assert.equal(spacingFromRange(900, 0, 0), 0)
  assert.equal(spacingFromRange(0, 0, 10), 0)
  assert.equal(isDense(DENSE_SPACING - 0.01), true)
  assert.equal(isDense(DENSE_SPACING), false)
  assert.equal(isDense(0), false)
  assert.ok(MIN_START_SPACING > DENSE_SPACING, 'başlangıç görünümü hiçbir zaman sıkışık değildir')
})
