// SPDX-License-Identifier: Apache-2.0
// Kaynak mum deposu: REST sayfaları ve canlı güncellemeler tek yerde birleşir; zaman dilimi türetilir.
import type { Candle } from '../services/types.ts'
import type { Timeframe } from '../services/constants.ts'
import { aggregateCandles, applySourceCandle, bucketStart } from './timeframes.ts'

export type LiveResult =
  | { kind: 'update'; candle: Candle } // grafiğin son mumu: yalnızca bu mum güncellenir
  | { kind: 'rebuild' } // geçmiş bir kaynak mum değişti: seri depodan yeniden kurulmalı

export class SourceStore {
  private map = new Map<number, Candle>()

  get size(): number {
    return this.map.size
  }

  clear(): void {
    this.map.clear()
  }

  /** Aynı zamanlı mum varsa yenisi geçerli olur (tekrarlar oluşmaz). */
  upsert(candles: Candle[]): void {
    for (const c of candles) this.map.set(c.time, { ...c })
  }

  get earliest(): number | undefined {
    let min: number | undefined
    for (const t of this.map.keys()) if (min === undefined || t < min) min = t
    return min
  }

  get latest(): number | undefined {
    let max: number | undefined
    for (const t of this.map.keys()) if (max === undefined || t > max) max = t
    return max
  }

  sorted(): Candle[] {
    return [...this.map.values()].sort((a, b) => a.time - b.time)
  }

  /**
   * Hedef zaman dilimine birleştirir. `dropLeadingPartial`: daha eski veri hâlâ çekilebiliyorsa,
   * ilk kova eksik kaynak mumlarla oluşmuş olabilir; yanlış open/hacim göstermemek için atılır.
   */
  aggregate(tf: Timeframe, dropLeadingPartial: boolean): Candle[] {
    const src = this.sorted()
    const out = aggregateCandles(src, tf)
    if (dropLeadingPartial && out.length > 0 && src.length > 0 && out[0].time < src[0].time) out.shift()
    return out
  }

  /**
   * Canlı kaynak mumu uygular. Yalnızca EN SON kaynak mum güncelleniyorsa artımlı (tek mum) güncelleme
   * döner; geçmiş bir mum değiştiyse (ör. kapanış düzeltmesi) yeniden kurma gerekir.
   * `agg`, mevcut birleştirilmiş seridir ve yerinde değiştirilir.
   */
  applyLive(incoming: Candle, tf: Timeframe, agg: Candle[]): LiveResult {
    const latest = this.latest
    const prevVolume = this.map.get(incoming.time)?.volume ?? 0
    this.map.set(incoming.time, { ...incoming })
    if (latest !== undefined && incoming.time < latest) return { kind: 'rebuild' }
    if (agg.length > 0 && bucketStart(incoming.time, tf) < agg[agg.length - 1].time) return { kind: 'rebuild' }
    const candle = applySourceCandle(agg, incoming, tf, prevVolume)
    return { kind: 'update', candle: { ...candle } }
  }
}
