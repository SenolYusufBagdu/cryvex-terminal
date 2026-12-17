// SPDX-License-Identifier: Apache-2.0
// İndikatörlerin iç yardımcıları (arayüzde ayrı gösterge olarak sunulmaz).
// Kural: i. değer yalnızca 0..i. mumlara bağlıdır (repaint/look-ahead yok).
import type { Candle } from '../services/types.ts'

export type Series = (number | null)[]

export function sma(src: Series, n: number): Series {
  const out: Series = new Array(src.length).fill(null)
  for (let i = n - 1; i < src.length; i++) {
    let s = 0
    let ok = true
    for (let j = i - n + 1; j <= i; j++) {
      const v = src[j]
      if (v === null) { ok = false; break }
      s += v
    }
    if (ok) out[i] = s / n
  }
  return out
}

/** EMA: ilk n geçerli değerin SMA'sı ile tohumlanır, alfa = 2/(n+1). */
export function ema(src: Series, n: number): Series {
  const out: Series = new Array(src.length).fill(null)
  const k = 2 / (n + 1)
  let prev: number | null = null
  let count = 0
  let sum = 0
  for (let i = 0; i < src.length; i++) {
    const v = src[i]
    if (v === null) continue
    if (prev === null) {
      count++
      sum += v
      if (count === n) { prev = sum / n; out[i] = prev }
    } else {
      prev = v * k + prev * (1 - k)
      out[i] = prev
    }
  }
  return out
}

/** Wilder düzeltmesi (RMA): ilk n değerin SMA'sı ile tohumlanır, alfa = 1/n. */
export function rma(src: Series, n: number): Series {
  const out: Series = new Array(src.length).fill(null)
  let prev: number | null = null
  let count = 0
  let sum = 0
  for (let i = 0; i < src.length; i++) {
    const v = src[i]
    if (v === null) continue
    if (prev === null) {
      count++
      sum += v
      if (count === n) { prev = sum / n; out[i] = prev }
    } else {
      prev = (prev * (n - 1) + v) / n
      out[i] = prev
    }
  }
  return out
}

export function highest(src: Series, n: number): Series {
  const out: Series = new Array(src.length).fill(null)
  for (let i = n - 1; i < src.length; i++) {
    let m = -Infinity
    let ok = true
    for (let j = i - n + 1; j <= i; j++) {
      const v = src[j]
      if (v === null) { ok = false; break }
      if (v > m) m = v
    }
    if (ok) out[i] = m
  }
  return out
}

export function lowest(src: Series, n: number): Series {
  const out: Series = new Array(src.length).fill(null)
  for (let i = n - 1; i < src.length; i++) {
    let m = Infinity
    let ok = true
    for (let j = i - n + 1; j <= i; j++) {
      const v = src[j]
      if (v === null) { ok = false; break }
      if (v < m) m = v
    }
    if (ok) out[i] = m
  }
  return out
}

/** Popülasyon standart sapması (TradingView ta.stdev ile aynı). */
export function stdev(src: Series, n: number): Series {
  const mean = sma(src, n)
  const out: Series = new Array(src.length).fill(null)
  for (let i = n - 1; i < src.length; i++) {
    const m = mean[i]
    if (m === null) continue
    let s = 0
    for (let j = i - n + 1; j <= i; j++) s += ((src[j] as number) - m) ** 2
    out[i] = Math.sqrt(s / n)
  }
  return out
}

export function trueRange(c: Candle[]): number[] {
  return c.map((k, i) => (i === 0 ? k.high - k.low : Math.max(k.high - k.low, Math.abs(k.high - c[i - 1].close), Math.abs(k.low - c[i - 1].close))))
}

export function atr(c: Candle[], n: number): Series {
  return rma(trueRange(c), n)
}

// ---- Pine Script ta.ma(...) türleri (%R Trend Exhaustion yumuşatması) ----
// Not: HeWhoMustNotBeNamed/ta kütüphanesinin kaynağı elimizde yok; tanımlar Pine'ın standart ta.* işlevleridir.

/** Pine ta.ema: ilk geçerli değerle tohumlanır (SMA ile değil), alfa = 2/(n+1). */
export function emaPine(src: Series, n: number): Series {
  const out: Series = new Array(src.length).fill(null)
  const k = 2 / (n + 1)
  let prev: number | null = null
  for (let i = 0; i < src.length; i++) {
    const v = src[i]
    if (v === null) continue
    prev = prev === null ? v : k * v + (1 - k) * prev
    out[i] = prev
  }
  return out
}

