// SPDX-License-Identifier: Apache-2.0
// Kullanıcı verisi eşitleme motoru (DOM/ağ bağımsız; depolama ve API enjekte edilir, bu yüzden birim testlenebilir).
// Çalışma alanı = beyaz listedeki ayar anahtarlarının anlık görüntüsü ("paket"). Çizimler sembole bağlıdır ve çalışma
// alanından bağımsız, tüm çalışma alanlarında ortaktır. Arka uç (SQLite) kalıcı kaynaktır; localStorage hızlı önbellektir.

export const BUNDLE_KEYS = [
  'bgd.prefs.v2', 'bgd.ui.v2', 'bgd.layout.v1', 'bgd.indicators.v1', 'bgd.watchlists.v2', 'bgd.watchlist.v1',
  'bgd.chart.v1', 'bgd.theme.v1', 'bgd.toolFavs.v1', 'bgd.favBar.v1', 'bgd.symInfoOpen.v1', 'bgd.magnet.v1',
  'bgd.tabs.v1', 'bgd.paneInd.v1', 'bgd.mtf.v1', 'bgd.drawDefaults.v1', 'bgd.backtest.v1',
] as const
export const DRAWINGS_KEY = 'bgd.drawings.v1'
export const ACTIVE_KEY = 'bgd.activeWorkspace'
export const AUTOSAVE_KEY = 'bgd.wsAutosave'

export type Bundle = Record<string, string>
export interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }
export interface WorkspaceRec { id: string; name: string; data: { keys?: Bundle }; is_default: boolean; created: number; updated: number }
export interface UdApi {
  listWorkspaces(): Promise<WorkspaceRec[]>
  createWorkspace(name: string, data: { keys: Bundle }): Promise<WorkspaceRec>
  updateWorkspace(id: string, name: string, data: { keys: Bundle }): Promise<WorkspaceRec>
  deleteWorkspace(id: string): Promise<void>
  duplicateWorkspace(id: string): Promise<WorkspaceRec>
  setDefault(id: string | null): Promise<void>
  drawings(): Promise<Record<string, unknown[]>>
  putDrawings(scope: string, items: unknown[]): Promise<void>
  getState(key: 'session' | 'active_workspace'): Promise<{ value: unknown; updated: number }>
  putState(key: 'session' | 'active_workspace', value: unknown): Promise<void>
}

export function collectBundle(st: StorageLike): Bundle {
  const b: Bundle = {}
  for (const k of BUNDLE_KEYS) { const v = st.getItem(k); if (v !== null) b[k] = v }
  return b
}
/** Paketteki anahtarları yazar; pakette olmayan beyaz liste anahtarları silinir (o çalışma alanında varsayılan). */
export function applyBundle(st: StorageLike, b: Bundle): void {
  for (const k of BUNDLE_KEYS) { if (typeof b[k] === 'string') st.setItem(k, b[k]); else st.removeItem(k) }
}
const isBundle = (v: unknown): v is Bundle => !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v as object).every((x) => typeof x === 'string')
/** Boş paket "veri yok" demektir (geri yükleme için kullanılmaz). */
const keysOf = (v: unknown): Bundle | null => {
  const k = (v as { keys?: unknown } | null)?.keys
  return isBundle(k) && Object.keys(k).length > 0 ? k : null
}
export const autosaveOn = (st: StorageLike) => st.getItem(AUTOSAVE_KEY) !== '0'

type DrawFile = { version: 1; scopes: Record<string, unknown[]> }
function readDrawings(st: StorageLike): DrawFile {
  try {
    const p = JSON.parse(st.getItem(DRAWINGS_KEY) ?? 'null') as DrawFile | null
    if (p && p.version === 1 && p.scopes && typeof p.scopes === 'object') return p
  } catch { /* bozuk kayıt: boş say */ }
  return { version: 1, scopes: {} }
}

export interface BootResult { online: boolean; restored: 'none' | 'workspace' | 'session' | 'default'; drawingsFromBackend: number; drawingsMigrated: number; error?: string }

