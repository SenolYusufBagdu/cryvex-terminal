// SPDX-License-Identifier: Apache-2.0
import { useSyncExternalStore } from 'react'
import { themeStore, allThemes, resolveActive } from './store.ts'
import type { ThemeColors, ThemeDef } from './tokens.ts'

export interface UseTheme {
  colors: ThemeColors
  active: ThemeDef
  themes: ThemeDef[]
  defaultId: string
  mode: 'dark' | 'light'
  store: ReturnType<typeof themeStore>
}

/** Aktif tema; tema değişince bu kancayı kullanan tüm bileşenler anında yeniden çizilir. */
export function useTheme(): UseTheme {
  const store = themeStore()
  useSyncExternalStore(store.subscribe, store.getVersion)
  const s = store.getState()
  const active = resolveActive(s)
  return { colors: active.colors, active, themes: allThemes(s), defaultId: s.defaultId, mode: active.mode, store }
}