export function wma(src: Series, n: number): Series {
  const out: Series = new Array(src.length).fill(null)
  const den = (n * (n + 1)) / 2
  for (let i = n - 1; i < src.length; i++) {
    let s = 0
    let ok = true
    for (let k = 0; k < n; k++) {
      const v = src[i - k]
      if (v === null) { ok = false; break }
      s += (n - k) * v
    }
    if (ok) out[i] = s / den
  }
  return out
}

export function hma(src: Series, n: number): Series {
  const half = wma(src, Math.max(1, Math.floor(n / 2)))
  const full = wma(src, n)
  const diff: Series = half.map((v, i) => (v === null || full[i] === null ? null : 2 * v - (full[i] as number)))
  return wma(diff, Math.max(1, Math.floor(Math.sqrt(n))))
}

export function vwma(src: Series, vol: number[], n: number): Series {
  const pv = sma(src.map((v, i) => (v === null ? null : v * vol[i])), n)
  const vv = sma(vol, n)
  return pv.map((v, i) => (v === null || vv[i] === null || vv[i] === 0 ? null : v / (vv[i] as number)))
}

/** Pine ta.swma: ağırlıklar 1,2,2,1 (en yeni bar ağırlığı 1). */
export function swma(src: Series): Series {
  return src.map((_, i) => {
    if (i < 3) return null
    const a = [src[i - 3], src[i - 2], src[i - 1], src[i]]
    if (a.some((v) => v === null)) return null
    return ((a[0] as number) + 2 * (a[1] as number) + 2 * (a[2] as number) + (a[3] as number)) / 6
  })
}

export function highlow(src: Series, n: number): Series {
  const h = highest(src, n)
  const l = lowest(src, n)
  return h.map((v, i) => (v === null || l[i] === null ? null : (v + (l[i] as number)) / 2))
}

/** Pine ta.linreg(src, n, 0): pencerenin en küçük kareler doğrusunun son bardaki değeri. */
export function linreg(src: Series, n: number): Series {
  const out: Series = new Array(src.length).fill(null)
  for (let i = n - 1; i < src.length; i++) {
    let sx = 0, sy = 0, sxy = 0, sxx = 0
    let ok = true
    for (let k = 0; k < n; k++) {
      const y = src[i - n + 1 + k]
      if (y === null) { ok = false; break }
      sx += k; sy += y; sxy += k * y; sxx += k * k
    }
    if (!ok) continue
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx)
    const intercept = (sy - slope * sx) / n
    out[i] = intercept + slope * (n - 1)
  }
  return out
}

export function median(src: Series, n: number): Series {
  const out: Series = new Array(src.length).fill(null)
  for (let i = n - 1; i < src.length; i++) {
    const w = src.slice(i - n + 1, i + 1)
    if (w.some((v) => v === null)) continue
    const s = (w as number[]).slice().sort((a, b) => a - b)
    out[i] = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2
  }
  return out
}

export function mom(src: Series, n: number): Series {
  return src.map((v, i) => (i < n || v === null || src[i - n] === null ? null : v - (src[i - n] as number)))
}

/** Pine ta.percentrank: önceki n değerden, şimdikine eşit veya küçük olanların yüzdesi. */
export function percentrank(src: Series, n: number): Series {
  const out: Series = new Array(src.length).fill(null)
  for (let i = n; i < src.length; i++) {
    const v = src[i]
    if (v === null) continue
    let cnt = 0
    let ok = true
    for (let k = i - n; k < i; k++) {
      const p = src[k]
      if (p === null) { ok = false; break }
      if (p <= v) cnt++
    }
    if (ok) out[i] = (100 * cnt) / n
  }
  return out
}

export const SMOOTH_TYPES = ['sma', 'ema', 'hma', 'rma', 'wma', 'vwma', 'swma', 'highlow', 'linreg', 'median', 'mom', 'percentrank'] as const

export function maByType(src: Series, type: string, n: number, vol: number[]): Series {
  switch (type) {
    case 'sma': return sma(src, n)
    case 'ema': return emaPine(src, n)
    case 'hma': return hma(src, n)
    case 'rma': return rma(src, n)
    case 'wma': return wma(src, n)
    case 'vwma': return vwma(src, vol, n)
    case 'swma': return swma(src)
    case 'highlow': return highlow(src, n)
    case 'linreg': return linreg(src, n)
    case 'median': return median(src, n)
    case 'mom': return mom(src, n)
    case 'percentrank': return percentrank(src, n)
    default: throw new Error(`Bilinmeyen yumuşatma türü: ${type}`)
  }
}
