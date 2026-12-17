// SPDX-License-Identifier: Apache-2.0
// Grafik açılış süresi ölçümü (yalnızca bellekte, son 30 kayıt; hiçbir yere gönderilmez).
export interface OpenRecord {
  at: number            // epoch ms (kayıt zamanı)
  exchange: string
  symbol: string
  timeframe: string
  cacheMs: number | null   // önbellekten ilk çizim (yoksa null)
  cacheRows: number
  liveMs: number | null    // taze veriyle çizim (hata olursa null)
  error: boolean
}

const MAX = 30
let records: OpenRecord[] = []
const listeners = new Set<() => void>()

export function recordOpen(r: OpenRecord): void {
  records = [r, ...records].slice(0, MAX)
  listeners.forEach((l) => l())
}
export const getOpens = (): readonly OpenRecord[] => records
export function onOpens(l: () => void): () => void {
  listeners.add(l)
  return () => { listeners.delete(l) }
}
export function clearOpens(): void { records = []; listeners.forEach((l) => l()) }

/** Özet: önbellekle ilk çizimin ve taze veri çiziminin medyanı (ms). */
export function summarizeOpens(rs: readonly OpenRecord[]): { cacheMedian: number | null; liveMedian: number | null; count: number } {
  const med = (xs: number[]) => {
    if (!xs.length) return null
    const a = [...xs].sort((x, y) => x - y)
    const m = a.length >> 1
    return Math.round(a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2)
  }
  return {
    cacheMedian: med(rs.flatMap((r) => (r.cacheMs !== null ? [r.cacheMs] : []))),
    liveMedian: med(rs.flatMap((r) => (r.liveMs !== null ? [r.liveMs] : []))),
    count: rs.length,
  }
}

/** "5 sn önce", "3 dk önce", "2 sa önce", "4 gün önce"; gelecek/geçersiz → "—". */
export function ageText(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec < -2) return '—'
  const s = Math.max(0, Math.round(sec))
  if (s < 60) return `${s} sn önce`
  if (s < 3600) return `${Math.floor(s / 60)} dk önce`
  if (s < 86400) return `${Math.floor(s / 3600)} sa önce`
  return `${Math.floor(s / 86400)} gün önce`
}
