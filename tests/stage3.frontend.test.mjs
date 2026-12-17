// Aşama 3 arayüz çekirdeği testleri: backend soketi (yeniden bağlanma) ve mum deposu.
import test from 'node:test'
import assert from 'node:assert/strict'
import { MarketSocket } from '../frontend/src/services/marketSocket.ts'
import { SourceStore } from '../frontend/src/charts/seriesStore.ts'

const H = 3600
const t0 = Date.UTC(2026, 2, 10) / 1000
const c = (time, o, h, l, cl, v) => ({ time, open: o, high: h, low: l, close: cl, volume: v })

// ---------- sahte WebSocket ----------
class FakeWs {
  static all = []
  constructor() { this.readyState = 0; this.sent = []; FakeWs.all.push(this) }
  send(d) { this.sent.push(JSON.parse(d)) }
  close() { this.readyState = 3; this.onclose?.({}) }
  open() { this.readyState = 1; this.onopen?.({}) }
  push(obj) { this.onmessage?.({ data: JSON.stringify(obj) }) }
  drop() { this.readyState = 3; this.onclose?.({}) }
}
function setup() {
  FakeWs.all = []
  const pending = []
  const timers = { set: (fn, ms) => (pending.push({ fn, ms }), pending.length), clear() {} }
  const sock = new MarketSocket('ws://x', () => new FakeWs(), timers, () => 1)
  return { sock, pending }
}
const KEY = { exchange: 'binance', kind: 'candles', symbol: 'BTCUSDT', interval: '1h' }

test('soket: abonelikler sayılır, aynı anahtar bir kez gönderilir, son bırakışta abonelik biter', () => {
  const { sock } = setup()
  const un1 = sock.subscribe(KEY)
  const un2 = sock.subscribe({ ...KEY })
  const ws = FakeWs.all[0]
  ws.open()
  assert.equal(ws.sent.filter((m) => m.op === 'subscribe').length, 1)
  un1()
  assert.equal(ws.sent.filter((m) => m.op === 'unsubscribe').length, 0) // hâlâ bir kullanan var
  un2()
  un2() // tekrar bırakma etkisiz
  assert.equal(ws.sent.filter((m) => m.op === 'unsubscribe').length, 1)
})

test('soket: kopunca üstel bekleyişle yeniden bağlanır, abonelikleri yeniden gönderir, resync bildirir', () => {
  const { sock, pending } = setup()
  const msgs = []
  sock.on((m) => msgs.push(m))
  sock.subscribe(KEY)
  FakeWs.all[0].open()
  assert.equal(msgs.some((m) => m.type === 'resync'), false) // ilk bağlantıda resync yok

  FakeWs.all[0].drop()
  assert.equal(sock.state, 'closed')
  assert.equal(pending.at(-1).ms, 1000) // 1 sn (jitter=1)
  pending.at(-1).fn()
  assert.equal(FakeWs.all.length, 2)
  FakeWs.all[1].drop() // yeniden bağlanma da başarısız
  assert.equal(pending.at(-1).ms, 2000) // 2 sn
  pending.at(-1).fn()
  FakeWs.all[2].open()
  assert.equal(sock.state, 'open')
  assert.deepEqual(FakeWs.all[2].sent, [{ op: 'subscribe', ...KEY }]) // yeniden abone olundu
  assert.equal(msgs.filter((m) => m.type === 'resync').length, 1)

  FakeWs.all[2].drop()
  assert.equal(pending.at(-1).ms, 1000) // başarılı bağlantıdan sonra sayaç sıfırlanır
})

test('soket: geçersiz JSON hata olarak iletilir, sessizce yutulmaz', () => {
  const { sock } = setup()
  const msgs = []
  sock.on((m) => msgs.push(m))
  sock.subscribe(KEY)
  const ws = FakeWs.all[0]
  ws.open()
  ws.onmessage({ data: '{bozuk' })
  assert.equal(msgs.at(-1).type, 'error')
  ws.push({ type: 'candle', exchange: 'binance', symbol: 'BTCUSDT', interval: '1h', closed: false, candle: c(1, 1, 1, 1, 1, 1) })
  assert.equal(msgs.at(-1).type, 'candle')
})

