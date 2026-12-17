// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LineStyle, type IPriceLine } from 'lightweight-charts'
import type { AlertDto } from '../alerts/types.ts'
import { priceLineLevel } from '../alerts/forms.ts'
import { CountdownAxisTag, CountdownLabel, useCountdown } from './CandleCountdown'
import { useQuote } from '../services/useQuote.ts'
import { formatPips, spreadOf, spreadPips } from '../services/quote.ts'
import { useFxStatus } from '../services/useFxStatus.ts'
import { useConnectionStatus } from '../services/useConnectionStatus.ts'
import { AlertLines, type AlertLineItem } from './AlertLines'
import type { Prefs } from '../services/prefs.ts'
import { exchangeId, isFxExchange } from '../services/constants'
import { formatPct, formatPrice, formatVolume } from '../services/format.ts'
import type { Candle, Ticker } from '../services/types.ts'
import { useSettings } from '../settings/chartSettings.ts'
import { crosshairTime, offsetLabel } from '../services/tz.ts'
import type { SymbolsState } from '../services/useSymbols.ts'
import { useTheme } from '../theme/useTheme.ts'
import { chartColorsFrom } from './chartTheme.ts'
import { ChartView, type ChartHandle } from './ChartView'
import { useMarketData } from './useMarketData.ts'
import { ageText } from '../services/openPerf.ts'
import { onCommand } from '../commands/bus.ts'
import { ScreenshotDialog } from '../components/ScreenshotDialog'
import type { ToolId as BusToolId } from '../drawings/types.ts'
import { IndicatorLegend } from '../components/IndicatorLegend'
import { IndicatorsDialog } from '../components/IndicatorsDialog'
import { useLinkSync, type LinkProps } from './linkSync.ts'
import { useIndicators } from '../indicators/useIndicators.ts'
import { setActivePaneRef, clearActivePaneRef } from '../drawings/activePane.ts'
import type { DrawingsStore } from '../drawings/store.ts'
import { DrawingBar, DrawingSettings, HiddenDrawings } from '../components/DrawingProps'
import { useDrawings } from '../drawings/useDrawings.ts'
import type { ToolId } from '../drawings/types.ts'
import { ACTIONS, isTypingTarget, shortcutStore, useShortcutMap } from '../shortcuts/shortcuts.ts'
import { ContextMenu, type CtxItem } from '../components/ContextMenu'
import { askText } from '../components/PromptDialog'
import { FavoritesBar } from '../components/DrawingToolbar'
import { InlineTextEditor } from '../components/InlineTextEditor'
import { buildChartMenu } from './chartMenu.ts'
import { catalogEntry } from '../indicators/catalog.ts'

interface Props {
  prefs: Prefs
  symbols: SymbolsState
  /** Çoklu grafik: bu panonun kimliği (gösterge saklama), etkinliği ve çizim görünümü */
  paneId?: string
  /** Çoklu grafik: isteğe bağlı imleç/aralık bağlantısı (bayraklar kapalıysa hiçbir şey paylaşılmaz) */
  link?: LinkProps
  active?: boolean
  /** Birden fazla pano var mı (etkin pano çerçevesi + bağlantı rozeti gösterilir) */
  multi?: boolean
  drawStore?: DrawingsStore
  /** Pano başlığındaki bağlantı rozeti (yalnızca çoklu düzende) */
  linkChip?: React.ReactNode
  indicatorsOpen: boolean
  onCloseIndicators: () => void
  /** Aktif fiyat alarmları grafikte kesikli çizgi olarak gösterilir */
  alerts?: AlertDto[]
  /** Yüklü mumlar değişince (istatistik paneli için) */
  onCandles?: (c: Candle[]) => void
  /** Seçili sembolün en güncel ticker'ı (bid/ask çizgileri için) */
  ticker?: Ticker
  /** Sağ tık: tıklanan fiyata alarm ekle (alarm penceresini önceden doldurur) */
  onAddAlertAt?: (price: number) => void
  /** Sağ tık: görünümü (çalışma alanını) kaydet */
  onSaveLayout?: () => void
  /** Alarm çizgisi sürüklenip bırakılınca (hata fırlatırsa çizgi eski yerine döner) */
  onMoveAlert?: (a: AlertDto, level: number) => Promise<void>
  onEditAlert?: (a: AlertDto) => void
  onToggleAlert?: (a: AlertDto) => void
  onDeleteAlert?: (a: AlertDto) => void
}

