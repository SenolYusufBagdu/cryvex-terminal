// Alarm motoru (Python) ile arayüz motorunun (TypeScript) AYNI sonucu verdiğini doğrulamak için fixture üretir.
// Çalıştırma: node tests/fixtures/gen_alerts_ts.mjs   (çıktı: tests/fixtures/alerts_ts.json)
import { readFileSync, writeFileSync } from 'node:fs'
import { aggregateCandles, bucketStart, bucketEnd } from '../../frontend/src/charts/timeframes.ts'
import { CONDITION_FORMS, defaultParams, buildParams } from '../../frontend/src/alerts/forms.ts'
import { computeVolumeProfile } from '../../frontend/src/volume-profile/engine.ts'

const ind = JSON.parse(readFileSync(new URL('./indicators.json', import.meta.url)))
// 1 saatlik, deterministik (rastgele değil) test mumları: 1 Ocak 2024'ten 70 gün
const start = Date.UTC(2024, 0, 1) / 1000
const hourly = []
let p = 100
for (let i = 0; i < 24 * 70; i++) {
  const o = p
  const c = o * (1 + 0.012 * Math.sin(i / 7) + 0.004 * Math.cos(i / 3))
  const h = Math.max(o, c) * (1 + 0.003 * (1 + Math.sin(i)))
  const l = Math.min(o, c) * (1 - 0.003 * (1 + Math.cos(i)))
  hourly.push({ time: start + i * 3600, open: o, high: h, low: l, close: c, volume: 50 + 40 * Math.sin(i / 5) + (i % 7) * 3 })
  p = c
}
// 1 günlük mumlar (hafta/ay için)
const daily = []
for (let d = 0; d < 400; d++) {
  const o = 100 + d * 0.3, c = o + 3 * Math.sin(d / 4)
  daily.push({ time: start + d * 86400, open: o, high: Math.max(o, c) + 1, low: Math.min(o, c) - 1, close: c, volume: 1000 + 200 * Math.cos(d / 6) })
}
const out = { hourly, daily, buckets: [], aggregates: {}, vp: [] }
const tfs = ['1H', '2H', '3H', '4H', '7H', '12H', '1D', '1W', '1A']
for (const tf of tfs) {
  for (let k = 0; k < 40; k++) {
    const t = start + k * 86400 * 9 + k * 5413
    const s = bucketStart(t, tf)
    out.buckets.push({ tf, t, start: s, end: bucketEnd(s, tf) })
  }
  out.aggregates[tf] = aggregateCandles(tf === '1D' || tf === '1W' || tf === '1A' ? daily : hourly, tf)
}
for (const [lookback, rows, pct] of [[100, 24, 0.7], [50, 10, 0.5], [30, 40, 0.8]]) {
  const sel = ind.candles.slice(-lookback)
  const vp = computeVolumeProfile(sel, 0, Infinity, { rows, valueAreaPct: pct })
  out.vp.push({ lookback, rows, pct, poc: (vp.rows[vp.poc].low + vp.rows[vp.poc].high) / 2, vah: vp.vah, val: vp.val, total: vp.totalVolume })
}
out.forms = CONDITION_FORMS.map((c) => {
  const r = buildParams(c.type, defaultParams(c.type, 65000.5))
  return { type: c.type, timeframes: c.timeframes ?? null, params: r.params }
})
writeFileSync(new URL('./alerts_ts.json', import.meta.url), JSON.stringify(out))
console.log('yazıldı: saatlik', hourly.length, 'günlük', daily.length)
