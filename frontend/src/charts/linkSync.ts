// SPDX-License-Identifier: Apache-2.0
// Çoklu grafik: isteğe bağlı imleç (crosshair) ve görünür aralık eşleme. Bağlantı bayrakları kapalıyken HİÇBİR şey paylaşılmaz.
// Aynı gruptaki ve ilgili bayrağı açık panolar arasında çalışır; veriler/semboller karıştırılmaz, yalnızca zaman konumu eşlenir.
import { useEffect, type RefObject } from 'react'
import type { ChartHandle } from './ChartView'
import type { Candle } from '../services/types.ts'

export interface LinkProps { group: string; crosshair: boolean; range: boolean }
interface Entry { id: string; link: LinkProps; handle: () => ChartHandle | null; quiet: number }
const registry = new Map<string, Entry>()
const QUIET_MS = 80

/** `time` anını içeren (≤ time olan son) mum; yoksa null. Farklı zaman dilimli panolar arasında eşleme için. */
export function barAtOrBefore(candles: readonly Candle[], time: number): Candle | null {
  let lo = 0, hi = candles.length - 1, best = -1
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (candles[mid].time <= time) { best = mid; lo = mid + 1 } else hi = mid - 1 }
  return best < 0 ? null : candles[best]
}

/** Bu panoyla eşlenecek diğer panolar: aynı grup + ilgili bayrak her ikisinde açık. */
export function peersOf(entries: Iterable<{ id: string; link: LinkProps }>, id: string, kind: 'crosshair' | 'range'): string[] {
  const all = [...entries]
  const me = all.find((e) => e.id === id)
  if (!me || !me.link[kind]) return []
  return all.filter((e) => e.id !== id && e.link.group === me.link.group && e.link[kind]).map((e) => e.id)
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

export function useLinkSync(ref: RefObject<ChartHandle | null>, paneId: string | undefined, link: LinkProps | undefined): void {
  const group = link?.group, crosshair = !!link?.crosshair, range = !!link?.range
  useEffect(() => {
    if (!paneId || !group || (!crosshair && !range)) return
    const entry: Entry = { id: paneId, link: { group, crosshair, range }, handle: () => ref.current, quiet: 0 }
    registry.set(paneId, entry)
    const chart = ref.current?.getChart()
    if (!chart) { registry.delete(paneId); return }
    const peers = (kind: 'crosshair' | 'range') => peersOf(registry.values(), paneId, kind).map((i) => registry.get(i) as Entry)
    const onCross = (p: { time?: unknown }) => {
      if (!crosshair || now() < entry.quiet) return
      for (const o of peers('crosshair')) {
        const h = o.handle(), c = h?.getChart(), s = h?.getSeries()
        if (!h || !c || !s) continue
        o.quiet = now() + QUIET_MS
        try {
          if (p.time === undefined) { c.clearCrosshairPosition(); continue }
          const bar = barAtOrBefore(h.getCandles(), p.time as number)
          if (bar) c.setCrosshairPosition(bar.close, bar.time as never, s)
        } catch { /* hedef grafik hazır değil: atla */ }
      }
    }
    const onRange = (r: { from: unknown; to: unknown } | null) => {
      if (!range || !r || now() < entry.quiet) return
      for (const o of peers('range')) {
        const c = o.handle()?.getChart()
        if (!c) continue
        o.quiet = now() + QUIET_MS
        try { c.timeScale().setVisibleRange({ from: r.from, to: r.to } as never) } catch { /* veri aralığı dışında: atla */ }
      }
    }
    if (crosshair) chart.subscribeCrosshairMove(onCross as never)
    if (range) chart.timeScale().subscribeVisibleTimeRangeChange(onRange as never)
    return () => {
      registry.delete(paneId)
      try { chart.unsubscribeCrosshairMove(onCross as never); chart.timeScale().unsubscribeVisibleTimeRangeChange(onRange as never) } catch { /* grafik kaldırıldı */ }
    }
  }, [ref, paneId, group, crosshair, range])
}
