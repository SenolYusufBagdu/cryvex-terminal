// SPDX-License-Identifier: Apache-2.0
// Grafik türü dönüşümleri (saf fonksiyonlar).
import type { Candle } from '../services/types'

export interface OHLC {
  time: number
  open: number
  high: number
  low: number
  close: number
}

/** Heikin Ashi: haClose=(O+H+L+C)/4, haOpen=önceki (haOpen+haClose)/2, ilk mumda (O+C)/2. */
export function heikinAshi(candles: Candle[]): OHLC[] {
  const out: OHLC[] = []
  for (const c of candles) {
    out.push(nextHeikinAshi(out[out.length - 1], c))
  }
  return out
}

/** Tek mum için bir sonraki HA değeri. `prev` bir önceki HA mumudur (yoksa undefined). */
export function nextHeikinAshi(prev: OHLC | undefined, c: Candle): OHLC {
  const close = (c.open + c.high + c.low + c.close) / 4
  const open = prev ? (prev.open + prev.close) / 2 : (c.open + c.close) / 2
  return {
    time: c.time,
    open,
    high: Math.max(c.high, open, close),
    low: Math.min(c.low, open, close),
    close,
  }
}

export interface ValuePoint {
  time: number
  value: number
}

export function toLinePoints(candles: Candle[]): ValuePoint[] {
  return candles.map((c) => ({ time: c.time, value: c.close }))
}

export function toOhlc(c: Candle): OHLC {
  return { time: c.time, open: c.open, high: c.high, low: c.low, close: c.close }
}