/** Arayüz çizilmeden ÖNCE çağrılır. Arka uç yoksa yerel kayıtla devam edilir (hata yutulmaz, sonuçta bildirilir). */
export async function bootstrap(st: StorageLike, api: UdApi): Promise<BootResult> {
  const res: BootResult = { online: false, restored: 'none', drawingsFromBackend: 0, drawingsMigrated: 0 }
  try {
    const [wss, session, active, remote] = await Promise.all([api.listWorkspaces(), api.getState('session'), api.getState('active_workspace'), api.drawings()])
    res.online = true
    // 1) Yerel ayar yoksa (yeni profil/temizlenmiş depo/taşınabilir sürüm) arka uçtan geri yükle.
    if (Object.keys(collectBundle(st)).length === 0) {
      const activeId = typeof active.value === 'string' ? active.value : st.getItem(ACTIVE_KEY)
      const ws = wss.find((w) => w.id === activeId)
      const dflt = wss.find((w) => w.is_default)
      const pick = (r: WorkspaceRec | undefined) => (r ? keysOf(r.data) : null)
      let b = pick(ws)
      if (b) { res.restored = 'workspace'; st.setItem(ACTIVE_KEY, ws!.id) }
      else if ((b = keysOf(session.value))) res.restored = 'session'
      else if ((b = pick(dflt))) { res.restored = 'default'; st.setItem(ACTIVE_KEY, dflt!.id) }
      if (b) applyBundle(st, b)
    }
    // 2) Çizimler: arka uç kaynaktır; yalnızca yerelde olan kapsamlar arka uca taşınır (göç).
    const local = readDrawings(st)
    const merged: Record<string, unknown[]> = { ...local.scopes }
    for (const [scope, items] of Object.entries(remote)) { merged[scope] = items; res.drawingsFromBackend += items.length }
    for (const [scope, items] of Object.entries(local.scopes)) {
      if (!(scope in remote) && items.length) { await api.putDrawings(scope, items); res.drawingsMigrated += items.length }
    }
    st.setItem(DRAWINGS_KEY, JSON.stringify({ version: 1, scopes: merged }))
  } catch (e) {
    res.error = e instanceof Error ? e.message : String(e)
  }
  return res
}

export interface SyncState { online: boolean; lastError: string | null; lastSyncAt: number | null; activeId: string | null }

/** Değişiklikleri yoklayıp arka uca yazar (oturum anlık görüntüsü, etkin çalışma alanı, çizim kapsamları). */
export class Syncer {
  private lastBundle = ''
  private drawSent = new Map<string, string>()
  private activeSent: string | null | undefined
  private timer: ReturnType<typeof setInterval> | null = null
  private busy = false
  paused = false
  state: SyncState
  private listeners = new Set<() => void>()
  names = new Map<string, string>()
  private st: StorageLike
  private api: UdApi
  private now: () => number
  constructor(st: StorageLike, api: UdApi, now: () => number = Date.now) {
    this.st = st; this.api = api; this.now = now
    this.state = { online: true, lastError: null, lastSyncAt: null, activeId: st.getItem(ACTIVE_KEY) }
  }
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  getState = () => this.state
  private set(p: Partial<SyncState>) { this.state = { ...this.state, ...p }; this.listeners.forEach((l) => l()) }
  /** Başlangıçta arka uçtaki çizimleri "gönderilmiş" say (gereksiz yazma olmasın). */
  seed(remote: Record<string, unknown[]>, bundle: Bundle = collectBundle(this.st)) {
    this.drawSent.clear()
    for (const [s, items] of Object.entries(remote)) this.drawSent.set(s, JSON.stringify(items))
    this.lastBundle = JSON.stringify(bundle)
  }
  start(ms = 2000) { if (!this.timer) this.timer = setInterval(() => { void this.tick() }, ms) }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null }

  async tick(): Promise<void> {
    if (this.busy || this.paused) return
    this.busy = true
    try {
      const bundle = collectBundle(this.st)
      const bs = JSON.stringify(bundle)
      const activeId = this.st.getItem(ACTIVE_KEY)
      // Boş paket asla yazılmaz: yerel depo silinmişse arka uçtaki sağlam kayıt ezilmesin.
      if (bs !== this.lastBundle && Object.keys(bundle).length > 0) {
        await this.api.putState('session', { keys: bundle })
        const name = activeId ? this.names.get(activeId) : undefined
        if (activeId && name && autosaveOn(this.st)) await this.api.updateWorkspace(activeId, name, { keys: bundle })
        this.lastBundle = bs
      }
      if (activeId !== this.activeSent && activeId !== null) { await this.api.putState('active_workspace', activeId); this.activeSent = activeId; this.set({ activeId }) }
      const cur = readDrawings(this.st).scopes
      for (const [scope, items] of Object.entries(cur)) {
        const js = JSON.stringify(items)
        if (this.drawSent.get(scope) !== js) { await this.api.putDrawings(scope, items); this.drawSent.set(scope, js) }
      }
      for (const scope of [...this.drawSent.keys()]) {
        if (!(scope in cur) && this.drawSent.get(scope) !== '[]') { await this.api.putDrawings(scope, []); this.drawSent.set(scope, '[]') }
      }
      this.set({ online: true, lastError: null, lastSyncAt: this.now() })
    } catch (e) {
      this.set({ online: false, lastError: e instanceof Error ? e.message : String(e) }) // sonraki turda yeniden denenir
    } finally { this.busy = false }
  }
}

