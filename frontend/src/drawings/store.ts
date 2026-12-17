// SPDX-License-Identifier: Apache-2.0
// Çizim deposu: kapsam (borsa|sembol) başına liste, geri al/yinele, kalıcılık, dışa/içe aktarma. DOM'a bağımlı değil.
import { isMagnetMode, type MagnetMode } from './snap.ts'
import { TIMEFRAMES } from '../services/constants.ts'
import { drawDefaults } from './defaults.ts'
import { defaultStyle, toolDef, TOOLS, type Drawing, type DrawingStyle, type Pt, type ToolId } from './types.ts'

export const STORAGE_KEY_DRAWINGS = 'bgd.drawings.v1'
export const MAGNET_KEY = 'bgd.magnet.v1'
const MAX_HISTORY = 100

export interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }

export interface ImportPreview { scopes: { scope: string; total: number; fresh: number; duplicates: number; invalid: number; current: boolean }[] }
interface SavedFile { version: 1; scopes: Record<string, Drawing[]> }

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Kayıtlı bir çizimi doğrular; geçersizse null (sessizce düzeltilmez, çağıran uyarı verir). */
export function validateDrawing(raw: unknown): Drawing | null {
  const d = raw as Partial<Drawing> | null
  if (!d || typeof d !== 'object' || typeof d.id !== 'string' || typeof d.scope !== 'string') return null
  const def = TOOLS.find((t) => t.id === d.tool)
  if (!def || !Array.isArray(d.points)) return null
  const need = d.tool === 'long' || d.tool === 'short' ? 3 : def.clicks
  if (d.points.length !== need || !d.points.every((p) => p && isNum(p.time) && isNum(p.price))) return null
  const base = defaultStyle(def.id)
  const st = { ...base, ...(d.style as Partial<DrawingStyle>) }
  if (!Array.isArray(st.fibLevels)) st.fibLevels = base.fibLevels
  return {
    id: d.id, tool: def.id, points: d.points.map((p) => ({ time: p.time, price: p.price })), style: st,
    text: typeof d.text === 'string' ? d.text : '', name: typeof d.name === 'string' ? d.name.slice(0, 60) : '', locked: d.locked === true, hidden: d.hidden === true, scope: d.scope,
    createdAt: isNum(d.createdAt) ? d.createdAt : 0,
    ...(isNum(d.updatedAt) ? { updatedAt: d.updatedAt } : {}),
    ...(Array.isArray(d.timeframes) && d.timeframes.length ? { timeframes: d.timeframes.filter((t): t is string => typeof t === 'string' && (TIMEFRAMES as readonly string[]).includes(t)) } : {}),
  }
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T

export class DrawingsStore {
  private storage: StorageLike | null
  private scopes = new Map<string, Drawing[]>()
  private undoStacks = new Map<string, Drawing[][]>()
  private redoStacks = new Map<string, Drawing[][]>()
  /** Çoklu grafik: aynı veriyi paylaşan görünümler (kök dahil). Her görünümün kendi kapsamı/seçimi/aracı vardır. */
  private siblings = new Set<DrawingsStore>()
  private root: DrawingsStore = this
  private listeners = new Set<() => void>()
  private saveTimer: ReturnType<typeof setTimeout> | null = null
  private idCounter = 0
  scope = ''
  /** Seçili nesne kimlikleri (çoklu seçim: Ctrl+A). selectedId = sonuncu (birincil) seçim. */
  private sel: string[] = []
  /** Kopyala/kes ile alınan nesneler (kapsamlar arası yapıştırılabilir; bellekte, kalıcı değil). */
  private clip: Drawing[] = []
  get clipboard(): Drawing[] { return this.root.clip }
  set clipboard(v: Drawing[]) { this.root.clip = v }
  get selectedId(): string | null { return this.sel.length ? this.sel[this.sel.length - 1] : null }
  set selectedId(v: string | null) { this.sel = v ? [v] : [] }
  get selectionIds(): readonly string[] { return this.sel }
  isSelected(id: string): boolean { return this.sel.includes(id) }
  tool: ToolId | null = null
  /** Mıknatıs modu: kapalı / zayıf / güçlü (kalıcı: bgd.magnet.v1) */
  magnetMode: MagnetMode = 'weak'
  get magnet(): boolean { return this.magnetMode !== 'off' }
  stayInMode = false
  /** Grafiğin geçerli zaman dilimi; `timeframes` kısıtı olan çizimlerin görünürlüğünü belirler. */
  timeframe = ''
  setTimeframe(tf: string) { if (this.timeframe !== tf) { this.timeframe = tf; this.emit(false) } }
  /** Çizim şu an görünür mü (gizli değil + zaman dilimi kısıtına uyuyor)? */
  isShown(d: Drawing): boolean { return !d.hidden && !(d.timeframes?.length && this.timeframe && !d.timeframes.includes(this.timeframe)) }
  hideAll = false
  version = 0
  loadWarnings: string[] = []

  constructor(storage: StorageLike | null, parent?: DrawingsStore) {
    this.storage = storage
    if (parent) {
      // görünüm: veriyi (kapsamlar, geri al/yinele) kökle paylaşır; yeniden okuma yapmaz
      this.root = parent.root
      this.scopes = parent.scopes; this.undoStacks = parent.undoStacks; this.redoStacks = parent.redoStacks
      this.siblings = parent.siblings; this.magnetMode = parent.magnetMode
    } else {
      this.load()
    }
    this.siblings.add(this)
  }
  /** Aynı çizim verisi üzerinde bağımsız kapsam/seçim/araç durumu olan yeni görünüm (her grafik panosu için bir tane). */
  fork(): DrawingsStore { return new DrawingsStore(this.storage, this) }
  /** Görünümü bırakır (pano kapanınca). */
  dispose() { this.siblings.delete(this); this.listeners.clear() }

  // ---- abonelik ----
  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }
  getVersion = (): number => this.version
  private emit(save: boolean) {
    this.version++
    if (save) this.scheduleSave()
    this.listeners.forEach((l) => l())
    // veri değişti: aynı veriyi gösteren diğer görünümler de yeniden çizilsin
    if (save) for (const s of this.siblings) if (s !== this) { s.version++; s.listeners.forEach((l) => l()) }
  }

  // ---- okuma ----
  list(): Drawing[] { return this.scopes.get(this.scope) ?? [] }
  get(id: string): Drawing | undefined { return this.list().find((d) => d.id === id) }
  selected(): Drawing | undefined { return this.selectedId ? this.get(this.selectedId) : undefined }
  canUndo(): boolean { return (this.undoStacks.get(this.scope)?.length ?? 0) > 0 }
  canRedo(): boolean { return (this.redoStacks.get(this.scope)?.length ?? 0) > 0 }

  // ---- kapsam / durum ----
  setScope(scope: string) {
    if (scope === this.scope) return
    this.scope = scope
    this.sel = []
    this.emit(false)
  }
  select(id: string | null) {
    if (this.sel.length === (id ? 1 : 0) && this.selectedId === id) return
    this.selectedId = id
    this.emit(false)
  }
  /** Ctrl+A: bu kapsamdaki görünür tüm nesneleri seçer. */
  selectAll(): number {
    this.sel = this.list().filter((d) => this.isShown(d)).map((d) => d.id)
    this.emit(false)
    return this.sel.length
  }
  setTool(tool: ToolId | null) { this.tool = tool; if (tool) this.sel = []; this.emit(false) }
  setMagnetMode(m: MagnetMode) {
    for (const s of this.siblings) s.magnetMode = m
    this.magnetMode = m
    try { this.storage?.setItem(MAGNET_KEY, m) } catch (e) { console.error('[BGD] mıknatıs ayarı kaydedilemedi:', e) }
    this.emit(false)
  }
  setMagnet(v: boolean) { this.setMagnetMode(v ? (this.magnetMode === 'off' ? 'weak' : this.magnetMode) : 'off') }
  setStayInMode(v: boolean) { this.stayInMode = v; this.emit(false) }
  setHideAll(v: boolean) { this.hideAll = v; this.emit(false) }

  // ---- geri al / yinele ----
  /** Değişiklikten ÖNCE çağrılır (sürükleme başında bir kez). */
  snapshot() {
    const stack = this.undoStacks.get(this.scope) ?? []
    stack.push(clone(this.list()))
    if (stack.length > MAX_HISTORY) stack.shift()
    this.undoStacks.set(this.scope, stack)
    this.redoStacks.set(this.scope, [])
  }
  undo() {
    const u = this.undoStacks.get(this.scope)
    if (!u?.length) return
    const r = this.redoStacks.get(this.scope) ?? []
    r.push(clone(this.list()))
    this.redoStacks.set(this.scope, r)
    this.scopes.set(this.scope, u.pop()!)
    this.sel = this.sel.filter((id) => !!this.get(id))
    this.emit(true)
  }
  redo() {
    const r = this.redoStacks.get(this.scope)
    if (!r?.length) return
    const u = this.undoStacks.get(this.scope) ?? []
    u.push(clone(this.list()))
    this.undoStacks.set(this.scope, u)
    this.scopes.set(this.scope, r.pop()!)
    this.sel = this.sel.filter((id) => !!this.get(id))
    this.emit(true)
  }

  // ---- değişiklikler ----
  create(tool: ToolId, points: Pt[], patch: Partial<Drawing> = {}): Drawing {
    const d: Drawing = {
      id: this.newId(),
      tool, points, style: drawDefaults().styleFor(tool), text: toolDef(tool).id === 'text' ? 'Metin' : '', name: '', locked: false, hidden: false,
      scope: this.scope, createdAt: Date.now(), updatedAt: Date.now(), ...patch,
    }
    this.snapshot()
    this.scopes.set(this.scope, [...this.list(), d])
    this.selectedId = d.id
    this.emit(true)
    return d
  }
  private newId(): string { return `d${Date.now().toString(36)}${(this.idCounter++).toString(36)}${Math.random().toString(36).slice(2, 5)}` }
  /** record=false: sürükleme sırasında (snapshot başta alınmıştır). */
  update(id: string, patch: Partial<Omit<Drawing, 'id' | 'style'>> & { style?: Partial<DrawingStyle> }, record = true) {
    const cur = this.get(id)
    if (!cur) return
    if (record) this.snapshot()
    const next: Drawing = { ...cur, ...patch, updatedAt: Date.now(), style: { ...cur.style, ...(patch.style ?? {}) } } as Drawing
    this.scopes.set(this.scope, this.list().map((d) => (d.id === id ? next : d)))
    this.emit(true)
  }
  remove(id: string) {
    if (!this.get(id)) return
    this.snapshot()
    this.scopes.set(this.scope, this.list().filter((d) => d.id !== id))
    this.sel = this.sel.filter((x) => x !== id)
    this.emit(true)
  }
  clearScope() {
    if (!this.list().length) return
    this.snapshot()
    this.scopes.set(this.scope, [])
    this.sel = []
    this.emit(true)
  }
  duplicate(id: string): Drawing | undefined {
    const cur = this.get(id)
    if (!cur) return undefined
    return this.create(cur.tool, cur.points.map((p) => ({ ...p })), { style: clone(cur.style), text: cur.text, name: cur.name ? `${cur.name} (kopya)`.slice(0, 60) : '', locked: false, hidden: false })
  }
  /** Stil yamasını verilen nesnelere TEK geri alma adımında uygular (kilitli nesneler atlanır); uygulanan sayı. */
  applyStyle(ids: string[], patch: Partial<DrawingStyle>): number {
    const set = new Set(ids.filter((id) => { const d = this.get(id); return !!d && !d.locked }))
    if (!set.size) return 0
    this.snapshot()
    this.scopes.set(this.scope, this.list().map((d) => (set.has(d.id) ? { ...d, style: { ...d.style, ...clone(patch) } } : d)))
    this.emit(true)
    return set.size
  }
  /** Seçili (kilitsiz) nesneleri tek geri alma adımında siler; silinen sayısını döndürür. */
  removeSelected(): number {
    const ids = new Set(this.sel.filter((id) => { const d = this.get(id); return !!d && !d.locked }))
    if (!ids.size) return 0
    this.snapshot()
    this.scopes.set(this.scope, this.list().filter((d) => !ids.has(d.id)))
    this.sel = this.sel.filter((id) => !ids.has(id))
    this.emit(true)
    return ids.size
  }
  /** Verilen nesnelerin kopyalarını (kaydırmalı) tek adımda ekler ve seçer. */
  private addCopies(src: Drawing[], dt: number, dp: number, suffix: string): Drawing[] {
    if (!src.length) return []
    this.snapshot()
    const made: Drawing[] = src.map((cur) => ({
      ...clone(cur), id: this.newId(), scope: this.scope, createdAt: Date.now(), locked: false, hidden: false,
      name: cur.name && suffix ? `${cur.name}${suffix}`.slice(0, 60) : cur.name,
      points: cur.points.map((p) => ({ time: p.time + dt, price: p.price + dp })),
    }))
    this.scopes.set(this.scope, [...this.list(), ...made])
    this.sel = made.map((m) => m.id)
    this.emit(true)
    return made
  }
  /** Ctrl+D: seçili nesneleri çoğaltır (aynı konumda; yeni kopyalar seçilir). */
  duplicateSelected(): number { return this.addCopies(this.sel.map((id) => this.get(id)).filter((d): d is Drawing => !!d), 0, 0, ' (kopya)').length }
  /** Ctrl+C */
  copy(): number {
    this.clipboard = this.sel.map((id) => this.get(id)).filter((d): d is Drawing => !!d).map((d) => clone(d))
    return this.clipboard.length
  }
  /** Ctrl+X: kopyalar, kilitsizleri siler (kilitli nesneler yerinde kalır). */
  cut(): number { const n = this.copy(); if (n) this.removeSelected(); return n }
  /** Ctrl+V: zamanda `dt` saniye kaydırarak (üst üste binmesin) mevcut kapsama yapıştırır. */
  paste(dt = 0): number { return this.addCopies(this.clipboard, dt, 0, '').length }
  bringToFront(id: string) {
    const cur = this.get(id)
    if (!cur) return
    this.snapshot()
    this.scopes.set(this.scope, [...this.list().filter((d) => d.id !== id), cur])
    this.emit(true)
  }

  /** Z-sırasını değiştirir: delta>0 öne (üste), delta<0 arkaya. Liste sırası = çizim sırası (sondaki üstte). */
  moveOrder(id: string, delta: number) {
    const l = [...this.list()]
    const i = l.findIndex((d) => d.id === id)
    const j = Math.max(0, Math.min(l.length - 1, i + delta))
    if (i < 0 || i === j) return
    this.snapshot()
    const [it] = l.splice(i, 1)
    l.splice(j, 0, it)
    this.scopes.set(this.scope, l)
    this.emit(true)
  }
  /** Bu kapsamdaki tüm nesneleri kilitler/kilidini açar (tek geri alma adımı). */
  setLockAll(locked: boolean) {
    if (!this.list().length || this.list().every((d) => d.locked === locked)) return
    this.snapshot()
    this.scopes.set(this.scope, this.list().map((d) => ({ ...d, locked })))
    this.emit(true)
  }

  // ---- kalıcılık ----
  private serialize(): SavedFile {
    const scopes: Record<string, Drawing[]> = {}
    this.scopes.forEach((v, k) => { if (v.length) scopes[k] = v })
    return { version: 1, scopes }
  }
  exportJSON(): string { return JSON.stringify(this.serialize(), null, 2) }
  private ingest(text: string, merge: boolean): { added: number; skipped: number } {
    const parsed = JSON.parse(text) as Partial<SavedFile>
    if (!parsed || parsed.version !== 1 || typeof parsed.scopes !== 'object' || parsed.scopes === null) throw new Error('Geçersiz çizim dosyası (sürüm/biçim)')
    let added = 0
    let skipped = 0
    for (const [scope, arr] of Object.entries(parsed.scopes)) {
      if (!Array.isArray(arr)) { skipped++; continue }
      const have = new Set((this.scopes.get(scope) ?? []).map((d) => d.id))
      const ok: Drawing[] = []
      for (const raw of arr) {
        const v = validateDrawing(raw)
        if (!v) { skipped++; continue }
        if (merge && have.has(v.id)) continue
        ok.push({ ...v, scope })
        added++
      }
      this.scopes.set(scope, merge ? [...(this.scopes.get(scope) ?? []), ...ok] : ok)
    }
    return { added, skipped }
  }
  importJSON(text: string): { added: number; skipped: number } {
    this.snapshot()
    const r = this.ingest(text, true)
    this.emit(true)
    return r
  }
  /** İçe aktarma ÖNİZLEMESİ: dosyayı doğrular, hiçbir şeyi değiştirmez. Kapsam başına yeni/yinelenen/geçersiz sayıları döner. */
  previewImport(text: string): ImportPreview {
    const parsed = JSON.parse(text) as Partial<SavedFile>
    if (!parsed || parsed.version !== 1 || typeof parsed.scopes !== 'object' || parsed.scopes === null || Array.isArray(parsed.scopes)) throw new Error('Geçersiz çizim dosyası (sürüm/biçim)')
    const scopes: ImportPreview['scopes'] = []
    for (const [scope, arr] of Object.entries(parsed.scopes)) {
      if (!Array.isArray(arr)) { scopes.push({ scope, total: 0, fresh: 0, duplicates: 0, invalid: 1, current: scope === this.scope }); continue }
      const have = new Set((this.scopes.get(scope) ?? []).map((d) => d.id))
      let fresh = 0, duplicates = 0, invalid = 0
      const seen = new Set<string>()
      for (const raw of arr) {
        const v = validateDrawing(raw)
        if (!v || seen.has(v.id)) { invalid++; continue }
        seen.add(v.id)
        if (have.has(v.id)) duplicates++; else fresh++
      }
      scopes.push({ scope, total: arr.length, fresh, duplicates, invalid, current: scope === this.scope })
    }
    if (!scopes.length) throw new Error('Dosyada çizim yok')
    return { scopes }
  }
  /** Seçili kapsamları içe aktarır. merge: mevcutları korur, yinelenen kimlikleri atlar. replace: seçili kapsamların çizimlerini dosyadakilerle DEĞİŞTİRİR. */
  importSelected(text: string, mode: 'merge' | 'replace', only: string[]): { added: number; skipped: number; replaced: number } {
    const parsed = JSON.parse(text) as SavedFile
    const pick: SavedFile = { version: 1, scopes: Object.fromEntries(Object.entries(parsed.scopes ?? {}).filter(([k]) => only.includes(k))) }
    this.snapshot()
    let replaced = 0
    if (mode === 'replace') for (const k of Object.keys(pick.scopes)) replaced += (this.scopes.get(k) ?? []).length
    const r = this.ingest(JSON.stringify(pick), mode === 'merge')
    this.emit(true)
    return { ...r, replaced }
  }
  private load() {
    if (!this.storage) return
    try { const m = this.storage.getItem(MAGNET_KEY); if (isMagnetMode(m)) this.magnetMode = m } catch { /* varsayılan */ }
    try {
      const raw = this.storage.getItem(STORAGE_KEY_DRAWINGS)
      if (!raw) return
      const r = this.ingest(raw, false)
      if (r.skipped) this.loadWarnings.push(`${r.skipped} çizim geçersiz olduğu için yüklenmedi`)
    } catch (err) {
      this.loadWarnings.push(`Çizimler okunamadı: ${err instanceof Error ? err.message : String(err)}`)
    }
    this.loadWarnings.forEach((w) => console.warn('[BGD]', w))
  }
  private scheduleSave() {
    if (!this.storage) return
    if (this.saveTimer !== null) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.save(), 250)
  }
  /** Bekleyen kaydı hemen yazar (kapanışta/test için). */
  save() {
    if (this.saveTimer !== null) { clearTimeout(this.saveTimer); this.saveTimer = null }
    if (!this.storage) return
    try {
      this.storage.setItem(STORAGE_KEY_DRAWINGS, JSON.stringify(this.serialize()))
    } catch (err) {
      console.error('[BGD] çizimler kaydedilemedi:', err)
    }
  }
}
