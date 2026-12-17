// SPDX-License-Identifier: Apache-2.0
/** Hızlı aralık düğmeleri (1G 5G 1A 3A 6A YB 1Y Tümü): UTC takvimine göre, grafikte YÜKLÜ mumlar üzerinden hesaplanır. */
export type QuickRangeKey = '1G' | '5G' | '1A' | '3A' | '6A' | 'YB' | '1Y' | 'ALL'
export const QUICK_RANGES: { key: QuickRangeKey; label: string; title: string }[] = [
  { key: '1G', label: '1G', title: 'Son 1 gün' }, { key: '5G', label: '5G', title: 'Son 5 gün' }, { key: '1A', label: '1A', title: 'Son 1 ay' },
  { key: '3A', label: '3A', title: 'Son 3 ay' }, { key: '6A', label: '6A', title: 'Son 6 ay' }, { key: 'YB', label: 'YB', title: 'Yılbaşından bugüne (UTC)' },
  { key: '1Y', label: '1Y', title: 'Son 1 yıl' }, { key: 'ALL', label: 'Tümü', title: 'Yüklü tüm geçmiş' },
]

/** Aralığın başlangıcı (UTC saniye); 'ALL' için null. Ay/yıl çıkarma UTC takvimiyle yapılır. */
export function rangeStart(lastTimeSec: number, key: QuickRangeKey): number | null {
  const d = new Date(lastTimeSec * 1000)
  const back = (months: number) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - months, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()) / 1000
  switch (key) {
    case '1G': return lastTimeSec - 86400
    case '5G': return lastTimeSec - 5 * 86400
    case '1A': return back(1)
    case '3A': return back(3)
    case '6A': return back(6)
    case 'YB': return Date.UTC(d.getUTCFullYear(), 0, 1) / 1000
    case '1Y': return back(12)
    default: return null
  }
}

/** Yüklü mumlara göre görünür mantıksal aralık. `covered`=false: yüklü geçmiş istenen aralığı tam kapsamıyor (tamamı gösterilir). */
export function logicalRangeFor(times: number[], key: QuickRangeKey, rightPad = 3): { from: number; to: number; covered: boolean } | null {
  const n = times.length
  if (n === 0) return null
  const start = rangeStart(times[n - 1], key)
  if (start === null) return { from: -0.5, to: n - 1 + rightPad, covered: true }
  let lo = 0, hi = n
  while (lo < hi) { const m = (lo + hi) >> 1; if (times[m] >= start) hi = m; else lo = m + 1 } // ilk index: time >= start
  const covered = lo > 0 || times[0] <= start
  return { from: Math.max(-0.5, lo - 0.5), to: n - 1 + rightPad, covered }
}
