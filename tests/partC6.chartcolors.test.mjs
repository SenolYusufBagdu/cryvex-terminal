import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeColors, PRESETS, hexToRgb } from '../frontend/src/theme/tokens.ts'
const dark = PRESETS[0].colors
test('eski özel tema (grafik yazı rengi yok) açık grafik zemininde koyu yazı türetir', () => {
  const legacy = { ...dark, chartBg: '#E8E6EA' }; delete legacy.chartText; delete legacy.chartMuted; delete legacy.chartCtl
  const c = normalizeColors(legacy, dark)
  const lum = (h) => { const [r, g, b] = hexToRgb(h); return r * .299 + g * .587 + b * .114 }
  assert.ok(lum(c.chartText) < 80 && lum(c.chartMuted) < 130 && lum(c.chartCtl) > 200)
})
test('koyu grafik zemininde açık yazı; kullanıcı özel değeri korunur', () => {
  const c = normalizeColors({ ...dark }, dark); assert.equal(c.chartText, dark.chartText)
  const d = normalizeColors({ ...dark, chartText: '#FF00FF' }, dark); assert.equal(d.chartText, '#FF00FF')
  const e = normalizeColors({ ...dark, chartBg: '#101010' }, dark); assert.ok(e.chartText.toLowerCase() >= '#c')
})
