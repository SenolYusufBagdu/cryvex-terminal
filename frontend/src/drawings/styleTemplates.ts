// SPDX-License-Identifier: Apache-2.0
// Nesne stil şablonları: yerleşik BGD şablonları (değiştirilemez) + kullanıcı şablonları (oluştur/yeniden adlandır/sil/uygula). Saf mantık + localStorage.
import { useSyncExternalStore } from 'react'
import type { DrawingStyle, ToolId } from './types.ts'

export const STYLE_TEMPLATES_KEY = 'bgd.styleTemplates.v1'

export interface StyleTemplate {
  id: string
  name: string
  builtin: boolean
  /** Şablonun uygulanacağı araç; layout düzeyinde "tümüne uygula" yalnızca bu türdeki nesnelere uygulanır */
  tool: ToolId
  style: Partial<DrawingStyle>
}

/** Geometriye özgü alanlar şablona alınmaz/uygulanmaz (fibLevels yalnızca Fibonacci şablonunda açıkça vardır). */
const STYLE_KEYS: (keyof DrawingStyle)[] = ['color', 'colorAlt', 'width', 'lineStyle', 'fill', 'fontSize', 'extendLeft', 'extendRight', 'showLabels', 'fibLevels', 'opacity', 'fillColor', 'textColor', 'bold', 'italic', 'align', 'textAlign', 'bgColor', 'bgOpacity', 'borderWidth', 'borderColor', 'label', 'fontFamily', 'boxWidth', 'padding']

export const BUILTIN_TEMPLATES: StyleTemplate[] = [
  { id: 'bgd-support', name: 'BGD Support', builtin: true, tool: 'horizontal', style: { color: '#26a69a', width: 2, lineStyle: 'solid', label: 'Destek', textColor: '#26a69a', opacity: 1 } },
  { id: 'bgd-resistance', name: 'BGD Resistance', builtin: true, tool: 'horizontal', style: { color: '#ef5350', width: 2, lineStyle: 'solid', label: 'Direnç', textColor: '#ef5350', opacity: 1 } },
  { id: 'bgd-trendline', name: 'BGD Trendline', builtin: true, tool: 'trend', style: { color: '#f0b90b', width: 2, lineStyle: 'solid', extendRight: true, showLabels: true, opacity: 1 } },
  { id: 'bgd-fibonacci', name: 'BGD Fibonacci', builtin: true, tool: 'fibRetr', style: { width: 1, lineStyle: 'dashed', fill: 0.08, opacity: 0.9 } },
  { id: 'bgd-supply', name: 'BGD Supply', builtin: true, tool: 'rect', style: { color: '#ef5350', fillColor: '#ef5350', fill: 0.18, width: 1, lineStyle: 'solid', textColor: '#ef5350', opacity: 1 } },
  { id: 'bgd-demand', name: 'BGD Demand', builtin: true, tool: 'rect', style: { color: '#26a69a', fillColor: '#26a69a', fill: 0.18, width: 1, lineStyle: 'solid', textColor: '#26a69a', opacity: 1 } },
]

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** Şablon stilini yalnızca bilinen anahtarlara indirger (kayıt bozuksa güvenli). */
export function sanitizeStylePatch(raw: unknown): Partial<DrawingStyle> {
  const out: Record<string, unknown> = {}
  if (!isObj(raw)) return out as Partial<DrawingStyle>
  for (const k of STYLE_KEYS) if (k in raw) out[k] = raw[k]
  return out as Partial<DrawingStyle>
}

/** Bir çizimin stilinden şablon yaması üretir (yalnızca görsel alanlar; Fibonacci seviyeleri dahil). */
export function patchFromStyle(st: DrawingStyle): Partial<DrawingStyle> {
  return JSON.parse(JSON.stringify(sanitizeStylePatch(st))) as Partial<DrawingStyle>
}

export class StyleTemplateStore {
  private user: StyleTemplate[] = []
  private listeners = new Set<() => void>()
  private version = 0
  private n = 0
  private readonly storage: { getItem(k: string): string | null; setItem(k: string, v: string): void } | null
  constructor(storage: StyleTemplateStore['storage'] = null) {
    this.storage = storage
    try {
      const raw = storage?.getItem(STYLE_TEMPLATES_KEY)
      const arr = raw ? (JSON.parse(raw) as unknown) : []
      if (Array.isArray(arr)) {
        for (const t of arr) {
          if (!isObj(t) || typeof t.id !== 'string' || typeof t.name !== 'string' || typeof t.tool !== 'string') continue
          this.user.push({ id: t.id, name: t.name.slice(0, 40), builtin: false, tool: t.tool as ToolId, style: sanitizeStylePatch(t.style) })
        }
      }
    } catch (e) { console.error('[BGD] stil şablonları okunamadı:', e) }
  }
  getVersion = () => this.version
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  all(): StyleTemplate[] { return [...BUILTIN_TEMPLATES, ...this.user] }
  get(id: string): StyleTemplate | undefined { return this.all().find((t) => t.id === id) }
  private commit() {
    this.version += 1
    try { this.storage?.setItem(STYLE_TEMPLATES_KEY, JSON.stringify(this.user)) } catch (e) { console.error('[BGD] stil şablonları kaydedilemedi:', e) }
    this.listeners.forEach((l) => l())
  }
  /** Aynı adlı kullanıcı şablonu varsa üzerine yazar; yerleşik adlar ayrılmıştır. Hata metni veya null. */
  save(name: string, tool: ToolId, style: DrawingStyle): string | null {
    const nm = name.trim().slice(0, 40)
    if (!nm) return 'Şablon adı boş olamaz'
    if (BUILTIN_TEMPLATES.some((t) => t.name.toLowerCase() === nm.toLowerCase())) return 'Bu ad yerleşik bir şablona ait; başka ad seçin'
    const patch = patchFromStyle(style)
    const ex = this.user.find((t) => t.name.toLowerCase() === nm.toLowerCase())
    if (ex) { ex.tool = tool; ex.style = patch } else this.user.push({ id: `u${Date.now().toString(36)}${(this.n++).toString(36)}`, name: nm, builtin: false, tool, style: patch })
    this.commit()
    return null
  }
  rename(id: string, name: string): string | null {
    const t = this.user.find((x) => x.id === id)
    if (!t) return 'Yerleşik şablonlar yeniden adlandırılamaz'
    const nm = name.trim().slice(0, 40)
    if (!nm) return 'Şablon adı boş olamaz'
    if (this.all().some((x) => x.id !== id && x.name.toLowerCase() === nm.toLowerCase())) return 'Bu ad zaten kullanılıyor'
    t.name = nm; this.commit(); return null
  }
  remove(id: string): boolean {
    const i = this.user.findIndex((t) => t.id === id)
    if (i < 0) return false
    this.user.splice(i, 1); this.commit(); return true
  }
}

let singleton: StyleTemplateStore | null = null
export function styleTemplates(): StyleTemplateStore {
  if (!singleton) {
    let st: StyleTemplateStore['storage'] = null
    try { st = typeof localStorage !== 'undefined' ? localStorage : null } catch { st = null }
    singleton = new StyleTemplateStore(st)
  }
  return singleton
}
export function useStyleTemplates() {
  const s = styleTemplates()
  useSyncExternalStore(s.subscribe, s.getVersion)
  return s
}
