// SPDX-License-Identifier: Apache-2.0
// Backtest veri yükleme: kaynak mumları (1h/1g) geriye doğru sayfalayarak çeker; eksik/sınırlı veri raporlanır.
import type { Candle } from '../services/types.ts'
import type { Timeframe } from '../services/constants.ts'
import { aggregateCandles, TIMEFRAME_SPECS } from '../charts/timeframes.ts'

export const PAGE_LIMIT = 1000

export interface LoadResult { candles: Candle[]; exhausted: boolean; capped: boolean; pages: number }

/**
 * `fetchPage(end)`: `end`'ten ÖNCEKİ en fazla PAGE_LIMIT mumu (artan sıralı) döndürür; end yoksa en yeniler.
 * `wantFrom` (UTC sn) kadar geriye inene, veri bitene veya `maxPages` dolana dek devam eder.
 */
export async function loadSource(fetchPage: (end?: number) => Promise<Candle[]>, wantFrom: number, maxPages: number, signal?: AbortSignal, onPage?: (pages: number, earliest: number | null) => void): Promise<LoadResult> {
  const map = new Map<number, Candle>()
  let end: number | undefined
  let pages = 0
  let exhausted = false
  let capped = false
  for (;;) {
    if (signal?.aborted) throw new DOMException('abort', 'AbortError')
    const rows = await fetchPage(end)
    pages++
    for (const r of rows) map.set(r.time, r)
    let earliest: number | null = null
    for (const t of map.keys()) if (earliest === null || t < earliest) earliest = t
    onPage?.(pages, earliest)
    if (rows.length < PAGE_LIMIT) { exhausted = true; break }
    if (earliest !== null && earliest <= wantFrom) break
    if (pages >= maxPages) { capped = true; break }
    const first = rows[0].time
    if (end !== undefined && first >= end) { exhausted = true; break } // ilerleme yok: sonsuz döngüyü önle
    end = first
  }
  return { candles: [...map.values()].sort((a, b) => a.time - b.time), exhausted, capped, pages }
}

/** Kaynak mumlarını hedef zaman dilimine birleştirir; kaynağın eksik başlangıç kovası (veri bitmediyse) atılır. */
export function prepareCandles(src: Candle[], tf: Timeframe, exhausted: boolean): Candle[] {
  const agg = aggregateCandles(src, tf)
  if (!exhausted && agg.length > 0 && src.length > 0 && agg[0].time < src[0].time) agg.shift()
  return agg
}
export const sourceInterval = (tf: Timeframe): '1h' | '1d' => (TIMEFRAME_SPECS[tf].source === '1H' ? '1h' : '1d')
