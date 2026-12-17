// SPDX-License-Identifier: Apache-2.0
// Koşul değerlendirme ve hazır stratejiler. Gösterge serileri nedensel (causal): i. değer yalnızca 0..i. mumlara bağlıdır.
import type { Candle, Condition, Operand, Rules } from './types.ts'
import { ema, rma, sma, type Series } from '../indicators/math.ts'

/** Wilder RSI (değer 0..100). İlk n fark ile tohumlanır; yetersiz veride null. */
export function rsiSeries(closes: number[], n: number): Series {
  const gain: Series = [null]
  const loss: Series = [null]
  for (let i = 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1]
    gain.push(d > 0 ? d : 0)
    loss.push(d < 0 ? -d : 0)
  }
  const ag = rma(gain, n)
  const al = rma(loss, n)
  return closes.map((_, i) => {
    const g = ag[i], l = al[i]
    if (g === null || l === null) return null
    if (l === 0) return g === 0 ? 50 : 100
    return 100 - 100 / (1 + g / l)
  })
}

export function operandSeries(op: Operand, c: Candle[]): Series {
  switch (op.t) {
    case 'price': return c.map((k) => k[op.f])
    case 'const': return c.map(() => op.v)
    case 'sma': return sma(c.map((k) => k.close), op.n)
    case 'ema': return ema(c.map((k) => k.close), op.n)
    case 'rsi': return rsiSeries(c.map((k) => k.close), op.n)
  }
}

export interface CompiledCond { l: Series; r: Series; op: Condition['op'] }
export function compile(conds: Condition[], c: Candle[]): CompiledCond[] {
  return conds.map((k) => ({ l: operandSeries(k.left, c), r: operandSeries(k.right, c), op: k.op }))
}

/** i. mumun KAPANIŞINDA koşulların hepsi doğru mu? Yalnızca i ve i-1 kullanılır. Liste boşsa false. */
export function holds(conds: CompiledCond[], i: number): boolean {
  if (conds.length === 0) return false
  for (const k of conds) {
    const a = k.l[i], b = k.r[i]
    if (a === null || a === undefined || b === null || b === undefined) return false
    switch (k.op) {
      case 'gt': if (!(a > b)) return false; break
      case 'lt': if (!(a < b)) return false; break
      case 'crosses_above': case 'crosses_below': {
        if (i < 1) return false
        const pa = k.l[i - 1], pb = k.r[i - 1]
        if (pa === null || pb === null || pa === undefined || pb === undefined) return false
        if (k.op === 'crosses_above' ? !(pa <= pb && a > b) : !(pa >= pb && a < b)) return false
        break
      }
    }
  }
  return true
}

const px = (f: 'close' = 'close'): Operand => ({ t: 'price', f })
const cross = (left: Operand, op: 'crosses_above' | 'crosses_below', right: Operand): Condition[] => [{ left, op, right }]

export type PresetId = 'ma_cross' | 'rsi_levels' | 'level_break' | 'custom'
export interface PresetParams { maType: 'sma' | 'ema'; fast: number; slow: number; rsiPeriod: number; oversold: number; overbought: number; level: number }
export const DEFAULT_PARAMS: PresetParams = { maType: 'sma', fast: 10, slow: 30, rsiPeriod: 14, oversold: 30, overbought: 70, level: 0 }

export const PRESET_INFO: Record<Exclude<PresetId, 'custom'>, { label: string; desc: string }> = {
  ma_cross: { label: 'Hareketli ortalama kesişimi', desc: 'Hızlı MA yavaş MA\'yı yukarı keserse AL, aşağı keserse SAT. Sinyal mum kapanışında, işlem sonraki mumun açılışında.' },
  rsi_levels: { label: 'RSI seviyeleri', desc: 'RSI aşırı satım seviyesinin üzerine çıkınca AL (aşırı alıma ulaşınca çıkış); aşırı alım seviyesinin altına inince SAT (aşırı satıma ulaşınca çıkış).' },
  level_break: { label: 'Fiyat seviyesi kırılımı', desc: 'Kapanış seviyeyi yukarı keserse AL, aşağı keserse SAT (ters yönde çıkış).' },
}

