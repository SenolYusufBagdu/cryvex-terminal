// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { ChartPanel } from './ChartPanel'
import { dropPaneIndicators } from '../indicators/useIndicators.ts'
import { activeTab, LAYOUTS, type PaneState, type TabState } from './panes.ts'
import { useTabs, type TabsStore } from './tabsStore.ts'
import { DrawingToolbar } from '../components/DrawingToolbar'
import { LinkChip } from '../components/LinkChip'
import { drawingsStore } from '../drawings/useDrawings.ts'
import { useActivePaneRef } from '../drawings/activePane.ts'
import { exchangeId } from '../services/constants.ts'
import { prefsOf } from './panes.ts'
import { useSymbols } from '../services/useSymbols.ts'
import type { AlertDto } from '../alerts/types.ts'
import type { Candle } from '../services/types.ts'

type PanelExtra = Omit<React.ComponentProps<typeof ChartPanel>, 'prefs' | 'symbols' | 'paneId' | 'active' | 'multi' | 'drawStore' | 'linkChip' | 'onCandles'>

interface AreaProps extends PanelExtra {
  toolbarOpen: boolean
  symbolsRetry: number
  alerts: AlertDto[]
  onCandles: (c: Candle[]) => void
}

const GUTTER = 6
const MIN_W = 220
const MIN_H = 150

/** Tek pano: kendi sembol listesi, çizim görünümü ve gösterge listesi vardır; veri akışları (REST/WebSocket) sayaçla paylaşılır. */
function ChartPane({ pane, tab, store, multi, retry, extra, onCandles }: { pane: PaneState; tab: TabState; store: TabsStore; multi: boolean; retry: number; extra: PanelExtra; onCandles: (c: Candle[]) => void }) {
  const symbols = useSymbols(exchangeId(pane.exchange), retry)
  const view = useMemo(() => drawingsStore().fork(), [])
  useEffect(() => () => view.dispose(), [view])
  const active = tab.active === pane.id
  const prefs = useMemo(() => prefsOf(pane), [pane])
  const chip = multi ? <LinkChip pane={pane} onChange={(p) => store.setLink(pane.id, p)} /> : undefined
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col" onPointerDownCapture={() => { if (!active) store.setActivePane(pane.id) }} data-testid="chart-pane" data-pane-id={pane.id} data-active={active} data-symbol={pane.symbol} data-timeframe={pane.timeframe}>
      <ChartPanel {...extra} prefs={prefs} symbols={symbols} paneId={pane.id} active={active} multi={multi} drawStore={view} linkChip={chip} link={multi ? { group: pane.group, crosshair: pane.linkCrosshair, range: pane.linkRange } : undefined} onCandles={active ? onCandles : undefined} />
    </div>
  )
}

function Gutter({ axis, index, gridRef, store, label }: { axis: 'cols' | 'rows'; index: number; gridRef: React.RefObject<HTMLDivElement | null>; store: TabsStore; label: string }) {
  const style: React.CSSProperties = axis === 'cols'
    ? { gridColumn: 2 * index + 2, gridRow: '1 / -1', cursor: 'col-resize' }
    : { gridRow: 2 * index + 2, gridColumn: '1 / -1', cursor: 'row-resize' }
  const onDown = (e: React.PointerEvent) => {
    e.preventDefault()
    const el = gridRef.current; if (!el) return
    const total = (axis === 'cols' ? el.clientWidth : el.clientHeight) || 1
    let last = axis === 'cols' ? e.clientX : e.clientY
    const mv = (ev: PointerEvent) => { const cur = axis === 'cols' ? ev.clientX : ev.clientY; store.resize(axis, index, (cur - last) / total); last = cur }
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); store.commit() }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up)
  }
  return <div role="separator" aria-orientation={axis === 'cols' ? 'vertical' : 'horizontal'} aria-label={label} data-testid={`gutter-${axis}-${index}`} style={style} onPointerDown={onDown} onDoubleClick={() => store.resetSizes()}
    className="z-10 bg-bgd-border/60 hover:bg-bgd-accent" title="Sürükleyerek boyutlandırın, çift tıklayınca eşitlenir" />
}

/** Etkin sekmenin çoklu grafik ızgarası + etkin panoya bağlı çizim araç çubuğu. */
export function ChartArea({ toolbarOpen, symbolsRetry, onCandles, ...extra }: AreaProps) {
  const { state, store } = useTabs()
  const tab = activeTab(state)
  const L = LAYOUTS[tab.layout]
  const gridRef = useRef<HTMLDivElement>(null)
  const ap = useActivePaneRef()
  const multi = tab.panes.length > 1
  const cols = tab.cols.flatMap((f, i) => (i ? [`${GUTTER}px`] : []).concat(`minmax(${MIN_W}px, ${f}fr)`)).join(' ')
  const rows = tab.rows.flatMap((f, i) => (i ? [`${GUTTER}px`] : []).concat(`minmax(${MIN_H}px, ${f}fr)`)).join(' ')

  // Kapanan panoların gösterge kayıtları temizlenir (düzen küçülürse / sekme kapanırsa)
  const known = useRef(new Set<string>())
  useEffect(() => {
    const now = new Set(state.tabs.flatMap((t) => t.panes.map((p) => p.id)))
    for (const id of known.current) if (!now.has(id) && id !== 'main') dropPaneIndicators(id)
    known.current = now
  }, [state.tabs])

  const say = useCallback((m: string) => ap?.say(m), [ap])
  return (
    <div className="flex min-h-0 flex-1 bg-bgd-chart" data-testid="chart-area">
      {toolbarOpen && ap && <DrawingToolbar store={ap.store} onMessage={say} />}
      <div ref={gridRef} className="grid min-h-0 min-w-0 flex-1 overflow-auto" style={{ gridTemplateColumns: cols, gridTemplateRows: rows }} data-testid="chart-grid" data-layout={tab.layout} data-tab-id={tab.id}>
        {tab.panes.map((p, i) => (
          <div key={p.id} className="flex min-h-0 min-w-0 flex-col" style={{ gridColumn: 2 * (i % L.cols) + 1, gridRow: 2 * Math.floor(i / L.cols) + 1 }}>
            <ChartPane pane={p} tab={tab} store={store} multi={multi} retry={symbolsRetry} extra={extra} onCandles={onCandles} />
          </div>
        ))}
        {Array.from({ length: L.cols - 1 }, (_, i) => <Gutter key={`c${i}`} axis="cols" index={i} gridRef={gridRef} store={store} label="Grafik genişliği" />)}
        {Array.from({ length: L.rows - 1 }, (_, i) => <Gutter key={`r${i}`} axis="rows" index={i} gridRef={gridRef} store={store} label="Grafik yüksekliği" />)}
      </div>
    </div>
  )
}
