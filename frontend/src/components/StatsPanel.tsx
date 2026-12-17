// SPDX-License-Identifier: Apache-2.0
import { formatDateTime, tzLabel } from '../services/tz.ts'
import { useMemo } from 'react'
import { formatPct, formatPrice, formatVolume } from '../services/format.ts'
import type { Candle } from '../services/types.ts'

export interface CandleStats {
  bars: number
  first: number
  last: number
  high: number
  low: number
  rangePct: number
  changePct: number
  avgVolume: number
  up: number
  down: number
}

/** Yüklü gerçek mumlardan istatistik; mum yoksa null. Hiçbir değer tahmin edilmez. */
export function computeStats(c: Candle[]): CandleStats | null {
  if (c.length === 0) return null
  let high = -Infinity, low = Infinity, vol = 0, up = 0, down = 0
  for (const k of c) {
    if (k.high > high) high = k.high
    if (k.low < low) low = k.low
    vol += k.volume
    if (k.close > k.open) up++
    else if (k.close < k.open) down++
  }
  const f = c[0], l = c[c.length - 1]
  return { bars: c.length, first: f.time, last: l.time, high, low, rangePct: low > 0 ? ((high - low) / low) * 100 : 0, changePct: f.open > 0 ? ((l.close - f.open) / f.open) * 100 : 0, avgVolume: vol / c.length, up, down }
}

const day = (t: number) => formatDateTime(t * 1000).slice(0, 16)

export function StatsPanel({ candles, timeframe, precision }: { candles: Candle[]; timeframe: string; precision?: number | null }) {
  const s = useMemo(() => computeStats(candles), [candles])
  if (!s) return <div className="px-3 py-6 text-center text-xs text-bgd-muted">İstatistik için yüklü mum yok.</div>
  const rows: [string, string][] = [
    ['Zaman dilimi', timeframe], ['Yüklü mum', String(s.bars)], [`İlk mum (${tzLabel()})`, day(s.first)], [`Son mum (${tzLabel()})`, day(s.last)],
    ['En yüksek', formatPrice(s.high, precision)], ['En düşük', formatPrice(s.low, precision)], ['Aralık', formatPct(s.rangePct)],
    ['Dönem değişimi', formatPct(s.changePct)], ['Ort. hacim / mum', formatVolume(s.avgVolume)], ['Yükselen / düşen mum', `${s.up} / ${s.down}`],
  ]
  return (
    <div>
      <div className="border-b border-bgd-border px-3 py-1 text-[12px] text-bgd-muted">Yalnızca grafikte yüklü mumlardan hesaplanır</div>
      <dl className="divide-y divide-bgd-border text-xs" data-testid="stats">
        {rows.map(([k, v]) => <div key={k} className="flex justify-between px-3 py-1.5"><dt className="text-bgd-muted">{k}</dt><dd className="font-mono text-bgd-text">{v}</dd></div>)}
      </dl>
    </div>
  )
}