async function copyToClipboard(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true } catch { /* izin yok: eski yönteme düş */ }
  try {
    const ta = document.createElement('textarea')
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'
    document.body.appendChild(ta); ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch { return false }
}

const LINE_STYLE = { solid: LineStyle.Solid, dashed: LineStyle.Dashed, dotted: LineStyle.Dotted } as const
const DAILY_PLUS = new Set(['1D', '1W', '1A'])

function findCandle(c: Candle[], t: number): { k: Candle; prev: Candle | null } | null {
  let lo = 0, hi = c.length - 1
  while (lo <= hi) {
    const m = (lo + hi) >> 1
    if (c[m].time === t) return { k: c[m], prev: m > 0 ? c[m - 1] : null }
    if (c[m].time < t) lo = m + 1
    else hi = m - 1
  }
  return null
}

export function ChartPanel({ prefs, symbols, paneId, active = true, multi = false, drawStore, linkChip, link, indicatorsOpen, onCloseIndicators, alerts, onCandles, onAddAlertAt, onSaveLayout, onMoveAlert, onEditAlert, onToggleAlert, onDeleteAlert }: Props) {
  const { colors } = useTheme()
  const { settings } = useSettings()
  const dailyPlus = DAILY_PLUS.has(prefs.timeframe)
  const chartColors = useMemo(() => chartColorsFrom(colors), [colors])
  const indColors = useMemo(() => ({ up: colors.up, down: colors.down }), [colors.up, colors.down])
  const chartRef = useRef<ChartHandle>(null)
  useLinkSync(chartRef, paneId, link)
  const ind = useIndicators(chartRef, indColors, paneId)
  const draw = useDrawings(chartRef, `${prefs.exchange}|${prefs.symbol}`, prefs.timeframe, { store: drawStore, active })
  const [drawMsg, setDrawMsg] = useState<string | null>(null)
  const activeRef = useRef(active)
  activeRef.current = active
  // Etkin pano: çizim araç çubuğu / nesne listesi bu panonun çizim görünümüne ve mesaj kanalına bağlanır
  useEffect(() => {
    if (!active) return
    setActivePaneRef({ store: draw.store, say: setDrawMsg })
    return () => clearActivePaneRef(draw.store)
  }, [active, draw.store])
  const [ctx, setCtx] = useState<{ x: number; y: number; items: CtxItem[] } | null>(null)
  const { map: scMap } = useShortcutMap()
  const [seriesVer, setSeriesVer] = useState(0)
  const [ohlc, setOhlc] = useState<{ k: Candle; prev: Candle | null } | null>(null)
  const hovering = useRef(false)
  const [shotOpen, setShotOpen] = useState(false)

  // Grafik kısayolları (merkezi kısayol deposu; yazı alanlarında ve açık pencerelerde çalışmaz)
  useEffect(() => {
    const ids = ACTIONS.filter((a) => a.scope === 'chart').map((a) => a.id)
    const st = draw.store
    const onKey = (e: KeyboardEvent) => {
      if (!activeRef.current || e.defaultPrevented || isTypingTarget(e.target) || document.querySelector('[role="dialog"]')) return
      const id = shortcutStore().match(e, ids)
      if (!id) return
      const n = st.selectionIds.length
      let handled = true
      switch (id) {
        case 'undo': st.undo(); break
        case 'redo': st.redo(); break
        case 'selectAll': { const c = st.selectAll(); setDrawMsg(c ? `${c} nesne seçildi` : 'Seçilecek nesne yok'); break }
        case 'copy': setDrawMsg(n ? `${st.copy()} nesne kopyalandı` : 'Kopyalanacak seçili nesne yok'); break
        case 'cut': { const c = st.cut(); setDrawMsg(c ? `${c} nesne kesildi (kilitliler yerinde kalır)` : 'Kesilecek seçili nesne yok'); break }
        case 'paste': {
          if (!st.clipboard.length) { setDrawMsg('Panoda nesne yok'); break }
          const cs = chartRef.current?.getCandles() ?? []
          const step = cs.length > 1 ? cs[cs.length - 1].time - cs[cs.length - 2].time : 0
          setDrawMsg(`${st.paste(step * 3)} nesne yapıştırıldı`)
          break
        }
        case 'screenshot': setShotOpen(true); break
        case 'duplicate': if (n) st.duplicateSelected(); else handled = false; break
        case 'delete': if (n) { if (st.removeSelected() === 0) setDrawMsg('Seçili nesneler kilitli; önce kilidi açın') } else handled = false; break
        case 'cancel': if (!draw.cancelCreating()) { if (st.tool) st.setTool(null); else if (n) st.select(null); else handled = false } break
        default:
          if (id.startsWith('tool_')) { const t = id.slice(5) as ToolId; st.setTool(st.tool === t ? null : t) } else handled = false
      }
      if (handled) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [draw.store, draw.cancelCreating])
  // Komut paleti / araç çubuğundan gelen komutlar
  useEffect(() => onCommand((c) => {
    if (!activeRef.current) return
    if (c.type === 'screenshot') setShotOpen(true)
    else if (c.type === 'tool') draw.store.setTool(c.id as BusToolId)
    else if (c.type === 'indicator') ind.add(c.kind)
  }), [draw.store, ind.add])
  useEffect(() => {
    if (!drawMsg) return
    const t = window.setTimeout(() => setDrawMsg(null), 3000)
    return () => window.clearTimeout(t)
  }, [drawMsg])

  const showLast = useCallback(() => {
    const c = chartRef.current?.getCandles() ?? []
    const k = c[c.length - 1]
    if (!k) { setOhlc(null); return }
    setOhlc((o) => (o && o.k.time === k.time && o.k.close === k.close && o.k.high === k.high && o.k.low === k.low && o.k.volume === k.volume ? o : { k: { ...k }, prev: c.length > 1 ? c[c.length - 2] : null }))
  }, [])

  const onChartEvent = useCallback((e: Parameters<typeof ind.onEvent>[0]) => {
    ind.onEvent(e); draw.onEvent(e)
    if (e === 'series' || e === 'ready') setSeriesVer((n) => n + 1)
    if ((e === 'live' || e === 'data') && !hovering.current) showLast()
  }, [ind.onEvent, draw.onEvent, showLast]) // eslint-disable-line react-hooks/exhaustive-deps

  // OHLC bilgisi: crosshair altındaki gerçek mum; imleç dışarıdaysa son mum
  useEffect(() => {
    const chart = chartRef.current?.getChart()
    if (!chart) return
    const h = (p: { time?: unknown }) => {
      if (typeof p.time !== 'number') { hovering.current = false; showLast(); return }
      const r = findCandle(chartRef.current?.getCandles() ?? [], p.time)
      if (!r) return
      hovering.current = true
      setOhlc((o) => (o && o.k.time === r.k.time && o.k.close === r.k.close ? o : { k: { ...r.k }, prev: r.prev }))
    }
    chart.subscribeCrosshairMove(h as never)
    return () => { try { chart.unsubscribeCrosshairMove(h as never) } catch { /* grafik kaldırılmış olabilir */ } }
  }, [seriesVer, showLast])

  // Bu sembolün fiyat alarmları (aktif ve duraklatılmış): sürüklenebilir tutamaçlar
  const alertItems = useMemo<AlertLineItem[]>(() => (alerts ?? [])
    .filter((a) => a.exchange === exchangeId(prefs.exchange) && a.symbol === prefs.symbol)
    .map((a) => ({ alert: a, level: priceLineLevel(a) }))
    .filter((x): x is AlertLineItem => x.level !== null), [alerts, prefs.exchange, prefs.symbol])

  // Aktif fiyat alarmları: ana seride kesikli yatay çizgi (alarm motoru grafikten bağımsızdır; bu yalnızca gösterimdir)
  useEffect(() => {
    const series = chartRef.current?.getSeries()
    if (!series) return
    const lines = (alerts ?? [])
      .filter((a) => a.active && a.exchange === exchangeId(prefs.exchange) && a.symbol === prefs.symbol)
      .map((a) => ({ a, level: priceLineLevel(a) }))
      .filter((x): x is { a: AlertDto; level: number } => x.level !== null)
      .map(({ a, level }) => series.createPriceLine({ price: level, color: colors.warn, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: a.name ? `🔔 ${a.name}` : '🔔' }))
    return () => { for (const l of lines) { try { series.removePriceLine(l) } catch { /* seri değişmiş olabilir */ } } }
  }, [alerts, seriesVer, prefs.exchange, prefs.symbol, colors.warn])

  // Bid/Ask: gerçek zamanlı Best Bid/Ask (Binance bookTicker, Coinbase ticker). Son işlem fiyatı asla yerine kullanılmaz;
  // veri yoksa çizgi çizilmez, bağlantı koptuysa eski değer gösterilmez.
  const conn = useConnectionStatus(exchangeId(prefs.exchange))
  const connected = conn.backend === 'open' && conn.stream?.state === 'connected'
  const qs = useQuote(exchangeId(prefs.exchange), prefs.symbol, true, connected)
  const bid = qs.quote?.bid ?? null
  const ask = qs.quote?.ask ?? null
  const baLines = useRef<{ bid: IPriceLine | null; ask: IPriceLine | null }>({ bid: null, ask: null })
  const hasBid = bid !== null
  const hasAsk = ask !== null
  useEffect(() => {
    const series = chartRef.current?.getSeries()
    if (!series) return
    const b = settings.bidAsk
    const opts = (color: string, title: string) => ({ color, lineWidth: b.width as 1 | 2 | 3 | 4, lineStyle: LINE_STYLE[b.style], axisLabelVisible: b.labels, title })
    const made: IPriceLine[] = []
    baLines.current = { bid: null, ask: null }
    if (b.showBid && hasBid) { const l = series.createPriceLine({ price: baPrice.current.bid ?? 0, ...opts(colors.bid, 'Bid') }); baLines.current.bid = l; made.push(l) }
    if (b.showAsk && hasAsk) { const l = series.createPriceLine({ price: baPrice.current.ask ?? 0, ...opts(colors.ask, 'Ask') }); baLines.current.ask = l; made.push(l) }
    return () => { baLines.current = { bid: null, ask: null }; for (const l of made) { try { series.removePriceLine(l) } catch { /* seri değişmiş olabilir */ } } }
  }, [seriesVer, settings.bidAsk, colors.bid, colors.ask, hasBid, hasAsk, prefs.symbol, prefs.exchange])
  // fiyat değişince çizgi yeniden oluşturulmaz, yalnızca fiyatı güncellenir (gecikmesiz; eksen etiketi çizgiyle birlikte kayar)
  const baPrice = useRef<{ bid: number | null; ask: number | null }>({ bid: null, ask: null })
  baPrice.current = { bid, ask }
  useEffect(() => {
    if (bid !== null) baLines.current.bid?.applyOptions({ price: bid })
    if (ask !== null) baLines.current.ask?.applyOptions({ price: ask })
  }, [bid, ask])
  const spread = qs.quote ? spreadOf(qs.quote) : null
  const fxSt = useFxStatus(isFxExchange(prefs.exchange) || prefs.exchange === 'Pyth' ? exchangeId(prefs.exchange) as 'fx' | 'fxcm' | 'dukascopy' | 'pyth' : null)
  const wantBidAsk = settings.bidAsk.showBid || settings.bidAsk.showAsk

  const exId = exchangeId(prefs.exchange)
  const info = symbols.bySymbol.get(prefs.symbol)
  const listed = symbols.status === 'ready' ? !!info : null
  // Sembol listesi alınamazsa yine de denenir (hata kullanıcıya gösterilir); listede olmayan sembol için istek yapılmaz.
  const enabled = symbols.status === 'error' || listed === true
  const data = useMarketData({ exchange: exId, symbol: prefs.symbol, timeframe: prefs.timeframe, enabled, chartRef })
  const lastK = data.candles.length ? data.candles[data.candles.length - 1] : null
  const cd = useCountdown(prefs.timeframe, connected, lastK ? lastK.time : null)
  useEffect(() => { onCandles?.(data.candles) }, [data.candles, onCandles])

  let message = ''
  if (listed === false) message = `${prefs.symbol}, ${prefs.exchange} borsasında işlem görmüyor veya listelenmiyor. Başka bir sembol seçin.`
  else if (symbols.status === 'loading') message = 'Semboller yükleniyor…'
  else if (data.status === 'loading') message = 'Mumlar yükleniyor…'
  else if (data.status === 'error') message = `Veri alınamadı: ${data.error ?? 'bilinmeyen hata'}`
  else if (data.status === 'ready' && data.candles.length === 0) message = 'Bu sembol için bu zaman diliminde mum verisi yok.'

  const prec = info?.price_precision
  const chg = ohlc?.prev ? ((ohlc.k.close - ohlc.prev.close) / ohlc.prev.close) * 100 : null
  const cls = ohlc && ohlc.k.close >= ohlc.k.open ? 'text-bgd-up' : 'text-bgd-down'

  const prec0 = symbols.bySymbol.get(prefs.symbol)?.price_precision
  const openMenu = (ev: React.MouseEvent) => {
    ev.preventDefault() // tarayıcının/Electron'un varsayılan menüsü grafikte hiç görünmez
    ev.stopPropagation()
    if (draw.store.tool) { draw.cancelCreating(); draw.store.setTool(null); return }
    const { inPane, pt, drawing } = draw.inspect(ev.clientX, ev.clientY)
    if (!inPane) { setCtx(null); return }
    if (drawing && !draw.store.isSelected(drawing.id)) draw.store.select(drawing.id)
    const items = buildChartMenu({
      store: draw.store, pt, drawing,
      fmtPrice: (p) => formatPrice(p, prec0 ?? undefined),
      fmtTime: (t) => crosshairTime(t, dailyPlus) + (dailyPlus ? ' UTC' : ` ${offsetLabel(t * 1000)}`),
      copyText: (text, what) => { void copyToClipboard(text).then((ok) => setDrawMsg(ok ? `${what} kopyalandı: ${text}` : `${what} panoya kopyalanamadı`)) },
      say: setDrawMsg,
      addAlertAt: (price) => onAddAlertAt?.(price),
      openSettings: draw.setEditingId,
      rename: (d) => { void askText('Nesneyi yeniden adlandır', d.name, 'Ad').then((v) => { if (v !== null) draw.store.update(d.id, { name: v.trim().slice(0, 60) }) }) },
      resetView: () => chartRef.current?.resetView(),
      saveLayout: () => onSaveLayout?.(),
      confirmDeleteAll: () => { if (window.confirm(`Bu sembolün ${draw.store.list().length} nesnesi silinsin mi? (Geri alınabilir)`)) draw.store.clearScope() },
      sc: (id) => scMap[id] ?? '',
    })
    setCtx({ x: ev.clientX, y: ev.clientY, items })
  }

  return (
    <div className={`relative min-h-0 flex-1 overflow-hidden bg-bgd-chart ${multi && active ? 'ring-1 ring-inset ring-bgd-accent' : ''}`} data-testid="chart-panel" data-pane-id={paneId} data-active={active}>
      <div className="absolute inset-0 flex">
        <div className="relative min-w-0 flex-1" onContextMenu={openMenu}>
          <ChartView ref={chartRef} candles={data.candles} dataKey={data.dataKey} onNeedOlder={data.loadOlder} chartType={prefs.chartType} colors={chartColors} settings={settings} dailyPlus={dailyPlus} pricePrecision={prec ?? undefined} emptyMessage={message} onEvent={onChartEvent} />
          <div className="pointer-events-none absolute left-2 top-1.5 z-10 flex flex-wrap items-baseline gap-x-3 text-[12px]" data-testid="ohlc-legend">
            <span className="font-semibold text-bgd-chart-text">{prefs.exchange} · {prefs.symbol} · {prefs.timeframe}</span>
            <CountdownLabel text={cd.text} state={cd.state} />
            {ohlc && (
              <span className={`font-mono ${cls}`}>
                <span className="text-bgd-chart-muted">{crosshairTime(ohlc.k.time, dailyPlus)}{dailyPlus ? ' UTC' : ` ${offsetLabel(ohlc.k.time * 1000)}`}</span> A <b>{formatPrice(ohlc.k.open, prec)}</b> Y <b>{formatPrice(ohlc.k.high, prec)}</b> D <b>{formatPrice(ohlc.k.low, prec)}</b> K <b>{formatPrice(ohlc.k.close, prec)}</b>
                {chg !== null && <> {formatPct(chg)}</>} <span className="text-bgd-chart-muted">H {formatVolume(ohlc.k.volume)}</span>
              </span>)}
          </div>
          {linkChip && <div className="absolute bottom-[30px] right-[92px] z-20 flex items-center">{linkChip}</div>}
          <div className="absolute right-[92px] top-9 z-10 flex items-center gap-2 text-[11px] text-bgd-chart-muted">
            {wantBidAsk && qs.health === 'none' && <span className="max-w-[300px] rounded bg-bgd-chart-ctl/80 px-1.5 text-bgd-warn" title="Borsadan gerçek en iyi alış/satış henüz gelmedi; sistem son işlem fiyatını Bid/Ask olarak kullanmaz ve değer uydurmaz.">Bid/Ask verisi bekleniyor ({prefs.exchange})</span>}
            {wantBidAsk && qs.health === 'offline' && <span className="rounded bg-bgd-chart-ctl/80 px-1.5 text-bgd-warn" title="Canlı akış yok: eski Bid/Ask değerleri güncelmiş gibi gösterilmez.">Bağlantı yok — Bid/Ask güncel değil</span>}
            {wantBidAsk && qs.quote && (qs.health === 'live' || qs.health === 'delayed') && (
              <span data-testid="bidask-chip" data-health={qs.health} className={`rounded bg-bgd-chart-ctl/80 px-1.5 font-mono ${qs.health === 'delayed' ? 'opacity-60' : ''}`} title={qs.health === 'delayed' ? `Son güncelleme ${qs.ageSec} sn önce` : 'Borsanın bildirdiği en iyi alış/satış'}>
                <span style={{ color: colors.bid }}>Bid {formatPrice(qs.quote.bid, prec)}</span> · <span style={{ color: colors.ask }}>Ask {formatPrice(qs.quote.ask, prec)}</span>
                {spread && <span className="text-bgd-chart-text" data-testid="spread"> · Spread {formatPrice(spread.abs, prec ?? undefined)} ({spread.pct.toFixed(3)}%){info?.pip_size ? ` · ${formatPips(spreadPips(qs.quote, info.pip_size))}` : ''}</span>}
                {qs.health === 'delayed' && <span className="text-bgd-warn"> · {qs.ageSec} sn önce</span>}
              </span>)}
            {isFxExchange(prefs.exchange) && fxSt.status && (
              <span data-testid="fx-provider" data-enabled={fxSt.status.enabled} className={`rounded bg-bgd-chart-ctl/80 px-1.5 ${fxSt.status.enabled ? 'text-bgd-chart-muted' : 'text-bgd-warn'}`} title={fxSt.status.enabled ? fxSt.status.license_note : (fxSt.status.reason ?? '')}>
                {fxSt.status.enabled ? `${fxSt.status.provider} · ${fxSt.status.license_status === 'acknowledged' ? 'lisans onaylı' : 'kişisel/geliştirme kullanımı'}` : `FX kapalı: ${fxSt.status.reason}`}
              </span>)}
            {prefs.exchange === 'Pyth' && fxSt.status && (
              <span data-testid="pyth-source" data-enabled={fxSt.status.enabled} data-history={fxSt.status.history} className={`rounded bg-bgd-chart-ctl/80 px-1.5 ${fxSt.status.enabled ? 'text-bgd-chart-muted' : 'text-bgd-warn'}`}
                title={fxSt.status.enabled ? `${fxSt.status.candle_source}. Fiyat: Pyth Hermes (${fxSt.status.hermes_url}). Hacim yok (Pyth hacim vermez).` : (fxSt.status.reason ?? '')}>
                {fxSt.status.enabled ? `Pyth · ${fxSt.status.history === 'var' ? 'geçmiş: Pyth REST' : 'yalnızca yerel canlı mum'}${fxSt.status.freshness_s != null ? ` · yayın ${Math.round(fxSt.status.freshness_s)} sn önce` : ''}` : `Pyth kapalı: ${fxSt.status.reason}`}
              </span>)}
            {isFxExchange(prefs.exchange) && fxSt.error && <span className="rounded bg-bgd-chart-ctl/80 px-1.5 text-bgd-warn">FX durumu alınamadı: {fxSt.error}</span>}
            {data.source === 'cache' && (
              <span data-testid="cache-badge" className="rounded bg-bgd-panel/80 px-1.5 text-bgd-warn" title="Gösterilen mumlar yerel önbellekten; en güncel veri alınınca otomatik güncellenir.">
                Önbellek{data.cachedAt ? ` · ${ageText(Date.now() / 1000 - data.cachedAt)} güncellendi` : ''}{data.error ? '' : ' · güncelleniyor…'}
              </span>
            )}
            {data.status === 'error' && <button onClick={data.retry} className="rounded border border-bgd-warn bg-bgd-panel px-1.5 py-0.5 text-bgd-warn hover:bg-bgd-raised">Yeniden dene</button>}
            {data.error && data.status === 'ready' && <span className="max-w-[260px] truncate rounded bg-bgd-panel/80 px-1.5 text-bgd-warn" title={data.error}>⚠ {data.error}</span>}
          </div>
          <CountdownAxisTag chartRef={chartRef} price={lastK ? lastK.close : null} text={cd.text} state={cd.state} color={lastK && lastK.close < lastK.open ? colors.down : colors.up} />
          {onMoveAlert && (
            <AlertLines chartRef={chartRef} items={alertItems} seriesVer={seriesVer} fmt={(p) => formatPrice(p, prec ?? undefined)} decimals={prec ?? 2}
              onMove={onMoveAlert} onEdit={(a) => onEditAlert?.(a)} onToggle={(a) => onToggleAlert?.(a)} onDelete={(a) => onDeleteAlert?.(a)} onMessage={setDrawMsg} />)}
          <IndicatorLegend items={ind.items} rows={ind.legend} onToggle={(u) => ind.update(u, { visible: !ind.items.find((i) => i.uid === u)?.visible })} onRemove={ind.remove} onUpdate={ind.update} />
          {ind.placing && (
            <div className="absolute left-1/2 top-2 z-20 flex -translate-x-1/2 items-center gap-2 rounded border border-bgd-accent bg-bgd-panel px-3 py-1 text-xs text-bgd-text shadow">
              {catalogEntry(ind.placing.kind).name}: {ind.placing.step === 0 && catalogEntry(ind.placing.kind).placement === 'two' ? 'başlangıç mumuna tıklayın' : catalogEntry(ind.placing.kind).placement === 'two' ? 'bitiş mumuna tıklayın' : 'çapa mumuna tıklayın'}
              <button onClick={ind.cancelPlacing} className="rounded border border-bgd-border px-1.5 hover:border-bgd-accent">İptal (Esc)</button>
            </div>
          )}
          <DrawingBar store={draw.store} onSettings={draw.setEditingId} />
          {active && <FavoritesBar store={draw.store} />}
          <HiddenDrawings store={draw.store} />
          <InlineTextEditor store={draw.store} id={draw.inlineId} chartRef={chartRef} onClose={() => draw.setInlineId(null)} onSettings={draw.setEditingId} />
          {(draw.hint || drawMsg) && (
            <div className="absolute bottom-2 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded border border-bgd-border bg-bgd-panel/90 px-3 py-1 text-xs text-bgd-text shadow">
              {draw.hint ?? drawMsg}
              {!draw.hint && <button onClick={() => setDrawMsg(null)} className="text-bgd-muted hover:text-bgd-text" aria-label="Kapat">✕</button>}
            </div>
          )}
        </div>
      </div>
      {ctx && <ContextMenu x={ctx.x} y={ctx.y} items={ctx.items} onClose={() => setCtx(null)} />}
      <DrawingSettings store={draw.store} id={draw.editingId} onClose={() => draw.setEditingId(null)} />
      <ScreenshotDialog open={shotOpen} onClose={() => setShotOpen(false)} capture={() => chartRef.current?.getChart()?.takeScreenshot(true, false) ?? null} exchange={prefs.exchange} symbol={prefs.symbol} timeframe={prefs.timeframe} />
      <IndicatorsDialog open={indicatorsOpen && active} onClose={onCloseIndicators} onAdd={ind.add} />
    </div>
  )
}
