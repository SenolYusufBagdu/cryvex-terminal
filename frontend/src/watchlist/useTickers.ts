// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react'
import { api } from '../services/api.ts'
import { marketSocket } from '../services/marketSocket.ts'
import type { ExchangeId, Ticker } from '../services/types.ts'

const FLUSH_MS = 500
const MAX_SYMBOLS = 100

export interface TickersState {
  tickers: Map<string, Ticker>
  /** Sembol bazlı REST hataları (ör. Coinbase'de tek bir ürün için istek başarısız) */
  errors: Record<string, string>
  error?: string
}

/** İlk değerler REST'ten, sonraki güncellemeler WebSocket'ten gelir. UI güncellemeleri 500 ms'de bir toplanır. */
export function useTickers(exchange: ExchangeId, symbols: string[], enabled: boolean): TickersState {
  const [state, setState] = useState<TickersState>({ tickers: new Map(), errors: {} })
  const pending = useRef(new Map<string, Ticker>())
  const names = symbols.slice(0, MAX_SYMBOLS)
  const nameKey = names.join(',')

  useEffect(() => {
    setState({ tickers: new Map(), errors: {} })
    pending.current.clear()
  }, [exchange])

  useEffect(() => {
    if (!enabled || names.length === 0) return
    const ctrl = new AbortController()
    const load = () =>
      api
        .tickers(exchange, names, ctrl.signal)
        .then((res) =>
          setState((s) => {
            const tickers = new Map(s.tickers)
            for (const t of res.tickers) tickers.set(t.symbol, t)
            return { tickers, errors: res.errors }
          }),
        )
        .catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return
          setState((s) => ({ ...s, error: err instanceof Error ? err.message : String(err) }))
        })
    void load()

    const sock = marketSocket()
    const unsubs = names.map((symbol) => sock.subscribe({ exchange, kind: 'ticker', symbol }))
    const off = sock.on((m) => {
      if (m.type === 'ticker' && m.exchange === exchange) {
        const { type: _t, ...ticker } = m
        void _t
        pending.current.set(ticker.symbol, ticker)
      } else if (m.type === 'resync') {
        void load()
      }
    })
    const timer = setInterval(() => {
      if (pending.current.size === 0) return
      const batch = pending.current
      pending.current = new Map()
      setState((s) => {
        const tickers = new Map(s.tickers)
        for (const [k, v] of batch) tickers.set(k, v)
        return { ...s, tickers, error: undefined }
      })
    }, FLUSH_MS)

    return () => {
      ctrl.abort()
      clearInterval(timer)
      off()
      unsubs.forEach((u) => u())
    }
    // names, nameKey ile temsil edilir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exchange, nameKey, enabled])

  return state
}
