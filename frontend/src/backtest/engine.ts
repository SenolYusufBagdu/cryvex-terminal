// SPDX-License-Identifier: Apache-2.0
// Backtest motoru (şartname H). YALNIZCA OHLC mumlarıyla simülasyon; tick verisi yoktur.
// Kurallar:
//  * Sinyal i. mumun KAPANIŞINDA yalnızca 0..i. mumlarla hesaplanır; emir (i+1). mumun AÇILIŞINDA dolar (look-ahead yok).
//  * SL/TP mum içinde High/Low ile denetlenir; aynı mumda ikisi de görülürse SL önce varsayılır (temkinli).
//  * Fiyat boşluğunda (gap) dolum açılış fiyatındadır (SL/TP seviyesinde değil) → imkânsız dolum yok.
//  * Maliyetler: komisyon, spread (yarısı her yönde aleyhe), slipaj (piyasa emri ve stop'ta aleyhe; hedefte yok).
//  * Henüz kapanmamış son mum kullanılmaz.
import type { BtConfig, BtResult, Candle, CostModel, DataIssue, EquityPoint, ExitReason, Metrics, Rules, Trade } from './types.ts'
import { compile, holds, maxPeriod, validateRules } from './rules.ts'
import { bucketEnd } from '../charts/timeframes.ts'
import type { Timeframe } from '../services/constants.ts'

export interface RunContext { tf: Timeframe; now: number }

export function validateConfig(cfg: BtConfig): string[] {
  const e: string[] = []
  if (!(cfg.capital > 0) || !Number.isFinite(cfg.capital)) e.push('Başlangıç sermayesi pozitif olmalı')
  if (!(cfg.sizing.value > 0) || !Number.isFinite(cfg.sizing.value)) e.push('Pozisyon büyüklüğü pozitif olmalı')
  if (cfg.sizing.mode === 'percent' && cfg.sizing.value > 100) e.push('Yüzde büyüklük en çok 100 olabilir (kaldıraç desteklenmez)')
  if (!(cfg.endTime > cfg.startTime)) e.push('Bitiş tarihi başlangıçtan sonra olmalı')
  const c = cfg.costs
  const nonNeg = (v: number, n: string) => { if (!(v >= 0) || !Number.isFinite(v)) e.push(`${n}: 0 veya pozitif olmalı`) }
  nonNeg(c.commissionPct, 'Komisyon'); nonNeg(c.kind === 'fx' ? c.spreadPips : c.spreadPct, 'Spread'); nonNeg(c.kind === 'fx' ? c.slippagePips : c.slippagePct, 'Slipaj')
  if (c.kind === 'fx' && !(c.pipSize > 0)) e.push('Pip büyüklüğü pozitif olmalı')
  for (const [v, n] of [[cfg.stopLossPct, 'Stop Loss'], [cfg.takeProfitPct, 'Take Profit']] as const) {
    if (v !== null && !(v > 0 && v < 100)) e.push(`${n}: boş veya 0-100 arası yüzde olmalı`)
  }
  return e
}

/** Varsayılan maliyet modelleri (kripto ve FX ayrı). Kullanıcı değiştirebilir; bunlar gerçek komisyon bilgisi değildir. */
export function defaultCosts(kind: 'crypto' | 'fx', symbol = ''): CostModel {
  if (kind === 'fx') return { kind: 'fx', commissionPct: 0, spreadPips: 1, slippagePips: 0.2, pipSize: pipSizeFor(symbol) }
  return { kind: 'crypto', commissionPct: 0.1, spreadPct: 0.02, slippagePct: 0.02 }
}
export function pipSizeFor(symbol: string): number { return /JPY$|HUF$/.test(symbol.replace(/[-_/]/g, '').toUpperCase()) ? 0.01 : 0.0001 }

const halfSpread = (c: CostModel, p: number) => (c.kind === 'fx' ? (c.spreadPips * c.pipSize) / 2 : (p * c.spreadPct) / 100 / 2)
const slip = (c: CostModel, p: number) => (c.kind === 'fx' ? c.slippagePips * c.pipSize : (p * c.slippagePct) / 100)

const WEEK_DAYS = [0, 6, 5] // Pazar, Cumartesi, Cuma (UTC) — FX hafta sonu kapanışı

