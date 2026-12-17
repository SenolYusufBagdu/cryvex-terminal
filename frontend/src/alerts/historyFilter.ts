// SPDX-License-Identifier: Apache-2.0
// Alarm geçmişi arama/filtre (saf fonksiyon; birim testli).
import type { HistoryDto } from './types.ts'

export interface HistoryFilter { q: string; symbol: string; type: string; status: string; channel: string }
export const EMPTY_FILTER: HistoryFilter = { q: '', symbol: '', type: '', status: '', channel: '' }

/** Genel bildirim durumu: Telegram hatası/ayarsızlığı görünür kılınır; ses/masaüstü yerelde çalındığı için hata üretmez. */
export function entryStatus(e: HistoryDto): 'ok' | 'telegram_failed' | 'telegram_unconfigured' {
  if (e.telegram === 'failed') return 'telegram_failed'
  if (e.telegram === 'unconfigured') return 'telegram_unconfigured'
  return 'ok'
}
export function entryChannels(e: HistoryDto): string[] {
  const c: string[] = []
  if (e.telegram !== 'disabled') c.push('telegram')
  if (e.notify_desktop) c.push('desktop')
  if (e.notify_sound) c.push('sound')
  return c
}
export function filterHistory(rows: HistoryDto[], f: HistoryFilter): HistoryDto[] {
  const q = f.q.trim().toLocaleLowerCase('tr')
  return rows.filter((e) => {
    if (f.symbol && e.symbol !== f.symbol) return false
    if (f.type && e.condition_type !== f.type) return false
    if (f.status && entryStatus(e) !== f.status) return false
    if (f.channel && !entryChannels(e).includes(f.channel)) return false
    if (q && !`${e.alert_name} ${e.symbol} ${e.exchange} ${e.timeframe} ${e.condition_text} ${e.condition_type}`.toLocaleLowerCase('tr').includes(q)) return false
    return true
  })
}
