// SPDX-License-Identifier: Apache-2.0
/** Tek bir OHLCV mumu. `time` UTC epoch saniyesi, mumun AÇILIŞ zamanıdır. */
export interface Candle {
  time: number
  open: number
  high: number
  low: number
  close: number
  volume: number
}

export type ExchangeId = 'binance' | 'coinbase' | 'fx' | 'fxcm' | 'dukascopy' | 'pyth'
/** Backend'in kaynak aralıkları; diğer zaman dilimleri istemcide bunlardan birleştirilir. */
export type SourceInterval = '1h' | '1d'

export interface Ticker {
  exchange: ExchangeId
  symbol: string
  price: number
  open_24h: number | null
  change_pct: number | null
  /** Temel varlık cinsinden 24 saatlik hacim */
  volume_24h: number | null
  /** En iyi alış/satış; borsa bildirmiyorsa null (asla türetilmez) */
  bid?: number | null
  ask?: number | null
  /** epoch ms */
  time: number
}

export interface SymbolInfo {
  exchange: ExchangeId
  symbol: string
  base: string
  quote: string
  price_precision: number | null
  /** Yalnızca FX (diğerlerinde yok/null): enstrüman özellikleri */
  asset_class?: string | null
  category?: 'major' | 'minor' | 'exotic' | null
  pip_size?: number | null
  pip_precision?: number | null
  tick_size?: number | null
  session?: string | null
  provider?: string | null
}

export interface FxStatus {
  provider: string | null
  mode: 'poll' | 'ws' | null
  enabled: boolean
  reason: string | null
  env: string
  license_status: 'personal-dev' | 'acknowledged' | 'blocked' | 'none'
  license_note: string
}

export interface PythExtra {
  has_key: boolean; has_history_key: boolean; hermes_url: string; history_url: string; channel: string
  feeds: number; groups: Record<string, number>; skipped_long: number; duplicates: number
  last_poll_ts: number | null; last_publish_ts: number | null; freshness_s: number | null; last_error: string | null
  history: string; candle_source: string; features: string[]; prices: Record<string, { price: number; publish_time: number; age_s: number }>
}
export type PythStatus = FxStatus & PythExtra

export interface TickersResult {
  tickers: Ticker[]
  errors: Record<string, string>
}

export type StreamState = 'connecting' | 'connected' | 'reconnecting' | 'idle'

export interface SubKey {
  exchange: ExchangeId
  kind: 'candles' | 'ticker' | 'quote'
  symbol: string
  interval?: SourceInterval
}

export type ServerMsg =
  | { type: 'candle'; exchange: ExchangeId; symbol: string; interval: SourceInterval; closed: boolean; candle: Candle }
  | ({ type: 'ticker' } & Ticker)
  | ({ type: 'quote' } & Quote)
  | { type: 'status'; exchange: ExchangeId; state: StreamState; detail: string | null; attempt: number; resync: boolean }
  | { type: 'error'; exchange?: ExchangeId; message: string }
  | { type: 'alert'; entry: import('../alerts/types.ts').HistoryDto; notify_desktop: boolean; notify_sound?: boolean; late: boolean }
  | { type: 'alert_delivery'; id: number; telegram: 'sent' | 'failed' | 'disabled' | 'unconfigured'; error: string | null }
  /** Yalnızca istemcide üretilir: arayüz-backend bağlantısı koptuktan sonra yeniden kurulduğunda. */
  | { type: 'resync' }

/** Gerçek en iyi alış/satış (Best Bid/Ask) — son işlem fiyatından türetilmez. */
export interface Quote {
  exchange: ExchangeId
  symbol: string
  bid: number
  ask: number
  bid_size: number | null
  ask_size: number | null
  /** epoch ms */
  time: number
}

export interface ProviderField { name: string; label: string; secret: boolean; required: boolean; set?: boolean; value?: string | null; choices?: string[] }
export interface ProviderLicense { personal: string; open_source: string; commercial: string; redistribution: string; verified: string; url: string | null }
export interface ProviderInfo {
  id: 'oanda' | 'tiingo' | 'fxcm' | 'dukascopy' | 'pyth'; label: string; adapter: 'fx' | 'fxcm' | 'dukascopy' | 'pyth'
  fields: ProviderField[]; license: ProviderLicense; setup: string; configured: boolean; selected: boolean | null; active: boolean
  status: (FxStatus & Partial<PythExtra>) | null; secret_storage: 'keyring' | 'file'
}
export interface ProviderTest { ok: boolean; detail: string; price?: number; time_ms?: number; latency_ms?: number; provider?: string }

export type ConnState = 'connected' | 'connecting' | 'disconnected' | 'reconnecting' | 'auth_error' | 'rate_limited' | 'stale'

export interface ConnectionInfo {
  name: string
  state: ConnState
  detail: string | null
  configured: boolean
  last_success_time: number | null
  last_price_time: number | null
  latency_ms: number | null
  latency_avg_ms: number | null
  subscriptions: number
  error: string | null
  error_time: number | null
  reconnect: { state: string | null; attempt: number; detail: string | null; count: number; last_time: number | null }
  stream_state: string | null
}

export interface CachedCandles {
  source: 'cache'
  exchange: string
  symbol: string
  interval: SourceInterval
  candles: Candle[]
  updated_at: number | null
  age_seconds: number | null
}
