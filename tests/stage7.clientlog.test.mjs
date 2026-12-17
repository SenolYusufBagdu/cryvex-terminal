import test from 'node:test'
import assert from 'node:assert/strict'
import { shouldSend } from '../frontend/src/services/clientLog.ts'
test('hız sınırı ve tekrar bastırma', () => {
  assert.equal(shouldSend('a', 1_000_000), true)
  assert.equal(shouldSend('a', 1_001_000), false)       // 5 sn içinde aynı hata
  assert.equal(shouldSend('a', 1_006_000), true)
  let n = 0
  for (let i = 0; i < 40; i++) if (shouldSend('e' + i, 2_000_000 + i)) n++
  assert.ok(n <= 20, `dakikada en çok 20 (${n})`)
})
