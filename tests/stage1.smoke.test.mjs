// Aşama 1 duman testi: node --test tests/
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(path.join(root, p), 'utf8')

test('zaman dilimleri şartnameyle birebir aynı', () => {
  const src = read('frontend/src/services/constants.ts')
  const m = src.match(/TIMEFRAMES = \[(.*?)\] as const/)
  assert.ok(m, 'TIMEFRAMES bulunamadı')
  const list = m[1].split(',').map((s) => s.trim().replace(/'/g, ''))
  assert.deepEqual(list, ['1H', '2H', '3H', '4H', '7H', '12H', '1D', '1W', '1A'])
})

test('Electron güvenlik ayarları doğru', () => {
  const main = read('electron/main.cjs')
  assert.match(main, /contextIsolation:\s*true/)
  assert.match(main, /nodeIntegration:\s*false/)
  assert.match(main, /sandbox:\s*true/)
})

test('.env git dışında, .env.example mevcut', () => {
  assert.match(read('.gitignore'), /^\.env$/m)
  assert.ok(existsSync(path.join(root, '.env.example')))
  assert.ok(!existsSync(path.join(root, '.env')), '.env deposuna gizli bilgi konmamalı')
})

test('şartnamedeki klasör yapısı mevcut', () => {
  for (const d of [
    'frontend/src/components', 'frontend/src/charts', 'frontend/src/indicators', 'frontend/src/watchlist',
    'frontend/src/drawing-tools', 'frontend/src/volume-profile', 'frontend/src/alerts', 'frontend/src/layouts',
    'frontend/src/services', 'backend/app/api', 'backend/app/exchanges', 'backend/app/websocket',
    'backend/app/indicators', 'backend/app/volume_profile', 'backend/app/alerts', 'backend/app/database',
    'backend/app/models', 'electron', 'database/migrations', 'tests',
  ]) {
    assert.ok(existsSync(path.join(root, d)), `${d} eksik`)
  }
})

test('derlenmiş arayüz çıktısı var', () => {
  assert.ok(existsSync(path.join(root, 'frontend/dist/index.html')), 'önce: npm run frontend:build')
})
