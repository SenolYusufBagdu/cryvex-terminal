// SPDX-License-Identifier: Apache-2.0
// Bid/Ask yardımcıları (saf fonksiyonlar). Değerler yalnızca borsanın bildirdiği en iyi alış/satıştır; son işlem fiyatı asla yerine kullanılmaz.
import type { Quote } from './types.ts'

/** Spread = Ask − Bid (gerçek değerlerden). Ask < Bid (geçersiz/ters defter) ise null. pct, orta fiyata göre yüzde. */
export function spreadOf(q: Pick<Quote, 'bid' | 'ask'>): { abs: number; pct: number } | null {
  if (!(q.bid > 0) || !(q.ask > 0) || q.ask < q.bid) return null
  const abs = q.ask - q.bid
  return { abs, pct: (abs / ((q.ask + q.bid) / 2)) * 100 }
}

/** live: güncel · delayed: bağlı ama uzun süredir güncelleme yok · offline: bağlantı yok (eski fiyat gösterilmez) · none: henüz veri yok */
export type QuoteHealth = 'live' | 'delayed' | 'offline' | 'none'
export const QUOTE_MAX_AGE_MS = 30_000

export function quoteHealth(o: { hasQuote: boolean; connected: boolean; receivedAt: number | null; now: number; maxAgeMs?: number }): QuoteHealth {
  if (!o.connected) return 'offline'
  if (!o.hasQuote || o.receivedAt === null) return 'none'
  return o.now - o.receivedAt > (o.maxAgeMs ?? QUOTE_MAX_AGE_MS) ? 'delayed' : 'live'
}

/** FX spread'i pip cinsinden (pip = parite pip büyüklüğü). Geçersiz kote/pip için null. */
export function spreadPips(q: Pick<Quote, 'bid' | 'ask'>, pipSize: number | null | undefined): number | null {
  const s = spreadOf(q)
  if (!s || !pipSize || !(pipSize > 0)) return null
  return s.abs / pipSize
}

export function formatPips(p: number | null | undefined): string { return p == null ? '—' : `${p.toFixed(1)} pip` }
