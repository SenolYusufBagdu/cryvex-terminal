// SPDX-License-Identifier: Apache-2.0
// Merkezi klavye kısayolları: tanımlar, tuş birleşimi normalleştirme, çakışma/rezerve denetimi, kalıcı özelleştirme.
import { useSyncExternalStore } from 'react'

export type ActionScope = 'chart' | 'app'
export interface ActionDef { id: string; label: string; def: string; scope: ActionScope }

export const ACTIONS: readonly ActionDef[] = [
  { id: 'undo', label: 'Geri al', def: 'Ctrl+Z', scope: 'chart' },
  { id: 'redo', label: 'Yinele', def: 'Ctrl+Y', scope: 'chart' },
  { id: 'copy', label: 'Seçili nesneyi kopyala', def: 'Ctrl+C', scope: 'chart' },
  { id: 'paste', label: 'Yapıştır', def: 'Ctrl+V', scope: 'chart' },
  { id: 'cut', label: 'Kes', def: 'Ctrl+X', scope: 'chart' },
  { id: 'selectAll', label: 'Grafik nesnelerini seç', def: 'Ctrl+A', scope: 'chart' },
  { id: 'delete', label: 'Seçili nesneyi sil', def: 'Delete', scope: 'chart' },
  { id: 'cancel', label: 'Aktif işlemi iptal et', def: 'Escape', scope: 'chart' },
  { id: 'duplicate', label: 'Seçili nesneyi çoğalt', def: 'Ctrl+D', scope: 'chart' },
  { id: 'tool_trend', label: 'Araç: Trend Line', def: 'Alt+T', scope: 'chart' },
  { id: 'tool_horizontal', label: 'Araç: Horizontal Line', def: 'Alt+H', scope: 'chart' },
  { id: 'tool_hray', label: 'Araç: Horizontal Ray', def: 'Alt+J', scope: 'chart' },
  { id: 'tool_vertical', label: 'Araç: Vertical Line', def: 'Alt+V', scope: 'chart' },
  { id: 'tool_cross', label: 'Araç: Cross Line', def: 'Alt+C', scope: 'chart' },
  { id: 'tool_rect', label: 'Araç: Rectangle', def: 'Alt+Shift+R', scope: 'chart' },
  { id: 'saveLayout', label: 'Çalışma alanını kaydet', def: 'Ctrl+S', scope: 'app' },
  { id: 'saveWorkspaceAs', label: 'Çalışma alanını farklı kaydet', def: 'Ctrl+Shift+S', scope: 'app' },
  { id: 'commandPalette', label: 'Komut paleti', def: 'Ctrl+K', scope: 'app' },
  { id: 'screenshot', label: 'Grafik ekran görüntüsü', def: 'Alt+S', scope: 'chart' },
  { id: 'toggleToolbar', label: 'Çizim araç çubuğunu aç/kapat', def: 'Ctrl+B', scope: 'app' },
  { id: 'toggleRight', label: 'Sağ paneli aç/kapat', def: 'Ctrl+Alt+B', scope: 'app' },
  { id: 'toggleBottom', label: 'Alt paneli aç/kapat', def: 'Ctrl+J', scope: 'app' },
  { id: 'newAlert', label: 'Yeni alarm', def: 'Alt+A', scope: 'app' },
  { id: 'layout1', label: 'Düzen: tek grafik', def: 'Alt+1', scope: 'app' },
  { id: 'layout2', label: 'Düzen: 2×1 (yan yana iki grafik)', def: 'Alt+2', scope: 'app' },
  { id: 'layout4', label: 'Düzen: 2×2 (dört grafik)', def: 'Alt+4', scope: 'app' },
  { id: 'newTab', label: 'Yeni grafik sekmesi', def: 'Ctrl+Alt+N', scope: 'app' },
  { id: 'closeTab', label: 'Grafik sekmesini kapat', def: 'Ctrl+Alt+W', scope: 'app' },
  { id: 'nextTab', label: 'Sonraki sekme', def: 'Ctrl+Alt+ArrowRight', scope: 'app' },
  { id: 'prevTab', label: 'Önceki sekme', def: 'Ctrl+Alt+ArrowLeft', scope: 'app' },
]

