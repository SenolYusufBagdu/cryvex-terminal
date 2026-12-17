// SPDX-License-Identifier: Apache-2.0
// Aşama 4 indikatör motoru: saf fonksiyonlar, borsa/arayüzden bağımsız.
// No-repaint kuralı: i. değer yalnızca candles[0..i]'ye bağlıdır. İstisnalar (belgeli): Ichimoku'nun
// ötelenmiş çizgileri (Senkou +N, Chikou -N) — değerleri yine yalnızca geçmişten hesaplanır, yalnızca çizim konumu kayar.
import type { Candle } from '../services/types.ts'
import { atr, ema, highest, lowest, maByType, rma, sma, stdev, trueRange, type Series } from './math.ts'

export type IndicatorId =
  | 'vwap' | 'avwap' | 'supertrend' | 'ichimoku' | 'bollinger' | 'keltner' | 'donchian'
  | 'wrte' | 'stochastic' | 'cci' | 'williamsR' | 'roc' | 'atr'
  | 'volume' | 'volumeMa' | 'obv' | 'volumeOsc' | 'cumVolume'

export type Params = Record<string, number | string>

export interface OutLine {
  id: string
  values: Series
  /** Çizim ötelemesi (mum sayısı): + ileri, - geri. Değerler hesaplanırken kullanılmaz. */
  offset?: number
}

export interface IndicatorResult {
  lines: OutLine[]
  /** İki çizgi arası dolgu (id çiftleri) */
  fills?: { upper: string; lower: string }[]
  /** Sabit yatay seviyeler (ör. 20/80) */
  levels?: number[]
  /** Supertrend yönü: 1 yükseliş, -1 düşüş */
  trend?: Series
  /** Olay işaretleri (grafik/pane üzerinde ok/nokta). index = mum indeksi */
  markers?: { index: number; kind: 'obReversal' | 'osReversal' | 'obStart' | 'osStart' }[]
  /** Ana grafikte aşırı alım/satım kutuları (mum indeksleri, dahil) */
  boxes?: { start: number; end: number; top: number; bottom: number; side: 'ob' | 'os' }[]
}

export type Placement = 'overlay' | 'pane'
export interface IndicatorDef {
  id: IndicatorId
  name: string
  category: 'Hacim tabanlı' | 'Trend' | 'Volatilite' | 'Momentum' | 'Hacim'
  placement: Placement
  defaults: Params
  /** Çizim modu gerektiren (çapa) indikatörler */
  needsAnchor?: boolean
  compute: (c: Candle[], p: Params) => IndicatorResult
}

const num = (p: Params, k: string): number => Number(p[k])
const hl2 = (c: Candle[]): number[] => c.map((k) => (k.high + k.low) / 2)
const hlc3 = (c: Candle[]): number[] => c.map((k) => (k.high + k.low + k.close) / 3)
const DAY = 86400

function periodKey(time: number, period: string): number {
  if (period === 'day') return Math.floor(time / DAY)
  if (period === 'week') return Math.floor((time - 4 * DAY) / (7 * DAY)) // pazartesi 00:00 UTC
  const d = new Date(time * 1000)
  return d.getUTCFullYear() * 12 + d.getUTCMonth()
}

/** Seans VWAP: UTC günü / haftası / ayı başında sıfırlanır; sıfır hacimde null. */
export function vwap(c: Candle[], period: string): Series {
  const out: Series = new Array(c.length).fill(null)
  let key = NaN
  let pv = 0
  let vv = 0
  for (let i = 0; i < c.length; i++) {
    const k = periodKey(c[i].time, period)
    if (k !== key) { key = k; pv = 0; vv = 0 }
    pv += ((c[i].high + c[i].low + c[i].close) / 3) * c[i].volume
    vv += c[i].volume
    out[i] = vv > 0 ? pv / vv : null
  }
  return out
}

/** Çapalı VWAP: çapa zamanından (dahil, ilk mum time >= anchor) itibaren kümülatif. */
export function anchoredVwap(c: Candle[], anchorTime: number): Series {
  const out: Series = new Array(c.length).fill(null)
  let pv = 0
  let vv = 0
  for (let i = 0; i < c.length; i++) {
    if (c[i].time < anchorTime) continue
    pv += ((c[i].high + c[i].low + c[i].close) / 3) * c[i].volume
    vv += c[i].volume
    out[i] = vv > 0 ? pv / vv : null
  }
  return out
}

