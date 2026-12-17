// SPDX-License-Identifier: Apache-2.0
import type { ChartType, Exchange, Timeframe } from './constants.ts'

/** Seçili borsa/sembol/zaman dilimi/grafik türü. Renkler ve tema artık tema deposundadır (theme/store.ts). */
export interface Prefs {
  exchange: Exchange
  /** Borsanın kendi yazımı: BTCUSDT (Binance), BTC-USD (Coinbase) */
  symbol: string
  base: string
  timeframe: Timeframe
  chartType: ChartType
}

export const DEFAULT_PREFS: Prefs = {
  exchange: 'Binance',
  symbol: 'BTCUSDT',
  base: 'BTC',
  timeframe: '1D',
  chartType: 'Candlestick',
}
