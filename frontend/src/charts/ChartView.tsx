// SPDX-License-Identifier: Apache-2.0
import { startBarSpacing } from './density.ts'
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  PriceScaleMode,
  LineSeries,
  createChart,
  type IChartApi,
  type LogicalRange,
  type ISeriesApi,
  type SeriesType,
} from 'lightweight-charts'
import type { Candle } from '../services/types'
import type { ChartType } from '../services/constants'
import { heikinAshi, nextHeikinAshi, toLinePoints, toOhlc, type OHLC } from './transform'
import type { ChartColors } from './chartTheme'
import type { ChartSettings } from '../settings/chartSettings.ts'
import { QUICK_RANGES, logicalRangeFor, type QuickRangeKey } from './quickRange.ts'
import { crosshairTime, tickMark } from '../services/tz.ts'

export interface ChartHandle {
  /**
   * Canlı güncelleme: grafikteki SON mumu günceller veya yeni mum ekler.
   * Tüm grafik yeniden çizilmez; yalnızca series.update() çağrılır.
   * `candle.time` mevcut son mumdan küçükse (ör. zaman dilimi değişirken eski veri henüz çizilmişken gelen
   * canlı mum) güncelleme UYGULANMAZ ve false döner; çağıran tam yeniden yayın yapmalıdır.
   */
  updateCandle: (candle: Candle) => boolean
  getChart: () => IChartApi | null
  getSeries: () => ISeriesApi<SeriesType> | null
  /** Grafikte gösterilen (seçili zaman dilimi) mumların çalışma kopyası; değiştirmeyin. */
  getCandles: () => Candle[]
  /** Görünümü sıfırla: son muma git, fiyat ekseni otomatik ölçek */
  resetView: () => void
}

/** İndikatör katmanı için olaylar: grafik hazır, ana seri yenilendi, veri yüklendi, canlı güncelleme. */
export type ChartEvent = 'ready' | 'series' | 'data' | 'live'

interface Props {
  /** Seçili zaman dilimine ait, artan sıralı mumlar. Boşsa "veri yok" gösterilir. */
  candles: Candle[]
  chartType: ChartType
  /** Tema renkleri (arka plan, grid, mum gövde/fitil/kenarlık...). Kimliği sabit tutulmalı (useMemo). */
  colors: ChartColors
  /** Kullanıcı grafik ayarları (kimliği sabit: settingsStore().getState()). */
  settings: ChartSettings
  /** 1D/1W/1A: zaman etiketleri UTC günü olarak gösterilir (mum açılışı UTC 00:00) */
  dailyPlus: boolean
  /** Boş durumda gösterilecek dürüst açıklama (ör. veri kaynağı bağlı değil). */
  emptyMessage: string
  /** Fiyat ekseni hassasiyeti (ondalık basamak). Veri kaynağı bilmiyorsa undefined. */
  pricePrecision?: number
  /** `candles` ile birlikte değişir. Değişirse görünüm sıfırlanır; aynı kalırsa kullanıcının görünümü korunur. */
  dataKey: string
  /** Kullanıcı sol kenara yaklaşınca (daha eski veri gerekli) çağrılır. */
  onNeedOlder?: () => void
  onEvent?: (e: ChartEvent) => void
}


type ViewMode = { type: 'reset' } | { type: 'range'; range: LogicalRange | null; shift: number }

type AnySeries = ISeriesApi<SeriesType>

function seriesOptions(type: ChartType, c: ChartColors, st: ChartSettings) {
  switch (type) {
    case 'Candlestick':
    case 'Heikin Ashi':
      return {
        upColor: c.bullBody, downColor: c.bearBody, borderUpColor: c.bullBorder, borderDownColor: c.bearBorder,
        wickUpColor: c.bullWick, wickDownColor: c.bearWick, borderVisible: st.candle.borderVisible, wickVisible: st.candle.wickVisible,
      }
    case 'Hollow Candles':
      // Yükselen mum içi boş (kenarlık/fitil renginde), düşen mum dolu
      return {
        upColor: 'rgba(0,0,0,0)', downColor: c.bearBody, borderUpColor: c.bullBorder, borderDownColor: c.bearBorder,
        wickUpColor: c.bullWick, wickDownColor: c.bearWick, borderVisible: true, wickVisible: st.candle.wickVisible,
      }
    case 'Bar':
      return { upColor: c.bullBody, downColor: c.bearBody, thinBars: st.candle.thinBars }
    case 'Line':
      return { color: c.bullBody, lineWidth: 2 as const }
    case 'Area':
      return { lineColor: c.bullBody, topColor: `${c.bullBody}55`, bottomColor: `${c.bullBody}05`, lineWidth: 2 as const }
  }
}