/** Eksik/yetersiz veri tespiti. Hiçbir şey uydurulmaz; yalnızca raporlanır. */
export function assessData(candles: Candle[], tf: Timeframe, cfg: BtConfig, market: 'crypto' | 'fx', warmup: number, now: number = cfg.endTime): DataIssue[] {
  const issues: DataIssue[] = []
  const d = (t: number) => new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
  if (candles.length === 0) return [{ kind: 'empty', message: 'Seçilen sembol/zaman dilimi için kapanmış mum verisi yok.' }]
  const inRange = candles.filter((c) => c.time >= cfg.startTime && c.time < cfg.endTime)
  if (inRange.length === 0) return [{ kind: 'empty', message: `Seçilen tarih aralığında veri yok (eldeki veri: ${d(candles[0].time)} → ${d(candles[candles.length - 1].time)}).` }]
  const step = bucketEnd(inRange[0].time, tf) - inRange[0].time
  if (inRange[0].time > cfg.startTime + step) issues.push({ kind: 'late_start', message: `Veri istenen başlangıçtan sonra başlıyor: ilk mum ${d(inRange[0].time)} (istenen ${d(cfg.startTime)}). Aradaki dönem test edilmedi.` })
  const last = inRange[inRange.length - 1]
  if (last.time + 2 * step < Math.min(cfg.endTime, now)) {
    issues.push({ kind: 'early_end', message: `Veri istenen bitişten önce bitiyor: son mum ${d(last.time)}.` })
  }
  const before = candles.filter((c) => c.time < cfg.startTime).length
  if (warmup > 0 && before < warmup) issues.push({ kind: 'warmup', message: `Göstergelerin ısınması için başlangıçtan önce ${warmup} mum gerekir, ${before} var; ilk sinyaller gecikmeli başlayabilir.` })
  const gaps: string[] = []
  let gapCount = 0
  for (let i = 1; i < inRange.length; i++) {
    const prev = inRange[i - 1], cur = inRange[i]
    const expect = bucketEnd(prev.time, tf)
    if (cur.time <= expect) continue
    if (market === 'fx' && cur.time - expect <= 2.5 * 86400 && WEEK_DAYS.includes(Math.floor(prev.time / 86400 + 4) % 7)) continue
    gapCount++
    if (gaps.length < 5) gaps.push(`${d(expect)} → ${d(cur.time)}`)
  }
  if (gapCount > 0) issues.push({ kind: 'gap', message: `${gapCount} veri boşluğu (eksik mum) var; boşluklar doldurulmadı. İlk boşluklar: ${gaps.join('; ')}${gapCount > gaps.length ? ' …' : ''}` })
  return issues
}

const empty = (capital: number): Metrics => ({ netProfit: 0, grossProfit: 0, grossLoss: 0, winRate: null, profitFactor: null, maxDrawdown: 0, maxDrawdownPct: 0, totalTrades: 0, winners: 0, losers: 0, avgR: null, avgWin: null, avgLoss: null, expectancy: null, totalCosts: 0, finalEquity: capital })

export function computeMetrics(trades: Trade[], equity: EquityPoint[], capital: number): Metrics {
  const m = empty(capital)
  const win = trades.filter((t) => t.pnl > 0), lose = trades.filter((t) => t.pnl < 0)
  m.totalTrades = trades.length
  m.winners = win.length
  m.losers = lose.length
  m.grossProfit = win.reduce((s, t) => s + t.pnl, 0)
  m.grossLoss = lose.reduce((s, t) => s + t.pnl, 0)
  m.netProfit = trades.reduce((s, t) => s + t.pnl, 0)
  m.totalCosts = trades.reduce((s, t) => s + t.costs, 0)
  if (trades.length > 0) {
    m.winRate = (win.length / trades.length) * 100
    m.expectancy = m.netProfit / trades.length
  }
  m.profitFactor = m.grossLoss < 0 ? m.grossProfit / -m.grossLoss : null
  m.avgWin = win.length ? m.grossProfit / win.length : null
  m.avgLoss = lose.length ? m.grossLoss / lose.length : null
  const rs = trades.filter((t) => t.r !== null).map((t) => t.r as number)
  m.avgR = rs.length === trades.length && rs.length > 0 ? rs.reduce((s, x) => s + x, 0) / rs.length : null
  let peak = capital
  for (const p of equity) {
    if (p.equity > peak) peak = p.equity
    const dd = peak - p.equity
    if (dd > m.maxDrawdown) { m.maxDrawdown = dd; m.maxDrawdownPct = peak > 0 ? (dd / peak) * 100 : 0 }
  }
  m.finalEquity = equity.length ? equity[equity.length - 1].equity : capital
  return m
}

