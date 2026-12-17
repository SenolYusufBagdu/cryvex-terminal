// Alarm formları: alan tanımları, doğrulama ve varsayılanlar (backend ile aynı sınırlar).
import test from 'node:test'
import assert from 'node:assert/strict'
import { CONDITION_FORMS, buildParams, defaultParams, formFor, priceLineLevel, timeframeAllowed } from '../frontend/src/alerts/forms.ts'

test('13 koşul türü var ve her biri benzersiz, backend ile aynı adlarda', () => {
  const types = CONDITION_FORMS.map((c) => c.type).sort()
  assert.deepEqual(types, ['ema_cross', 'macd_cross', 'pct_change', 'price_above', 'price_below', 'price_touch', 'rsi_level',
    'sma_cross', 'supertrend_flip', 'volume_ma_close', 'volume_surge', 'vp_level', 'vwap_cross'])
})

test('her koşulun varsayılan parametreleri kendi doğrulamasından geçer (fiyat seviyeli olanlar son fiyatla)', () => {
  for (const c of CONDITION_FORMS) {
    const r = buildParams(c.type, defaultParams(c.type, 65000.123456789))
    assert.ok('params' in r, `${c.type}: ${'error' in r ? r.error : ''}`)
  }
  assert.equal(defaultParams('price_above', 65000.5).level, 65000.5)
  assert.equal(defaultParams('rsi_level', 65000).level, 30) // fiyat yalnızca fiyat alarmlarını doldurur
})

test('sınır ve tür hataları Türkçe mesajla reddedilir', () => {
  assert.match(buildParams('price_above', { level: 0 }).error, /0'dan büyük|en az/)
  assert.match(buildParams('rsi_level', { period: 14, level: 150, direction: 'any' }).error, /en çok 100/)
  assert.match(buildParams('rsi_level', { period: 14.5, level: 30, direction: 'any' }).error, /tam sayı/)
  assert.match(buildParams('rsi_level', { period: 14, level: 'abc', direction: 'any' }).error, /geçerli bir sayı/)
  assert.match(buildParams('ema_cross', { against: 'ma', fast: 30, slow: 10, direction: 'any' }).error, /küçük olmalı/)
  assert.match(buildParams('macd_cross', { fast: 30, slow: 26, signal: 9, against: 'signal', direction: 'any' }).error, /küçük olmalı/)
  assert.ok('params' in buildParams('rsi_level', { period: 14, level: '30,5', direction: 'any' })) // virgüllü ondalık
})

test('fiyata karşı EMA/SMA modunda hızlı periyot gizlenir ve doğrulamaya takılmaz', () => {
  const r = buildParams('ema_cross', { against: 'price', fast: 99, slow: 20, direction: 'up' })
  assert.ok('params' in r)
  assert.equal(r.params.slow, 20)
})

test('VWAP 1A zaman diliminde desteklenmez; diğerleri hepsini destekler', () => {
  assert.equal(timeframeAllowed('vwap_cross', '1A'), false)
  assert.equal(timeframeAllowed('vwap_cross', '7H'), true)
  assert.equal(timeframeAllowed('rsi_level', '1A'), true)
  assert.throws(() => formFor('yok'), /Bilinmeyen/)
})

test('grafik çizgisi yalnızca fiyat seviyeli alarmlar için', () => {
  assert.equal(priceLineLevel({ condition: 'price_above', params: { level: 5 } }), 5)
  assert.equal(priceLineLevel({ condition: 'rsi_level', params: { level: 30 } }), null)
  assert.equal(priceLineLevel({ condition: 'price_touch', params: { level: 'x' } }), null)
})
