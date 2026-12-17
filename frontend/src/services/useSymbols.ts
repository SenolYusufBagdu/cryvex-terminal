// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react'
import { api } from './api.ts'
import type { ExchangeId, SymbolInfo } from './types.ts'

export interface SymbolsState {
  status: 'loading' | 'ready' | 'error'
  symbols: SymbolInfo[]
  bySymbol: Map<string, SymbolInfo>
  error?: string
}

const cache = new Map<ExchangeId, SymbolInfo[]>()
const EMPTY: SymbolsState = { status: 'loading', symbols: [], bySymbol: new Map() }

function ready(list: SymbolInfo[]): SymbolsState {
  return { status: 'ready', symbols: list, bySymbol: new Map(list.map((s) => [s.symbol, s])) }
}

/** Borsanın işlem gören sembolleri (borsa başına bir kez çekilir, oturum boyunca önbellekte tutulur). */
export function useSymbols(exchange: ExchangeId, retryToken = 0): SymbolsState {
  const [state, setState] = useState<SymbolsState>(() => (cache.has(exchange) ? ready(cache.get(exchange)!) : EMPTY))

  useEffect(() => {
    const cached = cache.get(exchange)
    if (cached) {
      setState(ready(cached))
      return
    }
    setState(EMPTY)
    const ctrl = new AbortController()
    api
      .symbols(exchange, ctrl.signal)
      .then((list) => {
        cache.set(exchange, list)
        setState(ready(list))
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        setState({ status: 'error', symbols: [], bySymbol: new Map(), error: err instanceof Error ? err.message : String(err) })
      })
    return () => ctrl.abort()
  }, [exchange, retryToken])

  return state
}