/** Çalışma alanı eylemleri. Değiştiren eylemler çağrıdan önce `syncer.tick()` ile mevcut durumu kaydeder. */
export class WorkspaceActions {
  private st: StorageLike
  private api: UdApi
  private syncer: Syncer
  private reload: () => void
  constructor(st: StorageLike, api: UdApi, syncer: Syncer, reload: () => void) { this.st = st; this.api = api; this.syncer = syncer; this.reload = reload }
  async list(): Promise<WorkspaceRec[]> {
    const l = await this.api.listWorkspaces()
    this.syncer.names = new Map(l.map((w) => [w.id, w.name]))
    return l
  }
  activeId(): string | null { return this.st.getItem(ACTIVE_KEY) }
  private setActive(id: string | null) { if (id) this.st.setItem(ACTIVE_KEY, id); else this.st.removeItem(ACTIVE_KEY) }
  async create(name: string): Promise<WorkspaceRec> {
    const w = await this.api.createWorkspace(name, { keys: collectBundle(this.st) })
    this.setActive(w.id); await this.list(); await this.syncer.tick(); return w
  }
  /** Etkin çalışma alanına elle kaydet (Ctrl+S). Etkin yoksa null döner (çağıran "farklı kaydet" ister). */
  async saveActive(): Promise<WorkspaceRec | null> {
    const id = this.activeId(); if (!id) return null
    const cur = (await this.list()).find((w) => w.id === id); if (!cur) return null
    return this.api.updateWorkspace(id, cur.name, { keys: collectBundle(this.st) })
  }
  async switchTo(id: string): Promise<void> {
    const list = await this.list()
    const target = list.find((w) => w.id === id); if (!target) throw new Error('Çalışma alanı bulunamadı')
    const keys = keysOf(target.data)
    if (!keys) throw new Error('Çalışma alanı verisi geçersiz')
    this.syncer.paused = true
    try {
      if (autosaveOn(this.st)) await this.saveActive()   // ayrılmadan önce eskisini kaydet
      applyBundle(this.st, keys); this.setActive(id)
      await this.api.putState('session', { keys }); await this.api.putState('active_workspace', id)
    } catch (e) { this.syncer.paused = false; throw e }
    this.reload()
  }
  async rename(id: string, name: string): Promise<void> {
    const cur = (await this.list()).find((w) => w.id === id); if (!cur) throw new Error('Çalışma alanı bulunamadı')
    await this.api.updateWorkspace(id, name, { keys: keysOf(cur.data) ?? {} }); await this.list()
  }
  async duplicate(id: string) { const w = await this.api.duplicateWorkspace(id); await this.list(); return w }
  async remove(id: string): Promise<void> {
    await this.api.deleteWorkspace(id)
    if (this.activeId() === id) { this.setActive(null); await this.api.putState('active_workspace', null) }
    await this.list()
  }
  setDefault(id: string | null) { return this.api.setDefault(id) }
}
