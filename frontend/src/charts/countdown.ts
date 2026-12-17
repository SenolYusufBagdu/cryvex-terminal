// SPDX-License-Identifier: Apache-2.0
// Mum kapanış geri sayımı (saf fonksiyonlar). Yalnızca epoch (UTC) saniyesi ve mum sınırları kullanılır; yerel saat dilimi hesabı etkilemez.
import { bucketEnd, bucketStart } from './timeframes.ts'
import type { Timeframe } from '../services/constants.ts'

export interface CloseInfo { start: number; end: number; remainingSec: number; totalSec: number }

/** Şu anki mumun UTC sınırları ve kapanışa kalan süre (saniye, yukarı yuvarlanır: 0'a düşmeden yeni mum başlar). */
export function closeInfo(nowMs: number, tf: Timeframe): CloseInfo {
  const now = nowMs / 1000
  const start = bucketStart(Math.floor(now), tf)
  const end = bucketEnd(start, tf)
  return { start, end, remainingSec: Math.max(0, Math.ceil(end - now)), totalSec: end - start }
}

const p2 = (n: number) => String(n).padStart(2, '0')

/** <1 saat: MM:SS · ≥1 saat: HH:MM:SS · ≥1 gün: "Ng HH:MM:SS". */
export function formatCountdown(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  if (d > 0) return `${d}g ${p2(h)}:${p2(m)}:${p2(r)}`
  if (h > 0) return `${p2(h)}:${p2(m)}:${p2(r)}`
  return `${p2(m)}:${p2(r)}`
}

export type CountdownState = 'live' | 'offline' | 'waiting'
/**
 * live: bağlı ve veri güncel · offline: canlı akış yok → süre yalnızca yerel saate göre TAHMİNİDİR ·
 * waiting: mum sınırı geçti ama yeni mum verisi (tolerans içinde) gelmedi.
 */
export function countdownState(o: { connected: boolean; lastCandleTime: number | null; start: number; nowMs: number; graceSec?: number }): CountdownState {
  if (!o.connected) return 'offline'
  if (o.lastCandleTime !== null && o.lastCandleTime < o.start && o.nowMs / 1000 - o.start > (o.graceSec ?? 20)) return 'waiting'
  return 'live'
}