export function supertrend(c: Candle[], n: number, mult: number): { up: Series; down: Series; trend: Series } {
  const len = c.length
  const a = atr(c, n)
  const up: Series = new Array(len).fill(null)
  const down: Series = new Array(len).fill(null)
  const trend: Series = new Array(len).fill(null)
  const m = hl2(c)
  let upPrev: number | null = null
  let dnPrev: number | null = null
  let tr = 1
  for (let i = 0; i < len; i++) {
    const av = a[i]
    if (av === null) continue
    let u = m[i] - mult * av
    let d = m[i] + mult * av
    if (upPrev !== null && dnPrev !== null) {
      const pc = c[i - 1].close
      if (pc > upPrev) u = Math.max(u, upPrev)
      if (pc < dnPrev) d = Math.min(d, dnPrev)
      if (tr === -1 && c[i].close > dnPrev) tr = 1
      else if (tr === 1 && c[i].close < upPrev) tr = -1
    }
    upPrev = u
    dnPrev = d
    trend[i] = tr
    if (tr === 1) up[i] = u
    else down[i] = d
  }
  return { up, down, trend }
}

function midChannel(c: Candle[], n: number): Series {
  const h = highest(c.map((k) => k.high), n)
  const l = lowest(c.map((k) => k.low), n)
  return h.map((v, i) => (v === null || l[i] === null ? null : (v + (l[i] as number)) / 2))
}

function stochastic(c: Candle[], kLen: number, smoothK: number, dLen: number) {
  const hh = highest(c.map((k) => k.high), kLen)
  const ll = lowest(c.map((k) => k.low), kLen)
  const raw: Series = c.map((k, i) => {
    const h = hh[i]
    const l = ll[i]
    if (h === null || l === null || h === l) return null
    return (100 * (k.close - l)) / (h - l)
  })
  const k = sma(raw, smoothK)
  return { k, d: sma(k, dLen) }
}

function cci(c: Candle[], n: number): Series {
  const tp = hlc3(c)
  const m = sma(tp, n)
  const out: Series = new Array(c.length).fill(null)
  for (let i = n - 1; i < c.length; i++) {
    const mean = m[i] as number
    let dev = 0
    for (let j = i - n + 1; j <= i; j++) dev += Math.abs(tp[j] - mean)
    dev /= n
    if (dev > 0) out[i] = (tp[i] - mean) / (0.015 * dev)
  }
  return out
}

function williamsR(c: Candle[], n: number): Series {
  const hh = highest(c.map((k) => k.high), n)
  const ll = lowest(c.map((k) => k.low), n)
  return c.map((k, i) => {
    const h = hh[i]
    const l = ll[i]
    if (h === null || l === null || h === l) return null
    return (-100 * (h - k.close)) / (h - l)
  })
}

function roc(c: Candle[], n: number): Series {
  return c.map((k, i) => (i < n || c[i - n].close === 0 ? null : (100 * (k.close - c[i - n].close)) / c[i - n].close))
}

function obv(c: Candle[]): Series {
  const out: Series = []
  let acc = 0
  for (let i = 0; i < c.length; i++) {
    if (i > 0) {
      if (c[i].close > c[i - 1].close) acc += c[i].volume
      else if (c[i].close < c[i - 1].close) acc -= c[i].volume
    }
    out.push(acc)
  }
  return out
}

function volumeOsc(c: Candle[], s: number, l: number): Series {
  const v = c.map((k) => k.volume)
  const es = ema(v, s)
  const el = ema(v, l)
  return es.map((x, i) => (x === null || el[i] === null || el[i] === 0 ? null : (100 * (x - (el[i] as number))) / (el[i] as number)))
}

function cumVolume(c: Candle[]): Series {
  let acc = 0
  return c.map((k) => (acc += k.volume))
}

function bollinger(c: Candle[], n: number, mult: number) {
  const src = c.map((k) => k.close)
  const basis = sma(src, n)
  const sd = stdev(src, n)
  return {
    basis,
    upper: basis.map((b, i) => (b === null ? null : b + mult * (sd[i] as number))),
    lower: basis.map((b, i) => (b === null ? null : b - mult * (sd[i] as number))),
  }
}

