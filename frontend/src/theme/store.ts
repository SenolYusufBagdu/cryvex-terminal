// SPDX-License-Identifier: Apache-2.0
// Merkezi tema deposu: hazır + özel temalar, aktif/varsayılan seçimi, anında uygulama ve kalıcılık.
import { DEFAULT_THEME_ID, PRESETS, CSS_VARS, normalizeColors, rgbTriplet, type ThemeColors, type ThemeColorKey, type ThemeDef } from './tokens.ts'

export const THEME_STORAGE_KEY = 'bgd.theme.v1'

export interface ThemeState {
  activeId: string
  defaultId: string
  custom: ThemeDef[]
}

interface StorageLike {
  getItem(k: string): string | null
  setItem(k: string, v: string): void
}

type Root = { style: { setProperty(k: string, v: string): void }; setAttribute?: (k: string, v: string) => void }

const baseColors = PRESETS[0].colors

export function allThemes(s: ThemeState): ThemeDef[] {
  return [...PRESETS, ...s.custom]
}

export function resolveActive(s: ThemeState): ThemeDef {
  return allThemes(s).find((t) => t.id === s.activeId) ?? allThemes(s).find((t) => t.id === s.defaultId) ?? PRESETS[0]
}

/** Kayıtlı veriyi doğrular: bozuk/eksik alanlar atılır veya tabandan doldurulur. */
export function sanitizeState(raw: unknown): ThemeState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<ThemeState>
  const ids = new Set(PRESETS.map((p) => p.id))
  const custom: ThemeDef[] = []
  for (const t of Array.isArray(r.custom) ? r.custom : []) {
    if (!t || typeof t.id !== 'string' || typeof t.name !== 'string' || ids.has(t.id)) continue
    ids.add(t.id)
    custom.push({ id: t.id, name: t.name.slice(0, 40) || 'Özel tema', builtin: false, mode: t.mode === 'light' ? 'light' : 'dark', colors: normalizeColors(t.colors as never, baseColors) })
  }
  const known = (id: unknown) => typeof id === 'string' && ids.has(id)
  const defaultId = known(r.defaultId) ? (r.defaultId as string) : DEFAULT_THEME_ID
  return { custom, defaultId, activeId: known(r.activeId) ? (r.activeId as string) : defaultId }
}

let uidCounter = 0
function newId(): string {
  uidCounter += 1
  return `custom-${Date.now().toString(36)}-${uidCounter}`
}

export class ThemeStore {
  private state: ThemeState
  private listeners = new Set<() => void>()
  private version = 0
  private readonly storage: StorageLike | null
  private readonly root: Root | null

  constructor(storage: StorageLike | null = null, root: Root | null = null) {
    this.storage = storage
    this.root = root
    let raw: unknown = null
    try {
      const s = storage?.getItem(THEME_STORAGE_KEY)
      raw = s ? JSON.parse(s) : null
    } catch (e) {
      console.error('[BGD] tema ayarı okunamadı:', e)
    }
    this.state = sanitizeState(raw)
    this.apply()
  }

  getState = (): ThemeState => this.state
  getVersion = (): number => this.version
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  get active(): ThemeDef {
    return resolveActive(this.state)
  }

  private commit(next: ThemeState) {
    this.state = next
    this.version += 1
    this.apply()
    try {
      this.storage?.setItem(THEME_STORAGE_KEY, JSON.stringify(next))
    } catch (e) {
      console.error('[BGD] tema ayarı kaydedilemedi:', e)
    }
    this.listeners.forEach((l) => l())
  }

  /** Tema değişikliğini anında arayüze uygular (CSS değişkenleri). */
  private apply() {
    const t = this.active
    if (!this.root) return
    for (const k of Object.keys(CSS_VARS) as ThemeColorKey[]) this.root.style.setProperty(CSS_VARS[k], rgbTriplet(t.colors[k]))
    this.root.style.setProperty('color-scheme', t.mode)
    this.root.setAttribute?.('data-theme', t.mode)
  }

  select(id: string) {
    if (allThemes(this.state).some((t) => t.id === id) && id !== this.state.activeId) this.commit({ ...this.state, activeId: id })
  }

  setDefault(id: string) {
    if (allThemes(this.state).some((t) => t.id === id)) this.commit({ ...this.state, defaultId: id })
  }

  /** Mevcut bir temanın kopyasını özel tema olarak oluşturur ve etkinleştirir. */
  create(name: string, baseId?: string): ThemeDef {
    const base = allThemes(this.state).find((t) => t.id === (baseId ?? this.state.activeId)) ?? PRESETS[0]
    const t: ThemeDef = { id: newId(), name: this.uniqueName(name.trim() || `${base.name} (özel)`), builtin: false, mode: base.mode, colors: { ...base.colors } }
    this.commit({ ...this.state, custom: [...this.state.custom, t], activeId: t.id })
    return t
  }

  private uniqueName(name: string): string {
    const names = new Set(allThemes(this.state).map((t) => t.name))
    if (!names.has(name)) return name.slice(0, 40)
    for (let i = 2; ; i++) if (!names.has(`${name} ${i}`)) return `${name} ${i}`.slice(0, 44)
  }

  /**
   * Aktif temanın renklerini değiştirir. Hazır tema değiştirilemez: önce özel kopyası oluşturulur ve
   * değişiklik ona yazılır (hazır tema her zaman geri dönülebilir kalır).
   */
  patchActive(patch: Partial<ThemeColors>, mode?: 'dark' | 'light') {
    let s = this.state
    let t = resolveActive(s)
    if (t.builtin) {
      const copy: ThemeDef = { id: newId(), name: this.uniqueName(`${t.name} (özel)`), builtin: false, mode: t.mode, colors: { ...t.colors } }
      s = { ...s, custom: [...s.custom, copy], activeId: copy.id }
      t = copy
    }
    const colors = normalizeColors({ ...t.colors, ...patch }, t.colors)
    this.commit({ ...s, custom: s.custom.map((c) => (c.id === t.id ? { ...c, colors, mode: mode ?? c.mode } : c)) })
  }

  rename(id: string, name: string) {
    const n = name.trim().slice(0, 40)
    if (!n) return
    this.commit({ ...this.state, custom: this.state.custom.map((c) => (c.id === id ? { ...c, name: n } : c)) })
  }

  remove(id: string) {
    if (!this.state.custom.some((c) => c.id === id)) return
    const custom = this.state.custom.filter((c) => c.id !== id)
    const defaultId = this.state.defaultId === id ? DEFAULT_THEME_ID : this.state.defaultId
    this.commit({ custom, defaultId, activeId: this.state.activeId === id ? defaultId : this.state.activeId })
  }
}

let singleton: ThemeStore | null = null
export function themeStore(): ThemeStore {
  if (!singleton) {
    let storage: StorageLike | null = null
    try { storage = typeof localStorage !== 'undefined' ? localStorage : null } catch { storage = null }
    singleton = new ThemeStore(storage, typeof document !== 'undefined' ? (document.documentElement as unknown as Root) : null)
  }
  return singleton
}
