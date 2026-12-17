// Bid/Ask: spread ve bayat veri/bağlantı durumu (saf mantık).
import test from 'node:test'
import assert from 'node:assert/strict'
import { spreadOf, quoteHealth, QUOTE_MAX_AGE_MS } from '../frontend/src/services/quote.ts'

test('spread = ask - bid (gerçek değerlerden), yüzde orta fiyata göre', () => {
  const s = spreadOf({ bid: 99.5, ask: 100.5 })
  assert.equal(s.abs, 1); assert.ok(Math.abs(s.pct - 1.0) < 1e-9)
  assert.equal(spreadOf({ bid: 100, ask: 100 }).abs, 0)
  assert.ok(Math.abs(spreadOf({ bid: 60000.1, ask: 60000.6 }).abs - 0.5) < 1e-9)
})

test('geçersiz/ters defter için spread uydurulmaz', () => {
  assert.equal(spreadOf({ bid: 101, ask: 100 }), null)
  assert.equal(spreadOf({ bid: 0, ask: 100 }), null)
  assert.equal(spreadOf({ bid: 100, ask: NaN }), null)
})

test('sağlık: bağlantı yoksa eski değer asla güncel sayılmaz', () => {
  const base = { hasQuote: true, receivedAt: 1000, now: 1500 }
  assert.equal(quoteHealth({ ...base, connected: true }), 'live')
  assert.equal(quoteHealth({ ...base, connected: false }), 'offline')
  assert.equal(quoteHealth({ ...base, connected: false, now: 1001 }), 'offline')
})

test('sağlık: veri yok / gecikmiş', () => {
  assert.equal(quoteHealth({ hasQuote: false, connected: true, receivedAt: null, now: 5 }), 'none')
  assert.equal(quoteHealth({ hasQuote: true, connected: true, receivedAt: 0, now: QUOTE_MAX_AGE_MS }), 'live')
  assert.equal(quoteHealth({ hasQuote: true, connected: true, receivedAt: 0, now: QUOTE_MAX_AGE_MS + 1 }), 'delayed')
  assert.equal(quoteHealth({ hasQuote: true, connected: true, receivedAt: 0, now: 100, maxAgeMs: 50 }), 'delayed')
})