interface Pos { side: 'long' | 'short'; entryIdx: number; entryTime: number; entryPrice: number; qty: number; entryComm: number; sl: number | null; tp: number | null; risk: number | null }
type Pending = { kind: 'enter'; side: 'long' | 'short' } | { kind: 'exit'; reason: ExitReason; then?: 'long' | 'short' }

export function runBacktest(allCandles: Candle[], rules: Rules, cfg: BtConfig, ctx: RunContext): BtResult {
  const errs = [...validateConfig(cfg), ...validateRules(rules, cfg.allowLong, cfg.allowShort)]
  if (errs.length) throw new Error(errs.join('\n'))
  const market = cfg.costs.kind
  const issues: DataIssue[] = []
  let candles = allCandles
  const lastC = candles[candles.length - 1]
  if (lastC && bucketEnd(lastC.time, ctx.tf) > ctx.now) {
    candles = candles.slice(0, -1)
    issues.push({ kind: 'partial_last', message: 'Henüz kapanmamış son mum teste dahil edilmedi.' })
  }
  issues.push(...assessData(candles, ctx.tf, cfg, market, maxPeriod(rules), ctx.now))
  const none: BtResult = { trades: [], equity: [], metrics: empty(cfg.capital), issues, barsUsed: 0, firstBar: null, lastBar: null }
  if (issues.some((x) => x.kind === 'empty')) return none

  const c = cfg.costs
  const le = compile(rules.longEntry, candles), lx = compile(rules.longExit, candles)
  const se = compile(rules.shortEntry, candles), sx = compile(rules.shortExit, candles)
  const trades: Trade[] = []
  const equity: EquityPoint[] = []
  let cash = cfg.capital
  let pos: Pos | null = null
  let pending: Pending | null = null
  let firstBar: number | null = null, lastBar: number | null = null
  let used = 0

  const closePos = (i: number, base: number, reason: ExitReason, withSlip: boolean): void => {
    const p = pos!
    const k = candles[i]
    const adverse = halfSpread(c, base) + (withSlip ? slip(c, base) : 0)
    const fill = p.side === 'long' ? base - adverse : base + adverse
    const comm = (p.qty * fill * c.commissionPct) / 100
    const gross = p.side === 'long' ? p.qty * (fill - p.entryPrice) : p.qty * (p.entryPrice - fill)
    const pnl = gross - p.entryComm - comm
    cash += gross - comm
    trades.push({
      side: p.side, entryTime: p.entryTime, entryPrice: p.entryPrice, exitTime: reason === 'end_of_data' ? bucketEnd(k.time, ctx.tf) : k.time,
      exitPrice: fill, qty: p.qty, pnl, costs: p.entryComm + comm, pnlPct: (pnl / (p.qty * p.entryPrice)) * 100,
      r: p.risk && p.risk > 0 ? pnl / p.risk : null, reason, bars: i - p.entryIdx,
    })
    pos = null
  }
  const openPos = (i: number, side: 'long' | 'short'): void => {
    const o = candles[i].open
    const adverse = halfSpread(c, o) + slip(c, o)
    const fill = side === 'long' ? o + adverse : o - adverse
    const notional = Math.min(cfg.sizing.mode === 'percent' ? (cash * cfg.sizing.value) / 100 : cfg.sizing.value, cash)
    if (!(notional > 0) || !(fill > 0)) return
    const qty = notional / fill
    const comm = (qty * fill * c.commissionPct) / 100
    cash -= comm
    const sl = cfg.stopLossPct !== null ? (side === 'long' ? fill * (1 - cfg.stopLossPct / 100) : fill * (1 + cfg.stopLossPct / 100)) : null
    const tp = cfg.takeProfitPct !== null ? (side === 'long' ? fill * (1 + cfg.takeProfitPct / 100) : fill * (1 - cfg.takeProfitPct / 100)) : null
    pos = { side, entryIdx: i, entryTime: candles[i].time, entryPrice: fill, qty, entryComm: comm, sl, tp, risk: sl !== null ? Math.abs(fill - sl) * qty : null }
  }

  for (let i = 0; i < candles.length; i++) {
    const k = candles[i]
    if (k.time < cfg.startTime) continue
    if (k.time >= cfg.endTime) break
    if (firstBar === null) firstBar = k.time
    lastBar = k.time
    used++

    // 1) Önceki mumun kapanışında verilen emir bu mumun AÇILIŞINDA dolar
    if (pending) {
      const pd: Pending = pending
      pending = null
      if (pd.kind === 'exit' && pos) { closePos(i, k.open, pd.reason, true); if (pd.then) openPos(i, pd.then) }
      else if (pd.kind === 'enter' && !pos) openPos(i, pd.side)
    }
    // 2) Açık pozisyon için SL/TP (mum içi High/Low)
    if (pos) {
      const p: Pos = pos
      if (p.side === 'long') {
        if (p.sl !== null && k.low <= p.sl) closePos(i, Math.min(k.open, p.sl), 'stop', true)
        else if (p.tp !== null && k.high >= p.tp) closePos(i, Math.max(k.open, p.tp), 'target', false)
      } else {
        if (p.sl !== null && k.high >= p.sl) closePos(i, Math.max(k.open, p.sl), 'stop', true)
        else if (p.tp !== null && k.low <= p.tp) closePos(i, Math.min(k.open, p.tp), 'target', false)
      }
    }
    // 3) Kapanışta sinyal (yalnızca ≤i verisi)
    const isLast = i === candles.length - 1 || candles[i + 1].time >= cfg.endTime
    if (isLast) {
      if (pos) closePos(i, k.close, 'end_of_data', true)
    } else if (!pending) {
      const p = pos as Pos | null
      if (!p) {
        if (cfg.allowLong && holds(le, i)) pending = { kind: 'enter', side: 'long' }
        else if (cfg.allowShort && holds(se, i)) pending = { kind: 'enter', side: 'short' }
      } else if (p.side === 'long') {
        if (cfg.allowShort && holds(se, i)) pending = { kind: 'exit', reason: 'reverse', then: 'short' }
        else if (holds(lx, i)) pending = { kind: 'exit', reason: 'signal' }
      } else {
        if (cfg.allowLong && holds(le, i)) pending = { kind: 'exit', reason: 'reverse', then: 'long' }
        else if (holds(sx, i)) pending = { kind: 'exit', reason: 'signal' }
      }
    }
    // 4) Mum kapanışında özsermaye (gerçekleşmemiş kâr/zarar dahil)
    const q = pos as Pos | null
    const unreal = q ? (q.side === 'long' ? q.qty * (k.close - q.entryPrice) : q.qty * (q.entryPrice - k.close)) : 0
    equity.push({ time: k.time, equity: cash + unreal })
  }
  return { trades, equity, metrics: computeMetrics(trades, equity, cfg.capital), issues, barsUsed: used, firstBar, lastBar }
}

