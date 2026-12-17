// SPDX-License-Identifier: Apache-2.0
// Grafik şablonları: mum renkleri + grafik türü + grafik ayarları (saat dilimi ve kısayollar hariç). Kalıcı.
import { useSyncExternalStore } from 'react'
import { CHART_TYPES, type ChartType } from '../services/constants.ts'
import { sanitizeSettings, type ChartSettings } from './chartSettings.ts'
import { CANDLE_KEYS, type CandleColors } from '../theme/tokens.ts'

export interface ChartTemplate {
  id: string
  name: string
  chartType: ChartType
  candleColors: CandleColors
  settings: Omit<ChartSettings, 'timezone'>
}
export const TEMPLATES_KEY = 'bgd.chartTemplates.v1'

const HEX = /^#[0-9a-fA-F]{6}$/
export function sanitizeTemplate(raw: unknown): ChartTemplate | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string' || typeof r.name !== 'string' || !r.name.trim()) return null
  if (!(CHART_TYPES as readonly unknown[]).includes(r.chartType)) return null
  const cc = (r.candleColors && typeof r.candleColors === 'object' ? r.candleColors : {}) as Record<string, unknown>
  const colors = {} as Record<string, string>
  for (const k of CANDLE_KEYS) { if (typeof cc[k] !== 'string' || !HEX.test(cc[k] as string)) return null; colors[k] = cc[k] as string }
  const { timezone: _tz, ...settings } = sanitizeSettings(r.settings)
  void _tz
  return { id: r.id, name: r.name.slice(0, 40), chartType: r.chartType as ChartType, candleColors: colors as CandleColors, settings }
}

interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }
export class TemplateStore {
  private items: ChartTemplate[] = []
  private listeners = new Set<() => void>()
  private version = 0
  private readonly storage: StorageLike | null
  constructor(storage: StorageLike | null = null) {
    this.storage = storage
    try {
      const raw = storage?.getItem(TEMPLATES_KEY)
      const arr = raw ? JSON.parse(raw) : []
      if (Array.isArray(arr)) this.items = arr.map(sanitizeTemplate).filter((t): t is ChartTemplate => !!t)
    } catch (e) { console.error('[BGD] grafik şablonları okunamadı:', e) }
  }
  getVersion = () => this.version
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  list(): ChartTemplate[] { return this.items }
  private commit(items: ChartTemplate[]) {
    this.items = items; this.version += 1
    try { this.storage?.setItem(TEMPLATES_KEY, JSON.stringify(items)) } catch (e) { console.error('[BGD] grafik şablonları kaydedilemedi:', e) }
    this.listeners.forEach((l) => l())
  }
  /** Aynı ad varsa üzerine yazar. */
  save(name: string, t: Omit<ChartTemplate, 'id' | 'name'>): ChartTemplate {
    const n = name.trim().slice(0, 40)
    if (!n) throw new Error('Şablon adı boş olamaz')
    const ex = this.items.find((x) => x.name.toLowerCase() === n.toLowerCase())
    const full: ChartTemplate = { ...t, id: ex?.id ?? `ct-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, name: n }
    this.commit(ex ? this.items.map((x) => (x.id === ex.id ? full : x)) : [...this.items, full])
    return full
  }
  rename(id: string, name: string) {
    const n = name.trim().slice(0, 40)
    if (!n) throw new Error('Şablon adı boş olamaz')
    this.commit(this.items.map((x) => (x.id === id ? { ...x, name: n } : x)))
  }
  remove(id: string) { this.commit(this.items.filter((x) => x.id !== id)) }
}
let singleton: TemplateStore | null = null
export function templateStore(): TemplateStore {
  if (!singleton) {
    let st: StorageLike | null = null
    try { st = typeof localStorage !== 'undefined' ? localStorage : null } catch { st = null }
    singleton = new TemplateStore(st)
  }
  return singleton
}
export function useChartTemplates() {
  const s = templateStore()
  useSyncExternalStore(s.subscribe, s.getVersion)
  return { templates: s.list(), store: s }
}
