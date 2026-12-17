// SPDX-License-Identifier: Apache-2.0
// Etkin grafik panosunun çizim görünümü ve mesaj kanalı (çizim araç çubuğu, nesne listesi, ayarlar bunu kullanır).
import { useSyncExternalStore } from 'react'
import type { DrawingsStore } from './store.ts'
import { drawingsStore } from './useDrawings.ts'

export interface ActivePaneRef { store: DrawingsStore; say: (m: string) => void }
let cur: ActivePaneRef | null = null
let ver = 0
const ls = new Set<() => void>()
export function setActivePaneRef(p: ActivePaneRef | null): void {
  if (cur?.store === p?.store && cur?.say === p?.say) return
  cur = p; ver++; ls.forEach((l) => l())
}
/** Yalnızca verilen pano hâlâ etkinse temizler (sıralama yarışlarını önler). */
export function clearActivePaneRef(store: DrawingsStore): void { if (cur?.store === store) setActivePaneRef(null) }
const sub = (l: () => void) => { ls.add(l); return () => { ls.delete(l) } }
export function useActivePaneRef(): ActivePaneRef | null {
  useSyncExternalStore(sub, () => ver)
  return cur
}
/** Etkin panonun görünümü; pano yoksa kök depo. */
export function useActiveStore(): DrawingsStore { return useActivePaneRef()?.store ?? drawingsStore() }
