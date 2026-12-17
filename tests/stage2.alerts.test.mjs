// Aşama 2: bildirim tercihleri, ses planı/çalma, geçmiş arama-filtre (saf mantık; sahte AudioContext).
import test from 'node:test'
import assert from 'node:assert/strict'
import { sanitizeNotify, loadNotify, saveNotify, soundPlan, playSound, SOUNDS, DEFAULT_NOTIFY, NOTIFY_KEY } from '../frontend/src/alerts/notify.ts'
import { filterHistory, entryStatus, entryChannels, EMPTY_FILTER } from '../frontend/src/alerts/historyFilter.ts'
import { toAlertInput } from '../frontend/src/alerts/forms.ts'

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => void m.set(k, v) } }

test('bildirim tercihleri doğrulanır, kaydedilir ve bozuk kayıtta varsayılana döner', () => {
  assert.deepEqual(sanitizeNotify(null), DEFAULT_NOTIFY)
  assert.deepEqual(sanitizeNotify({ desktop: 'x', soundId: 'nope', volume: 7 }), { ...DEFAULT_NOTIFY, volume: 1 })
  assert.equal(sanitizeNotify({ volume: -3 }).volume, 0)
  const st = mem(); saveNotify({ desktop: false, sound: true, soundId: 'siren', volume: 0.3 }, st)
  assert.deepEqual(loadNotify(st), { desktop: false, sound: true, soundId: 'siren', volume: 0.3 })
  st.setItem(NOTIFY_KEY, '{bozuk'); assert.deepEqual(loadNotify(st), DEFAULT_NOTIFY)
})
test('her alarm sesi farklı bir plan üretir', () => {
  const plans = SOUNDS.map((s) => JSON.stringify(soundPlan(s.id))); assert.equal(new Set(plans).size, SOUNDS.length)
  for (const s of SOUNDS) for (const t of soundPlan(s.id)) assert.ok(t.freq > 100 && t.dur > 0 && t.start >= 0)
})
function fakeCtx() {
  const log = { osc: [], connected: 0 }
  const ctx = { currentTime: 10, destination: {}, createOscillator() { const o = { type: '', frequency: { value: 0 }, connect() { log.connected++ }, start(t) { o.t0 = t }, stop(t) { o.t1 = t } }; log.osc.push(o); return o },
    createGain() { return { gain: { value: 1, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() { log.connected++ } } } }
  return { ctx, log }
}
test('sesli bildirim gerçekten osilatör zamanlar; sessizde çalmaz; desteksizde false', () => {
  const { ctx, log } = fakeCtx()
  assert.equal(playSound('siren', 0.8, () => ctx), true)
  assert.equal(log.osc.length, soundPlan('siren').length); assert.deepEqual(log.osc.map((o) => o.frequency.value), soundPlan('siren').map((t) => t.freq))
  assert.ok(log.osc.every((o) => o.t0 >= 10 && o.t1 > o.t0))
  const q = fakeCtx(); assert.equal(playSound('beep', 0, () => q.ctx), true); assert.equal(q.log.osc.length, 0)   // ses düzeyi 0 → çalmaz
  assert.equal(playSound('beep', 0.5, () => { throw new Error('ses yok') }), false)
})
const E = (o) => ({ id: 1, alert_id: 'a', alert_name: 'Alarm', exchange: 'binance', symbol: 'BTCUSDT', timeframe: '1H', condition_text: 'Fiyat 100 üzerine çıktı', price: 101, triggered_at: 1, trigger_key: 'k', telegram: 'sent', telegram_error: null, message: '', trigger_level: 100, condition_type: 'price_above', repeat: 'once', trigger_on: 'tick', notify_desktop: true, notify_sound: false, ...o })
test('geçmiş filtresi: arama, sembol, tür, durum, kanal; Türkçe büyük/küçük harf', () => {
  const rows = [E({ id: 1 }), E({ id: 2, symbol: 'EURUSD', exchange: 'fx', condition_type: 'rsi_level', condition_text: 'RSI(14) 30 seviyesini yukarı keserse', telegram: 'failed', notify_desktop: false, notify_sound: true, alert_name: 'ÇİFT Alarm' }),
    E({ id: 3, telegram: 'unconfigured' }), E({ id: 4, telegram: 'disabled', notify_desktop: false, notify_sound: false })]
  const ids = (f) => filterHistory(rows, { ...EMPTY_FILTER, ...f }).map((e) => e.id)
  assert.deepEqual(ids({}), [1, 2, 3, 4]); assert.deepEqual(ids({ symbol: 'EURUSD' }), [2]); assert.deepEqual(ids({ type: 'rsi_level' }), [2])
  assert.deepEqual(ids({ status: 'telegram_failed' }), [2]); assert.deepEqual(ids({ status: 'telegram_unconfigured' }), [3]); assert.deepEqual(ids({ status: 'ok' }), [1, 4])
  assert.deepEqual(ids({ channel: 'sound' }), [2]); assert.deepEqual(ids({ channel: 'desktop' }), [1, 3]); assert.deepEqual(ids({ channel: 'telegram' }), [1, 2, 3])
  assert.deepEqual(ids({ q: 'çift' }), [2]); assert.deepEqual(ids({ q: 'rsi' }), [2]); assert.deepEqual(ids({ q: 'btc', symbol: 'EURUSD' }), [])
  assert.equal(entryStatus(rows[1]), 'telegram_failed'); assert.deepEqual(entryChannels(rows[3]), [])
})
test('grafikten sürükleyerek düzenleme yeni alanları (ses, mum kapanışı) korur', () => {
  const a = { name: 'x', exchange: 'binance', symbol: 'BTCUSDT', timeframe: '4H', condition: 'price_above', params: { level: 5 }, repeat: 'continuous', cooldown_sec: 600, notify_telegram: false, notify_desktop: true, notify_sound: false, trigger_on: 'bar_close', active: true, note: '' }
  const i = toAlertInput(a); assert.equal(i.notify_sound, false); assert.equal(i.trigger_on, 'bar_close'); assert.equal(i.cooldown_sec, 600)
})