function keltner(c: Candle[], n: number, mult: number, atrLen: number) {
  const basis = ema(c.map((k) => k.close), n)
  const a = atr(c, atrLen)
  return {
    basis,
    upper: basis.map((b, i) => (b === null || a[i] === null ? null : b + mult * (a[i] as number))),
    lower: basis.map((b, i) => (b === null || a[i] === null ? null : b - mult * (a[i] as number))),
  }
}

/**
 * %R Trend Exhaustion [upslidedown] portu (Pine v6, "Standard (2 Period)" ve "Average" formülleri).
 * Hızlı/yavaş %R, seçilen ta.ma türüyle yumuşatılır; aşırı alım/satım bölgesi ve çıkışları işaretlenir.
 * Kapanış (src=close) kullanılır; en yüksek/en düşük, high/low üzerindendir. Hesap tamamen nedensel.
 */
export function wrTrendExhaustion(c: Candle[], p: Params): IndicatorResult {
  const n = c.length
  const th = num(p, 'threshold')
  const type = String(p.smoothType)
  const vol = c.map((k) => k.volume)
  const hh = (len: number) => highest(c.map((k) => k.high), len)
  const ll = (len: number) => lowest(c.map((k) => k.low), len)
  const pr = (len: number): Series => {
    const H = hh(len)
    const L = ll(len)
    return c.map((k, i) => (H[i] === null || (H[i] as number) === (L[i] as number) ? null : (100 * (k.close - (H[i] as number))) / ((H[i] as number) - (L[i] as number))))
  }
  const sRaw = pr(num(p, 'fastLength'))
  const lRaw = pr(num(p, 'slowLength'))
  const avgRaw: Series = sRaw.map((v, i) => (v === null || lRaw[i] === null ? null : (v + (lRaw[i] as number)) / 2))
  const s = num(p, 'fastSmooth') > 1 ? maByType(sRaw, type, num(p, 'fastSmooth'), vol) : sRaw
  const l = num(p, 'slowSmooth') > 1 ? maByType(lRaw, type, num(p, 'slowSmooth'), vol) : lRaw
  const a = num(p, 'avgSmooth') > 1 ? maByType(avgRaw, type, num(p, 'avgSmooth'), vol) : avgRaw
  const useAvg = p.formula === 'average'
  const ob: boolean[] = []
  const os: boolean[] = []
  for (let i = 0; i < n; i++) {
    if (useAvg) {
      ob.push(a[i] !== null && (a[i] as number) >= -th)
      os.push(a[i] !== null && (a[i] as number) <= -100 + th)
    } else {
      ob.push(s[i] !== null && l[i] !== null && (s[i] as number) >= -th && (l[i] as number) >= -th)
      os.push(s[i] !== null && l[i] !== null && (s[i] as number) <= -100 + th && (l[i] as number) <= -100 + th)
    }
  }
  const markers: NonNullable<IndicatorResult['markers']> = []
  const boxes: NonNullable<IndicatorResult['boxes']> = []
  let obBox: (typeof boxes)[number] | null = null
  let osBox: (typeof boxes)[number] | null = null
  for (let i = 0; i < n; i++) {
    const pOb = i > 0 && ob[i - 1]
    const pOs = i > 0 && os[i - 1]
    if (!ob[i] && pOb) markers.push({ index: i, kind: 'obReversal' })
    if (!os[i] && pOs) markers.push({ index: i, kind: 'osReversal' })
    if (ob[i] && !pOb) markers.push({ index: i, kind: 'obStart' })
    if (os[i] && !pOs) markers.push({ index: i, kind: 'osStart' })
    // Kutular: bölge başında açılır, bölge sürerken high/low ile genişler, bölge bitince donar
    if (ob[i] && !pOb) { obBox = { start: Math.max(0, i - 1), end: i, top: c[i].high, bottom: c[i].low, side: 'ob' }; boxes.push(obBox) }
    else if (ob[i] && obBox) { obBox.end = i; obBox.top = Math.max(obBox.top, c[i].high); obBox.bottom = Math.min(obBox.bottom, c[i].low) }
    else if (!ob[i] && obBox) { obBox.end = i - 1; obBox = null }
    if (os[i] && !pOs) { osBox = { start: Math.max(0, i - 1), end: i, top: c[i].high, bottom: c[i].low, side: 'os' }; boxes.push(osBox) }
    else if (os[i] && osBox) { osBox.end = i; osBox.top = Math.max(osBox.top, c[i].high); osBox.bottom = Math.min(osBox.bottom, c[i].low) }
    else if (!os[i] && osBox) { osBox.end = i - 1; osBox = null }
  }
  const maxBoxes = Math.max(1, num(p, 'maxBoxes'))
  return {
    lines: [
      { id: 'fast', values: useAvg ? s.map(() => null) : s },
      { id: 'slow', values: useAvg ? l.map(() => null) : l },
      { id: 'avg', values: useAvg ? a : a.map(() => null) },
    ],
    levels: [0, -th, -50, -100 + th, -100],
    markers,
    boxes: p.showBoxes === 'off' ? [] : boxes.slice(-maxBoxes),
  }
}