export function presetRules(id: Exclude<PresetId, 'custom'>, p: PresetParams): Rules {
  if (id === 'ma_cross') {
    const f: Operand = { t: p.maType, n: p.fast }, s: Operand = { t: p.maType, n: p.slow }
    return { longEntry: cross(f, 'crosses_above', s), longExit: cross(f, 'crosses_below', s), shortEntry: cross(f, 'crosses_below', s), shortExit: cross(f, 'crosses_above', s) }
  }
  if (id === 'rsi_levels') {
    const r: Operand = { t: 'rsi', n: p.rsiPeriod }, os: Operand = { t: 'const', v: p.oversold }, ob: Operand = { t: 'const', v: p.overbought }
    return { longEntry: cross(r, 'crosses_above', os), longExit: cross(r, 'crosses_above', ob), shortEntry: cross(r, 'crosses_below', ob), shortExit: cross(r, 'crosses_below', os) }
  }
  const L: Operand = { t: 'const', v: p.level }
  return { longEntry: cross(px(), 'crosses_above', L), longExit: cross(px(), 'crosses_below', L), shortEntry: cross(px(), 'crosses_below', L), shortExit: cross(px(), 'crosses_above', L) }
}

function checkOperand(o: Operand, where: string, errs: string[]): void {
  if (o.t === 'const') { if (!Number.isFinite(o.v)) errs.push(`${where}: sayı geçersiz`) }
  else if (o.t === 'price') { if (!['open', 'high', 'low', 'close'].includes(o.f)) errs.push(`${where}: fiyat alanı geçersiz`) }
  else if (!Number.isInteger(o.n) || o.n < 1 || o.n > 500) errs.push(`${where}: periyot 1-500 arası tam sayı olmalı`)
}
export function validateRules(r: Rules, allowLong: boolean, allowShort: boolean): string[] {
  const errs: string[] = []
  const names: Record<keyof Rules, string> = { longEntry: 'Long giriş', longExit: 'Long çıkış', shortEntry: 'Short giriş', shortExit: 'Short çıkış' }
  for (const k of Object.keys(names) as (keyof Rules)[]) {
    r[k].forEach((c, i) => { checkOperand(c.left, `${names[k]} #${i + 1} sol`, errs); checkOperand(c.right, `${names[k]} #${i + 1} sağ`, errs) })
  }
  if (allowLong && r.longEntry.length === 0) errs.push('Long işlem açıkken en az bir Long giriş koşulu gerekir')
  if (allowShort && r.shortEntry.length === 0) errs.push('Short işlem açıkken en az bir Short giriş koşulu gerekir')
  if (!allowLong && !allowShort) errs.push('Long veya Short işlemden en az biri açık olmalı')
  return errs
}
/** Hazır strateji parametrelerini doğrular (kullanıcıya gösterilecek hata listesi). */
export function validateParams(id: PresetId, p: PresetParams): string[] {
  const errs: string[] = []
  const int = (v: number, name: string) => { if (!Number.isInteger(v) || v < 1 || v > 500) errs.push(`${name}: 1-500 arası tam sayı olmalı`) }
  if (id === 'ma_cross') { int(p.fast, 'Hızlı periyot'); int(p.slow, 'Yavaş periyot'); if (p.fast >= p.slow) errs.push('Hızlı periyot yavaştan küçük olmalı') }
  if (id === 'rsi_levels') { int(p.rsiPeriod, 'RSI periyodu'); if (!(p.oversold >= 0 && p.overbought <= 100 && p.oversold < p.overbought)) errs.push('RSI seviyeleri: 0 ≤ aşırı satım < aşırı alım ≤ 100') }
  if (id === 'level_break' && !(Number.isFinite(p.level) && p.level > 0)) errs.push('Seviye pozitif bir fiyat olmalı')
  return errs
}
/** Koşullardaki en büyük periyot (ısınma için). */
export function maxPeriod(r: Rules): number {
  let m = 0
  for (const list of Object.values(r) as Condition[][]) for (const c of list) for (const o of [c.left, c.right]) if ('n' in o) m = Math.max(m, o.n)
  return m
}
