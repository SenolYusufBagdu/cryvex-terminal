// SPDX-License-Identifier: Apache-2.0
import { useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Columns3, FolderPlus, Pencil, Plus, Trash2 } from 'lucide-react'
import { TickPrice } from '../components/TickPrice.tsx'
import { askText } from '../components/PromptDialog.tsx'
import { formatPct, formatPrice, formatVolume } from '../services/format.ts'
import type { ExchangeId, SymbolInfo, Ticker } from '../services/types.ts'
import { formatPips, spreadPips } from '../services/quote.ts'
import type { SymbolsState } from '../services/useSymbols.ts'
import { SORT_KEYS, viewRows, type SortKey, type WatchlistsStore } from './lists.ts'

interface Props {
  exchangeLabel: string
  exchange: ExchangeId
  store: WatchlistsStore
  symbols: SymbolsState
  list: string[]
  favorites: string[]
  tickers: Map<string, Ticker>
  tickerError?: string
  selected: string
  onSelect: (symbol: string, base: string) => void
  onAdd: (symbol: string) => void
  onRemove: (symbol: string) => void
  onToggleFavorite: (symbol: string) => void
  onRetrySymbols: () => void
}

const SORT_LABEL: Record<SortKey, string> = { manual: 'Elle sıralama', name: 'Ada göre', price: 'Fiyata göre', volume: 'Hacme göre', change: 'Değişime göre' }
const SEARCH_LIMIT = 40
const ib = 'flex h-6 w-6 shrink-0 items-center justify-center rounded border border-bgd-border text-bgd-muted hover:border-bgd-accent hover:text-bgd-text disabled:cursor-not-allowed disabled:opacity-40'

function baseOf(symbol: string, info?: SymbolInfo): string {
  return info?.base ?? symbol.replace(/(-USD|USDT)$/, '')
}

