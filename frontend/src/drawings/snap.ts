// SPDX-License-Identifier: Apache-2.0
// Mıknatıs: çizim noktasını mum OHLC değerlerine veya diğer nesnelerin noktalarına yapıştırır. Saf fonksiyon (DOM yok).
import type { Pt } from './types.ts'

export type MagnetMode = 'off' | 'weak' | 'strong'
export const MAGNET_MODES: MagnetMode[] = ['off', 'weak', 'strong']
export const MAGNET_LABEL: Record<MagnetMode, string> = { off: 'Kapalı', weak: 'Zayıf', strong: 'Güçlü' }
/** Yapışma yarıçapı (piksel). Zayıf: yalnızca çok yakınken; Güçlü: geniş yarıçap, zaman her zaman muma oturur. */
export const MAGNET_RADIUS: Record<MagnetMode, number> = { off: 0, weak: 10, strong: 36 }
export const isMagnetMode = (v: unknown): v is MagnetMode => v === 'off' || v === 'weak' || v === 'strong'

export interface SnapCandle { time: number; open: number; high: number; low: number; close: number }
export interface SnapInput {
  mode: MagnetMode
  px: { x: number; y: number }
  /** imlecin mantıksal (kesirli) mum indeksi */
  logical: number
  candles: readonly SnapCandle[]
  toX: (time: number) => number | null
  toY: (price: number) => number | null
  /** yapışılabilecek diğer nesnelerin noktaları */
  anchors: readonly Pt[]
}
export type SnapResult = { kind: 'none' } | { kind: 'object'; time: number; price: number } | { kind: 'ohlc'; time: number; price: number | null; field: 'open' | 'high' | 'low' | 'close' | null }

export function snap(i: SnapInput): SnapResult {
  const R = MAGNET_RADIUS[i.mode]
  if (i.mode === 'off') return { kind: 'none' }
  // 1) diğer nesnelerin noktaları (en yakın, yarıçap içinde)
  let best: Pt | null = null
  let bestD = R
  for (const a of i.anchors) {
    const x = i.toX(a.time)
    const y = i.toY(a.price)
    if (x === null || y === null) continue
    const d = Math.hypot(x - i.px.x, y - i.px.y)
    if (d <= bestD) { bestD = d; best = a }
  }
  if (best) return { kind: 'object', time: best.time, price: best.price }
  // 2) mum OHLC
  const idx = Math.round(i.logical)
  const c = i.candles[idx]
  if (!c) return { kind: 'none' }
  const bx = i.toX(c.time)
  const nearX = bx !== null && Math.abs(bx - i.px.x) <= (i.mode === 'strong' ? Infinity : R)
  let price: number | null = null
  let field: 'open' | 'high' | 'low' | 'close' | null = null
  let pd = R
  for (const f of ['open', 'high', 'low', 'close'] as const) {
    const y = i.toY(c[f])
    if (y === null) continue
    const d = Math.abs(y - i.px.y)
    if (d <= pd) { pd = d; price = c[f]; field = f }
  }
  // Zayıf: yalnızca hem yatay hem düşey yakınsa yapışır (aksi halde serbest). Güçlü: zaman her zaman muma oturur.
  if (i.mode === 'weak' && !(nearX && price !== null)) return { kind: 'none' }
  if (!nearX && price === null) return { kind: 'none' }
  return { kind: 'ohlc', time: c.time, price, field }
}
