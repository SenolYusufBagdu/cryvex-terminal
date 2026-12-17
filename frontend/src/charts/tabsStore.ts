// SPDX-License-Identifier: Apache-2.0
// Sekme/pano durum deposu: kalıcılık (bgd.tabs.v1) + etkin panonun tercihlerini eski anahtara (bgd.prefs.v2) yansıtma.
import { useSyncExternalStore } from 'react'
import { DEFAULT_PREFS, type Prefs } from '../services/prefs.ts'
import {
  LINKS_VERSION, activePane, activeTab, addTab, closeTab, cycleTab, initialState, moveTab, patchPane, prefsOf, resizeFr, sanitizeTabs, setLayout, setLink,
  type LayoutId, type LinkPatch, type PanePatch, type TabState, type TabsState,
} from './panes.ts'

export const TABS_KEY = 'bgd.tabs.v1'
export const PREFS_KEY = 'bgd.prefs.v2'
export interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }

export class TabsStore {
  private st: TabsState
  private listeners = new Set<() => void>()
  version = 0
  private storage: StorageLike | null
  constructor(storage: StorageLike | null) {
    this.storage = storage
    this.st = this.load()
    this.persist()
  }
  private readPrefs(): Prefs {
    try {
      const raw = this.storage?.getItem(PREFS_KEY)
      return raw ? ({ ...DEFAULT_PREFS, ...JSON.parse(raw) } as Prefs) : DEFAULT_PREFS
    } catch { return DEFAULT_PREFS }
  }
  private load(): TabsState {
    const prefs = this.readPrefs()
    try {
      const raw = this.storage?.getItem(TABS_KEY)
      if (raw) { const s = sanitizeTabs(JSON.parse(raw), prefs); if (s) return s }
    } catch (e) { console.error('[BGD] sekme durumu okunamadı:', e) }
    return initialState(prefs) // eski kullanıcılar: mevcut tercihlerden tek sekme/tek grafik
  }
  private persist() {
    try {
      this.storage?.setItem(TABS_KEY, JSON.stringify({ ...this.st, linksV: LINKS_VERSION }))
      this.storage?.setItem(PREFS_KEY, JSON.stringify(prefsOf(activePane(activeTab(this.st)))))
    } catch (e) { console.error('[BGD] sekme durumu kaydedilemedi:', e) }
  }
  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  getVersion = (): number => this.version
  getState = (): TabsState => this.st
  private set(next: TabsState, save = true) {
    if (next === this.st) return
    this.st = next; this.version++
    if (save) this.persist()
    this.listeners.forEach((l) => l())
  }
  private mapActive(fn: (t: TabState) => TabState, save = true) {
    const cur = activeTab(this.st)
    const t = fn(cur)
    if (t === cur) return
    this.set({ ...this.st, tabs: this.st.tabs.map((x) => (x.id === cur.id ? t : x)) }, save)
  }

  // --- etkin sekme / pano ---
  setActiveTab(id: string) { if (this.st.tabs.some((t) => t.id === id) && id !== this.st.active) this.set({ ...this.st, active: id }) }
  setActivePane(paneId: string) { this.mapActive((t) => (t.panes.some((p) => p.id === paneId) && t.active !== paneId ? { ...t, active: paneId } : t)) }
  patchPane(paneId: string, p: PanePatch) { this.mapActive((t) => patchPane(t, paneId, p)) }
  /** Etkin panonun tercihlerini (toolbar/palet) günceller; farklı olan alanlar bağlantı kurallarıyla yayılır. */
  setActivePrefs(next: Prefs) {
    this.mapActive((t) => {
      const cur = prefsOf(activePane(t)); const diff: PanePatch = {}
      for (const k of ['exchange', 'symbol', 'base', 'timeframe', 'chartType'] as const) if (cur[k] !== next[k]) (diff as Record<string, unknown>)[k] = next[k]
      return Object.keys(diff).length ? patchPane(t, t.active, diff) : t
    })
  }
  setLink(paneId: string, p: LinkPatch) { this.mapActive((t) => setLink(t, paneId, p)) }
  setLayout(layout: LayoutId) { this.mapActive((t) => setLayout(t, layout)) }
  /** Sürükleme sırasında kalıcılık yazmadan canlı oranlar; bırakınca `commit()`. */
  resize(axis: 'cols' | 'rows', i: number, delta: number, save = false) { this.mapActive((t) => ({ ...t, [axis]: resizeFr(t[axis], i, delta) }), save) }
  resetSizes() { this.mapActive((t) => ({ ...t, cols: t.cols.map(() => 1 / t.cols.length), rows: t.rows.map(() => 1 / t.rows.length) })) }
  commit() { this.persist() }

  // --- sekmeler ---
  addTab(pr?: Prefs) { this.set(addTab(this.st, pr ?? prefsOf(activePane(activeTab(this.st))))) }
  closeTab(id: string) { this.set(closeTab(this.st, id)) }
  moveTab(from: number, to: number) { this.set(moveTab(this.st, from, to)) }
  cycleTab(d: number) { this.set(cycleTab(this.st, d)) }
}

let singleton: TabsStore | null = null
export function tabsStore(): TabsStore {
  if (!singleton) {
    let st: Storage | null = null
    try { st = window.localStorage } catch { /* depolama yok: bellekte çalışır */ }
    singleton = new TabsStore(st)
  }
  return singleton
}
export function useTabs() {
  const store = tabsStore()
  useSyncExternalStore(store.subscribe, store.getVersion)
  return { state: store.getState(), store }
}
