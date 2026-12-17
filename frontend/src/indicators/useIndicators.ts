// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { Time } from 'lightweight-charts'
import type { ChartEvent, ChartHandle } from '../charts/ChartView'
import { catalogEntry, defaultParams, STORAGE_KEY_INDICATORS, type Instance, type InstanceKind } from './catalog.ts'
import { IndicatorRenderer, type LegendRow } from './renderer.ts'

/** Pano başına gösterge listesi tek anahtarda tutulur: { [panoKimliği]: Instance[] }. İlk ("main") pano eski anahtarla da uyumludur. */
export const PANE_IND_KEY = 'bgd.paneInd.v1'
export const MAIN_PANE = 'main'

function readMap(): Record<string, Instance[]> {
  try {
    const raw = localStorage.getItem(PANE_IND_KEY)
    const v = raw ? (JSON.parse(raw) as unknown) : null
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, Instance[]>) : {}
  } catch (err) {
    console.error('[BGD] pano göstergeleri okunamadı:', err)
    return {}
  }
}
function load(paneId: string): Instance[] {
  const m = readMap()
  if (Array.isArray(m[paneId])) return m[paneId]
  if (paneId !== MAIN_PANE) return []
  try { // geriye uyumluluk: çoklu grafikten önceki tek liste
    const raw = localStorage.getItem(STORAGE_KEY_INDICATORS)
    const v = raw ? (JSON.parse(raw) as { items?: Instance[] }) : null
    return Array.isArray(v?.items) ? v.items : []
  } catch (err) {
    console.error('[BGD] indikatör ayarları okunamadı:', err)
    return []
  }
}
function save(paneId: string, items: Instance[]): void {
  const m = readMap(); m[paneId] = items
  localStorage.setItem(PANE_IND_KEY, JSON.stringify(m))
  if (paneId === MAIN_PANE) localStorage.setItem(STORAGE_KEY_INDICATORS, JSON.stringify({ items }))
}
/** Kapatılan panonun göstergelerini siler (artık gösterilmeyecek). */
export function dropPaneIndicators(paneId: string): void {
  try { const m = readMap(); if (paneId in m) { delete m[paneId]; localStorage.setItem(PANE_IND_KEY, JSON.stringify(m)) } } catch { /* depolama yok */ }
}

export interface Placing { kind: InstanceKind; step: 0 | 1; from?: number }

const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

export function useIndicators(chartRef: RefObject<ChartHandle | null>, colors: { up: string; down: string }, paneId: string = MAIN_PANE) {
  const [items, setItems] = useState<Instance[]>(() => load(paneId))
  const [placing, setPlacing] = useState<Placing | null>(null)
  const [legend, setLegend] = useState<LegendRow[]>([])
  const rendererRef = useRef<IndicatorRenderer | null>(null)
  const itemsRef = useRef(items)
  itemsRef.current = items
  const colorsRef = useRef(colors)
  colorsRef.current = colors
  const placingRef = useRef(placing)
  placingRef.current = placing
  const timer = useRef<number | null>(null)

  useEffect(() => {
    try {
      save(paneId, items)
    } catch (err) {
      console.error('[BGD] indikatör ayarları kaydedilemedi:', err)
    }
  }, [items, paneId])

  const rebuild = useCallback(() => {
    const h = chartRef.current
    const r = rendererRef.current
    if (!h || !r) return
    r.rebuild(itemsRef.current, h.getCandles(), colorsRef.current)
    setLegend(r.legend(null))
  }, [chartRef])

  const onEvent = useCallback((e: ChartEvent) => {
    const h = chartRef.current
    if (!h) return
    if (e === 'ready') {
      const chart = h.getChart()
      if (!chart) return
      rendererRef.current?.destroy()
      const r = new IndicatorRenderer(chart, () => chartRef.current?.getSeries() ?? null)
      rendererRef.current = r
      chart.subscribeCrosshairMove((p) => setLegend(r.legend(p.time === undefined ? null : (p.time as number))))
      chart.subscribeClick((p) => {
        const pl = placingRef.current
        if (!pl || p.time === undefined) return
        const t = p.time as Time as number
        const entry = catalogEntry(pl.kind)
        if (entry.placement === 'two' && pl.step === 0) {
          const next: Placing = { ...pl, step: 1, from: t }
          placingRef.current = next // art arda tıklamalarda render beklenmeden görünür olsun
          setPlacing(next)
          return
        }
        const params = defaultParams(pl.kind)
        if (pl.kind === 'avwap') params.anchorTime = t
        else if (pl.kind === 'vpAnchored') params.from = t
        else { params.from = Math.min(pl.from ?? t, t); params.to = Math.max(pl.from ?? t, t) }
        setItems((s) => [...s, { uid: uid(), kind: pl.kind, params, visible: true, colors: {} }])
        placingRef.current = null
        setPlacing(null)
      })
      return
    }
    const r = rendererRef.current
    if (!r) return
    if (e === 'series') rebuild()
    else if (e === 'data') { r.refreshData(h.getCandles()); setLegend(r.legend(null)) }
    else if (timer.current === null) {
      // canlı tick: hesap en fazla 4 kez/sn
      timer.current = window.setTimeout(() => {
        timer.current = null
        const rr = rendererRef.current
        const hh = chartRef.current
        if (rr && hh) { rr.refreshData(hh.getCandles()); setLegend(rr.legend(null)) }
      }, 250)
    }
  }, [chartRef, rebuild])

  useEffect(() => { rebuild() }, [items, colors.up, colors.down, rebuild])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPlacing(null) }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      if (timer.current !== null) window.clearTimeout(timer.current)
    }
  }, [])

  const add = useCallback((kind: InstanceKind) => {
    if (catalogEntry(kind).placement) setPlacing({ kind, step: 0 })
    else setItems((s) => [...s, { uid: uid(), kind, params: defaultParams(kind), visible: true, colors: {} }])
  }, [])
  const remove = useCallback((id: string) => setItems((s) => s.filter((i) => i.uid !== id)), [])
  const update = useCallback((id: string, patch: Partial<Instance>) => setItems((s) => s.map((i) => (i.uid === id ? { ...i, ...patch } : i))), [])

  return { items, add, remove, update, placing, cancelPlacing: () => setPlacing(null), legend, onEvent }
}
