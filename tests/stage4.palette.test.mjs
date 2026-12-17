// Aşama 4: komut paleti sıralaması, sembol eşleme, ekran görüntüsü dosya adı/tercihleri, kısayol çakışmaları.
import test from 'node:test'
import assert from 'node:assert/strict'
import { rankCommands, score, symbolMatches, moveIndex, norm } from '../frontend/src/commands/palette.ts'
import { shotFileName, sanitizeShot, infoText, DEFAULT_SHOT } from '../frontend/src/charts/screenshot.ts'
import { ACTIONS, RESERVED, validateAssignment } from '../frontend/src/shortcuts/shortcuts.ts'

const c = (title, group = 'Uygulama', keywords = '') => ({ id: title, group, title, keywords, run() {} })

test('norm: Türkçe büyük/küçük ve aksan duyarsız', () => {
  assert.equal(norm('İZLEME'), norm('izleme')); assert.equal(norm('Işık'), norm('ışık')); assert.equal(norm('Şirket'), 'sirket')
})

test('sıralama: tam > ön ek > sözcük başı > içerir > harf dizisi; eşleşmeyen elenir', () => {
  const cmds = [c('Gösterge ekle: Bollinger Bands'), c('Zaman dilimi: 4H'), c('Ayarları aç'), c('Bollinger'), c('Bol ayar')]
  assert.equal(rankCommands(cmds, 'bollinger')[0].title, 'Bollinger')
  assert.deepEqual(rankCommands(cmds, 'xyzq'), [])
  assert.deepEqual(rankCommands(cmds, 'ayar').map((x) => x.title).slice(0, 2), ['Ayarları aç', 'Bol ayar'])  // ön ek, sonra sözcük başı
  assert.ok(rankCommands(cmds, 'bb').some((x) => x.title.includes('Bollinger Bands')))   // harf dizisi
  assert.ok(rankCommands(cmds, '4h').some((x) => x.title.includes('4H')))
})

test('sıralama: boş sorguda grup sırası; çok sözcüklü sorgu anahtar sözcükleri de kullanır', () => {
  const cmds = [c('Ayarları aç', 'Uygulama'), c('Zaman dilimi: 1H', 'Zaman dilimi'), c('Sembol: BTCUSDT', 'Sembol')]
  assert.deepEqual(rankCommands(cmds, '').map((x) => x.group), ['Sembol', 'Zaman dilimi', 'Uygulama'])
  assert.notEqual(score(c('Grafik ekran görüntüsü al', 'Uygulama', 'screenshot png'), 'ekran png'), null)
  assert.equal(score(c('Ayarları aç'), 'zzz'), null)
})

test('sembol eşleme: ön ek önce, sınırlı, boş sorguda boş', () => {
  const list = [{ symbol: 'ETHBTC', base: 'ETH' }, { symbol: 'BTCUSDT', base: 'BTC' }, { symbol: 'WBTCUSDT', base: 'WBTC' }]
  assert.deepEqual(symbolMatches(list, 'btc').map((s) => s.symbol), ['BTCUSDT', 'ETHBTC', 'WBTCUSDT'])
  assert.deepEqual(symbolMatches(list, ''), []); assert.equal(symbolMatches(list, 'btc', 1).length, 1)
})

test('moveIndex döngüsel', () => {
  assert.equal(moveIndex(0, -1, 3), 2); assert.equal(moveIndex(2, 1, 3), 0); assert.equal(moveIndex(0, 1, 0), -1)
})

test('ekran görüntüsü: dosya adı BGD_SEMBOL_TF_TARIH(UTC).uzantı, güvenli karakterler', () => {
  const d = new Date('2026-12-12T23:30:00Z')
  assert.equal(shotFileName('EURUSD', '1H', d, 'png'), 'BGD_EURUSD_1H_2026-12-12.png')
  assert.equal(shotFileName('BTC/USDT', '4H', d, 'jpeg'), 'BGD_BTC_USDT_4H_2026-12-12.jpg')
  assert.match(shotFileName('../../x', '1H', d, 'png'), /^BGD_[A-Za-z0-9._-]+_1H_/)
})

test('ekran görüntüsü tercihleri: geçersiz değerler varsayılana döner, kalite sınırlanır', () => {
  assert.deepEqual(sanitizeShot(null), DEFAULT_SHOT)
  assert.equal(sanitizeShot({ format: 'bmp', scale: 3, quality: 5, info: 'x' }).format, 'png')
  assert.equal(sanitizeShot({ scale: 3 }).scale, 1); assert.equal(sanitizeShot({ quality: 5 }).quality, 1); assert.equal(sanitizeShot({ quality: 0 }).quality, 0.5)
  assert.equal(sanitizeShot({ format: 'jpeg', scale: 0.5 }).scale, 0.5)
  assert.match(infoText('Binance', 'BTCUSDT', '1H', new Date('2026-12-12T10:05:00Z')).right, /^2026-12-12 10:05 UTC/)
})

test('kısayollar: yeni varsayılanlar çakışmasız, rezerve değil, Ctrl+K / Ctrl+Shift+S tanımlı', () => {
  const combos = ACTIONS.map((a) => a.def)
  assert.equal(new Set(combos).size, combos.length, 'çakışan varsayılan kısayol var')
  for (const a of ACTIONS) assert.ok(!RESERVED.includes(a.def), `${a.id} rezerve`)
  const map = Object.fromEntries(ACTIONS.map((a) => [a.id, a.def]))
  assert.equal(map.commandPalette, 'Ctrl+K'); assert.equal(map.saveWorkspaceAs, 'Ctrl+Shift+S'); assert.equal(map.saveLayout, 'Ctrl+S'); assert.equal(map.screenshot, 'Alt+S')
  assert.ok(validateAssignment(map, 'newAlert', 'Ctrl+K')?.includes('zaten'))
})
