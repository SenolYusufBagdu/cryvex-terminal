// SPDX-License-Identifier: Apache-2.0
// Çalışma alanları: panel yerleşimi + tema + zaman dilimi + grafik türü (+ isteğe bağlı sembol) anlık görüntüsü. Kalıcıdır.
import { useSyncExternalStore } from 'react'
import { CHART_TYPES, TIMEFRAMES, type ChartType, type Timeframe } from '../services/constants.ts'
import { DEFAULT_UI, sanitizeUi, type UiState } from './uiStore.ts'

export interface Workspace {
  id: string
  name: string
  builtin: boolean
  ui: UiState
  /** Yoksa aktif tema değişmez */
  themeId?: string
  timeframe?: Timeframe
  chartType?: ChartType
}

export const WS_KEY = 'bgd.workspaces.v1'

export const BUILTIN_WORKSPACES: Workspace[] = [
  { id: 'ws-default', name: 'Default', builtin: true, ui: { ...DEFAULT_UI }, timeframe: '1D', chartType: 'Candlestick' },
  { id: 'ws-minimal', name: 'Minimal', builtin: true, ui: { ...DEFAULT_UI, toolbar: false, rightOpen: false, bottomOpen: false }, chartType: 'Candlestick' },
  { id: 'ws-technical', name: 'Technical Analysis', builtin: true, ui: { ...DEFAULT_UI, toolbar: true, rightOpen: true, rightTab: 'objects', rightW: 360, bottomOpen: true, bottomH: 220, bottomTab: 'active' }, timeframe: '4H', chartType: 'Candlestick' },
]

interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }

export function sanitizeWorkspace(raw: unknown): Workspace | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string' || typeof r.name !== 'string' || !r.name.trim()) return null
  return {
    id: r.id, name: r.name.slice(0, 40), builtin: false, ui: sanitizeUi(r.ui),
    themeId: typeof r.themeId === 'string' ? r.themeId : undefined,
    timeframe: (TIMEFRAMES as readonly unknown[]).includes(r.timeframe) ? (r.timeframe as Timeframe) : undefined,
    chartType: (CHART_TYPES as readonly unknown[]).includes(r.chartType) ? (r.chartType as ChartType) : undefined,
  }
}

export class WorkspaceStore {
  private custom: Workspace[] = []
  private listeners = new Set<() => void>()
  private version = 0
  private readonly storage: StorageLike | null
  constructor(storage: StorageLike | null = null) {
    this.storage = storage
    try {
      const raw = storage?.getItem(WS_KEY)
      const arr = raw ? JSON.parse(raw) : []
      if (Array.isArray(arr)) this.custom = arr.map(sanitizeWorkspace).filter((w): w is Workspace => !!w)
    } catch (e) { console.error('[BGD] çalışma alanları okunamadı:', e) }
  }
  getVersion = () => this.version
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  all(): Workspace[] { return [...BUILTIN_WORKSPACES, ...this.custom] }
  private commit(c: Workspace[]) {
    this.custom = c; this.version += 1
    try { this.storage?.setItem(WS_KEY, JSON.stringify(c)) } catch (e) { console.error('[BGD] çalışma alanları kaydedilemedi:', e) }
    this.listeners.forEach((l) => l())
  }
  /** Aynı adlı özel çalışma alanı varsa üzerine yazar; hazır adlarla çakışırsa reddeder. */
  save(name: string, snap: Omit<Workspace, 'id' | 'name' | 'builtin'>): Workspace {
    const n = name.trim().slice(0, 40)
    if (!n) throw new Error('Ad boş olamaz')
    if (BUILTIN_WORKSPACES.some((b) => b.name.toLowerCase() === n.toLowerCase())) throw new Error('Bu ad hazır bir çalışma alanına ait')
    const ex = this.custom.find((w) => w.name.toLowerCase() === n.toLowerCase())
    const w: Workspace = { ...snap, id: ex?.id ?? `ws-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, name: n, builtin: false }
    this.commit(ex ? this.custom.map((c) => (c.id === ex.id ? w : c)) : [...this.custom, w])
    return w
  }
  remove(id: string) { if (this.custom.some((c) => c.id === id)) this.commit(this.custom.filter((c) => c.id !== id)) }
}

let singleton: WorkspaceStore | null = null
export function workspaceStore(): WorkspaceStore {
  if (!singleton) {
    let st: StorageLike | null = null
    try { st = typeof localStorage !== 'undefined' ? localStorage : null } catch { st = null }
    singleton = new WorkspaceStore(st)
  }
  return singleton
}
export function useWorkspaces() {
  const s = workspaceStore()
  useSyncExternalStore(s.subscribe, s.getVersion)
  return { workspaces: s.all(), store: s }
}