/** Sabit yan tuşlar (değiştirilemez): Redo = Ctrl+Shift+Z, Delete = Backspace */
export const ALIASES: Record<string, string[]> = { redo: ['Ctrl+Shift+Z'], delete: ['Backspace'] }

/** Tarayıcı/Electron/işletim sistemi tarafından kullanılan birleşimler: atanamaz. */
export const RESERVED: readonly string[] = [
  'Ctrl+W', 'Ctrl+T', 'Ctrl+N', 'Ctrl+Shift+N', 'Ctrl+Shift+T', 'Ctrl+R', 'Ctrl+Shift+R', 'F5', 'F11', 'F12', 'Ctrl+Shift+I', 'Ctrl+Shift+J',
  'Ctrl+Q', 'Alt+F4', 'Ctrl+L', 'Ctrl+P', 'Ctrl+F', 'Ctrl+O', 'Ctrl+U', 'Ctrl+Tab', 'Ctrl+Shift+Tab', 'Ctrl+0', 'Ctrl++', 'Ctrl+-', 'Ctrl+=',
  'Alt+ArrowLeft', 'Alt+ArrowRight', 'Alt+Tab', 'Ctrl+Escape', 'Alt+Space', 'F1', 'F3', 'F6', 'F10',
  ...Array.from({ length: 9 }, (_, i) => `Ctrl+${i + 1}`),
]

const MOD_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph'])
const NAMED: Record<string, string> = { ' ': 'Space', Esc: 'Escape' }

/** KeyboardEvent -> 'Ctrl+Alt+Shift+Tuş' (tek harfli tuşlar büyük). Yalnızca yan tuş basılıysa null. */
export function comboFromEvent(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): string | null {
  if (MOD_KEYS.has(e.key)) return null
  let key = NAMED[e.key] ?? e.key
  if (key.length === 1) key = key.toUpperCase()
  const mods = [e.ctrlKey || e.metaKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : ''].filter(Boolean)
  // Shift ile üretilen noktalama (ör. '+' = Shift+=) tek başına anlamlıdır; harf ve işlevsel tuşlarda Shift korunur
  const keepShift = key.length > 1 || /[A-Z0-9]/.test(key)
  const m = keepShift ? mods : mods.filter((x) => x !== 'Shift')
  return [...m, key].join('+')
}