export function WatchlistPanel(p: Props) {
  const { store, exchange } = p
  const [query, setQuery] = useState('')
  const [favOnly, setFavOnly] = useState(false)
  const [colsOpen, setColsOpen] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [over, setOver] = useState<number | string | null>(null)
  const dragFrom = useRef<number | null>(null)

  const st = store.state.ex[exchange]
  const active = store.active(exchange)
  const { columns, sort } = store.state
  const manual = sort.key === 'manual' && !favOnly
  const q = query.trim().toUpperCase()

  const results = useMemo(() => {
    if (!q) return []
    const hits = p.symbols.symbols.filter((s) => s.symbol.includes(q) || s.base.includes(q))
    const rank = (s: SymbolInfo) => (s.base === q ? 0 : 2) + (s.quote === 'USDT' || s.quote === 'USD' ? 0 : 1)
    return hits.sort((a, b) => rank(a) - rank(b) || a.symbol.localeCompare(b.symbol)).slice(0, SEARCH_LIMIT)
  }, [q, p.symbols.symbols])

  const rows = useMemo(() => viewRows(active, sort, p.tickers, favOnly, p.favorites), [active, sort, p.tickers, favOnly, p.favorites])
  const listed = p.symbols.status === 'ready'
  const say = (e: string | null) => setMsg(e)

  const ask = async (title: string, initial: string, fn: (v: string) => string | null) => {
    const v = await askText(title, initial, 'Ad')
    if (v === null) return
    say(fn(v))
  }

  const drop = (toIndex: number | null, toGroup?: string) => {
    const from = dragFrom.current
    dragFrom.current = null
    setOver(null)
    if (from === null) return
    const it = active.items[from]
    if (toGroup !== undefined && it?.k === 's') { store.moveToGroup(exchange, it.s, toGroup); return }
    if (toIndex !== null) store.move(exchange, from, toIndex)
  }

  return (
    <div className="flex h-full flex-col" data-testid="watchlist">
      <div className="space-y-1.5 border-b border-bgd-border p-2">
        <div className="flex items-center gap-1">
          <select aria-label="İzleme listesi" value={active.id} onChange={(e) => store.setActive(exchange, e.target.value)}
            className="h-6 min-w-0 flex-1 rounded border border-bgd-border bg-bgd-raised px-1 text-[12px] text-bgd-text outline-none">
            {st.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
          <button className={ib} title="Yeni liste" aria-label="Yeni liste" onClick={() => void ask('Yeni liste', '', (v) => store.createList(exchange, v))}><Plus size={13} /></button>
          <button className={ib} title="Listeyi yeniden adlandır" aria-label="Listeyi yeniden adlandır" onClick={() => void ask('Listeyi yeniden adlandır', active.name, (v) => store.renameList(exchange, active.id, v))}><Pencil size={12} /></button>
          <button className={ib} title="Listeyi sil" aria-label="Listeyi sil" disabled={st.lists.length <= 1} onClick={() => { if (window.confirm(`"${active.name}" listesi silinsin mi?`)) say(store.deleteList(exchange, active.id)) }}><Trash2 size={12} /></button>
          <button className={ib} title="Grup ekle" aria-label="Grup ekle" onClick={() => void ask('Yeni grup', '', (v) => store.addGroup(exchange, v))}><FolderPlus size={13} /></button>
        </div>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`${p.exchangeLabel} sembol ara (ör. SOL)`} aria-label="Sembol ara"
          className="h-7 w-full rounded border border-bgd-border bg-bgd-raised px-2 text-xs text-bgd-text outline-none placeholder:text-bgd-muted focus:border-bgd-accent" />
        {!q && (
          <div className="relative flex items-center gap-1">
            <select value={sort.key} onChange={(e) => store.setSort(e.target.value as SortKey, e.target.value === 'name' ? 'asc' : 'desc')} aria-label="Sıralama"
              className="h-6 min-w-0 flex-1 rounded border border-bgd-border bg-bgd-raised px-1 text-[12px] text-bgd-text outline-none">
              {SORT_KEYS.map((k) => <option key={k} value={k}>{SORT_LABEL[k]}</option>)}
            </select>
            <button className={ib} aria-label={sort.dir === 'asc' ? 'Artan sıra' : 'Azalan sıra'} title={sort.dir === 'asc' ? 'Artan (tıkla: azalan)' : 'Azalan (tıkla: artan)'} disabled={sort.key === 'manual'} onClick={() => store.setSort(sort.key, sort.dir === 'asc' ? 'desc' : 'asc')}>
              {sort.dir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />}</button>
            <button className={`${ib} ${favOnly ? '!border-bgd-warn !text-bgd-warn' : ''}`} onClick={() => setFavOnly((v) => !v)} title="Yalnızca favoriler" aria-label="Yalnızca favoriler" aria-pressed={favOnly}>★</button>
            <button className={ib} onClick={() => setColsOpen((v) => !v)} title="Sütunlar" aria-label="Sütunlar" aria-expanded={colsOpen}><Columns3 size={13} /></button>
            {colsOpen && (
              <div role="group" aria-label="Sütunlar" className="absolute right-0 top-7 z-30 w-40 rounded border border-bgd-border bg-bgd-menu p-2 text-[12px] shadow-xl">
                {([['price', 'Fiyat'], ['change', 'Değişim %'], ['volume', 'Hacim']] as const).map(([k, label]) => (
                  <label key={k} className="flex items-center gap-2 py-0.5 text-bgd-text"><input type="checkbox" aria-label={`Sütun: ${label}`} checked={columns[k]} onChange={(e) => store.setColumns({ [k]: e.target.checked })} />{label}</label>))}
              </div>)}
          </div>
        )}
        {!q && !manual && <p className="text-[11px] text-bgd-muted">Sürükleyerek sıralama için "Elle sıralama" seçin{favOnly ? ' ve favori filtresini kapatın' : ''}.</p>}
        {msg && <p role="alert" className="text-[12px] text-bgd-down">{msg}</p>}
      </div>

      {p.symbols.status === 'error' && (
        <div className="border-b border-bgd-border px-3 py-2 text-[12px] text-bgd-warn">Semboller alınamadı: {p.symbols.error}<button onClick={p.onRetrySymbols} className="ml-2 underline">Yeniden dene</button></div>
      )}
      {p.tickerError && <div className="border-b border-bgd-border px-3 py-1.5 text-[12px] text-bgd-warn">Fiyatlar alınamadı: {p.tickerError}</div>}

      {!q && (
        <div aria-hidden className="flex items-center gap-2 border-b border-bgd-border px-2 py-1 pl-9 pr-6 text-[12px] text-bgd-muted">
          <span className="flex-1">Sembol</span>{columns.price && <span className="w-[92px] text-right">Son</span>}{columns.change && <span className="w-[70px] text-center">Değ%</span>}
        </div>)}
      <ul className="min-h-0 flex-1 overflow-auto">
        {q ? (
          results.length === 0 ? (
            <li className="px-3 py-3 text-[12px] text-bgd-muted">{p.symbols.status === 'loading' ? 'Semboller yükleniyor…' : 'Sonuç yok'}</li>
          ) : results.map((s) => {
            const inList = p.list.includes(s.symbol)
            return (
              <li key={s.symbol} className="flex items-center justify-between px-3 py-1.5 text-xs hover:bg-bgd-raised">
                <button onClick={() => p.onSelect(s.symbol, s.base)} className="flex-1 text-left font-medium text-bgd-text">{s.symbol}</button>
                <button onClick={() => p.onAdd(s.symbol)} disabled={inList} className="rounded border border-bgd-border px-1.5 text-[12px] text-bgd-muted enabled:hover:border-bgd-accent enabled:hover:text-bgd-text disabled:opacity-50">{inList ? '✓' : '+ Ekle'}</button>
              </li>)
          })
        ) : (
          rows.length === 0 ? <li className="px-3 py-3 text-[12px] text-bgd-muted">{favOnly ? 'Favori sembol yok' : 'Liste boş: yukarıdan sembol arayıp ekleyin'}</li> :
          rows.map((r) => {
            if (r.kind === 'group') {
              const gi = active.items.findIndex((i) => i.k === 'g' && i.id === r.id)
              return (
                <li key={`g${r.id}`} data-testid="wl-group" draggable={manual}
                  onDragStart={() => { dragFrom.current = gi }} onDragOver={(e) => { if (dragFrom.current !== null) { e.preventDefault(); setOver(r.id) } }} onDragLeave={() => setOver(null)}
                  onDrop={(e) => { e.preventDefault(); const it = dragFrom.current !== null ? active.items[dragFrom.current] : null; if (it?.k === 's') drop(null, r.id); else drop(gi) }}
                  className={`group flex items-center gap-1 border-y border-bgd-border bg-bgd-panel px-2 py-1 text-[12px] font-semibold uppercase tracking-wide text-bgd-muted ${over === r.id ? 'outline outline-1 outline-bgd-accent' : ''}`}>
                  <button onClick={() => store.toggleGroup(exchange, r.id)} aria-label={r.collapsed ? `${r.name} grubunu aç` : `${r.name} grubunu kapat`} aria-expanded={!r.collapsed} className="w-4 shrink-0">{r.collapsed ? '▸' : '▾'}</button>
                  <span className="flex-1 truncate">{r.name}</span><span className="rounded-full bg-bgd-raised px-1.5 text-[11px] font-normal">{r.count}</span>
                  <button className="opacity-0 hover:text-bgd-text group-hover:opacity-100" aria-label="Grubu yeniden adlandır" onClick={() => void ask('Grubu yeniden adlandır', r.name, (v) => store.renameGroup(exchange, r.id, v))}><Pencil size={11} /></button>
                  <button className="opacity-0 hover:text-bgd-down group-hover:opacity-100" aria-label="Grubu sil (semboller kalır)" title="Grubu sil (semboller listede kalır)" onClick={() => store.removeGroup(exchange, r.id)}><Trash2 size={11} /></button>
                </li>)
            }
            const symbol = r.symbol
            const info = p.symbols.bySymbol.get(symbol)
            const missing = listed && !info
            const t = p.tickers.get(symbol)
            const fav = p.favorites.includes(symbol)
            const up = (t?.change_pct ?? 0) >= 0
            return (
              <li key={symbol} data-testid="wl-row" data-symbol={symbol} draggable={manual}
                onDragStart={() => { dragFrom.current = r.index }} onDragOver={(e) => { if (dragFrom.current !== null) { e.preventDefault(); setOver(r.index) } }} onDragLeave={() => setOver(null)}
                onDrop={(e) => { e.preventDefault(); drop(r.index) }} onDragEnd={() => { dragFrom.current = null; setOver(null) }}
                className={`group flex items-center gap-1 px-2 py-1.5 text-sm ${p.selected === symbol ? 'border-l-2 border-bgd-accent bg-bgd-accent/20 ring-1 ring-inset ring-bgd-accent/40' : 'border-l-2 border-transparent hover:bg-bgd-raised'} ${missing ? 'opacity-50' : ''} ${over === r.index ? 'border-t-2 border-bgd-accent' : ''}`}>
                {manual && <span className="w-3 shrink-0 cursor-grab text-bgd-border group-hover:text-bgd-muted" aria-hidden>⠿</span>}
                <button onClick={() => p.onToggleFavorite(symbol)} className={`w-4 shrink-0 ${fav ? 'text-bgd-warn' : 'text-bgd-border hover:text-bgd-muted'}`} aria-label="Favori">★</button>
                <button onClick={() => p.onSelect(symbol, baseOf(symbol, info))} disabled={missing} className="min-w-0 flex-1 text-left disabled:cursor-not-allowed" title={missing ? `${p.exchangeLabel} borsasında listelenmiyor` : undefined}>
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-semibold leading-tight text-bgd-strong">{symbol}</div>
                      <div className="truncate text-[12px] leading-tight text-bgd-muted" data-col="volume">{missing ? 'Bu borsada yok' : info?.asset_class === 'fx' ? <span data-testid="wl-spread">{`Spread ${t?.bid != null && t?.ask != null ? formatPips(spreadPips({ bid: t.bid, ask: t.ask }, info.pip_size)) : '—'}`}</span> : columns.volume ? `Hacim ${formatVolume(t?.volume_24h)}` : baseOf(symbol, info)}</div>
                    </div>
                    {columns.price && <span data-col="price" className="w-[92px] shrink-0 text-right"><TickPrice testId="wl-price" value={t?.price} text={t ? formatPrice(t.price, info?.price_precision) : '—'} className="font-mono text-[14px] font-medium tabular-nums" /></span>}
                    {columns.change && <span data-col="change" data-dir={t?.change_pct == null ? 'none' : up ? 'up' : 'down'} className={`w-[70px] shrink-0 rounded px-1.5 py-0.5 text-center text-[13px] font-semibold tabular-nums ${t?.change_pct == null ? 'bg-bgd-raised text-bgd-muted' : up ? 'bg-bgd-up/15 text-bgd-up' : 'bg-bgd-down/15 text-bgd-down'}`}>{formatPct(t?.change_pct)}</span>}
                  </div>
                </button>
                <button onClick={() => p.onRemove(symbol)} className="w-4 shrink-0 text-bgd-muted opacity-0 hover:text-bgd-down group-hover:opacity-100" aria-label="Listeden çıkar" title="Listeden çıkar">×</button>
              </li>)
          })
        )}
      </ul>
    </div>
  )
}
