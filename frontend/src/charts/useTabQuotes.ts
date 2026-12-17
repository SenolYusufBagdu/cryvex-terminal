// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useRef, useState } from 'react'
import { api } from '../services/api.ts'
import { exchangeId, type Exchange } from '../services/constants.ts'
import { marketSocket } from '../services/marketSocket.ts'
import type { ExchangeId, Ticker } from '../services/types.ts'

export interface QuoteRef { exchange: Exchange; symbol: string }
export const quoteKey = (exchange: string, symbol: string) => `${exchange}|${symbol}`

/**
 * Sekme başlıkları için canlı fiyat/% değişim. İlk değer REST'ten, sonrası WebSocket'ten (500 ms'de bir toplanır).
 * Abonelikler sayaçlıdır: aynı sembolü izleme listesi/grafik de kullanıyorsa AYNI akış paylaşılır.
 */
export function useTabQuotes(refs: QuoteRef[]): Map<string, Ticker> {
  const [quotes, setQuotes] = useState<Map<string, Ticker>>(new Map())
  const pending = useRef(new Map<string, Ticker>())
  const wanted = useMemo(() => {
    const m = new Map<ExchangeId, Set<string>>()
    for (const r of refs) { const id = exchangeId(r.exchange); (m.get(id) ?? m.set(id, new Set()).get(id)!).add(r.symbol) }
    return m
  }, [refs])
  const sig = [...wanted].map(([e, s]) => `${e}:${[...s].sort().join(',')}`).sort().join(';')

  useEffect(() => {
    const ctrl = new AbortController()
    const sock = marketSocket()
    const unsubs: Array<() => void> = []
    const load = () => {
      for (const [ex, set] of wanted) {
        api.tickers(ex, [...set].slice(0, 100), ctrl.signal)
          .then((res) => setQuotes((q) => { const n = new Map(q); for (const t of res.tickers) n.set(quoteKey(t.exchange, t.symbol), t); return n }))
          .catch(() => { /* fiyat gösterilemezse sekmede yalnızca sembol görünür */ })
      }
    }
    load()
    for (const [ex, set] of wanted) for (const symbol of set) unsubs.push(sock.subscribe({ exchange: ex, kind: 'ticker', symbol }))
    const off = sock.on((m) => {
      if (m.type === 'ticker' && wanted.get(m.exchange)?.has(m.symbol)) {
        const { type: _t, ...t } = m; void _t
        pending.current.set(quoteKey(m.exchange, m.symbol), t)
      } else if (m.type === 'resync') load()
    })
    const timer = setInterval(() => {
      if (!pending.current.size) return
      const b = pending.current; pending.current = new Map()
      setQuotes((q) => { const n = new Map(q); for (const [k, v] of b) n.set(k, v); return n })
    }, 500)
    return () => { ctrl.abort(); clearInterval(timer); off(); unsubs.forEach((u) => u()) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig])
  return quotes
}
