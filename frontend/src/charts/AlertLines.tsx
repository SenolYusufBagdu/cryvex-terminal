// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState, type RefObject } from 'react'
import { Pause, Pencil, Play, Trash2 } from 'lucide-react'
import { conditionMark } from '../alerts/forms.ts'
import type { AlertDto } from '../alerts/types.ts'
import type { ChartHandle } from './ChartView'

export interface AlertLineItem { alert: AlertDto; level: number }

interface Props {
  chartRef: RefObject<ChartHandle | null>
  items: AlertLineItem[]
  seriesVer: number
  fmt: (p: number) => string
  /** fiyat hassasiyeti (ondalık basamak) */
  decimals: number
  /** bırakınca: yeni seviye backend'e yazılır; hata fırlatırsa çizgi eski yerine döner */
  onMove: (a: AlertDto, level: number) => Promise<void>
  onEdit: (a: AlertDto) => void
  onToggle: (a: AlertDto) => void
  onDelete: (a: AlertDto) => void
  onMessage: (m: string) => void
}

/** Fiyat alarmı çizgisi tutamaçları: tutamaç sürüklenir, bırakınca alarm gerçekten güncellenir. Alarm motoruna dokunmaz (yalnızca PUT /api/alerts/{id}). */
export function AlertLines({ chartRef, items, seriesVer, fmt, decimals, onMove, onEdit, onToggle, onDelete, onMessage }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [ys, setYs] = useState<Record<string, number>>({})
  const [drag, setDrag] = useState<{ id: string; price: number; y: number } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const dragRef = useRef(drag)
  dragRef.current = drag

  // Çizgi konumları: kaydırma/yakınlaştırma/ölçek değişiminde güncel kalsın diye hafif rAF döngüsü (yalnızca değişince state yazar)
  useEffect(() => {
    if (!items.length) { setYs({}); return }
    let raf = 0
    const tick = () => {
      const series = chartRef.current?.getSeries()
      if (series) {
        const next: Record<string, number> = {}
        for (const it of items) { const y = series.priceToCoordinate(it.level); if (y !== null && Number.isFinite(y)) next[it.alert.id] = y as number }
        setYs((prev) => {
          const k = Object.keys(next)
          return k.length === Object.keys(prev).length && k.every((id) => Math.abs((prev[id] ?? -1e9) - next[id]) < 0.5) ? prev : next
        })
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [items, chartRef, seriesVer])

  useEffect(() => {
    if (!drag) return
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setDrag(null) } }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [drag])

  const paneH = () => chartRef.current?.getChart()?.paneSize(0).height ?? 0
  const priceAtY = (y: number): number | null => {
    const p = chartRef.current?.getSeries()?.coordinateToPrice(y)
    return p === null || p === undefined ? null : Number((p as number).toFixed(decimals))
  }
  /** Tutma şeridi üzerindeki tekerlek, altındaki grafiğe iletilir (yakınlaştırma engellenmesin). */
  const forwardWheel = (e: React.WheelEvent) => {
    const under = document.elementsFromPoint(e.clientX, e.clientY).find((n) => !box.current?.contains(n))
    if (under) under.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY, deltaX: e.deltaX, deltaY: e.deltaY, deltaMode: e.deltaMode, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey }))
  }
  // Grafikte sol tuş basılıyken (kaydırma/sürükleme) alarm öğeleri etkileşime girmez; basış alarmın kendisinde başladıysa normal sürükleme çalışır.
  const [panning, setPanning] = useState(false)
  useEffect(() => {
    const down = (e: PointerEvent) => { if (e.button === 0 && !(e.target instanceof Node && box.current?.contains(e.target))) setPanning(true) }
    const end = () => setPanning(false)
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', end, true)
    window.addEventListener('pointercancel', end, true)
    window.addEventListener('blur', end)
    return () => {
      window.removeEventListener('pointerdown', down, true); window.removeEventListener('pointerup', end, true)
      window.removeEventListener('pointercancel', end, true); window.removeEventListener('blur', end)
    }
  }, [])
  const move = (it: AlertLineItem, e: React.PointerEvent) => {
    const r = box.current?.getBoundingClientRect()
    if (!r) return
    const y = Math.max(0, Math.min(paneH(), e.clientY - r.top))
    const price = priceAtY(y)
    if (price !== null && price > 0) setDrag({ id: it.alert.id, price, y })
  }
  const up = async (it: AlertLineItem, e: React.PointerEvent) => {
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId) } catch { /* yakalama yoktu */ }
    const d = dragRef.current
    setDrag(null)
    if (!d || d.id !== it.alert.id || Math.abs(d.price - it.level) < 10 ** -decimals / 2) return
    setBusy(it.alert.id)
    try {
      await onMove(it.alert, d.price)
      onMessage(`Alarm seviyesi güncellendi: ${fmt(it.level)} → ${fmt(d.price)}`)
    } catch (err) {
      onMessage(`Alarm güncellenemedi (çizgi eski yerinde): ${err instanceof Error ? err.message : String(err)}`)
    } finally { setBusy(null) }
  }

  return (
    <div ref={box} className={`pointer-events-none absolute inset-0 z-[15] overflow-hidden ${panning ? '[&_*]:!pointer-events-none' : ''}`} data-testid="alert-lines" data-panning={panning}>
      {items.map((it) => {
        const a = it.alert
        const dragging = drag?.id === a.id
        const y = dragging ? drag.y : ys[a.id]
        if (y === undefined) return null
        const cm = conditionMark(a.condition)
        const level = dragging ? drag.price : it.level
        return (
          <div key={a.id}>
            <div data-testid="alert-line-grab" data-alert-id={a.id} aria-hidden style={{ top: y - 5 }} title={`${cm.text}. Çizginin herhangi bir yerinden tutup sürükleyin`}
              onPointerDown={(e) => { if (busy || e.button !== 0) return; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); move(it, e) }}
              onPointerMove={(e) => { if (e.buttons & 1) move(it, e) }}
              onPointerUp={(e) => { void up(it, e) }}
              onWheel={forwardWheel}
              className="group/grab pointer-events-auto absolute left-0 right-0 h-[10px] cursor-ns-resize">
              <div className={`absolute left-0 right-0 top-1/2 border-t ${dragging ? 'border-bgd-warn' : 'border-transparent group-hover/grab:border-bgd-warn/70'}`} />
            </div>
            {dragging && <div className="pointer-events-none absolute left-0 right-0 border-t-2 border-dashed border-bgd-warn" style={{ top: y }} />}
            <div data-testid="alert-chip" data-alert-id={a.id} data-level={it.level} style={{ top: y - 11, left: 40 }}
              className={`pointer-events-auto absolute flex h-[22px] items-center gap-1 rounded border px-1 text-[12px] shadow ${a.active ? 'border-bgd-warn bg-bgd-panel text-bgd-text' : 'border-bgd-border bg-bgd-panel/80 text-bgd-muted'} ${busy === a.id ? 'opacity-60' : ''}`}>
              <span role="slider" aria-label={`Alarm seviyesi ${a.name || a.symbol}`} aria-valuenow={level} tabIndex={0} title={`${cm.text}. Dikey sürükleyerek seviyeyi değiştirin (bırakınca kaydedilir, Esc iptal)`}
                onPointerDown={(e) => { if (busy) return; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); move(it, e) }}
                onPointerMove={(e) => { if (e.buttons & 1) move(it, e) }}
                onPointerUp={(e) => { void up(it, e) }}
                className="flex cursor-ns-resize select-none items-center gap-1 px-0.5">
                <span className="text-bgd-muted">⠿</span><span>🔔</span><span className="text-bgd-warn">{cm.mark}</span>
                <span className="font-mono">{fmt(level)}</span>{a.name && <span className="max-w-[90px] truncate text-bgd-muted">{a.name}</span>}
              </span>
              <button aria-label="Alarmı düzenle" title="Alarmı düzenle" onClick={() => onEdit(a)} className="rounded p-0.5 hover:bg-bgd-raised"><Pencil size={11} /></button>
              <button aria-label={a.active ? 'Alarmı duraklat' : 'Alarmı etkinleştir'} title={a.active ? 'Alarmı duraklat' : 'Alarmı etkinleştir'} onClick={() => onToggle(a)} className="rounded p-0.5 hover:bg-bgd-raised">{a.active ? <Pause size={11} /> : <Play size={11} />}</button>
              <button aria-label="Alarmı sil" title="Alarmı sil" onClick={() => onDelete(a)} className="rounded p-0.5 text-bgd-down hover:bg-bgd-raised"><Trash2 size={11} /></button>
            </div>
          </div>)
      })}
    </div>
  )
}