// ---- Dışa aktarma ----
export interface ExportMeta { symbol: string; exchange: string; timeframe: string; strategy: string; params: unknown; generatedAt: number }
const DISCLAIMER = 'Geçmiş OHLC mumları üzerinde simülasyondur; gerçek performansın garantisi değildir. Tick verisi kullanılmaz: mum içi hareket sırası bilinmez (SL ve TP aynı mumda görülürse SL önce varsayılır). Maliyetler kullanıcı varsayımlarıdır.'
export function resultToJson(r: BtResult, cfg: BtConfig, rules: Rules, meta: ExportMeta): string {
  return JSON.stringify({ disclaimer: DISCLAIMER, meta, config: cfg, rules, metrics: r.metrics, dataIssues: r.issues, trades: r.trades, equity: r.equity }, null, 2)
}
const iso = (t: number) => new Date(t * 1000).toISOString()
export function tradesToCsv(r: BtResult): string {
  const head = ['side', 'entry_time_utc', 'entry_price', 'exit_time_utc', 'exit_price', 'qty', 'pnl', 'costs', 'pnl_pct', 'r', 'exit_reason', 'bars']
  const rows = r.trades.map((t) => [t.side, iso(t.entryTime), t.entryPrice, iso(t.exitTime), t.exitPrice, t.qty, t.pnl, t.costs, t.pnlPct, t.r ?? '', t.reason, t.bars].join(','))
  return [head.join(','), ...rows].join('\n') + '\n'
}
export { DISCLAIMER }
