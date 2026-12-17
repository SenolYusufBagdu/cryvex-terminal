// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import type { SymbolInfo } from '../services/types.ts'
import type { SymbolsState } from '../services/useSymbols.ts'

const LIMIT = 40

/** Üst araç çubuğu sembol arama/seçimi: borsanın TÜM listelenmiş sembollerinde arar. */
export function SymbolSearch({ symbol, exchangeLabel, symbols, onSelect }: {
  symbol: string
  exchangeLabel: string
  symbols: SymbolsState
  onSelect: (symbol: string, base: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const ref = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    input.current?.focus()
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('mousedown', down); window.addEventListener('keydown', key)
    return () => { window.removeEventListener('mousedown', down); window.removeEventListener('keydown', key) }
  }, [open])

  const needle = q.trim().toUpperCase()
  const results = useMemo(() => {
    const all = symbols.symbols
    const hits = needle ? all.filter((s) => s.symbol.includes(needle) || s.base.includes(needle)) : all
    const rank = (s: SymbolInfo) => (s.base === needle ? 0 : s.base.startsWith(needle) ? 1 : 2) + (s.quote === 'USDT' || s.quote === 'USD' ? 0 : 3)
    return [...hits].sort((a, b) => rank(a) - rank(b) || a.symbol.localeCompare(b.symbol)).slice(0, LIMIT)
  }, [needle, symbols.symbols])

  return (
    <div ref={ref} className="relative">
      <button aria-label="Sembol ara" aria-haspopup="listbox" onClick={() => { setOpen((o) => !o); setQ('') }}
        className="flex h-7 items-center gap-1.5 rounded border border-bgd-border bg-bgd-raised px-2 text-xs font-semibold text-bgd-text hover:border-bgd-accent">
        <Search size={13} className="text-bgd-muted" />{symbol}
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 w-72 rounded border border-bgd-border bg-bgd-menu shadow-xl">
          <div className="border-b border-bgd-border p-2">
            <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} aria-label={`${exchangeLabel} sembol ara`} placeholder={`${exchangeLabel} sembol ara (ör. SOL)`}
              onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) { onSelect(results[0].symbol, results[0].base); setOpen(false) } }}
              className="h-7 w-full rounded border border-bgd-border bg-bgd-raised px-2 text-xs text-bgd-text outline-none focus:border-bgd-accent" />
          </div>
          <ul role="listbox" className="max-h-72 overflow-auto">
            {symbols.status === 'loading' && <li className="px-3 py-3 text-[12px] text-bgd-muted">Semboller yükleniyor…</li>}
            {symbols.status === 'error' && <li className="px-3 py-3 text-[12px] text-bgd-warn">Semboller alınamadı: {symbols.error}</li>}
            {symbols.status === 'ready' && results.length === 0 && <li className="px-3 py-3 text-[12px] text-bgd-muted">Sonuç yok</li>}
            {results.map((s) => (
              <li key={s.symbol} role="option" aria-selected={s.symbol === symbol}>
                <button onClick={() => { onSelect(s.symbol, s.base); setOpen(false) }}
                  className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-bgd-raised ${s.symbol === symbol ? 'text-bgd-accent' : 'text-bgd-text'}`}>
                  <span className="font-medium">{s.symbol}</span><span className="text-[11px] text-bgd-muted">{s.base} / {s.quote}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
