// SPDX-License-Identifier: Apache-2.0
// Backtest tipleri (şartname H). Yalnızca OHLC mumlarıyla simülasyon; gerçek emir yok.
import type { Candle } from '../services/types.ts'

export type CompareOp = 'gt' | 'lt' | 'crosses_above' | 'crosses_below'
export type Operand =
  | { t: 'price'; f: 'open' | 'high' | 'low' | 'close' }
  | { t: 'sma' | 'ema' | 'rsi'; n: number }
  | { t: 'const'; v: number }
export interface Condition { left: Operand; op: CompareOp; right: Operand }
/** Her liste kendi içinde VE ile birleşir; boş liste = koşul yok. */
export interface Rules { longEntry: Condition[]; longExit: Condition[]; shortEntry: Condition[]; shortExit: Condition[] }

export type CostKind = 'crypto' | 'fx'
export interface CryptoCosts { kind: 'crypto'; commissionPct: number; spreadPct: number; slippagePct: number }
export interface FxCosts { kind: 'fx'; commissionPct: number; spreadPips: number; slippagePips: number; pipSize: number }
export type CostModel = CryptoCosts | FxCosts

export interface BtConfig {
  startTime: number // UTC sn, dahil
  endTime: number // UTC sn, hariç
  capital: number
  sizing: { mode: 'percent' | 'fixed'; value: number } // percent: özsermayenin %'si (kaldıraçsız); fixed: sabit nominal
  costs: CostModel
  allowLong: boolean
  allowShort: boolean
  stopLossPct: number | null
  takeProfitPct: number | null
}

export type ExitReason = 'signal' | 'reverse' | 'stop' | 'target' | 'end_of_data'
export interface Trade {
  side: 'long' | 'short'
  entryTime: number
  entryPrice: number
  exitTime: number
  exitPrice: number
  qty: number
  pnl: number // maliyetler dahil net
  costs: number // komisyon (spread/slipaj fiyata işlendi)
  pnlPct: number // nominal üzerinden
  r: number | null // SL yoksa null
  reason: ExitReason
  bars: number
}
export interface EquityPoint { time: number; equity: number }

export interface Metrics {
  netProfit: number
  grossProfit: number
  grossLoss: number
  winRate: number | null
  profitFactor: number | null
  maxDrawdown: number
  maxDrawdownPct: number
  totalTrades: number
  winners: number
  losers: number
  avgR: number | null
  avgWin: number | null
  avgLoss: number | null
  expectancy: number | null
  totalCosts: number
  finalEquity: number
}

export interface DataIssue { kind: 'late_start' | 'early_end' | 'gap' | 'warmup' | 'partial_last' | 'cap' | 'empty'; message: string }

export interface BtResult {
  trades: Trade[]
  equity: EquityPoint[]
  metrics: Metrics
  issues: DataIssue[]
  barsUsed: number
  firstBar: number | null
  lastBar: number | null
}
export type { Candle }
