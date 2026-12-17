// Part B-1: saat dilimi (yaz/kış saati), grafik ayarları, grafik şablonları.
import test from 'node:test'
import assert from 'node:assert/strict'
import { formatDateTime, offsetLabel, crosshairTime, tickMark, setTimezone, getTimezone, tzLabel, zonedParts } from '../frontend/src/services/tz.ts'
import { SettingsStore, sanitizeSettings, DEFAULT_SETTINGS, SETTINGS_KEY } from '../frontend/src/settings/chartSettings.ts'
import { TemplateStore, sanitizeTemplate } from '../frontend/src/settings/chartTemplates.ts'

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m } }
const T = (iso) => Date.parse(iso)

test('UTC ve İstanbul: aynı an farklı gösterim, veri değişmez', () => {
  const ms = T('2026-01-15T12:00:00Z')
  assert.equal(formatDateTime(ms, 'UTC'), '2026-01-15 12:00:00')
  assert.equal(formatDateTime(ms, 'Europe/Istanbul'), '2026-01-15 15:00:00')
  assert.equal(formatDateTime(ms, 'Asia/Tokyo'), '2026-01-15 21:00:00')
  assert.equal(offsetLabel(ms, 'Europe/Istanbul'), 'UTC+3')
  assert.equal(ms, T('2026-01-15T12:00:00Z'))
})

test('yaz/kış saati: New York 8 Mart 2026, Londra 29 Mart 2026, Chicago 1 Kasım 2026', () => {
  assert.equal(offsetLabel(T('2026-03-07T12:00:00Z'), 'America/New_York'), 'UTC-5')
  assert.equal(offsetLabel(T('2026-03-09T12:00:00Z'), 'America/New_York'), 'UTC-4')
  assert.equal(offsetLabel(T('2026-03-28T12:00:00Z'), 'Europe/London'), 'UTC')
  assert.equal(offsetLabel(T('2026-03-30T12:00:00Z'), 'Europe/London'), 'UTC+1')
  assert.equal(offsetLabel(T('2026-10-31T12:00:00Z'), 'America/Chicago'), 'UTC-5')
  assert.equal(offsetLabel(T('2026-11-02T12:00:00Z'), 'America/Chicago'), 'UTC-6')
  // geçiş anının iki yanı: Londra 01:00Z'de 02:00'ye atlar
  assert.equal(formatDateTime(T('2026-03-29T00:59:59Z'), 'Europe/London'), '2026-03-29 00:59:59')
  assert.equal(formatDateTime(T('2026-03-29T01:00:00Z'), 'Europe/London'), '2026-03-29 02:00:00')
  // gece yarısı '24' sorunu
  assert.equal(zonedParts(T('2026-01-01T00:00:00Z'), 'UTC').hour, '00')
})

test('crosshair/eksen: gün içi seçili dilimde, günlük+ mumlar UTC gününde', () => {
  const sec = T('2026-06-10T00:00:00Z') / 1000
  assert.equal(crosshairTime(sec, false, 'America/New_York'), '2026-06-09 20:00')
  assert.equal(crosshairTime(sec, true, 'America/New_York'), '2026-06-10')
  assert.equal(tickMark(sec, 3, false, 'Europe/Istanbul'), '03:00')
  assert.equal(tickMark(sec, 2, true, 'America/New_York'), '10')
  assert.equal(tickMark(sec, 0, true, 'UTC'), '2026')
  assert.equal(tickMark(sec, 4, false, 'UTC'), '00:00:00')
})

test('tzLabel mevcut dilimi yansıtır', () => {
  setTimezone('UTC'); assert.equal(tzLabel(), 'UTC')
  setTimezone('Europe/Istanbul'); assert.match(tzLabel(), /Europe\/Istanbul \(UTC\+3\)/); assert.equal(getTimezone(), 'Europe/Istanbul')
  setTimezone('UTC')
})

test('ayar doğrulaması: bozuk değerler varsayılana döner, sınırlar uygulanır', () => {
  const s = sanitizeSettings({ timezone: 'Mars/Base', grid: { vert: 'x' }, priceScale: { mode: 'wat' }, timeScale: { rightOffset: 999 }, bidAsk: { width: 0, style: 'zigzag', showBid: true } })
  assert.equal(s.timezone, 'UTC'); assert.equal(s.grid.vert, true); assert.equal(s.priceScale.mode, 'normal')
  assert.equal(s.timeScale.rightOffset, 50); assert.equal(s.bidAsk.width, 1); assert.equal(s.bidAsk.style, 'dashed'); assert.equal(s.bidAsk.showBid, true)
  assert.deepEqual(sanitizeSettings(null), DEFAULT_SETTINGS)
})

test('SettingsStore: kalıcı, yalnızca değişince bildirir, saat dilimini uygular', () => {
  const st = mem(); let s = new SettingsStore(st); let n = 0; s.subscribe(() => n++)
  s.patch({ timezone: 'Asia/Tokyo' }); s.patch({ timezone: 'Asia/Tokyo' }); s.patch({ bidAsk: { showBid: true, width: 3 } })
  assert.equal(n, 2); assert.equal(getTimezone(), 'Asia/Tokyo')
  s = new SettingsStore(st)
  assert.equal(s.getState().timezone, 'Asia/Tokyo'); assert.equal(s.getState().bidAsk.width, 3); assert.equal(s.getState().bidAsk.showAsk, false)
  s.reset(); assert.equal(s.getState().timezone, 'UTC'); assert.ok(st.m.has(SETTINGS_KEY))
  assert.doesNotThrow(() => { const b = mem(); b.setItem(SETTINGS_KEY, '{bozuk'); new SettingsStore(b) })
})

const COLORS = { bullBody: '#112233', bullWick: '#112233', bullBorder: '#112233', bearBody: '#aa0000', bearWick: '#aa0000', bearBorder: '#aa0000' }
test('grafik şablonu: kaydet/üzerine yaz/yeniden adlandır/sil/kalıcı; saat dilimi dahil değil', () => {
  const st = mem(); let s = new TemplateStore(st)
  const base = { chartType: 'Hollow Candles', candleColors: COLORS, settings: (({ timezone, ...r }) => r)({ ...DEFAULT_SETTINGS, timezone: 'Asia/Tokyo' }) }
  const t = s.save('Benim', base); s.save('benim', { ...base, chartType: 'Line' })
  assert.equal(s.list().length, 1); assert.equal(s.list()[0].chartType, 'Line')
  assert.equal('timezone' in s.list()[0].settings, false)
  s.rename(t.id, 'Yeni'); assert.throws(() => s.rename(t.id, ' ')); assert.throws(() => s.save('', base))
  s = new TemplateStore(st); assert.equal(s.list()[0].name, 'Yeni')
  s.remove(t.id); assert.equal(s.list().length, 0)
})

test('grafik şablonu: bozuk kayıtlar elenir', () => {
  assert.equal(sanitizeTemplate({ id: 'a', name: 'x', chartType: 'Renko', candleColors: COLORS, settings: {} }), null)
  assert.equal(sanitizeTemplate({ id: 'a', name: 'x', chartType: 'Line', candleColors: { ...COLORS, bullBody: 'red' }, settings: {} }), null)
  assert.ok(sanitizeTemplate({ id: 'a', name: 'x', chartType: 'Line', candleColors: COLORS, settings: {} }))
})
