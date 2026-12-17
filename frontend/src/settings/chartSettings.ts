// SPDX-License-Identifier: Apache-2.0
// Merkezi grafik ayarları deposu (kalıcı, doğrulamalı). Tema renkleri ayrıdır (theme/store.ts).
import { useSyncExternalStore } from 'react'
import { isTz, setTimezone, type TzId } from '../services/tz.ts'

export type ScaleMode = 'normal' | 'log' | 'percent'
export type LineKind = 'solid' | 'dashed' | 'dotted'

export interface ChartSettings {
  timezone: TzId
  grid: { vert: boolean; horz: boolean }
  /** Grafik crosshair'i: 'normal' serbest, 'magnet' mum değerine yapışır (çizim mıknatısından bağımsız) */
  crosshairMode: 'normal' | 'magnet'
  lastPriceLine: boolean
  lastPriceLabel: boolean
  priceScale: { mode: ScaleMode; invert: boolean }
  timeScale: { rightOffset: number; showTime: boolean }
  candle: { borderVisible: boolean; wickVisible: boolean; thinBars: boolean }
  bidAsk: { showBid: boolean; showAsk: boolean; width: number; style: LineKind; labels: boolean }
}

export const DEFAULT_SETTINGS: ChartSettings = {
  timezone: 'UTC',
  grid: { vert: true, horz: true },
  crosshairMode: 'normal',
  lastPriceLine: true,
  lastPriceLabel: true,
  priceScale: { mode: 'normal', invert: false },
  timeScale: { rightOffset: 6, showTime: true },
  candle: { borderVisible: true, wickVisible: true, thinBars: false },
  bidAsk: { showBid: false, showAsk: false, width: 1, style: 'dashed', labels: true },
}

export const SETTINGS_KEY = 'bgd.chart.v1'

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)
const oneOf = <T extends string>(v: unknown, all: readonly T[], d: T): T => (all.includes(v as T) ? (v as T) : d)
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d)

export function sanitizeSettings(raw: unknown): ChartSettings {
  const r = rec(raw), D = DEFAULT_SETTINGS
  const g = rec(r.grid), ps = rec(r.priceScale), ts = rec(r.timeScale), c = rec(r.candle), b = rec(r.bidAsk)
  return {
    timezone: isTz(r.timezone) ? r.timezone : D.timezone,
    grid: { vert: bool(g.vert, D.grid.vert), horz: bool(g.horz, D.grid.horz) },
    crosshairMode: oneOf(r.crosshairMode, ['normal', 'magnet'], D.crosshairMode),
    lastPriceLine: bool(r.lastPriceLine, D.lastPriceLine),
    lastPriceLabel: bool(r.lastPriceLabel, D.lastPriceLabel),
    priceScale: { mode: oneOf(ps.mode, ['normal', 'log', 'percent'], D.priceScale.mode), invert: bool(ps.invert, D.priceScale.invert) },
    timeScale: { rightOffset: num(ts.rightOffset, 0, 50, D.timeScale.rightOffset), showTime: bool(ts.showTime, D.timeScale.showTime) },
    candle: { borderVisible: bool(c.borderVisible, D.candle.borderVisible), wickVisible: bool(c.wickVisible, D.candle.wickVisible), thinBars: bool(c.thinBars, D.candle.thinBars) },
    bidAsk: { showBid: bool(b.showBid, D.bidAsk.showBid), showAsk: bool(b.showAsk, D.bidAsk.showAsk), width: num(b.width, 1, 4, D.bidAsk.width), style: oneOf(b.style, ['solid', 'dashed', 'dotted'], D.bidAsk.style), labels: bool(b.labels, D.bidAsk.labels) },
  }
}

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] }
interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }

export class SettingsStore {
  private state: ChartSettings
  private listeners = new Set<() => void>()
  private version = 0
  private readonly storage: StorageLike | null
  constructor(storage: StorageLike | null = null) {
    this.storage = storage
    let raw: unknown = null
    try { const s = storage?.getItem(SETTINGS_KEY); raw = s ? JSON.parse(s) : null } catch (e) { console.error('[BGD] grafik ayarları okunamadı:', e) }
    this.state = sanitizeSettings(raw)
    setTimezone(this.state.timezone)
  }
  getState = (): ChartSettings => this.state
  getVersion = (): number => this.version
  subscribe = (fn: () => void): (() => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn) }

  patch(p: DeepPartial<ChartSettings>): void {
    const cur = this.state
    const merged = {
      ...cur, ...p,
      grid: { ...cur.grid, ...p.grid }, priceScale: { ...cur.priceScale, ...p.priceScale }, timeScale: { ...cur.timeScale, ...p.timeScale },
      candle: { ...cur.candle, ...p.candle }, bidAsk: { ...cur.bidAsk, ...p.bidAsk },
    }
    const next = sanitizeSettings(merged)
    if (JSON.stringify(next) === JSON.stringify(cur)) return
    this.state = next
    this.version += 1
    setTimezone(next.timezone)
    try { this.storage?.setItem(SETTINGS_KEY, JSON.stringify(next)) } catch (e) { console.error('[BGD] grafik ayarları kaydedilemedi:', e) }
    this.listeners.forEach((l) => l())
  }
  reset(): void { this.patch(DEFAULT_SETTINGS) }
}

let singleton: SettingsStore | null = null
export function settingsStore(): SettingsStore {
  if (!singleton) {
    let st: StorageLike | null = null
    try { st = typeof localStorage !== 'undefined' ? localStorage : null } catch { st = null }
    singleton = new SettingsStore(st)
  }
  return singleton
}
export function useSettings(): { settings: ChartSettings; store: SettingsStore } {
  const s = settingsStore()
  useSyncExternalStore(s.subscribe, s.getVersion)
  return { settings: s.getState(), store: s }
}