// ---------- mum deposu ----------
test('depo: upsert tekrarsızdır, sayfalama için earliest doğru', () => {
  const s = new SourceStore()
  s.upsert([c(t0 + H, 1, 2, 1, 2, 1), c(t0 + 2 * H, 2, 3, 2, 3, 1)])
  s.upsert([c(t0, 0, 1, 0, 1, 1), c(t0 + H, 1, 9, 1, 9, 7)]) // eski sayfa + güncellenmiş mum
  assert.equal(s.size, 3)
  assert.equal(s.earliest, t0)
  assert.equal(s.sorted()[1].high, 9)
})

test('depo: baştaki kısmi kova, daha eski veri varken atılır; veri tükendiyse korunur', () => {
  const s = new SourceStore()
  // 4H kovası t0..t0+4H; kaynak t0+1H'den başlıyor => ilk kova eksik
  s.upsert([c(t0 + H, 1, 2, 1, 2, 1), c(t0 + 2 * H, 2, 3, 2, 3, 1), c(t0 + 3 * H, 3, 4, 3, 4, 1), c(t0 + 4 * H, 4, 5, 4, 5, 1)])
  assert.equal(s.aggregate('4H', true).length, 1)
  assert.equal(s.aggregate('4H', true)[0].time, t0 + 4 * H)
  assert.equal(s.aggregate('4H', false).length, 2) // listeleme başlangıcı: gerçek kısmi kova korunur
  // tam hizalı başlangıçta hiçbir şey atılmaz
  const s2 = new SourceStore()
  s2.upsert([c(t0, 1, 2, 1, 2, 1), c(t0 + H, 2, 3, 2, 3, 1)])
  assert.equal(s2.aggregate('4H', true).length, 1)
})

test('depo: canlı güncelleme son mumu artımlı günceller, hacmi iki kez saymaz', () => {
  const s = new SourceStore()
  s.upsert([c(t0, 100, 110, 95, 105, 10)])
  const agg = s.aggregate('4H', false)
  let r = s.applyLive(c(t0, 100, 112, 95, 111, 15), '4H', agg) // aynı 1h mum güncellendi
  assert.equal(r.kind, 'update')
  assert.deepEqual(r.candle, { time: t0, open: 100, high: 112, low: 95, close: 111, volume: 15 })
  r = s.applyLive(c(t0 + H, 111, 113, 109, 110, 5), '4H', agg) // aynı 4H kovada yeni 1h mum
  assert.deepEqual(r.candle, { time: t0, open: 100, high: 113, low: 95, close: 110, volume: 20 })
  r = s.applyLive(c(t0 + 4 * H, 110, 111, 108, 109, 2), '4H', agg) // yeni kova
  assert.equal(r.kind, 'update')
  assert.equal(agg.length, 2)
  assert.equal(agg[1].time, t0 + 4 * H)
})

test('depo: geçmiş bir kaynak mum düzeltilince yeniden kurma ister ve düzeltme depoda kalır', () => {
  const s = new SourceStore()
  s.upsert([c(t0, 100, 110, 95, 105, 10), c(t0 + H, 105, 108, 100, 107, 5)])
  const agg = s.aggregate('2H', false)
  // t0 mumu için yetkili (REST) düzeltme: high 110 -> 109, hacim 10 -> 12
  const r = s.applyLive(c(t0, 100, 109, 95, 105, 12), '2H', agg)
  assert.equal(r.kind, 'rebuild')
  const rebuilt = s.aggregate('2H', false)
  assert.deepEqual(rebuilt[0], { time: t0, open: 100, high: 109, low: 95, close: 107, volume: 17 })
})