export const INDICATORS: Record<IndicatorId, IndicatorDef> = {
  wrte: {
    id: 'wrte', name: '%R Trend Exhaustion', category: 'Momentum', placement: 'pane',
    defaults: { formula: 'standard', threshold: 20, smoothType: 'ema', fastLength: 21, fastSmooth: 7, slowLength: 112, slowSmooth: 3, avgSmooth: 3, showBoxes: 'on', maxBoxes: 60 },
    compute: (c, p) => wrTrendExhaustion(c, p),
  },
  avwap: {
    id: 'avwap', name: 'Anchored VWAP', category: 'Hacim tabanlı', placement: 'overlay', needsAnchor: true,
    defaults: { anchorTime: 0 },
    compute: (c, p) => ({ lines: [{ id: 'avwap', values: anchoredVwap(c, num(p, 'anchorTime')) }] }),
  },
  vwap: {
    id: 'vwap', name: 'VWAP', category: 'Hacim tabanlı', placement: 'overlay',
    defaults: { period: 'day' },
    compute: (c, p) => ({ lines: [{ id: 'vwap', values: vwap(c, String(p.period)) }] }),
  },
  supertrend: {
    id: 'supertrend', name: 'Supertrend', category: 'Trend', placement: 'overlay',
    defaults: { length: 10, multiplier: 3 },
    compute: (c, p) => {
      const s = supertrend(c, num(p, 'length'), num(p, 'multiplier'))
      return { lines: [{ id: 'up', values: s.up }, { id: 'down', values: s.down }], trend: s.trend }
    },
  },
  ichimoku: {
    id: 'ichimoku', name: 'Ichimoku Cloud', category: 'Trend', placement: 'overlay',
    defaults: { conversion: 9, base: 26, spanB: 52, displacement: 26 },
    compute: (c, p) => {
      const t = midChannel(c, num(p, 'conversion'))
      const k = midChannel(c, num(p, 'base'))
      const sa = t.map((v, i) => (v === null || k[i] === null ? null : (v + (k[i] as number)) / 2))
      const sb = midChannel(c, num(p, 'spanB'))
      const d = num(p, 'displacement')
      return {
        lines: [
          { id: 'tenkan', values: t }, { id: 'kijun', values: k },
          { id: 'spanA', values: sa, offset: d }, { id: 'spanB', values: sb, offset: d },
          { id: 'chikou', values: c.map((x) => x.close), offset: -d },
        ],
        fills: [{ upper: 'spanA', lower: 'spanB' }],
      }
    },
  },
  bollinger: {
    id: 'bollinger', name: 'Bollinger Bands', category: 'Volatilite', placement: 'overlay',
    defaults: { length: 20, multiplier: 2 },
    compute: (c, p) => {
      const b = bollinger(c, num(p, 'length'), num(p, 'multiplier'))
      return { lines: [{ id: 'upper', values: b.upper }, { id: 'basis', values: b.basis }, { id: 'lower', values: b.lower }], fills: [{ upper: 'upper', lower: 'lower' }] }
    },
  },
  keltner: {
    id: 'keltner', name: 'Keltner Channels', category: 'Volatilite', placement: 'overlay',
    defaults: { length: 20, multiplier: 1.5, atrLength: 10 },
    compute: (c, p) => {
      const b = keltner(c, num(p, 'length'), num(p, 'multiplier'), num(p, 'atrLength'))
      return { lines: [{ id: 'upper', values: b.upper }, { id: 'basis', values: b.basis }, { id: 'lower', values: b.lower }], fills: [{ upper: 'upper', lower: 'lower' }] }
    },
  },
  donchian: {
    id: 'donchian', name: 'Donchian Channels', category: 'Volatilite', placement: 'overlay',
    defaults: { length: 20 },
    compute: (c, p) => {
      const n = num(p, 'length')
      const u = highest(c.map((k) => k.high), n)
      const l = lowest(c.map((k) => k.low), n)
      return {
        lines: [{ id: 'upper', values: u }, { id: 'basis', values: u.map((v, i) => (v === null ? null : (v + (l[i] as number)) / 2)) }, { id: 'lower', values: l }],
        fills: [{ upper: 'upper', lower: 'lower' }],
      }
    },
  },
  stochastic: {
    id: 'stochastic', name: 'Stochastic', category: 'Momentum', placement: 'pane',
    defaults: { kLength: 14, kSmooth: 3, dSmooth: 3 },
    compute: (c, p) => {
      const s = stochastic(c, num(p, 'kLength'), num(p, 'kSmooth'), num(p, 'dSmooth'))
      return { lines: [{ id: 'k', values: s.k }, { id: 'd', values: s.d }], levels: [20, 80] }
    },
  },
  cci: {
    id: 'cci', name: 'CCI', category: 'Momentum', placement: 'pane', defaults: { length: 20 },
    compute: (c, p) => ({ lines: [{ id: 'cci', values: cci(c, num(p, 'length')) }], levels: [-100, 100] }),
  },
  williamsR: {
    id: 'williamsR', name: 'Williams %R', category: 'Momentum', placement: 'pane', defaults: { length: 14 },
    compute: (c, p) => ({ lines: [{ id: 'wr', values: williamsR(c, num(p, 'length')) }], levels: [-80, -20] }),
  },
  roc: {
    id: 'roc', name: 'ROC', category: 'Momentum', placement: 'pane', defaults: { length: 9 },
    compute: (c, p) => ({ lines: [{ id: 'roc', values: roc(c, num(p, 'length')) }], levels: [0] }),
  },
  atr: {
    id: 'atr', name: 'ATR', category: 'Volatilite', placement: 'pane', defaults: { length: 14 },
    compute: (c, p) => ({ lines: [{ id: 'atr', values: atr(c, num(p, 'length')) }] }),
  },
  volume: {
    id: 'volume', name: 'Volume', category: 'Hacim', placement: 'pane', defaults: {},
    compute: (c) => ({ lines: [{ id: 'volume', values: c.map((k) => k.volume) }] }),
  },
  volumeMa: {
    id: 'volumeMa', name: 'Volume MA', category: 'Hacim', placement: 'pane', defaults: { length: 20 },
    compute: (c, p) => ({ lines: [{ id: 'volume', values: c.map((k) => k.volume) }, { id: 'ma', values: sma(c.map((k) => k.volume), num(p, 'length')) }] }),
  },
  obv: {
    id: 'obv', name: 'On Balance Volume', category: 'Hacim', placement: 'pane', defaults: {},
    compute: (c) => ({ lines: [{ id: 'obv', values: obv(c) }] }),
  },
  volumeOsc: {
    id: 'volumeOsc', name: 'Volume Oscillator', category: 'Hacim', placement: 'pane', defaults: { short: 5, long: 10 },
    compute: (c, p) => ({ lines: [{ id: 'osc', values: volumeOsc(c, num(p, 'short'), num(p, 'long')) }], levels: [0] }),
  },
  cumVolume: {
    id: 'cumVolume', name: 'Cumulative Volume', category: 'Hacim', placement: 'pane', defaults: {},
    compute: (c) => ({ lines: [{ id: 'cum', values: cumVolume(c) }] }),
  },
}

export function computeIndicator(id: IndicatorId, candles: Candle[], params?: Params): IndicatorResult {
  const def = INDICATORS[id]
  return def.compute(candles, { ...def.defaults, ...params })
}

// Kullanılmayan dışa aktarımları (iç yardımcılar) sonraki aşamalar (alarm türleri) için hazır tutar.
export { rma as _rma, trueRange as _trueRange }
