// SPDX-License-Identifier: Apache-2.0
// Volume Profile (Fixed Range ve Anchored) — kendi hesabımız, harici sağlayıcı yok.
// YAKLAŞIK VERİ: borsadan fiyat-seviyesi hacmi gelmez; her mumun hacmi, mumun [düşük, yüksek] aralığına
// eşit dağıtılır. Yükselen mum (kapanış >= açılış) "yukarı hacim", diğeri "aşağı hacim" sayılır; bu gerçek
// alış/satış hacmi DEĞİLDİR. Arayüzde bu etiketle gösterilmelidir.
import type { Candle } from '../services/types.ts'

export const VP_APPROXIMATION_NOTE =
  'Yaklaşık: mum hacmi mum aralığına eşit dağıtılır; yukarı/aşağı hacim mum rengine göredir, gerçek alış/satış hacmi değildir.'

export interface VpRow {
  low: number
  high: number
  up: number
  down: number
  total: number
}

export interface VolumeProfile {
  rows: VpRow[]
  /** Point of Control satır indeksi */
  poc: number
  /** Value Area satır indeksleri (dahil) */
  vaLowIdx: number
  vaHighIdx: number
  /** Value Area Low / High fiyatları (satır sınırları) */
  val: number
  vah: number
  totalVolume: number
  from: number
  to: number
  candleCount: number
}

export interface VpOptions {
  rows?: number
  /** Value area oranı, varsayılan 0.70 */
  valueAreaPct?: number
}

/**
 * [fromTime, toTime] (dahil) aralığındaki mumlardan profil üretir. Aralıkta mum yoksa null.
 * Çapalı profilde toTime = Infinity verilir (son muma kadar).
 */
export function computeVolumeProfile(candles: Candle[], fromTime: number, toTime: number, opts: VpOptions = {}): VolumeProfile | null {
  const nRows = Math.max(2, Math.floor(opts.rows ?? 24))
  const vaPct = opts.valueAreaPct ?? 0.7
  const sel = candles.filter((c) => c.time >= fromTime && c.time <= toTime)
  if (sel.length === 0) return null
  let lo = Infinity
  let hi = -Infinity
  for (const c of sel) {
    if (c.low < lo) lo = c.low
    if (c.high > hi) hi = c.high
  }
  const flat = hi === lo
  const step = flat ? 1 : (hi - lo) / nRows
  const rows: VpRow[] = Array.from({ length: nRows }, (_, i) => ({ low: lo + i * step, high: lo + (i + 1) * step, up: 0, down: 0, total: 0 }))
  const idxOf = (p: number) => Math.min(nRows - 1, Math.max(0, Math.floor((p - lo) / step)))
  for (const c of sel) {
    const isUp = c.close >= c.open
    const add = (r: VpRow, v: number) => {
      if (isUp) r.up += v
      else r.down += v
      r.total += v
    }
    if (c.high === c.low) {
      add(rows[idxOf(c.low)], c.volume)
      continue
    }
    const range = c.high - c.low
    const a = idxOf(c.low)
    const b = idxOf(c.high)
    for (let i = a; i <= b; i++) {
      const overlap = Math.min(c.high, rows[i].high) - Math.max(c.low, rows[i].low)
      if (overlap > 0) add(rows[i], (c.volume * overlap) / range)
    }
  }
  const total = rows.reduce((s, r) => s + r.total, 0)
  let poc = 0
  rows.forEach((r, i) => { if (r.total > rows[poc].total) poc = i })
  // Value area: POC'tan başlayıp üst/alt iki satırlık toplamı büyük olan yöne genişler
  let lowI = poc
  let highI = poc
  let acc = rows[poc].total
  const target = total * vaPct
  while (acc < target && (lowI > 0 || highI < nRows - 1)) {
    const upSum = highI < nRows - 1 ? rows[highI + 1].total + (highI + 2 < nRows ? rows[highI + 2].total : 0) : -1
    const dnSum = lowI > 0 ? rows[lowI - 1].total + (lowI - 2 >= 0 ? rows[lowI - 2].total : 0) : -1
    if (upSum >= dnSum) { highI++; acc += rows[highI].total }
    else { lowI--; acc += rows[lowI].total }
  }
  return {
    rows, poc, vaLowIdx: lowI, vaHighIdx: highI, val: rows[lowI].low, vah: rows[highI].high,
    totalVolume: total, from: sel[0].time, to: sel[sel.length - 1].time, candleCount: sel.length,
  }
}
