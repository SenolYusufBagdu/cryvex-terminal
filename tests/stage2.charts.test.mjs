// Aşama 2 testleri: zaman dilimi birleştirme ve grafik dönüşümleri.
// Not: buradaki mumlar yalnızca elle doğrulanabilir test girdisidir, uygulamada gösterilmez.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  aggregateCandles,
  applySourceCandle,
  bucketStart,
  bucketEnd,
} from '../frontend/src/charts/timeframes.ts'
import { heikinAshi, nextHeikinAshi, toLinePoints } from '../frontend/src/charts/transform.ts'

const H = 3600
const D = 24 * H
const utc = (y, m, d, h = 0) => Date.UTC(y, m - 1, d, h) / 1000
const c = (time, open, high, low, close, volume = 1) => ({ time, open, high, low, close, volume })

test('bucketStart: 4H UTC hizası', () => {
  assert.equal(bucketStart(utc(2026, 3, 10, 5), '4H'), utc(2026, 3, 10, 4))
  assert.equal(bucketStart(utc(2026, 3, 10, 3), '4H'), utc(2026, 3, 10, 0))
  assert.equal(bucketStart(utc(2026, 3, 10, 23), '12H'), utc(2026, 3, 10, 12))
})

test('bucketStart: 7H gün başından dilimlenir (00,07,14,21) ve son kova kısadır', () => {
  assert.equal(bucketStart(utc(2026, 3, 10, 5), '7H'), utc(2026, 3, 10, 0))
  assert.equal(bucketStart(utc(2026, 3, 10, 7), '7H'), utc(2026, 3, 10, 7))
  assert.equal(bucketStart(utc(2026, 3, 10, 20), '7H'), utc(2026, 3, 10, 14))
  assert.equal(bucketStart(utc(2026, 3, 10, 23), '7H'), utc(2026, 3, 10, 21))
  assert.equal(bucketEnd(utc(2026, 3, 10, 14), '7H'), utc(2026, 3, 10, 21))
  assert.equal(bucketEnd(utc(2026, 3, 10, 21), '7H'), utc(2026, 3, 11, 0)) // 3 saatlik kısa kova
  assert.equal(bucketStart(utc(2026, 3, 11, 0), '7H'), utc(2026, 3, 11, 0)) // ertesi gün yeniden 00:00
})

test('TradingView karşılaştırması: 22 Kas 2026 14:43 UTC, 7H mumunun kapanışına 06:17 var (21:00)', () => {
  const now = utc(2026, 11, 22, 14) + 43 * 60
  assert.equal(bucketStart(now, '7H'), utc(2026, 11, 22, 14))
  assert.equal(bucketEnd(bucketStart(now, '7H'), '7H') - now, 6 * 3600 + 17 * 60)
})

test('7H birleştirme: gün içinde 7+7+7+3 saatlik mumlar, hacim korunur', () => {
  const src = []
  for (let h = 0; h < 48; h++) src.push(c(utc(2026, 3, 10, 0) + h * H, 100 + h, 101 + h, 99 + h, 100.5 + h, 2))
  const out = aggregateCandles(src, '7H')
  assert.deepEqual(out.map((k) => (k.time - utc(2026, 3, 10, 0)) / H), [0, 7, 14, 21, 24, 31, 38, 45])
  assert.equal(out[3].volume, 6) // 21,22,23 -> 3 saat
  assert.equal(out[4].open, 124) // ertesi günün 00:00 mumunun açılışı
  assert.equal(out.reduce((s, k) => s + k.volume, 0), 96)
})

test('bucketStart: haftalık pazartesi 00:00 UTC', () => {
  // 2026-03-11 çarşamba -> 2026-03-09 pazartesi
  assert.equal(bucketStart(utc(2026, 3, 11, 13), '1W'), utc(2026, 3, 9))
  // pazartesi günü kendisi
  assert.equal(bucketStart(utc(2026, 3, 9, 0), '1W'), utc(2026, 3, 9))
  // pazar 23:00 önceki pazartesiye ait
  assert.equal(bucketStart(utc(2026, 3, 15, 23), '1W'), utc(2026, 3, 9))
  assert.equal(new Date(bucketStart(utc(2026, 3, 11), '1W') * 1000).getUTCDay(), 1)
})

test('bucketStart/End: aylık takvim ayı (şubat, yıl sonu)', () => {
  assert.equal(bucketStart(utc(2026, 2, 17, 8), '1A'), utc(2026, 2, 1))
  assert.equal(bucketEnd(utc(2026, 2, 1), '1A'), utc(2026, 3, 1))
  assert.equal(bucketEnd(utc(2026, 12, 1), '1A'), utc(2027, 1, 1))
})

test('aggregateCandles: 4H OHLCV doğruluğu', () => {
  const t0 = utc(2026, 3, 10, 0)
  const src = [
    c(t0, 100, 110, 95, 105, 10),
    c(t0 + H, 105, 120, 100, 115, 20),
    c(t0 + 2 * H, 115, 118, 90, 92, 30),
    c(t0 + 3 * H, 92, 99, 91, 98, 40),
  ]
  const out = aggregateCandles(src, '4H')
  assert.equal(out.length, 1)
  assert.deepEqual(out[0], { time: t0, open: 100, high: 120, low: 90, close: 98, volume: 100 })
})

