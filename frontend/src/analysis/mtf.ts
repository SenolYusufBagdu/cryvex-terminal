// SPDX-License-Identifier: Apache-2.0
// Çoklu zaman dilimi analizi (şartname G). Saf fonksiyonlar; veri uydurulmaz, bayat veri "canlı" gösterilmez.
import type { Candle } from '../services/types.ts'
import type { Timeframe } from '../services/constants.ts'
import { TIMEFRAMES } from '../services/constants.ts'
import { aggregateCandles, bucketEnd, TIMEFRAME_SPECS } from '../charts/timeframes.ts'
import { ema, sma } from '../indicators/math.ts'

export interface MtfSettings {
  maType: 'sma' | 'ema'
  maPeriod: number
  /** MA yönü: son kapanmış MA değeri ile bu kadar mum önceki MA değeri karşılaştırılır. */
  slopeBars: number
  /** Bu orandan küçük MA değişimi (yüzde) "yatay" sayılır. */
  flatPct: number
}
export const DEFAULT_MTF: MtfSettings = { maType: 'sma', maPeriod: 20, slopeBars: 3, flatPct: 0.02 }

export function sanitizeMtf(raw: unknown): MtfSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const int = (k: string, lo: number, hi: number, d: number) => {
    const v = r[k]
    return typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d
  }
  const flat = typeof r.flatPct === 'number' && Number.isFinite(r.flatPct) ? Math.max(0, Math.min(5, r.flatPct)) : DEFAULT_MTF.flatPct
  return { maType: r.maType === 'ema' ? 'ema' : 'sma', maPeriod: int('maPeriod', 2, 200, DEFAULT_MTF.maPeriod), slopeBars: int('slopeBars', 1, 20, DEFAULT_MTF.slopeBars), flatPct: flat }
}

/** Kullanıcıya gösterilen yöntem açıklaması (şartname: yöntem açıkça belirtilmeli). */
export function describeMethod(s: MtfSettings): string {
  const t = s.maType.toUpperCase()
  return `Trend yöntemi: son KAPANMIŞ mumun kapanışı ${t}(${s.maPeriod}) ile karşılaştırılır ve ${t}(${s.maPeriod}) değerinin ${s.slopeBars} mum öncesine göre yönüne bakılır. `
    + `Kapanış > MA ve MA yükseliyorsa "Yükseliş"; kapanış < MA ve MA düşüyorsa "Düşüş"; diğer durumlarda "Kararsız". `
    + `MA değişimi %${s.flatPct}'in altındaysa "yatay" sayılır. Bu yalnızca basit bir MA kuralıdır; mum rengine dayanmaz ve işlem tavsiyesi değildir.`
}

export type Dir = 'up' | 'down' | 'flat'
export type Trend = 'up' | 'down' | 'mixed' | 'insufficient'

export interface MtfRow {
  tf: Timeframe
  /** Mum yok (veri yetersiz) */
  empty: boolean
  price: number | null
  candleDir: Dir | null
  /** Güncel mumun açılışına göre % */
  changePct: number | null
  /** Önceki mumun kapanışına göre fark */
  prevClose: number | null
  changeAbs: number | null
  changeVsPrevPct: number | null
  maValue: number | null
  maDir: Dir | 'na'
  trend: Trend
  lastCandleTime: number | null
  /** Son mum şu an işleyen kovaya ait değilse (piyasa kapalı/veri eski) true. */
  stale: boolean
}

const dirOf = (a: number, b: number): Dir => (a > b ? 'up' : a < b ? 'down' : 'flat')

/** Tek zaman dilimi için satır. `candles` hedef zaman dilimine birleştirilmiş, artan sıralı. `now`: UTC sn. */
export function analyzeTimeframe(tf: Timeframe, candles: Candle[], now: number, s: MtfSettings, sourceFresh = true): MtfRow {
  const empty: MtfRow = { tf, empty: true, price: null, candleDir: null, changePct: null, prevClose: null, changeAbs: null, changeVsPrevPct: null, maValue: null, maDir: 'na', trend: 'insufficient', lastCandleTime: null, stale: true }
  if (candles.length === 0) return empty
  const last = candles[candles.length - 1]
  const prev = candles.length > 1 ? candles[candles.length - 2] : null
  const forming = bucketEnd(last.time, tf) > now
  // MA ve trend yalnızca KAPANMIŞ mumlarla (güncel mum henüz oluşuyor; repaint olmasın)
  const closed = forming ? candles.slice(0, -1) : candles
  let maValue: number | null = null
  let maDir: MtfRow['maDir'] = 'na'
  let trend: Trend = 'insufficient'
  if (closed.length >= s.maPeriod + s.slopeBars) {
    const closes = closed.map((c) => c.close)
    const ma = (s.maType === 'ema' ? ema(closes, s.maPeriod) : sma(closes, s.maPeriod))
    const cur = ma[ma.length - 1]
    const old = ma[ma.length - 1 - s.slopeBars]
    if (cur !== null && old !== null) {
      maValue = cur
      const chg = old !== 0 ? Math.abs((cur - old) / old) * 100 : 0
      maDir = chg < s.flatPct ? 'flat' : dirOf(cur, old)
      const px = closed[closed.length - 1].close
      trend = px > cur && maDir === 'up' ? 'up' : px < cur && maDir === 'down' ? 'down' : 'mixed'
    }
  }
  return {
    tf, empty: false, price: last.close,
    candleDir: dirOf(last.close, last.open),
    changePct: last.open !== 0 ? ((last.close - last.open) / last.open) * 100 : null,
    prevClose: prev ? prev.close : null,
    changeAbs: prev ? last.close - prev.close : null,
    changeVsPrevPct: prev && prev.close !== 0 ? ((last.close - prev.close) / prev.close) * 100 : null,
    maValue, maDir, trend, lastCandleTime: last.time,
    stale: !sourceFresh || !forming,
  }
}

/** Kaynak (1h, 1g) mumlarından 9 zaman dilimi için satırlar. Girdiler artan ve tekrarsız olmalı. */
export function computeMtf(src1h: Candle[], src1d: Candle[], now: number, s: MtfSettings, fresh: { h: boolean; d: boolean } = { h: true, d: true }): MtfRow[] {
  const cache: Partial<Record<'1H' | '1D', Candle[]>> = {}
  return TIMEFRAMES.map((tf) => {
    const g = TIMEFRAME_SPECS[tf].source
    const src = g === '1H' ? src1h : src1d
    let agg = aggregateCandles(src, tf)
    // Eski kaynak verisinin ilk kovası eksik olabilir: yanlış open göstermemek için atılır
    if (agg.length > 0 && src.length > 0 && agg[0].time < src[0].time) agg = agg.slice(1)
    cache[g] = src
    return analyzeTimeframe(tf, agg, now, s, g === '1H' ? fresh.h : fresh.d)
  })
}
