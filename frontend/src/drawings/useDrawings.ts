// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react'
import type { IChartApi } from 'lightweight-charts'
import type { ChartEvent, ChartHandle } from '../charts/ChartView'
import { DrawingsLayer } from './layer.ts'
import { DrawingsStore } from './store.ts'

let singleton: DrawingsStore | null = null
/** Tüm uygulama için tek depo; tarayıcı depolaması yoksa/engelliyse bellekte çalışır ve bu açıkça uyarılır. */
export function drawingsStore(): DrawingsStore {
  if (!singleton) {
    let storage: Storage | null = null
    try {
      storage = window.localStorage
    } catch (err) {
      console.warn('[BGD] localStorage kullanılamıyor; çizimler kalıcı olmayacak:', err)
    }
    singleton = new DrawingsStore(storage)
  }
  return singleton
}

const editListeners = new Set<(id: string) => void>()
/** Nesne listesi/menü gibi dış bileşenlerden çizim ayar penceresini açar. */
export function requestDrawingEdit(id: string): void { editListeners.forEach((l) => l(id)) }

export function useDrawings(chartRef: RefObject<ChartHandle | null>, scope: string, timeframe = '', opts: { store?: DrawingsStore; active?: boolean } = {}) {
  const store = opts.store ?? drawingsStore()
  const active = opts.active ?? true
  useSyncExternalStore(store.subscribe, store.getVersion)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [inlineId, setInlineId] = useState<string | null>(null)
  const [hint, setHint] = useState<string | null>(null)
  const layerRef = useRef<DrawingsLayer | null>(null)
  const chartObj = useRef<IChartApi | null>(null)

  useEffect(() => { store.setScope(scope) }, [store, scope])
  useEffect(() => { store.setTimeframe(timeframe) }, [store, timeframe])
  // Nesne listesi/menüden gelen "ayarları aç" isteği yalnızca etkin panoda açılır
  useEffect(() => { if (!active) return; editListeners.add(setEditingId); return () => { editListeners.delete(setEditingId) } }, [active])

  useEffect(() => {
    const save = () => store.save()
    window.addEventListener('beforeunload', save)
    return () => {
      window.removeEventListener('beforeunload', save)
      store.save()
      layerRef.current?.detach()
      layerRef.current = null
    }
  }, [store])

  const onEvent = useCallback((e: ChartEvent) => {
    const h = chartRef.current
    if (!h) return
    const chart = h.getChart()
    const series = h.getSeries()
    if (e === 'ready' && chart && chartObj.current !== chart) {
      layerRef.current?.detach()
      layerRef.current = null
      chartObj.current = chart
    }
    if (e === 'series' && chart && series) {
      if (!layerRef.current) {
        const layer = new DrawingsLayer(store, chart.chartElement(), () => chartRef.current?.getCandles() ?? [])
        layer.onEdit = (id) => { if (store.get(id)?.tool === 'text') setInlineId(id); else setEditingId(id) }
        layer.onHint = setHint
        layer.attach(chart, series)
        layerRef.current = layer
      } else {
        layerRef.current.rebind(chart, series)
      }
    }
  }, [chartRef, store])

  const cancelCreating = useCallback(() => layerRef.current?.cancelCreating() ?? false, [])
  const inspect = useCallback((x: number, y: number) => layerRef.current?.inspect(x, y) ?? { inPane: false, pt: null, drawing: null }, [])
  return { store, editingId, setEditingId, inlineId, setInlineId, hint, onEvent, cancelCreating, inspect }
}
