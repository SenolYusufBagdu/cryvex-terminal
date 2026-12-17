// SPDX-License-Identifier: Apache-2.0
// Saat dilimi görüntüleme katmanı. Veri her yerde UTC epoch olarak kalır; yalnızca gösterimde dönüştürülür.
// Yaz/kış saati geçişlerini Intl (IANA saat dilimi veritabanı) yönetir; elle ofset hesabı yapılmaz.
export const TIMEZONES = [
  { id: 'UTC', label: 'UTC' },
  { id: 'Europe/Istanbul', label: 'İstanbul' },
  { id: 'America/New_York', label: 'New York' },
  { id: 'America/Chicago', label: 'Chicago' },
  { id: 'Europe/London', label: 'Londra' },
  { id: 'Asia/Tokyo', label: 'Tokyo' },
] as const
export type TzId = (typeof TIMEZONES)[number]['id']

export function isTz(v: unknown): v is TzId {
  return typeof v === 'string' && TIMEZONES.some((t) => t.id === v)
}

let current: TzId = 'UTC'
export function setTimezone(tz: TzId): void { current = tz }
export function getTimezone(): TzId { return current }

const cache = new Map<string, Intl.DateTimeFormat>()
function fmt(tz: string, key: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const k = `${tz}|${key}`
  let f = cache.get(k)
  if (!f) { f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', ...opts }); cache.set(k, f) }
  return f
}

export interface Parts { year: string; month: string; day: string; hour: string; minute: string; second: string }
export function zonedParts(ms: number, tz: string = current): Parts {
  const f = fmt(tz, 'p', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const o: Record<string, string> = {}
  for (const p of f.formatToParts(new Date(ms))) o[p.type] = p.value
  return { year: o.year, month: o.month, day: o.day, hour: o.hour === '24' ? '00' : o.hour, minute: o.minute, second: o.second }
}

/** 'YYYY-MM-DD HH:mm:ss' (seçili saat diliminde) */
export function formatDateTime(ms: number, tz: string = current): string {
  const p = zonedParts(ms, tz)
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`
}

/** Anlık UTC farkı, ör. 'UTC+3', 'UTC-5', 'UTC' (o tarihteki yaz/kış saatine göre). */
export function offsetLabel(ms: number, tz: string = current): string {
  const p = zonedParts(ms, tz)
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second)
  const mins = Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000)
  if (mins === 0) return 'UTC'
  const sign = mins > 0 ? '+' : '-'
  const a = Math.abs(mins)
  return `UTC${sign}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, '0')}` : ''}`
}

/** Arayüzde "zamanlar UTC" yerine gösterilecek etiket. */
export function tzLabel(now: number = Date.now()): string {
  return current === 'UTC' ? 'UTC' : `${current} (${offsetLabel(now, current)})`
}

/**
 * Grafik etiketleri. Günlük ve üstü mumların açılışı UTC 00:00 olduğundan bu mumlar için tarih UTC'ye göre gösterilir
 * (aksi halde New York gibi UTC-X dilimlerinde gün etiketi bir önceki güne kayardı).
 */
export function effectiveTz(dailyPlus: boolean, tz: string = current): string { return dailyPlus ? 'UTC' : tz }

export function crosshairTime(sec: number, dailyPlus: boolean, tz: string = current): string {
  const z = effectiveTz(dailyPlus, tz)
  const p = zonedParts(sec * 1000, z)
  return dailyPlus ? `${p.year}-${p.month}-${p.day}` : `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`
}

/** lightweight-charts TickMarkType: 0 yıl, 1 ay, 2 gün, 3 saat, 4 saniyeli saat */
export function tickMark(sec: number, type: number, dailyPlus: boolean, tz: string = current): string {
  const z = effectiveTz(dailyPlus, tz)
  const p = zonedParts(sec * 1000, z)
  if (type === 0) return p.year
  if (type === 1) return fmt(z, 'mon', { month: 'short' }).format(new Date(sec * 1000))
  if (type === 2) return String(+p.day)
  return type === 4 ? `${p.hour}:${p.minute}:${p.second}` : `${p.hour}:${p.minute}`
}