function addSeriesFor(chart: IChartApi, type: ChartType, c: ChartColors, st: ChartSettings): AnySeries {
  const opts = { ...seriesOptions(type, c, st), lastValueVisible: st.lastPriceLabel, priceLineVisible: st.lastPriceLine }
  switch (type) {
    case 'Candlestick':
    case 'Hollow Candles':
    case 'Heikin Ashi':
      return chart.addSeries(CandlestickSeries, opts as never) as AnySeries
    case 'Bar':
      return chart.addSeries(BarSeries, opts as never) as AnySeries
    case 'Line':
      return chart.addSeries(LineSeries, opts as never) as AnySeries
    case 'Area':
      return chart.addSeries(AreaSeries, opts as never) as AnySeries
  }
}

export const ChartView = forwardRef<ChartHandle, Props>(function ChartView(
  { candles, chartType, colors, settings, dailyPlus, emptyMessage, pricePrecision, dataKey, onNeedOlder, onEvent },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<IChartApi | null>(null)
  const seriesRef = useRef<AnySeries | null>(null)
  // Canlı güncellemeler için çalışma kopyaları (React state değil: her tick'te render tetiklenmesin)
  const candlesRef = useRef<Candle[]>([])
  const haRef = useRef<OHLC[]>([])
  const chartTypeRef = useRef(chartType)
  chartTypeRef.current = chartType
  const lastKeyRef = useRef<string | null>(null)
  const needOlderRef = useRef(onNeedOlder)
  needOlderRef.current = onNeedOlder
  const onEventRef = useRef(onEvent)
  onEventRef.current = onEvent

  const colorsRef = useRef(colors)
  colorsRef.current = colors
  const lightBg = (() => { const h = colors.background; const n = /^#[0-9a-f]{6}$/i.test(h) ? parseInt(h.slice(1), 16) : 0; return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 > 150 })()
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  // Hollow Candles'ta gövde şeffaf olduğundan son fiyat çizgisi/etiketi rengi son mumun yönünden verilir.
  const syncHollowPriceLine = useCallback(() => {
    const series = seriesRef.current
    const last = candlesRef.current[candlesRef.current.length - 1]
    if (!series || !last || chartTypeRef.current !== 'Hollow Candles') return
    const c = colorsRef.current
    series.applyOptions({ priceLineColor: last.close >= last.open ? c.bullBorder : c.bearBorder } as never)
  }, [])

  const pendingResetRef = useRef(false)
  const goToLatestRef = useRef<() => void>(() => {})

  // Son muma git: son VISIBLE_BARS mumu gösterir, sağda 6 mumluk boşluk bırakır.
  const goToLatest = useCallback(() => {
    const chart = chartRef.current
    if (!chart) return
    const n = candlesRef.current.length
    if (n === 0) return
    const ts = chart.timeScale()
    const width = hostRef.current?.clientWidth ?? 0
    if (width > 0) {
      ts.applyOptions({ barSpacing: startBarSpacing(width) })
    }
    ts.scrollToPosition(6, false)
    chart.priceScale('right').applyOptions({ autoScale: true })
  }, [])

  useEffect(() => { goToLatestRef.current = goToLatest }, [goToLatest])

  const pushData = useCallback((view: ViewMode) => {
    const series = seriesRef.current
    const chart = chartRef.current
    if (!series || !chart) return
    const data = candlesRef.current
    const type = chartTypeRef.current
    let payload: unknown[]
    if (type === 'Line' || type === 'Area') {
      payload = toLinePoints(data)
    } else if (type === 'Heikin Ashi') {
      haRef.current = heikinAshi(data)
      payload = haRef.current
    } else {
      payload = data.map(toOhlc)
    }
    series.setData(payload as never[])
    syncHollowPriceLine()
    const ts = chart.timeScale()
    if (view.type === 'range' && view.range) {
      ts.setVisibleLogicalRange({ from: view.range.from + view.shift, to: view.range.to + view.shift })
    } else if (data.length > 0) {
      // Sıfırlama: fiyat ekseni otomatik ölçeğe döner (elle ölçeklenmiş eksen mumları görünür alan dışında bırakmasın)
      chart.priceScale('right').applyOptions({ autoScale: true })
      goToLatest()
      // Boyut ölçümü henüz bitmemiş olabilir: sonraki karede ve boyut değişince yeniden uygula
      pendingResetRef.current = true
      requestAnimationFrame(() => {
        if (pendingResetRef.current && chartRef.current === chart) goToLatest()
      })
    }
    onEventRef.current?.('data')
  }, [syncHollowPriceLine, goToLatest])

  // Grafik nesnesi: bir kez oluşturulur, sökülürken temizlenir.
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const p = colorsRef.current
    const chart = createChart(host, {
      autoSize: true,
      layout: { attributionLogo: false, background: { type: ColorType.Solid, color: p.background }, textColor: p.text, fontFamily: 'Inter, Segoe UI, sans-serif', panes: { separatorColor: p.border, separatorHoverColor: p.crosshair } },
      grid: { vertLines: { color: p.grid }, horzLines: { color: p.grid } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: p.border, autoScale: true },
      timeScale: { borderColor: p.border, timeVisible: true, secondsVisible: false, rightOffset: 6 },
      handleScroll: true,
      handleScale: true,
    })
    chartRef.current = chart
    onEventRef.current?.('ready')
    // Kapsayıcı boyutu sonradan değişirse (ör. ilk ölçüm) bekleyen sıfırlama yeniden uygulanır
    const ro = new ResizeObserver(() => {
      if (pendingResetRef.current) goToLatestRef.current()
    })
    ro.observe(host)
    const clearPending = () => { pendingResetRef.current = false }
    host.addEventListener('pointerdown', clearPending)
    host.addEventListener('wheel', clearPending, { passive: true })
    window.setTimeout(clearPending, 1500)
    chart.timeScale().subscribeVisibleLogicalRangeChange((r) => {
      if (r && r.from < 20) needOlderRef.current?.()
    })
    return () => {
      ro.disconnect()
      host.removeEventListener('pointerdown', clearPending)
      host.removeEventListener('wheel', clearPending)
      chart.remove()
      chartRef.current = null
      seriesRef.current = null
    }
  }, [])

  // Tema
  useEffect(() => {
    const p = colors
    chartRef.current?.applyOptions({
      layout: { background: { type: ColorType.Solid, color: p.background }, textColor: p.text, panes: { separatorColor: p.border, separatorHoverColor: p.crosshair } },
      grid: { vertLines: { color: p.grid }, horzLines: { color: p.grid } },
      rightPriceScale: { borderColor: p.border },
      timeScale: { borderColor: p.border },
      crosshair: {
        vertLine: { color: p.crosshair, labelBackgroundColor: p.crosshair },
        horzLine: { color: p.crosshair, labelBackgroundColor: p.crosshair },
      },
    })
  }, [colors])

  // Seri: grafik türü değişince yeniden oluşturulur
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    const prevRange = chart.timeScale().getVisibleLogicalRange()
    if (seriesRef.current) chart.removeSeries(seriesRef.current)
    seriesRef.current = addSeriesFor(chart, chartType, colorsRef.current, settingsRef.current)
    pushData({ type: 'range', range: prevRange, shift: 0 })
    onEventRef.current?.('series')
    // renkler burada bilinçli olarak yok (colorsRef): renk değişimi aşağıda applyOptions ile yapılır
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chartType, pushData])


  // Mum renkleri
  useEffect(() => {
    seriesRef.current?.applyOptions({ ...seriesOptions(chartType, colors, settings), lastValueVisible: settings.lastPriceLabel, priceLineVisible: settings.lastPriceLine } as never)
    syncHollowPriceLine()
  }, [chartType, colors, settings, syncHollowPriceLine])

  // Kullanıcı ayarları: grid, crosshair, fiyat/zaman ölçeği, saat dilimi (yalnızca görüntüleme)
  useEffect(() => {
    const chart = chartRef.current
    if (!chart) return
    chart.applyOptions({
      grid: { vertLines: { visible: settings.grid.vert }, horzLines: { visible: settings.grid.horz } },
      crosshair: { mode: settings.crosshairMode === 'magnet' ? CrosshairMode.Magnet : CrosshairMode.Normal },
      rightPriceScale: {
        mode: settings.priceScale.mode === 'log' ? PriceScaleMode.Logarithmic : settings.priceScale.mode === 'percent' ? PriceScaleMode.Percentage : PriceScaleMode.Normal,
        invertScale: settings.priceScale.invert,
      },
      timeScale: {
        rightOffset: settings.timeScale.rightOffset, timeVisible: settings.timeScale.showTime && !dailyPlus,
        tickMarkFormatter: (t: unknown, type: number) => tickMark(t as number, type, dailyPlus, settings.timezone),
      },
      localization: { timeFormatter: (t: unknown) => crosshairTime(t as number, dailyPlus, settings.timezone) },
    })
  }, [settings, dailyPlus])

  // Fiyat hassasiyeti (veri kaynağı bildirirse)
  useEffect(() => {
    if (pricePrecision === undefined) return
    seriesRef.current?.applyOptions({
      priceFormat: { type: 'price', precision: pricePrecision, minMove: 1 / 10 ** pricePrecision },
    } as never)
  }, [pricePrecision, chartType])

  // Veri: anahtar değişince görünüm sıfırlanır; aynı anahtarla gelen veri (eski sayfa, senkronizasyon)
  // kullanıcının görünümünü korur. Eski mumlar eklenince görünüm eklenen mum sayısı kadar kaydırılır;
  // kullanıcı canlı uçtaysa yeni mumları takip eder.
  useEffect(() => {
    const old = candlesRef.current
    const next = candles.map((c) => ({ ...c }))
    const keyChanged = lastKeyRef.current !== dataKey
    lastKeyRef.current = dataKey
    const prevRange = chartRef.current?.timeScale().getVisibleLogicalRange() ?? null
    candlesRef.current = next
    if (keyChanged || old.length === 0 || !prevRange) {
      pushData({ type: 'reset' })
      return
    }
    const first = old[0].time
    const last = old[old.length - 1].time
    const prepended = next.filter((c) => c.time < first).length
    const appended = next.filter((c) => c.time > last).length
    const atLiveEdge = prevRange.to >= old.length - 1
    pushData({ type: 'range', range: prevRange, shift: prepended + (atLiveEdge ? appended : 0) })
  }, [candles, dataKey, pushData])

  useImperativeHandle(
    ref,
    () => ({
      updateCandle(c: Candle) {
        const series = seriesRef.current
        const data = candlesRef.current
        if (!series) return false
        const last = data[data.length - 1]
        if (last && c.time < last.time) return false
        const sameBar = !!last && last.time === c.time
        if (sameBar) data[data.length - 1] = { ...c }
        else data.push({ ...c })

        const type = chartTypeRef.current
        if (type === 'Line' || type === 'Area') {
          series.update({ time: c.time, value: c.close } as never)
        } else if (type === 'Heikin Ashi') {
          const ha = haRef.current
          const prev = sameBar ? ha[ha.length - 2] : ha[ha.length - 1]
          const next = nextHeikinAshi(prev, c)
          if (sameBar) ha[ha.length - 1] = next
          else ha.push(next)
          series.update(next as never)
        } else {
          series.update(toOhlc(c) as never)
        }
        syncHollowPriceLine()
        onEventRef.current?.('live')
        return true
      },
      resetView: () => goToLatestRef.current(),
      getChart: () => chartRef.current,
      getSeries: () => seriesRef.current,
      getCandles: () => candlesRef.current,
    }),
    [syncHollowPriceLine],
  )

  // Zoom: görünür mantıksal aralığı sağ kenara sabitleyerek ölçekler
  const zoom = useCallback((factor: number) => {
    const ts = chartRef.current?.timeScale()
    const r = ts?.getVisibleLogicalRange()
    if (!ts || !r) return
    const width = (r.to - r.from) * factor
    ts.setVisibleLogicalRange({ from: r.to - width, to: r.to })
  }, [])

  const latest = useCallback(() => {
    goToLatest()
  }, [goToLatest])

  const [rangeNote, setRangeNote] = useState<string | null>(null)
  const quickRange = useCallback((key: QuickRangeKey) => {
    const chart = chartRef.current
    const times = candlesRef.current.map((c) => c.time as number)
    const r = logicalRangeFor(times, key)
    if (!chart || !r) return
    chart.timeScale().setVisibleLogicalRange({ from: r.from, to: r.to })
    setRangeNote(r.covered ? null : 'Yüklü geçmiş bu aralığı tam kapsamıyor; yüklü tüm veri gösteriliyor')
  }, [])
  const fit = useCallback(() => chartRef.current?.timeScale().fitContent(), [])

  const fullscreen = useCallback(() => {
    const el = hostRef.current?.parentElement
    if (!el) return
    if (document.fullscreenElement) void document.exitFullscreen()
    else void el.requestFullscreen()
  }, [])

  const btn =
    'h-6 min-w-6 rounded border border-bgd-border bg-bgd-chart-ctl/90 px-1.5 text-[12px] text-bgd-chart-text hover:border-bgd-accent'

  return (
    <div className="absolute inset-0" style={{ background: colors.background }}>
      <div ref={hostRef} className="absolute inset-0" />

      <div className="absolute right-[92px] top-2 z-10 flex items-center gap-1 opacity-50 transition-opacity hover:opacity-100 focus-within:opacity-100">
        <button className={btn} title="Yakınlaştır" aria-label="Yakınlaştır" onClick={() => zoom(0.7)}>+</button>
        <button className={btn} title="Uzaklaştır" aria-label="Uzaklaştır" onClick={() => zoom(1 / 0.7)}>−</button>
        <button className={btn} title="Tümünü sığdır" onClick={fit}>Sığdır</button>
        <button className={btn} title="Son muma git" onClick={latest}>Son muma git</button>
        <button className={btn} title="Tam ekran" onClick={fullscreen}>⛶</button>
      </div>

      <img data-testid="chart-brand" alt="CRYVEX" draggable={false} src={`${import.meta.env.BASE_URL}brand/cryvex-mark${lightBg ? '-light' : ''}.png`} className="pointer-events-none absolute bottom-[40px] left-3 z-10 h-[22px] w-auto opacity-60" />
      <div role="group" aria-label="Hızlı aralık" data-testid="quick-range" className="absolute bottom-[38px] left-[110px] z-10 flex items-center gap-0.5 rounded border border-bgd-border bg-bgd-chart-ctl/80 p-0.5 opacity-60 transition-opacity hover:opacity-100 focus-within:opacity-100">
        {QUICK_RANGES.map((r) => <button key={r.key} data-range={r.key} aria-label={`Aralık ${r.label}`} title={r.title} onClick={() => quickRange(r.key)} className="h-5 rounded px-1.5 text-[11px] text-bgd-chart-muted hover:text-bgd-chart-text">{r.label}</button>)}
        {rangeNote && <span role="status" className="px-1 text-[11px] text-bgd-warn" title={rangeNote}>ⓘ geçmiş sınırlı</span>}
      </div>

      {candles.length === 0 && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-6 text-center">
          <p className="max-w-md rounded border border-bgd-border bg-bgd-panel/90 px-4 py-3 text-xs text-bgd-muted">
            {emptyMessage}
          </p>
        </div>
      )}
    </div>
  )
})
