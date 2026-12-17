// SPDX-License-Identifier: Apache-2.0
import { useMemo } from 'react'
import { useWatchlists } from './lists.ts'
import type { ExchangeId } from '../services/types'

/** Seçili borsanın aktif listesi (geriye dönük uyumlu arayüz) + tam yönetim deposu. */
export function useWatchlist(exchange: ExchangeId) {
  const store = useWatchlists()
  const st = store.state.ex[exchange]
  // yalnızca durum değişince yeni dizi (abonelik/efekt bağımlılıkları kararlı kalsın)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const list = useMemo(() => store.symbols(exchange), [st, exchange])
  return {
    store, exchange, list, favorites: st.favorites,
    add: (s: string) => store.add(exchange, s), remove: (s: string) => store.remove(exchange, s), toggleFavorite: (s: string) => store.toggleFavorite(exchange, s),
  }
}
