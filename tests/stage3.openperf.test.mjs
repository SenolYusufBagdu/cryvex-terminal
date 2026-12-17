// Aşama 3: grafik açılış ölçümü ve yaş metni (saf mantık).
import test from 'node:test'
import assert from 'node:assert/strict'
import { recordOpen, getOpens, clearOpens, summarizeOpens, ageText, onOpens } from '../frontend/src/services/openPerf.ts'

const rec = (o = {}) => ({ at: 1, exchange: 'binance', symbol: 'BTCUSDT', timeframe: '1h', cacheMs: 20, cacheRows: 100, liveMs: 400, error: false, ...o })

test('kayıt: en yeni başta, en fazla 30, dinleyici tetiklenir', () => {
  clearOpens()
  let n = 0; const off = onOpens(() => n++)
  for (let i = 0; i < 35; i++) recordOpen(rec({ at: i }))
  assert.equal(getOpens().length, 30); assert.equal(getOpens()[0].at, 34); assert.equal(n, 35)
  off(); recordOpen(rec()); assert.equal(n, 35)
})

test('özet: medyan; null değerler hesaba katılmaz', () => {
  const s = summarizeOpens([rec({ cacheMs: 10, liveMs: 100 }), rec({ cacheMs: null, liveMs: 300 }), rec({ cacheMs: 30, liveMs: null, error: true })])
  assert.deepEqual(s, { cacheMedian: 20, liveMedian: 200, count: 3 })
  assert.deepEqual(summarizeOpens([]), { cacheMedian: null, liveMedian: null, count: 0 })
})

test('yaş metni', () => {
  assert.equal(ageText(5), '5 sn önce'); assert.equal(ageText(125), '2 dk önce'); assert.equal(ageText(7300), '2 sa önce')
  assert.equal(ageText(200000), '2 gün önce'); assert.equal(ageText(null), '—'); assert.equal(ageText(-100), '—'); assert.equal(ageText(NaN), '—')
})
