// Aşama 6: çoklu zaman dilimi analizi — satır hesapları, trend yöntemi, bayat veri, doğrulama.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as M from '../frontend/src/analysis/mtf.ts'

const H = 3600
const T0 = Math.floor(1_700_000_000 / 86400) * 86400
const mk = (closes, step = H, t0 = T0) => closes.map((c, i) => ({ time: t0 + i * step, open: i ? closes[i - 1] : c, high: Math.max(c, i ? closes[i - 1] : c) + 0.1, low: Math.min(c, i ? closes[i - 1] : c) - 0.1, close: c, volume: 1 }))
const S = { ...M.DEFAULT_MTF, maPeriod: 5, slopeBars: 2 }

test('satır: fiyat, mum yönü, %değişim, önceki kapanışa göre fark', () => {
  const c = mk([100, 102, 101, 103])
  const r = M.analyzeTimeframe('1H', c, c[3].time + 10, S) // son mum hâlâ işliyor
  assert.equal(r.price, 103); assert.equal(r.candleDir, 'up')
  assert.ok(Math.abs(r.changePct - (2 / 101) * 100) < 1e-9)      // açılış = önceki kapanış (101)
  assert.equal(r.prevClose, 101); assert.equal(r.changeAbs, 2); assert.ok(Math.abs(r.changeVsPrevPct - (2 / 101) * 100) < 1e-9)
  assert.equal(r.stale, false); assert.equal(r.trend, 'insufficient'); assert.equal(r.maDir, 'na')
})

test('trend: kapanış>MA ve MA yükseliyor → yükseliş; düşüş; karışık; yalnızca KAPANMIŞ mumlarla (repaint yok)', () => {
  const up = mk(Array.from({ length: 12 }, (_, i) => 100 + i))
  const now = up[11].time + 10
  assert.equal(M.analyzeTimeframe('1H', up, now, S).trend, 'up')
  assert.equal(M.analyzeTimeframe('1H', up, now, S).maDir, 'up')
  const dn = mk(Array.from({ length: 12 }, (_, i) => 100 - i))
  assert.equal(M.analyzeTimeframe('1H', dn, dn[11].time + 10, S).trend, 'down')
  // fiyat MA'nın altında ama MA hâlâ yükseliyor → kararsız
  const mix = mk([100, 101, 102, 103, 104, 105, 106, 107, 100])
  assert.equal(M.analyzeTimeframe('1H', mix, mix[8].time + H + 5, S).trend, 'mixed')
  // işleyen son mumun değeri trendi değiştirmez
  const a = M.analyzeTimeframe('1H', up, now, S)
  const bumped = up.map((c, i) => (i === 11 ? { ...c, close: 1 } : c))
  assert.equal(M.analyzeTimeframe('1H', bumped, now, S).trend, a.trend)
  assert.equal(M.analyzeTimeframe('1H', bumped, now, S).maValue, a.maValue)
})

test('yatay MA eşiği ve EMA seçeneği', () => {
  const flat = mk(new Array(12).fill(100))
  const r = M.analyzeTimeframe('1H', flat, flat[11].time + 10, S)
  assert.equal(r.maDir, 'flat'); assert.equal(r.trend, 'mixed')
  const e = M.analyzeTimeframe('1H', mk(Array.from({ length: 12 }, (_, i) => 100 + i)), T0 + 11 * H + 10, { ...S, maType: 'ema' })
  assert.equal(e.trend, 'up')
})

test('bayat veri canlı gösterilmez: son mum işleyen kovada değilse veya kaynak taze değilse stale', () => {
  const c = mk(Array.from({ length: 12 }, (_, i) => 100 + i))
  assert.equal(M.analyzeTimeframe('1H', c, c[11].time + 3 * H, S).stale, true)
  assert.equal(M.analyzeTimeframe('1H', c, c[11].time + 10, S, false).stale, true)
  assert.equal(M.analyzeTimeframe('1H', c, c[11].time + 10, S, true).stale, false)
  const e = M.analyzeTimeframe('1H', [], 0, S); assert.equal(e.empty, true); assert.equal(e.price, null); assert.equal(e.stale, true)
})

test('computeMtf: 9 zaman dilimi, 1h kaynaktan 4H birleştirme doğru; veri yoksa boş satır', () => {
  const h = mk(Array.from({ length: 96 }, (_, i) => 100 + i), H, T0)
  const d = mk(Array.from({ length: 60 }, (_, i) => 200 + i), 86400, T0 - 60 * 86400)
  const rows = M.computeMtf(h, d, h[95].time + 60, S)
  assert.deepEqual(rows.map((r) => r.tf), ['1H', '2H', '3H', '4H', '7H', '12H', '1D', '1W', '1A'])
  const r4 = rows[3]; assert.equal(r4.price, 195)               // son 4H mumunun kapanışı = son 1h kapanış
  assert.equal(r4.lastCandleTime, T0 + 3 * 86400 + 20 * H)
  assert.equal(rows[6].price, 259); assert.equal(rows[0].price, 195)
  const none = M.computeMtf([], [], 0, S); assert.ok(none.every((r) => r.empty))
  // 1A için ay sayısı yetersizse uydurma trend yok
  assert.equal(rows[8].trend, 'insufficient')
})

test('yöntem açıklaması ayarları içerir ve doğrulama sınırlara çeker', () => {
  const t = M.describeMethod({ ...S, maType: 'ema', maPeriod: 50 })
  assert.match(t, /EMA\(50\)/); assert.match(t, /mum rengine dayanmaz/); assert.match(t, /tavsiyesi değildir/)
  assert.deepEqual(M.sanitizeMtf(null), M.DEFAULT_MTF)
  const s = M.sanitizeMtf({ maType: 'x', maPeriod: 9999, slopeBars: -3, flatPct: 'a' })
  assert.equal(s.maType, 'sma'); assert.equal(s.maPeriod, 200); assert.equal(s.slopeBars, 1); assert.equal(s.flatPct, M.DEFAULT_MTF.flatPct)
})
