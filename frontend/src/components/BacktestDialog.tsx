// SPDX-License-Identifier: Apache-2.0
// Backtest penceresi (şartname H). Yalnızca geçmiş OHLC mumlarıyla simülasyon; gerçek emir/otomatik işlem yoktur.
import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../services/api.ts'
import type { ExchangeId } from '../services/types.ts'
import { TIMEFRAMES, type Timeframe, isFxExchange, type Exchange } from '../services/constants.ts'
import { formatPct, formatPrice } from '../services/format.ts'
import type { BtConfig, Condition, CompareOp, CostModel, Operand, Rules } from '../backtest/types.ts'
import { DEFAULT_PARAMS, PRESET_INFO, presetRules, validateParams, validateRules, type PresetId, type PresetParams } from '../backtest/rules.ts'
import { DISCLAIMER, defaultCosts, resultToJson, tradesToCsv, validateConfig } from '../backtest/engine.ts'
import { executeBacktest, type BtRun } from '../backtest/run.ts'
import { sourceInterval } from '../backtest/data.ts'
import { saveText } from '../backtest/exportFile.ts'

const KEY = 'bgd.backtest.v1'
const DAY = 86400
const dstr = (t: number) => new Date(t * 1000).toISOString().slice(0, 10)
const parseDay = (s: string) => Math.floor(Date.parse(s + 'T00:00:00Z') / 1000)

interface Form {
  preset: PresetId; params: PresetParams; custom: Rules
  tf: Timeframe; start: string; end: string; capital: number
  sizeMode: 'percent' | 'fixed'; sizeValue: number
  crypto: { commissionPct: number; spreadPct: number; slippagePct: number }
  fx: { commissionPct: number; spreadPips: number; slippagePips: number }
  allowLong: boolean; allowShort: boolean; sl: string; tp: string
}
const EMPTY_RULES: Rules = { longEntry: [], longExit: [], shortEntry: [], shortExit: [] }
const defaultStart = (tf: Timeframe, end: number) => dstr(end - ({ '1H': 120, '2H': 240, '3H': 360, '4H': 480, '7H': 720, '12H': 900, '1D': 1095, '1W': 1825, '1A': 1825 }[tf]) * DAY)

function initial(tf: Timeframe): Form {
  const end = Math.floor(Date.now() / 1000)
  const c = defaultCosts('crypto'), f = defaultCosts('fx')
  const base: Form = {
    preset: 'ma_cross', params: { ...DEFAULT_PARAMS }, custom: JSON.parse(JSON.stringify(EMPTY_RULES)),
    tf, start: defaultStart(tf, end), end: dstr(end), capital: 10000, sizeMode: 'percent', sizeValue: 100,
    crypto: { commissionPct: (c as { commissionPct: number }).commissionPct, spreadPct: (c as { spreadPct: number }).spreadPct, slippagePct: (c as { slippagePct: number }).slippagePct },
    fx: { commissionPct: 0, spreadPips: (f as { spreadPips: number }).spreadPips, slippagePips: (f as { slippagePips: number }).slippagePips },
    allowLong: true, allowShort: false, sl: '', tp: '',
  }
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const s = JSON.parse(raw) as Partial<Form>
      // tarihler ve zaman dilimi her açılışta güncel/gelen değerle başlar; strateji/maliyet ayarları korunur
      return { ...base, ...s, tf, start: base.start, end: base.end, params: { ...base.params, ...(s.params ?? {}) }, custom: { ...base.custom, ...(s.custom ?? {}) }, crypto: { ...base.crypto, ...(s.crypto ?? {}) }, fx: { ...base.fx, ...(s.fx ?? {}) } }
    }
  } catch { /* bozuk kayıt: varsayılan */ }
  return base
}

