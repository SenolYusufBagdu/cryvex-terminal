// SPDX-License-Identifier: Apache-2.0
import { useMemo, useState } from 'react'
import { ChevronDown, LayoutGrid, Plus, X } from 'lucide-react'
import { Menu, type MenuItem } from './Menu'
import { activePane, LAYOUTS, MAX_TABS } from '../charts/panes.ts'
import { quoteKey, useTabQuotes, type QuoteRef } from '../charts/useTabQuotes.ts'
import { useTabs } from '../charts/tabsStore.ts'
import { exchangeId } from '../services/constants.ts'
import { formatPct, formatPrice } from '../services/format.ts'

const PALETTE = ['#2962ff', '#f0b90b', '#26a69a', '#ab47bc', '#ef5350', '#00acc1', '#8d6e63', '#5c6bc0']
/** Sembolden kararlı rozet rengi (logo değil; yalnızca ayırt etmek için). */
export const badgeColor = (s: string): string => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length] }

/** Başlık çubuğundaki grafik sekmeleri: sembol, canlı fiyat, % değişim, kapat, yeni sekme, sürükleyerek sıralama. */
export function ChartTabs() {
  const { state, store } = useTabs()
  const refs = useMemo<QuoteRef[]>(() => state.tabs.map((t) => { const p = activePane(t); return { exchange: p.exchange, symbol: p.symbol } }), [state.tabs])
  const quotes = useTabQuotes(refs)
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const canClose = state.tabs.length > 1

  const listItems: MenuItem[] = [
    { type: 'header', label: 'Sekmeler' },
    ...state.tabs.map((t): MenuItem => { const p = activePane(t); return { label: `${p.symbol} · ${p.timeframe}${t.layout !== '1' ? ` · ${LAYOUTS[t.layout].label}` : ''}`, checked: t.id === state.active, onClick: () => store.setActiveTab(t.id) } }),
    { type: 'sep' },
    { label: 'Yeni sekme', disabled: state.tabs.length >= MAX_TABS, onClick: () => store.addTab() },
  ]

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1 px-1" data-testid="chart-tabs" role="tablist" aria-label="Grafik sekmeleri">
      <Menu label="Sekme listesi" trigger={<ChevronDown size={14} />} items={listItems} className="no-drag flex h-7 w-6 shrink-0 items-center justify-center rounded text-bgd-muted hover:bg-bgd-raised hover:text-bgd-text" width={280} />
      <div className="flex min-w-0 items-center gap-0.5 overflow-hidden">
        {state.tabs.map((t, i) => {
          const p = activePane(t)
          const q = quotes.get(quoteKey(exchangeId(p.exchange), p.symbol))
          const chg = q?.change_pct ?? null
          const on = t.id === state.active
          const multi = t.panes.length > 1
          return (
            <div key={t.id} role="tab" aria-selected={on} data-testid="chart-tab" data-active={on} data-symbol={p.symbol} title={`${p.exchange} · ${p.symbol} · ${p.timeframe}${multi ? ` — ${LAYOUTS[t.layout].label}` : ''}`}
              draggable onDragStart={(e) => { setDragFrom(i); e.dataTransfer.effectAllowed = 'move' }} onDragEnd={() => { setDragFrom(null); setOver(null) }}
              onDragOver={(e) => { if (dragFrom !== null) { e.preventDefault(); setOver(i) } }} onDrop={(e) => { e.preventDefault(); if (dragFrom !== null) store.moveTab(dragFrom, i); setDragFrom(null); setOver(null) }}
              onClick={() => store.setActiveTab(t.id)} onAuxClick={(e) => { if (e.button === 1 && canClose) { e.preventDefault(); store.closeTab(t.id) } }}
              className={`no-drag group flex h-7 min-w-[92px] max-w-[240px] shrink cursor-pointer items-center gap-1.5 rounded px-2 text-xs ${on ? 'bg-bgd-raised text-bgd-strong' : 'text-bgd-muted hover:bg-bgd-raised/60 hover:text-bgd-text'} ${over === i && dragFrom !== null && dragFrom !== i ? 'outline outline-1 outline-bgd-accent' : ''}`}>
              <span aria-hidden className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white" style={{ background: badgeColor(p.base || p.symbol) }}>{(p.base || p.symbol).slice(0, 1)}</span>
              <span className="truncate font-semibold">{p.symbol}</span>
              {multi && <span className="flex shrink-0 items-center gap-0.5 text-[10px] text-bgd-muted" title={LAYOUTS[t.layout].label}><LayoutGrid size={10} />{t.panes.length}</span>}
              {q && <span data-testid="tab-price" className="hidden truncate font-mono text-[11px] text-bgd-text xl:inline">{formatPrice(q.price)}</span>}
              {chg !== null && <span data-testid="tab-chg" className={`hidden truncate font-mono text-[11px] xl:inline ${chg >= 0 ? 'text-bgd-up' : 'text-bgd-down'}`}>{chg >= 0 ? '▲' : '▼'} {formatPct(chg)}</span>}
              {canClose && (
                <button aria-label={`${p.symbol} sekmesini kapat`} title="Sekmeyi kapat" onClick={(e) => { e.stopPropagation(); store.closeTab(t.id) }}
                  className={`ml-auto flex h-4 w-4 shrink-0 items-center justify-center rounded text-bgd-muted hover:bg-bgd-panel hover:text-bgd-text ${on ? '' : 'opacity-0 group-hover:opacity-100'}`}><X size={12} /></button>
              )}
            </div>
          )
        })}
      </div>
      <button aria-label="Yeni sekme" title={state.tabs.length >= MAX_TABS ? `En fazla ${MAX_TABS} sekme` : 'Yeni sekme'} disabled={state.tabs.length >= MAX_TABS} onClick={() => store.addTab()}
        className="no-drag flex h-7 w-7 shrink-0 items-center justify-center rounded text-bgd-muted hover:bg-bgd-raised hover:text-bgd-text disabled:opacity-40"><Plus size={15} /></button>
    </div>
  )
}
