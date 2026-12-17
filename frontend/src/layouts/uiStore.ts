// SPDX-License-Identifier: Apache-2.0
// Merkezi arayüz yerleşimi deposu: panel açık/kapalı durumu, genişlik/yükseklik, aktif sekmeler. Kalıcıdır.
import { useSyncExternalStore } from 'react'

export const RIGHT_TABS = [
  { id: 'watchlist', label: 'Watchlist' },
  { id: 'objects', label: 'Nesne Listesi' },
  { id: 'info', label: 'Sembol Bilgisi' },
  { id: 'alerts', label: 'Alarm' },
  { id: 'stats', label: 'İstatistik' },
  { id: 'mtf', label: 'Çoklu TF' },
] as const
export type RightTab = (typeof RIGHT_TABS)[number]['id']

export const BOTTOM_TABS = [
  { id: 'history', label: 'Alarm Geçmişi' },
  { id: 'active', label: 'Aktif Alarmlar' },
  { id: 'notifications', label: 'Bildirimler' },
  { id: 'logs', label: 'Veri Günlükleri' },
  { id: 'system', label: 'Sistem Durumu' },
] as const
export type BottomTab = (typeof BOTTOM_TABS)[number]['id']

export interface UiState {
  toolbar: boolean
  rightOpen: boolean
  rightW: number
  rightTab: RightTab
  bottomOpen: boolean
  bottomH: number
  bottomTab: BottomTab
}

export const UI_KEY = 'bgd.ui.v2'
export const LIMITS = { rightW: [240, 640], bottomH: [100, 520] } as const
export const DEFAULT_UI: UiState = {
  toolbar: true, rightOpen: true, rightW: 340, rightTab: 'watchlist', bottomOpen: true, bottomH: 200, bottomTab: 'history',
}

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.max(lo, Math.min(hi, Math.round(v)))

/** Kayıtlı/dış kaynaklı veriyi doğrular; bozuk alanlar varsayılana döner. */
export function sanitizeUi(raw: unknown): UiState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const bool = (k: keyof UiState, d: boolean) => (typeof r[k] === 'boolean' ? (r[k] as boolean) : d)
  const num = (k: 'rightW' | 'bottomH') => (typeof r[k] === 'number' && Number.isFinite(r[k]) ? clamp(r[k] as number, LIMITS[k]) : DEFAULT_UI[k])
  const rt = RIGHT_TABS.some((t) => t.id === r.rightTab) ? (r.rightTab as RightTab) : DEFAULT_UI.rightTab
  const bt = BOTTOM_TABS.some((t) => t.id === r.bottomTab) ? (r.bottomTab as BottomTab) : DEFAULT_UI.bottomTab
  return {
    toolbar: bool('toolbar', DEFAULT_UI.toolbar), rightOpen: bool('rightOpen', DEFAULT_UI.rightOpen), rightW: num('rightW'), rightTab: rt,
    bottomOpen: bool('bottomOpen', DEFAULT_UI.bottomOpen), bottomH: num('bottomH'), bottomTab: bt,
  }
}

interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }

export class UiStore {
  private state: UiState
  private listeners = new Set<() => void>()
  private version = 0
  private readonly storage: StorageLike | null

  constructor(storage: StorageLike | null = null) {
    this.storage = storage
    let raw: unknown = null
    try { const s = storage?.getItem(UI_KEY); raw = s ? JSON.parse(s) : null } catch (e) { console.error('[BGD] yerleşim okunamadı:', e) }
    this.state = sanitizeUi(raw)
  }

  getState = (): UiState => this.state
  getVersion = (): number => this.version
  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn) }

  patch(p: Partial<UiState>): void {
    const next = sanitizeUi({ ...this.state, ...p })
    if (JSON.stringify(next) === JSON.stringify(this.state)) return
    this.state = next
    this.version += 1
    try { this.storage?.setItem(UI_KEY, JSON.stringify(next)) } catch (e) { console.error('[BGD] yerleşim kaydedilemedi:', e) }
    this.listeners.forEach((l) => l())
  }

  toggle(name: 'toolbar' | 'right' | 'bottom'): void {
    if (name === 'toolbar') this.patch({ toolbar: !this.state.toolbar })
    else if (name === 'right') this.patch({ rightOpen: !this.state.rightOpen })
    else this.patch({ bottomOpen: !this.state.bottomOpen })
  }

  /** Bir sekmeyi açar: panel kapalıysa açılır. */
  openRight(tab: RightTab): void { this.patch({ rightOpen: true, rightTab: tab }) }
  openBottom(tab: BottomTab): void { this.patch({ bottomOpen: true, bottomTab: tab }) }
}

let singleton: UiStore | null = null
export function uiStore(): UiStore {
  if (!singleton) {
    let st: StorageLike | null = null
    try { st = typeof localStorage !== 'undefined' ? localStorage : null } catch { st = null }
    singleton = new UiStore(st)
  }
  return singleton
}

export function useUi(): { ui: UiState; store: UiStore } {
  const s = uiStore()
  useSyncExternalStore(s.subscribe, s.getVersion)
  return { ui: s.getState(), store: s }
}
