// SPDX-License-Identifier: Apache-2.0
// Metin aracı için grafik üzerinde satır içi düzenleyici (modern, kompakt). Ctrl+Enter = kaydet, Enter = yeni satır, Esc = vazgeç (yeni ve boşsa nesne silinir).
import { useEffect, useRef, useState, type RefObject } from 'react'
import { Settings2 } from 'lucide-react'
import type { ChartHandle } from '../charts/ChartView'
import type { DrawingsStore } from '../drawings/store.ts'
import { timeToLogical, logicalToX } from '../drawings/timeMap.ts'

export function InlineTextEditor({ store, id, chartRef, onClose, onSettings }: { store: DrawingsStore; id: string | null; chartRef: RefObject<ChartHandle | null>; onClose: () => void; onSettings: (id: string) => void }) {
  const d = id ? store.get(id) : null
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const done = useRef(false)

  useEffect(() => {
    done.current = false
    if (!d) { setPos(null); return }
    const h = chartRef.current, chart = h?.getChart(), series = h?.getSeries()
    if (!h || !chart || !series) { setPos(null); return }
    const x = logicalToX((i) => chart.timeScale().logicalToCoordinate(i as never), timeToLogical(h.getCandles().map((c) => c.time as number), d.points[0].time))
    const y = series.priceToCoordinate(d.points[0].price)
    setPos(x === null || y === null ? null : { x: x as number, y: y as number })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  useEffect(() => { if (pos) { inputRef.current?.focus(); inputRef.current?.select() } }, [pos])

  if (!d || !pos || !id) return null
  const commit = (value: string) => {
    if (done.current) return
    done.current = true
    const v = value.trim()
    if (!v) store.remove(id)
    else if (v !== d.text) store.update(id, { text: v })
    onClose()
  }
  const cancel = () => { if (done.current) return; done.current = true; if (!d.text.trim()) store.remove(id); onClose() }
  return (
    <div data-testid="inline-text-editor" className="absolute z-30 flex items-start gap-1" style={{ left: Math.max(4, pos.x), top: Math.max(4, pos.y - 18) }} onPointerDown={(e) => e.stopPropagation()}>
      <textarea ref={inputRef} aria-label="Metin" placeholder="Metin" defaultValue={d.text === 'Metin' ? '' : d.text} maxLength={1000} rows={Math.min(8, Math.max(1, d.text.split('\n').length))}
        title="Enter: yeni satır · Ctrl+Enter: kaydet · Esc: vazgeç"
        onInput={(e) => { const t = e.currentTarget; t.rows = Math.min(8, t.value.split('\n').length) }}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) commit(e.currentTarget.value); else if (e.key === 'Escape') cancel() }}
        onBlur={(e) => commit(e.currentTarget.value)}
        className="min-h-9 w-[240px] resize-none rounded-lg border border-bgd-accent bg-bgd-panel px-3 py-1.5 text-[14px] leading-6 text-bgd-strong shadow-lg shadow-black/40 outline-none placeholder:text-bgd-muted focus:ring-2 focus:ring-bgd-accent/40" />
      <button aria-label="Metin ayarları" title="Metin ayarları" onMouseDown={(e) => { e.preventDefault(); done.current = true; onClose(); onSettings(id) }}
        className="flex h-9 w-9 items-center justify-center rounded-lg border border-bgd-border bg-bgd-panel text-bgd-muted shadow-lg hover:text-bgd-text"><Settings2 size={15} /></button>
    </div>
  )
}
