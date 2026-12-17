// FX: borsa eşlemesi, varsayılan izleme listeleri (35 parite), eski kayıt göçü, pip spread.
import test from 'node:test'
import assert from 'node:assert/strict'
import { exchangeId, toExchangeSymbol, EXCHANGES, FX_MAJORS, FX_MINORS, FX_EXOTICS } from '../frontend/src/services/constants.ts'
import { defaultState, loadState } from '../frontend/src/watchlist/lists.ts'
import { spreadPips, formatPips } from '../frontend/src/services/quote.ts'

test('FX borsa kimliği ve seçici', () => {
  assert.ok(EXCHANGES.includes('FX')); assert.equal(exchangeId('FX'), 'fx'); assert.equal(exchangeId('Binance'), 'binance'); assert.equal(exchangeId('Coinbase'), 'coinbase')
  assert.equal(toExchangeSymbol('FX', 'EUR'), 'EURUSD'); assert.equal(toExchangeSymbol('Binance', 'BTC'), 'BTCUSDT')
})
test('varsayılan FX listeleri: Majör 7 + Minör 20 + Egzotik 8', () => {
  const fx = defaultState().ex.fx
  assert.deepEqual(fx.lists.map((l) => l.items.length), [7, 20, 8])
  assert.equal(FX_MAJORS.length + FX_MINORS.length + FX_EXOTICS.length, 35)
  assert.equal(new Set([...FX_MAJORS, ...FX_MINORS, ...FX_EXOTICS]).size, 35)
})
test('FX içermeyen eski kayıt yüklenince FX varsayılanları eklenir, kripto listeleri korunur', () => {
  const d = defaultState(); const old = { ex: { binance: d.ex.binance, coinbase: d.ex.coinbase }, columns: d.columns, sort: d.sort }
  old.ex.binance.favorites = ['BTCUSDT']
  const st = loadState({ getItem: () => JSON.stringify(old), setItem() {} })
  assert.equal(st.ex.fx.lists.length, 3); assert.deepEqual(st.ex.binance.favorites, ['BTCUSDT'])
})
test('spread pip: JPY 0.01, diğerleri 0.0001; geçersiz kote null', () => {
  assert.ok(Math.abs(spreadPips({ bid: 150.0, ask: 150.012 }, 0.01) - 1.2) < 1e-9)
  assert.ok(Math.abs(spreadPips({ bid: 1.1, ask: 1.10012 }, 0.0001) - 1.2) < 1e-6)
  assert.equal(spreadPips({ bid: 1.2, ask: 1.1 }, 0.0001), null); assert.equal(spreadPips({ bid: 1, ask: 2 }, null), null)
  assert.equal(formatPips(1.234), '1.2 pip'); assert.equal(formatPips(null), '—')
})

import { isFxExchange } from '../frontend/src/services/constants.ts'
test('FX kaynakları: FX/FXCM/Dukascopy ayrı kimlikler, her birinde 3 varsayılan liste', () => {
  for (const [label, id] of [['FX', 'fx'], ['FXCM', 'fxcm'], ['Dukascopy', 'dukascopy']]) {
    assert.ok(isFxExchange(label)); assert.equal(exchangeId(label), id); assert.equal(toExchangeSymbol(label, 'EUR'), 'EURUSD')
    assert.deepEqual(defaultState().ex[id].lists.map((l) => l.items.length), [7, 20, 8])
  }
  assert.ok(!isFxExchange('Binance') && !isFxExchange('Coinbase'))
})