const VALID = /^(Ctrl\+)?(Alt\+)?(Shift\+)?([A-Z0-9]|F([1-9]|1[0-2])|Delete|Escape|Enter|Space|Backspace|Tab|Home|End|PageUp|PageDown|Arrow(Up|Down|Left|Right)|[+\-=,./;'\[\]\\`])$/

export const SHORTCUTS_KEY = 'bgd.shortcuts.v1'
interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }

export function isValidCombo(c: unknown): c is string { return typeof c === 'string' && VALID.test(c) }

/** Atama denetimi: hata metni veya null. */
export function validateAssignment(map: Record<string, string>, id: string, combo: string): string | null {
  if (!isValidCombo(combo)) return 'Geçersiz tuş birleşimi'
  if (RESERVED.includes(combo)) return `${combo} tarayıcı/Electron/işletim sistemi tarafından kullanılıyor; başka bir birleşim seçin`
  const other = ACTIONS.find((a) => a.id !== id && map[a.id] === combo)
  if (other) return `${combo} zaten "${other.label}" için atanmış`
  for (const [aid, als] of Object.entries(ALIASES)) if (aid !== id && als.includes(combo)) return `${combo} sabit kısayol olarak kullanılıyor`
  return null
}

export class ShortcutStore {
  private map: Record<string, string> = Object.fromEntries(ACTIONS.map((a) => [a.id, a.def]))
  private listeners = new Set<() => void>()
  private version = 0
  private readonly storage: StorageLike | null
  constructor(storage: StorageLike | null = null) {
    this.storage = storage
    try {
      const raw = storage?.getItem(SHORTCUTS_KEY)
      const saved = raw ? (JSON.parse(raw) as Record<string, unknown>) : {}
      const next = { ...this.map }
      for (const a of ACTIONS) {
        const v = saved?.[a.id]
        // kayıtlı değer geçerli, rezerve değil ve diğerleriyle çakışmıyorsa kabul edilir; değilse varsayılan
        if (typeof v === 'string' && validateAssignment({ ...next, [a.id]: '' }, a.id, v) === null) next[a.id] = v
      }
      this.map = next
    } catch (e) { console.error('[BGD] kısayollar okunamadı:', e) }
  }
  getVersion = () => this.version
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  get(id: string): string { return this.map[id] }
  all(): Record<string, string> { return this.map }
  private commit(next: Record<string, string>) {
    this.map = next; this.version += 1
    const custom: Record<string, string> = {}
    for (const a of ACTIONS) if (next[a.id] !== a.def) custom[a.id] = next[a.id]
    try { this.storage?.setItem(SHORTCUTS_KEY, JSON.stringify(custom)) } catch (e) { console.error('[BGD] kısayollar kaydedilemedi:', e) }
    this.listeners.forEach((l) => l())
  }
  /** Hata metni veya null (başarılı). */
  set(id: string, combo: string): string | null {
    if (!ACTIONS.some((a) => a.id === id)) return 'Bilinmeyen eylem'
    const err = validateAssignment(this.map, id, combo)
    if (err) return err
    this.commit({ ...this.map, [id]: combo })
    return null
  }
  /** Varsayılana döner; varsayılan başka bir eylemle çakışıyorsa hata metni. */
  reset(id: string): string | null {
    const a = ACTIONS.find((x) => x.id === id)
    if (!a) return 'Bilinmeyen eylem'
    const clash = ACTIONS.find((x) => x.id !== id && this.map[x.id] === a.def)
    if (clash) return `Varsayılan ${a.def}, "${clash.label}" tarafından kullanılıyor; önce onu değiştirin`
    this.commit({ ...this.map, [id]: a.def })
    return null
  }
  resetAll() { this.commit(Object.fromEntries(ACTIONS.map((a) => [a.id, a.def]))) }
  /** Olay hangi eyleme denk geliyor (yalnızca `ids` içinden)? */
  match(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>, ids?: readonly string[]): string | null {
    const c = comboFromEvent(e)
    if (!c) return null
    for (const a of ACTIONS) {
      if (ids && !ids.includes(a.id)) continue
      if (this.map[a.id] === c || ALIASES[a.id]?.includes(c)) return a.id
    }
    return null
  }
}

let singleton: ShortcutStore | null = null
export function shortcutStore(): ShortcutStore {
  if (!singleton) {
    let st: StorageLike | null = null
    try { st = typeof localStorage !== 'undefined' ? localStorage : null } catch { st = null }
    singleton = new ShortcutStore(st)
  }
  return singleton
}
export function useShortcutMap() {
  const s = shortcutStore()
  useSyncExternalStore(s.subscribe, s.getVersion)
  return { map: s.all(), store: s }
}

/** Yazı yazılan öğelerde kısayollar çalışmaz (metin kutusu, arama alanı, seçim kutusu, contentEditable). */
export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null
  if (!el || !el.tagName) return false
  if (el.isContentEditable) return true
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true
  if (el.tagName === 'INPUT') {
    const type = (el as HTMLInputElement).type
    return !['checkbox', 'radio', 'button', 'submit', 'color', 'range'].includes(type)
  }
  return false
}
