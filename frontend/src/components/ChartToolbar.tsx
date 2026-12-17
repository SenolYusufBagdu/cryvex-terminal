// SPDX-License-Identifier: Apache-2.0
import { Camera, Maximize2, PenLine, SlidersHorizontal, Activity, LayoutTemplate } from 'lucide-react'
import { CHART_TYPES, EXCHANGES, EXCHANGE_LABEL, TIMEFRAMES, type ChartType, type Exchange } from '../services/constants'
import type { Prefs } from '../services/prefs.ts'
import type { SymbolsState } from '../services/useSymbols.ts'
import { emitCommand } from '../commands/bus.ts'
import { Menu, type MenuItem } from './Menu'
import { SymbolSearch } from './SymbolSearch'

interface Props {
  prefs: Prefs
  symbols: SymbolsState
  onChange: (patch: Partial<Prefs>) => void
  onSelectSymbol: (symbol: string, base: string) => void
  toolbarOpen: boolean
  onToggleToolbar: () => void
  onOpenIndicators: () => void
  onOpenSettings: () => void
  onFullscreen: () => void
  workspaceItems: MenuItem[]
}

const sel = 'h-7 rounded border border-bgd-border bg-bgd-raised px-2 text-xs text-bgd-text outline-none focus:border-bgd-accent'
const iconBtn = 'flex h-7 items-center gap-1.5 rounded px-2 text-xs text-bgd-muted hover:bg-bgd-raised hover:text-bgd-text'
const Sep = () => <div className="mx-1 h-5 w-px bg-bgd-border" />

/** Grafik üstündeki tek satırlık araç çubuğu (borsa, sembol, zaman dilimi, grafik türü, indikatör, düzenler, ayarlar, tam ekran). */
export function ChartToolbar({ prefs, symbols, onChange, onSelectSymbol, toolbarOpen, onToggleToolbar, onOpenIndicators, onOpenSettings, onFullscreen, workspaceItems }: Props) {
  return (
    <div role="toolbar" aria-label="Grafik araç çubuğu" className="flex h-10 shrink-0 items-center gap-1 border-b border-bgd-border bg-bgd-panel px-2" data-testid="chart-toolbar">
      <select aria-label="Borsa" className={sel} value={prefs.exchange} onChange={(e) => onChange({ exchange: e.target.value as Exchange })}>
        {EXCHANGES.map((ex) => <option key={ex} value={ex}>{EXCHANGE_LABEL[ex]}</option>)}
      </select>
      <SymbolSearch symbol={prefs.symbol} exchangeLabel={prefs.exchange} symbols={symbols} onSelect={onSelectSymbol} />
      <Sep />
      <div className="flex items-center gap-0.5" role="group" aria-label="Zaman dilimi">
        {TIMEFRAMES.map((tf) => (
          <button key={tf} aria-pressed={prefs.timeframe === tf} onClick={() => onChange({ timeframe: tf })}
            className={`h-7 rounded px-2 text-xs font-medium transition-colors ${prefs.timeframe === tf ? 'bg-bgd-accent text-white' : 'text-bgd-muted hover:bg-bgd-raised hover:text-bgd-text'}`}>{tf}</button>
        ))}
      </div>
      <Sep />
      <select aria-label="Grafik türü" className={sel} value={prefs.chartType} onChange={(e) => onChange({ chartType: e.target.value as ChartType })}>
        {CHART_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
      </select>
      <button onClick={onOpenIndicators} title="İndikatörler" className={iconBtn}><Activity size={15} />İndikatörler</button>
      <button onClick={onToggleToolbar} aria-pressed={toolbarOpen} title="Çizim araçları (Ctrl+B)" className={`${iconBtn} ${toolbarOpen ? 'bg-bgd-raised text-bgd-text' : ''}`}><PenLine size={15} />Çizim araçları</button>
      <Menu label="Grafik düzenleri" trigger={<><LayoutTemplate size={15} />Grafik düzenleri</>} items={workspaceItems} className={iconBtn} width={260} />
      <div className="flex-1" />
      <button onClick={() => emitCommand({ type: 'screenshot' })} title="Grafik ekran görüntüsü (Alt+S)" aria-label="Ekran görüntüsü" className={iconBtn}><Camera size={15} /></button>
      <button onClick={onOpenSettings} title="Grafik ayarları" className={iconBtn}><SlidersHorizontal size={15} />Ayarlar</button>
      <button onClick={onFullscreen} aria-label="Tam ekran" title="Tam ekran" className="flex h-7 w-7 items-center justify-center rounded text-bgd-muted hover:bg-bgd-raised hover:text-bgd-text"><Maximize2 size={15} /></button>
    </div>
  )
}
