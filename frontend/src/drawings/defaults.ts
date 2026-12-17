// SPDX-License-Identifier: Apache-2.0
// Araç başına "varsayılan stilim": kullanıcı bir nesnenin stilini AÇIKÇA "varsayılan yap" derse yeni nesneler bununla başlar.
// Stil şablonlarından (styleTemplates) ve mevcut nesne örneklerinden bağımsızdır: varsayılanı değiştirmek var olan nesneleri değiştirmez,
// bir nesneyi düzenlemek varsayılanı değiştirmez.
import { defaultStyle, type DrawingStyle, type ToolId } from './types.ts'
import { patchFromStyle, sanitizeStylePatch } from './styleTemplates.ts'

export const DRAW_DEFAULTS_KEY = 'bgd.drawDefaults.v1'
type Storage = { getItem(k: string): string | null; setItem(k: string, v: string): void }

export class DrawDefaults {
  private map = new Map<string, Partial<DrawingStyle>>()
  private listeners = new Set<() => void>()
  private storage: Storage | null
  constructor(storage: Storage | null = null) {
    this.storage = storage
    try {
      const raw = storage?.getItem(DRAW_DEFAULTS_KEY)
      const o = raw ? (JSON.parse(raw) as unknown) : null
      if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) this.map.set(k, sanitizeStylePatch(v))
    } catch (e) { console.error('[BGD] varsayılan çizim stilleri okunamadı:', e) }
  }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  has(tool: ToolId): boolean { return this.map.has(tool) }
  /** Yeni nesne stili: yerleşik varsayılan + kullanıcının kaydettiği varsayılan (etiket metni hariç). */
  styleFor(tool: ToolId): DrawingStyle {
    const base = defaultStyle(tool)
    const p = this.map.get(tool)
    return p ? { ...base, ...JSON.parse(JSON.stringify(p)) as Partial<DrawingStyle> } : base
  }
  version = 0
  private commit() {
    this.version++
    try { this.storage?.setItem(DRAW_DEFAULTS_KEY, JSON.stringify(Object.fromEntries(this.map))) } catch (e) { console.error('[BGD] varsayılan çizim stilleri kaydedilemedi:', e) }
    this.listeners.forEach((l) => l())
  }
  set(tool: ToolId, style: DrawingStyle) {
    const p = patchFromStyle(style)
    delete p.label // etiket metni nesneye özgüdür
    this.map.set(tool, p)
    this.commit()
  }
  clear(tool: ToolId) { if (this.map.delete(tool)) this.commit() }
}

let single: DrawDefaults | null = null
export function drawDefaults(): DrawDefaults {
  if (!single) {
    let st: Storage | null = null
    try { st = typeof localStorage !== 'undefined' ? localStorage : null } catch { st = null }
    single = new DrawDefaults(st)
  }
  return single
}
