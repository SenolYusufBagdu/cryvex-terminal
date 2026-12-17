// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react'
import { marketSocket } from './marketSocket.ts'
import { quoteHealth, type QuoteHealth } from './quote.ts'
import type { ExchangeId, Quote } from './types.ts'

export interface QuoteState {
  quote: Quote | null
  health: QuoteHealth
  /** son güncellemeden bu yana saniye */
  ageSec: number | null
}

/**
 * Seçili sembolün gerçek zamanlı Best Bid/Ask'i. Sembol/borsa değişince önceki değer atılır; bağlantı kopunca veya
 * yeniden kurulunca (resync) eski fiyat güncel gösterilmez. Güncellemeler kare başına bir kez uygulanır.
 */
export function useQuote(exchange: ExchangeId, symbol: string, enabled: boolean, connected: boolean): QuoteState {
  const [state, setState] = useState<{ quote: Quote | null; at: number | null }>({ quote: null, at: null })
  const [now, setNow] = useState(() => Date.now())
  const pending = useRef<Quote | null>(null)

  useEffect(() => {
    setState({ quote: null, at: null })
    pending.current = null
    if (!enabled) return
    const sock = marketSocket()
    const unsub = sock.subscribe({ exchange, kind: 'quote', symbol })
    let raf = 0
    const flush = () => {
      raf = 0
      const q = pending.current
      pending.current = null
      if (q) setState({ quote: q, at: Date.now() })
    }
    const off = sock.on((m) => {
      if (m.type === 'quote' && m.exchange === exchange && m.symbol === symbol) {
        const { type: _t, ...q } = m
        void _t
        pending.current = q
        if (!raf) raf = requestAnimationFrame(flush)
      } else if (m.type === 'resync') {
        pending.current = null
        setState({ quote: null, at: null })
      }
    })
    return () => { off(); unsub(); if (raf) cancelAnimationFrame(raf); pending.current = null }
  }, [exchange, symbol, enabled])

  // bağlantı koptuğunda önceki değer silinir (yeniden bağlanınca taze değer gelir)
  useEffect(() => { if (!connected) setState({ quote: null, at: null }) }, [connected])
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])

  const health = quoteHealth({ hasQuote: state.quote !== null, connected, receivedAt: state.at, now })
  return { quote: health === 'offline' ? null : state.quote, health, ageSec: state.at === null ? null : Math.max(0, Math.round((now - state.at) / 1000)) }
}
