import test from 'node:test'
import assert from 'node:assert/strict'
import { barAtOrBefore, peersOf } from '../frontend/src/charts/linkSync.ts'

const C = (t) => ({ time: t, open: 1, high: 1, low: 1, close: t, volume: 1 })
test('barAtOrBefore: farklı zaman dilimlerinde zamanı içeren mum', () => {
  const c = [C(0), C(3600), C(7200), C(10800)]
  assert.equal(barAtOrBefore(c, 3600).time, 3600); assert.equal(barAtOrBefore(c, 5000).time, 3600)
  assert.equal(barAtOrBefore(c, 99999).time, 10800); assert.equal(barAtOrBefore(c, -1), null); assert.equal(barAtOrBefore([], 5), null)
})
test('peersOf: yalnızca aynı grup + bayrak iki tarafta açık; bayrak kapalıysa hiç eş yok', () => {
  const E = [
    { id: 'a', link: { group: 'A', crosshair: true, range: false } }, { id: 'b', link: { group: 'A', crosshair: true, range: true } },
    { id: 'c', link: { group: 'B', crosshair: true, range: true } }, { id: 'd', link: { group: 'A', crosshair: false, range: true } }]
  assert.deepEqual(peersOf(E, 'a', 'crosshair'), ['b'])
  assert.deepEqual(peersOf(E, 'b', 'range'), ['d'])
  assert.deepEqual(peersOf(E, 'a', 'range'), [], 'kendi bayrağı kapalı → kimseyi etkilemez')
  assert.deepEqual(peersOf(E, 'c', 'crosshair'), [], 'farklı grup etkilenmez')
  assert.deepEqual(peersOf(E, 'zzz', 'crosshair'), [])
})