test('aggregateCandles: boşluk doldurulmaz, kaynak değişmez', () => {
  const t0 = utc(2026, 3, 10, 0)
  const src = [c(t0, 1, 2, 0.5, 1.5), c(t0 + 9 * H, 2, 3, 1, 2.5)]
  const copy = structuredClone(src)
  const out = aggregateCandles(src, '2H')
  assert.equal(out.length, 2)
  assert.equal(out[1].time, t0 + 8 * H)
  assert.deepEqual(src, copy)
})

test('aggregateCandles: sırasız veya tekrarlı girdide hata fırlatır', () => {
  const t0 = utc(2026, 3, 10)
  assert.throws(() => aggregateCandles([c(t0 + H, 1, 1, 1, 1), c(t0, 1, 1, 1, 1)], '2H'), /artan/)
  assert.throws(() => aggregateCandles([c(t0, 1, 1, 1, 1), c(t0, 1, 1, 1, 1)], '2H'), /artan/)
})

test('aggregateCandles: günlükten haftalık', () => {
  const mon = utc(2026, 3, 9)
  const src = Array.from({ length: 7 }, (_, i) => c(mon + i * D, 10 + i, 20 + i, 5 + i, 12 + i, 2))
  const out = aggregateCandles(src, '1W')
  assert.equal(out.length, 1)
  assert.deepEqual(out[0], { time: mon, open: 10, high: 26, low: 5, close: 18, volume: 14 })
})

test('applySourceCandle: aynı kovada yerinde günceller, hacmi iki kez saymaz', () => {
  const t0 = utc(2026, 3, 10, 0)
  const series = aggregateCandles([c(t0, 100, 110, 95, 105, 10)], '4H')
  // aynı 1H mum güncellendi: high yükseldi, hacim 10 -> 15
  applySourceCandle(series, c(t0, 100, 112, 95, 111, 15), '4H', 10)
  assert.equal(series.length, 1)
  assert.deepEqual(series[0], { time: t0, open: 100, high: 112, low: 95, close: 111, volume: 15 })
  // aynı kovada yeni 1H mum
  applySourceCandle(series, c(t0 + H, 111, 113, 109, 110, 5), '4H')
  assert.equal(series.length, 1)
  assert.equal(series[0].volume, 20)
  assert.equal(series[0].close, 110)
})

test('applySourceCandle: yeni kovada yeni mum ekler, eski zamanı reddeder', () => {
  const t0 = utc(2026, 3, 10, 0)
  const series = aggregateCandles([c(t0, 1, 2, 1, 2)], '4H')
  const added = applySourceCandle(series, c(t0 + 4 * H, 2, 3, 2, 3), '4H')
  assert.equal(series.length, 2)
  assert.equal(added.time, t0 + 4 * H)
  assert.throws(() => applySourceCandle(series, c(t0, 1, 1, 1, 1), '4H'), /Eski/)
})

test('Heikin Ashi: elle hesaplanan değerler', () => {
  const ha = heikinAshi([c(1, 10, 14, 8, 12), c(2, 12, 16, 11, 15)])
  // ilk mum: close=(10+14+8+12)/4=11, open=(10+12)/2=11
  assert.deepEqual(ha[0], { time: 1, open: 11, high: 14, low: 8, close: 11 })
  // ikinci: close=(12+16+11+15)/4=13.5, open=(11+11)/2=11
  assert.deepEqual(ha[1], { time: 2, open: 11, high: 16, low: 11, close: 13.5 })
})

test('Heikin Ashi: artımlı hesap toplu hesapla aynı sonucu verir', () => {
  const src = [c(1, 10, 14, 8, 12), c(2, 12, 16, 11, 15), c(3, 15, 15.5, 9, 10)]
  const batch = heikinAshi(src)
  let prev
  const inc = src.map((x) => (prev = nextHeikinAshi(prev, x)))
  assert.deepEqual(inc, batch)
})

test('toLinePoints: close değerlerini alır', () => {
  assert.deepEqual(toLinePoints([c(5, 1, 3, 0, 2)]), [{ time: 5, value: 2 }])
})

test('12H birleştirme: 00-12 ve 12-24 UTC, OHLCV doğru', () => {
  const t0 = utc(2026, 3, 10, 0)
  const src = []
  for (let h = 0; h < 24; h++) src.push(c(t0 + h * H, 10 + h, 20 + h, 5 + h, 11 + h, 1))
  const out = aggregateCandles(src, '12H')
  assert.equal(out.length, 2)
  assert.deepEqual(out[0], { time: t0, open: 10, high: 31, low: 5, close: 22, volume: 12 })
  assert.deepEqual(out[1], { time: t0 + 12 * H, open: 22, high: 43, low: 17, close: 34, volume: 12 })
})