const OPERAND_KINDS = [
  ['price:close', 'Kapanış'], ['price:open', 'Açılış'], ['price:high', 'Yüksek'], ['price:low', 'Düşük'],
  ['sma', 'SMA'], ['ema', 'EMA'], ['rsi', 'RSI'], ['const', 'Sayı'],
] as const
const kindOf = (o: Operand) => (o.t === 'price' ? `price:${o.f}` : o.t)
const OPS: [CompareOp, string][] = [['gt', '>'], ['lt', '<'], ['crosses_above', 'yukarı keser'], ['crosses_below', 'aşağı keser']]
function withKind(o: Operand, k: string): Operand {
  if (k.startsWith('price:')) return { t: 'price', f: k.slice(6) as 'close' }
  if (k === 'const') return { t: 'const', v: o.t === 'const' ? o.v : 0 }
  return { t: k as 'sma', n: 'n' in o ? o.n : 14 }
}

function OperandEdit({ o, onChange, label }: { o: Operand; onChange: (o: Operand) => void; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <select aria-label={`${label} türü`} value={kindOf(o)} onChange={(e) => onChange(withKind(o, e.target.value))} className="rounded border border-bgd-border bg-bgd-bg px-1 py-0.5">
        {OPERAND_KINDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
      </select>
      {'n' in o && <input aria-label={`${label} periyot`} type="number" min={1} max={500} value={o.n} onChange={(e) => onChange({ ...o, n: Number(e.target.value) })} className="w-14 rounded border border-bgd-border bg-bgd-bg px-1 py-0.5" />}
      {o.t === 'const' && <input aria-label={`${label} sayı`} type="number" step="any" value={o.v} onChange={(e) => onChange({ t: 'const', v: Number(e.target.value) })} className="w-20 rounded border border-bgd-border bg-bgd-bg px-1 py-0.5" />}
    </span>
  )
}

const RULE_NAMES: [keyof Rules, string][] = [['longEntry', 'Long giriş (hepsi doğruysa)'], ['longExit', 'Long çıkış'], ['shortEntry', 'Short giriş'], ['shortExit', 'Short çıkış']]
function RulesEditor({ rules, onChange }: { rules: Rules; onChange: (r: Rules) => void }) {
  const set = (k: keyof Rules, list: Condition[]) => onChange({ ...rules, [k]: list })
  return (
    <div className="space-y-2" data-testid="bt-custom">
      {RULE_NAMES.map(([k, name]) => (
        <div key={k} className="rounded border border-bgd-border p-2">
          <div className="mb-1 flex items-center justify-between"><span className="font-semibold">{name}</span>
            <button type="button" onClick={() => set(k, [...rules[k], { left: { t: 'price', f: 'close' }, op: 'crosses_above', right: { t: 'sma', n: 20 } }])} className="rounded border border-bgd-border px-1.5 py-0.5 hover:bg-bgd-raised" aria-label={`${name} koşul ekle`}>+ Koşul</button></div>
          {rules[k].length === 0 && <div className="text-bgd-muted">Koşul yok</div>}
          {rules[k].map((c, i) => (
            <div key={i} className="mb-1 flex flex-wrap items-center gap-1">
              <OperandEdit o={c.left} label={`${name} ${i + 1} sol`} onChange={(o) => set(k, rules[k].map((x, j) => (j === i ? { ...x, left: o } : x)))} />
              <select aria-label={`${name} ${i + 1} işlem`} value={c.op} onChange={(e) => set(k, rules[k].map((x, j) => (j === i ? { ...x, op: e.target.value as CompareOp } : x)))} className="rounded border border-bgd-border bg-bgd-bg px-1 py-0.5">{OPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              <OperandEdit o={c.right} label={`${name} ${i + 1} sağ`} onChange={(o) => set(k, rules[k].map((x, j) => (j === i ? { ...x, right: o } : x)))} />
              <button type="button" aria-label={`${name} ${i + 1}. koşulu sil`} onClick={() => set(k, rules[k].filter((_, j) => j !== i))} className="px-1 text-bgd-muted hover:text-bgd-text">✕</button>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

function EquityChart({ points, capital }: { points: { time: number; equity: number }[]; capital: number }) {
  const W = 560, H = 160, P = 4
  if (points.length < 2) return <div className="py-6 text-center text-bgd-muted">Özsermaye eğrisi için yeterli mum yok.</div>
  const ys = points.map((p) => p.equity)
  const lo = Math.min(capital, ...ys), hi = Math.max(capital, ...ys), span = hi - lo || 1
  const x = (i: number) => P + (i / (points.length - 1)) * (W - 2 * P)
  const y = (v: number) => H - P - ((v - lo) / span) * (H - 2 * P)
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.equity).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-40 w-full rounded border border-bgd-border bg-bgd-bg" role="img" aria-label="Özsermaye eğrisi" data-testid="bt-equity">
      <line x1={P} x2={W - P} y1={y(capital)} y2={y(capital)} stroke="currentColor" strokeOpacity={0.3} strokeDasharray="4 3" />
      <path d={d} fill="none" stroke="rgb(var(--bgd-accent))" strokeWidth={1.5} />
      <text x={W - P} y={10} textAnchor="end" fontSize={10} fill="currentColor" opacity={0.7}>{formatPrice(hi, 2)}</text>
      <text x={W - P} y={H - 6} textAnchor="end" fontSize={10} fill="currentColor" opacity={0.7}>{formatPrice(lo, 2)}</text>
    </svg>
  )
}

const ex = (n: number | null, d = 2) => (n === null ? '—' : n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }))
const ts = (t: number) => new Date(t * 1000).toISOString().slice(0, 16).replace('T', ' ')
const REASON: Record<string, string> = { signal: 'Sinyal', reverse: 'Ters sinyal', stop: 'Stop Loss', target: 'Take Profit', end_of_data: 'Veri sonu' }
const MAX_ROWS = 500

export function BacktestDialog({ open, onClose, exchange, exchangeLabel, symbol, timeframe, precision }: { open: boolean; onClose: () => void; exchange: ExchangeId; exchangeLabel: Exchange; symbol: string; timeframe: Timeframe; precision?: number | null }) {
  const [f, setF] = useState<Form>(() => initial(timeframe))
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState('')
  const [errs, setErrs] = useState<string[]>([])
  const [run, setRun] = useState<BtRun | null>(null)
  const [cfgUsed, setCfgUsed] = useState<{ cfg: BtConfig; rules: Rules } | null>(null)
  const [note, setNote] = useState('')
  const ctrl = useRef<AbortController | null>(null)
  const closeRef = useRef(onClose); closeRef.current = onClose
  const fx = isFxExchange(exchangeLabel)

  useEffect(() => { if (open) setF((s) => ({ ...s, tf: timeframe })) }, [open, timeframe])
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open])
  useEffect(() => { setRun(null); setCfgUsed(null); setErrs([]); setNote('') }, [symbol, exchange])
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(f)) } catch { /* yerel depo yok */ } }, [f])
  useEffect(() => () => ctrl.current?.abort(), [])

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((s) => ({ ...s, [k]: v }))
  const rules = useMemo<Rules>(() => (f.preset === 'custom' ? f.custom : presetRules(f.preset, f.params)), [f.preset, f.params, f.custom])

  const build = (): { cfg: BtConfig; errors: string[] } => {
    const costs: CostModel = fx
      ? { kind: 'fx', commissionPct: f.fx.commissionPct, spreadPips: f.fx.spreadPips, slippagePips: f.fx.slippagePips, pipSize: (defaultCosts('fx', symbol) as { pipSize: number }).pipSize }
      : { kind: 'crypto', ...f.crypto }
    const s = parseDay(f.start), e = parseDay(f.end)
    const num = (v: string) => (v.trim() === '' ? null : Number(v))
    const cfg: BtConfig = { startTime: s, endTime: e + DAY, capital: f.capital, sizing: { mode: f.sizeMode, value: f.sizeValue }, costs, allowLong: f.allowLong, allowShort: f.allowShort, stopLossPct: num(f.sl), takeProfitPct: num(f.tp) }
    const errors: string[] = []
    if (!Number.isFinite(s) || !Number.isFinite(e)) errors.push('Başlangıç/bitiş tarihi geçersiz')
    for (const v of [cfg.stopLossPct, cfg.takeProfitPct]) if (v !== null && !Number.isFinite(v)) errors.push('Stop Loss / Take Profit sayı olmalı')
    if (!errors.length) {
      errors.push(...validateConfig(cfg))
      if (f.preset !== 'custom') errors.push(...validateParams(f.preset, f.params))
      errors.push(...validateRules(rules, f.allowLong, f.allowShort))
    }
    return { cfg, errors: [...new Set(errors)] }
  }

  const start = async () => {
    const { cfg, errors } = build()
    setErrs(errors); setNote(''); setRun(null)
    if (errors.length) return
    const c = new AbortController(); ctrl.current = c
    setRunning(true); setProgress('Veri yükleniyor…')
    try {
      const itv = sourceInterval(f.tf)
      const r = await executeBacktest((end) => api.candles(exchange, symbol, itv, 1000, end, c.signal), f.tf, rules, cfg, Math.floor(Date.now() / 1000), c.signal, (p, e) => setProgress(`Veri yükleniyor… sayfa ${p}${e ? ` (en eski: ${ts(e)} UTC)` : ''}`))
      setRun(r); setCfgUsed({ cfg, rules })
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setErrs([e instanceof Error ? e.message : String(e)])
    } finally { setRunning(false); setProgress('') }
  }

  const meta = () => ({ symbol, exchange: exchangeLabel, timeframe: f.tf, strategy: f.preset, params: f.preset === 'custom' ? null : f.params, generatedAt: Math.floor(Date.now() / 1000) })
  const stamp = () => new Date().toISOString().slice(0, 10)
  const exportAs = async (kind: 'json' | 'csv') => {
    if (!run || !cfgUsed) return
    const text = kind === 'json' ? resultToJson(run.result, cfgUsed.cfg, cfgUsed.rules, meta()) : tradesToCsv(run.result)
    const r = await saveText(text, `BGD_backtest_${symbol}_${f.tf}_${stamp()}.${kind}`, kind)
    setNote(r === 'cancelled' ? '' : r === 'saved' ? 'Dosya kaydedildi.' : 'Dosya indirildi.')
  }

  if (!open) return null
  const m = run?.result.metrics
  const pf = (n: number | null) => formatPrice(n ?? 0, precision)
  const inp = 'rounded border border-bgd-border bg-bgd-bg px-1 py-0.5'
  const num = (label: string, v: number, on: (n: number) => void, w = 'w-20', step: string | number = 'any') => (
    <label className="flex items-center gap-1">{label}<input aria-label={label} type="number" step={step} value={v} onChange={(e) => on(Number(e.target.value))} className={`${w} ${inp}`} /></label>
  )
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 py-6" onMouseDown={onClose}>
      <div role="dialog" aria-label="Backtest" className="w-[900px] max-w-[96vw] rounded border border-bgd-border bg-bgd-panel text-xs text-bgd-text shadow-xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-bgd-border px-4 py-2.5">
          <span className="text-sm font-semibold">Backtest · {symbol} · {exchangeLabel}</span>
          <button onClick={onClose} aria-label="Kapat" className="text-bgd-muted hover:text-bgd-text">✕</button>
        </div>
        <div className="space-y-3 p-4">
          <div className="rounded border border-yellow-700/50 bg-yellow-950/20 px-3 py-2 text-[11px] leading-snug text-yellow-200" data-testid="bt-disclaimer">{DISCLAIMER} Gerçek emir gönderilmez.</div>

          <section className="space-y-2 rounded border border-bgd-border p-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1">Strateji
                <select aria-label="Strateji" value={f.preset} onChange={(e) => set('preset', e.target.value as PresetId)} className={inp}>
                  {(Object.keys(PRESET_INFO) as (keyof typeof PRESET_INFO)[]).map((k) => <option key={k} value={k}>{PRESET_INFO[k].label}</option>)}
                  <option value="custom">Özel koşullar</option></select></label>
              <label className="flex items-center gap-1">Zaman dilimi
                <select aria-label="Zaman dilimi" value={f.tf} onChange={(e) => { const tf = e.target.value as Timeframe; setF((s) => ({ ...s, tf, start: defaultStart(tf, parseDay(s.end)) })) }} className={inp}>{TIMEFRAMES.map((t) => <option key={t}>{t}</option>)}</select></label>
              <label className="flex items-center gap-1">Başlangıç (UTC)<input aria-label="Başlangıç tarihi" type="date" value={f.start} onChange={(e) => set('start', e.target.value)} className={inp} /></label>
              <label className="flex items-center gap-1">Bitiş (UTC)<input aria-label="Bitiş tarihi" type="date" value={f.end} onChange={(e) => set('end', e.target.value)} className={inp} /></label>
            </div>
            {f.preset !== 'custom' && <p className="text-bgd-muted">{PRESET_INFO[f.preset].desc}</p>}
            {f.preset === 'ma_cross' && <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1">MA türü<select aria-label="MA türü" value={f.params.maType} onChange={(e) => set('params', { ...f.params, maType: e.target.value as 'sma' | 'ema' })} className={inp}><option value="sma">SMA</option><option value="ema">EMA</option></select></label>
              {num('Hızlı periyot', f.params.fast, (n) => set('params', { ...f.params, fast: n }), 'w-16', 1)}{num('Yavaş periyot', f.params.slow, (n) => set('params', { ...f.params, slow: n }), 'w-16', 1)}</div>}
            {f.preset === 'rsi_levels' && <div className="flex flex-wrap items-center gap-3">
              {num('RSI periyodu', f.params.rsiPeriod, (n) => set('params', { ...f.params, rsiPeriod: n }), 'w-16', 1)}{num('Aşırı satım', f.params.oversold, (n) => set('params', { ...f.params, oversold: n }), 'w-16')}{num('Aşırı alım', f.params.overbought, (n) => set('params', { ...f.params, overbought: n }), 'w-16')}</div>}
            {f.preset === 'level_break' && <div className="flex flex-wrap items-center gap-3">{num('Fiyat seviyesi', f.params.level, (n) => set('params', { ...f.params, level: n }), 'w-28')}</div>}
            {f.preset === 'custom' && <RulesEditor rules={f.custom} onChange={(r) => set('custom', r)} />}
          </section>

          <section className="space-y-2 rounded border border-bgd-border p-3">
            <div className="flex flex-wrap items-center gap-3">
              {num('Başlangıç sermayesi', f.capital, (n) => set('capital', n), 'w-24')}
              <label className="flex items-center gap-1">Pozisyon
                <select aria-label="Pozisyon türü" value={f.sizeMode} onChange={(e) => set('sizeMode', e.target.value as 'percent' | 'fixed')} className={inp}><option value="percent">Özsermayenin %'si</option><option value="fixed">Sabit tutar</option></select></label>
              {num(f.sizeMode === 'percent' ? 'Büyüklük %' : 'Büyüklük tutar', f.sizeValue, (n) => set('sizeValue', n), 'w-20')}
              <label className="flex items-center gap-1"><input aria-label="Long işlem" type="checkbox" checked={f.allowLong} onChange={(e) => set('allowLong', e.target.checked)} />Long</label>
              <label className="flex items-center gap-1"><input aria-label="Short işlem" type="checkbox" checked={f.allowShort} onChange={(e) => set('allowShort', e.target.checked)} />Short</label>
              <label className="flex items-center gap-1">Stop Loss %<input aria-label="Stop Loss yüzdesi" placeholder="yok" value={f.sl} onChange={(e) => set('sl', e.target.value)} className={`w-16 ${inp}`} /></label>
              <label className="flex items-center gap-1">Take Profit %<input aria-label="Take Profit yüzdesi" placeholder="yok" value={f.tp} onChange={(e) => set('tp', e.target.value)} className={`w-16 ${inp}`} /></label>
            </div>
            <div className="flex flex-wrap items-center gap-3" data-testid="bt-costs" data-market={fx ? 'fx' : 'crypto'}>
              <span className="font-semibold">{fx ? 'FX maliyet modeli' : 'Kripto maliyet modeli'}</span>
              {fx ? <>
                {num('Komisyon % (yön başına)', f.fx.commissionPct, (n) => set('fx', { ...f.fx, commissionPct: n }), 'w-16')}
                {num('Spread (pip)', f.fx.spreadPips, (n) => set('fx', { ...f.fx, spreadPips: n }), 'w-16')}
                {num('Slipaj (pip)', f.fx.slippagePips, (n) => set('fx', { ...f.fx, slippagePips: n }), 'w-16')}</> : <>
                {num('Komisyon % (yön başına)', f.crypto.commissionPct, (n) => set('crypto', { ...f.crypto, commissionPct: n }), 'w-16')}
                {num('Spread %', f.crypto.spreadPct, (n) => set('crypto', { ...f.crypto, spreadPct: n }), 'w-16')}
                {num('Slipaj %', f.crypto.slippagePct, (n) => set('crypto', { ...f.crypto, slippagePct: n }), 'w-16')}</>}
              <span className="text-bgd-muted">Varsayılanlar örnek değerlerdir; gerçek maliyetlerinizi girin.</span>
            </div>
          </section>

          <div className="flex items-center gap-3">
            <button onClick={() => void start()} disabled={running} className="rounded bg-bgd-accent px-3 py-1.5 font-semibold text-white disabled:opacity-50" data-testid="bt-run">{running ? 'Çalışıyor…' : 'Backtest çalıştır'}</button>
            {running && <button onClick={() => ctrl.current?.abort()} className="rounded border border-bgd-border px-2 py-1.5 hover:bg-bgd-raised">İptal</button>}
            <span className="text-bgd-muted" data-testid="bt-progress">{progress}</span>
          </div>
          {errs.length > 0 && <ul role="alert" className="space-y-0.5 rounded border border-red-800 bg-red-950/30 px-3 py-2 text-red-300" data-testid="bt-errors">{errs.map((e) => <li key={e}>• {e}</li>)}</ul>}

          {run && m && cfgUsed && (
            <section className="space-y-3" data-testid="bt-results">
              {run.result.issues.length > 0 && <ul className="space-y-0.5 rounded border border-yellow-700/50 bg-yellow-950/20 px-3 py-2 text-yellow-200" data-testid="bt-issues">{run.result.issues.map((i, k) => <li key={k} data-kind={i.kind}>⚠ {i.message}</li>)}</ul>}
              <div className="text-bgd-muted" data-testid="bt-summary">{run.candles} mum yüklendi · {run.result.barsUsed} mum test edildi{run.result.firstBar !== null ? ` (${ts(run.result.firstBar)} → ${ts(run.result.lastBar ?? run.result.firstBar)} UTC)` : ''}.</div>
              <div className="grid grid-cols-2 gap-px overflow-hidden rounded border border-bgd-border bg-bgd-border sm:grid-cols-4" data-testid="bt-metrics">
                {([
                  ['Net Kâr', pf(m.netProfit)], ['Brüt Kâr', pf(m.grossProfit)], ['Brüt Zarar', pf(m.grossLoss)], ['Kazanma oranı', m.winRate === null ? '—' : `${ex(m.winRate, 1)}%`],
                  ['Profit Factor', m.profitFactor === null ? (m.totalTrades ? '∞ (zarar yok)' : '—') : ex(m.profitFactor)], ['Maks. Drawdown', `${pf(m.maxDrawdown)} (${ex(m.maxDrawdownPct)}%)`], ['İşlem sayısı', String(m.totalTrades)], ['Ort. R', m.avgR === null ? (m.totalTrades ? 'SL yok' : '—') : ex(m.avgR)],
                  ['Ort. kazanç', m.avgWin === null ? '—' : pf(m.avgWin)], ['Ort. kayıp', m.avgLoss === null ? '—' : pf(m.avgLoss)], ['Beklenti / işlem', m.expectancy === null ? '—' : pf(m.expectancy)], ['Toplam komisyon', pf(m.totalCosts)],
                ] as [string, string][]).map(([k, v]) => <div key={k} className="bg-bgd-panel px-2 py-1.5"><div className="text-[11px] text-bgd-muted">{k}</div><div className="font-mono" data-metric={k}>{v}</div></div>)}
              </div>
              <div className="flex items-center justify-between"><span className="font-semibold">Özsermaye eğrisi <span className="font-normal text-bgd-muted">(bitiş: {pf(m.finalEquity)} · {formatPct(((m.finalEquity - cfgUsed.cfg.capital) / cfgUsed.cfg.capital) * 100)})</span></span>
                <span className="flex items-center gap-2">{note && <span className="text-bgd-muted" data-testid="bt-note">{note}</span>}
                  <button onClick={() => void exportAs('json')} className="rounded border border-bgd-border px-2 py-1 hover:bg-bgd-raised" data-testid="bt-export-json">JSON dışa aktar</button>
                  <button onClick={() => void exportAs('csv')} className="rounded border border-bgd-border px-2 py-1 hover:bg-bgd-raised" data-testid="bt-export-csv">CSV (işlemler)</button></span></div>
              <EquityChart points={run.result.equity} capital={cfgUsed.cfg.capital} />
              <div className="font-semibold">İşlem listesi ({run.result.trades.length}){run.result.trades.length > MAX_ROWS ? ` — ilk ${MAX_ROWS} gösteriliyor, tümü dışa aktarmada` : ''}</div>
              <div className="max-h-64 overflow-auto rounded border border-bgd-border">
                <table className="w-full border-collapse text-right" data-testid="bt-trades">
                  <thead className="sticky top-0 bg-bgd-panel text-[11px] text-bgd-muted"><tr><th className="px-2 py-1 text-left font-normal">Yön</th><th className="px-2 text-left font-normal">Giriş (UTC)</th><th className="px-2 font-normal">Giriş fiyatı</th><th className="px-2 text-left font-normal">Çıkış (UTC)</th><th className="px-2 font-normal">Çıkış fiyatı</th><th className="px-2 font-normal">K/Z</th><th className="px-2 font-normal">R</th><th className="px-2 text-left font-normal">Neden</th></tr></thead>
                  <tbody>{run.result.trades.slice(0, MAX_ROWS).map((t, i) => (
                    <tr key={i} className="border-t border-bgd-border"><td className="px-2 py-1 text-left">{t.side === 'long' ? 'Long' : 'Short'}</td><td className="px-2 text-left font-mono">{ts(t.entryTime)}</td><td className="px-2 font-mono">{pf(t.entryPrice)}</td><td className="px-2 text-left font-mono">{ts(t.exitTime)}</td><td className="px-2 font-mono">{pf(t.exitPrice)}</td>
                      <td className={`px-2 font-mono ${t.pnl >= 0 ? 'text-bgd-up' : 'text-bgd-down'}`}>{ex(t.pnl)}</td><td className="px-2 font-mono">{t.r === null ? '—' : ex(t.r)}</td><td className="px-2 text-left">{REASON[t.reason]}</td></tr>))}</tbody>
                </table>
                {run.result.trades.length === 0 && <div className="py-4 text-center text-bgd-muted">Bu aralıkta işlem oluşmadı.</div>}
              </div>
              <p className="text-[11px] text-bgd-muted">K/Z, işlem para biriminde (paritenin karşı para birimi) maliyetler düşülmüş net değerdir. Çıkış zamanı: SL/TP için mum başlangıcı (mum içi an bilinmez), veri sonu için mum kapanışı.</p>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
