// SPDX-License-Identifier: Apache-2.0
// Backtest orkestrasyonu: veriyi sayfalayarak yükler, hedef zaman dilimine birleştirir, motoru çalıştırır.
import type { Candle } from '../services/types.ts'
import type { Timeframe } from '../services/constants.ts'
import type { BtConfig, BtResult, DataIssue, Rules } from './types.ts'
import { loadSource, prepareCandles } from './data.ts'
import { runBacktest } from './engine.ts'
import { maxPeriod } from './rules.ts'
import { TIMEFRAME_SPECS } from '../charts/timeframes.ts'

export const MAX_PAGES = 80 // 1h kaynakta ≈ 9 yıl

export interface BtRun { result: BtResult; candles: number; pages: number }

export async function executeBacktest(
  fetchPage: (end?: number) => Promise<Candle[]>,
  tf: Timeframe, rules: Rules, cfg: BtConfig, now: number,
  signal?: AbortSignal, onProgress?: (pages: number, earliest: number | null) => void,
): Promise<BtRun> {
  const spec = TIMEFRAME_SPECS[tf]
  const tfSec = spec.seconds ?? 31 * 86400
  const warm = Math.max(maxPeriod(rules) * 3, 50) // gösterge ısınması için başlangıçtan önceki mum payı
  const wantFrom = cfg.startTime - warm * tfSec
  const src = await loadSource(fetchPage, wantFrom, MAX_PAGES, signal, onProgress)
  const candles = prepareCandles(src.candles, tf, src.exhausted)
  const result = runBacktest(candles, rules, cfg, { tf, now })
  const extra: DataIssue[] = []
  if (src.capped) extra.push({ kind: 'cap', message: `Veri sayfa sınırında (${MAX_PAGES}) durdu; istenen başlangıca kadar geri inilemedi.` })
  if (src.exhausted && candles.length > 0 && candles[0].time > cfg.startTime && !result.issues.some((x) => x.kind === 'late_start')) {
    extra.push({ kind: 'late_start', message: `Sağlayıcı daha eski veri sunmuyor: ilk mum ${new Date(candles[0].time * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC.` })
  }
  result.issues.push(...extra)
  return { result, candles: candles.length, pages: src.pages }
}
