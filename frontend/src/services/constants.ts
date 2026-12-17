// SPDX-License-Identifier: Apache-2.0
import type { ExchangeId } from './types.ts'

// Ortak sabitler. Şartname 4. bölüm: yalnızca bu zaman dilimleri gösterilir.
export const TIMEFRAMES = ['1H', '2H', '3H', '4H', '7H', '12H', '1D', '1W', '1A'] as const
export type Timeframe = (typeof TIMEFRAMES)[number]

export const EXCHANGES = ['Coinbase', 'Binance', 'FX', 'FXCM', 'Dukascopy', 'Pyth'] as const
export type Exchange = (typeof EXCHANGES)[number]

export const CHART_TYPES = [
  'Candlestick',
  'Hollow Candles',
  'Heikin Ashi',
  'Line',
  'Area',
  'Bar',
] as const
export type ChartType = (typeof CHART_TYPES)[number]

// Başlangıç sembolleri (şartname 8. bölüm). Coinbase ve Binance sembolleri ayrı tanımlanır.
/** FX varsayılan izleme listeleri (parite sırası katalogla aynı). */
export const FX_MAJORS = ['EURUSD', 'GBPUSD', 'USDJPY', 'USDCHF', 'USDCAD', 'AUDUSD', 'NZDUSD'] as const
export const FX_MINORS = ['EURGBP', 'EURJPY', 'EURCHF', 'EURAUD', 'EURCAD', 'EURNZD', 'GBPJPY', 'GBPCHF', 'GBPCAD', 'GBPAUD', 'GBPNZD', 'AUDJPY', 'AUDCAD', 'AUDCHF', 'AUDNZD', 'CADJPY', 'CHFJPY', 'NZDJPY', 'NZDCAD', 'NZDCHF'] as const
export const FX_EXOTICS = ['USDTRY', 'EURTRY', 'USDZAR', 'USDMXN', 'USDSEK', 'USDNOK', 'USDSGD', 'USDHKD'] as const

export const PYTH_DEFAULTS = ['CRYPTO.BTCUSD', 'CRYPTO.ETHUSD', 'CRYPTO.SOLUSD', 'FX.EURUSD', 'FX.GBPUSD', 'FX.USDJPY', 'METAL.XAUUSD', 'METAL.XAGUSD'] as const
export const INITIAL_BASES = ['BTC', 'ETH', 'BNB', 'SOL', 'XRP', 'DOGE', 'ADA', 'AVAX', 'LINK', 'DOT'] as const

export function toExchangeSymbol(exchange: Exchange, base: string): string {
  // Coinbase: BTC-USD, Binance: BTCUSDT, FX: EURUSD (temel+karşı; FX'te "base" parite temelidir, ör. EUR)
  if (exchange === 'Pyth') return `CRYPTO.${base}USD`  // Pyth sembolü: GRUP.TEMELKARŞI (feed yoksa durumda açıkça bildirilir)
  if (isFxExchange(exchange)) return `${base}USD`
  return exchange === 'Coinbase' ? `${base}-USD` : `${base}USDT`
}

/** FX kaynakları: FX (OANDA/Tiingo), FXCM, Dukascopy. Veriler asla birleştirilmez; her kaynak ayrı borsa kimliğidir. */
export function isFxExchange(exchange: Exchange): boolean { return exchange === 'FX' || exchange === 'FXCM' || exchange === 'Dukascopy' }
export const EXCHANGE_LABEL: Record<Exchange, string> = { Coinbase: 'Coinbase', Binance: 'Binance', FX: 'FX · OANDA/Tiingo', FXCM: 'FX · FXCM', Dukascopy: 'FX · Dukascopy', Pyth: 'Pyth Network' }

export function exchangeId(exchange: Exchange): ExchangeId {
  return exchange === 'Coinbase' ? 'coinbase' : exchange === 'FX' ? 'fx' : exchange === 'FXCM' ? 'fxcm' : exchange === 'Dukascopy' ? 'dukascopy' : exchange === 'Pyth' ? 'pyth' : 'binance'
}

export const STORAGE_KEYS = {
  layout: 'bgd.layout.v1',
  prefs: 'bgd.prefs.v2',
  watchlist: 'bgd.watchlist.v1',
} as const
