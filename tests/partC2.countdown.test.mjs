// Mum kapanış geri sayımı: tüm zaman dilimleri, sınırda sıfırlanma, saat diliminden bağımsızlık, durumlar.
import test from 'node:test'
import assert from 'node:assert/strict'
import { closeInfo, formatCountdown, countdownState } from '../frontend/src/charts/countdown.ts'

const U = (y, mo, d, h = 0, mi = 0, s = 0) => Date.UTC(y, mo - 1, d, h, mi, s)

test('biçim: MM:SS, HH:MM:SS, günlü', () => {
  assert.equal(formatCountdown(0), '00:00'); assert.equal(formatCountdown(59), '00:59'); assert.equal(formatCountdown(24 * 60 + 36), '24:36')
  assert.equal(formatCountdown(3599), '59:59'); assert.equal(formatCountdown(3600), '01:00:00'); assert.equal(formatCountdown(3 * 3600 + 4 * 60 + 5), '03:04:05')
  assert.equal(formatCountdown(86400 + 3723), '1g 01:02:03'); assert.equal(formatCountdown(-5), '00:00')
})

test('1H: 14:35:24 UTC -> 24:36 kaldı (örnek senaryo)', () => {
  const c = closeInfo(U(2026, 11, 26, 14, 35, 24), '1H')
  assert.equal(c.remainingSec, 24 * 60 + 36); assert.equal(formatCountdown(c.remainingSec), '24:36'); assert.equal(c.totalSec, 3600)
})

test('2H/3H/4H/12H: gün başından hizalı kovalar', () => {
  const t = U(2026, 11, 26, 10, 30, 0)
  assert.equal(closeInfo(t, '2H').remainingSec, 90 * 60)        // 10-12
  assert.equal(closeInfo(t, '3H').remainingSec, 90 * 60)        // 9-12
  assert.equal(closeInfo(t, '4H').remainingSec, 90 * 60)        // 8-12
  assert.equal(closeInfo(t, '12H').remainingSec, 90 * 60)       // 0-12
  assert.equal(closeInfo(U(2026, 11, 26, 13, 0, 0), '12H').remainingSec, 11 * 3600)
})

test('7H: 00-07, 07-14, 14-21 ve gün sonunda KISA 21-24 kovası', () => {
  assert.equal(closeInfo(U(2026, 11, 26, 6, 59, 59), '7H').remainingSec, 1)
  assert.equal(closeInfo(U(2026, 11, 26, 7, 0, 0), '7H').remainingSec, 7 * 3600)
  assert.equal(closeInfo(U(2026, 11, 26, 14, 0, 0), '7H').remainingSec, 7 * 3600)
  const last = closeInfo(U(2026, 11, 26, 22, 0, 0), '7H')
  assert.equal(last.remainingSec, 2 * 3600); assert.equal(last.totalSec, 3 * 3600)
  assert.equal(closeInfo(U(2026, 11, 27, 0, 0, 0), '7H').totalSec, 7 * 3600) // ertesi gün 00:00'dan yeniden
})

test('1D: UTC gün sonu', () => assert.equal(closeInfo(U(2026, 11, 26, 21, 0, 0), '1D').remainingSec, 3 * 3600))

test('1W: pazartesi 00:00 UTC sınırı', () => {
  // 2026-11-26 perşembe; hafta 2026-11-30 pazartesi 00:00'da biter
  assert.equal(closeInfo(U(2026, 11, 26, 0, 0, 0), '1W').remainingSec, 4 * 86400)
  assert.equal(closeInfo(U(2026, 11, 30, 0, 0, 0), '1W').totalSec, 7 * 86400)
  assert.equal(closeInfo(U(2026, 11, 29, 23, 59, 59), '1W').remainingSec, 1)
})

test('1A: ay uzunlukları, şubat/artık yıl, yıl sonu', () => {
  assert.equal(closeInfo(U(2026, 11, 26, 0, 0, 0), '1A').remainingSec, 5 * 86400)           // 1 Aralık 00:00'a dek
  assert.equal(closeInfo(U(2026, 2, 1, 0, 0, 0), '1A').totalSec, 28 * 86400)
  assert.equal(closeInfo(U(2028, 2, 1, 0, 0, 0), '1A').totalSec, 29 * 86400)
  assert.equal(closeInfo(U(2026, 12, 31, 23, 0, 0), '1A').remainingSec, 3600)               // 1 Ocak 2027
})

test('mum kapanışında sayaç sıfırlanır ve yeni mum için yeniden başlar', () => {
  const before = closeInfo(U(2026, 11, 26, 14, 59, 59, 0), '1H')
  assert.equal(before.remainingSec, 1)
  const at = closeInfo(U(2026, 11, 26, 15, 0, 0), '1H')
  assert.equal(at.remainingSec, 3600); assert.equal(at.start, before.end)
  assert.equal(closeInfo(U(2026, 11, 26, 15, 0, 0) + 500, '1H').remainingSec, 3600) // kesirli saniye yukarı yuvarlanır
  assert.ok(closeInfo(U(2026, 11, 26, 14, 59, 59) + 999, '1H').remainingSec >= 1)
})

test('sembol/zaman dilimi değişince yeniden hesaplanır (aynı anda farklı TF farklı sonuç)', () => {
  const t = U(2026, 11, 26, 14, 35, 24)
  const r = ['1H', '2H', '3H', '4H', '7H', '12H', '1D', '1W', '1A'].map((tf) => closeInfo(t, tf).remainingSec)
  assert.deepEqual(r, [1476, 5076, 1476, 5076, 23076, 33876, 33876, 293076, 379476])
})

test('yerel saat dilimi hesabı etkilemez', () => {
  const t = U(2026, 3, 29, 0, 59, 0) // Avrupa yaz saati geçişi anına yakın
  const results = []
  for (const tz of ['UTC', 'Europe/Istanbul', 'America/New_York', 'Asia/Tokyo', 'Pacific/Auckland']) {
    process.env.TZ = tz
    results.push(['1H', '4H', '7H', '1D', '1W', '1A'].map((tf) => closeInfo(t, tf).remainingSec).join(','))
  }
  process.env.TZ = 'UTC'
  assert.equal(new Set(results).size, 1)
})

test('durum: bağlantı yok = tahmini; sınır geçip yeni mum gelmezse bekleniyor', () => {
  const start = 1_000_000
  assert.equal(countdownState({ connected: false, lastCandleTime: start, start, nowMs: start * 1000 + 5000 }), 'offline')
  assert.equal(countdownState({ connected: true, lastCandleTime: start, start, nowMs: start * 1000 + 5000 }), 'live')
  assert.equal(countdownState({ connected: true, lastCandleTime: start - 3600, start, nowMs: start * 1000 + 5000 }), 'live') // tolerans içinde
  assert.equal(countdownState({ connected: true, lastCandleTime: start - 3600, start, nowMs: start * 1000 + 25000 }), 'waiting')
  assert.equal(countdownState({ connected: true, lastCandleTime: null, start, nowMs: start * 1000 + 99000 }), 'live') // veri hiç yoksa yanlış iddia yok
})
