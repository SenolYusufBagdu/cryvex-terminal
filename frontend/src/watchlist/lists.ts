// SPDX-License-Identifier: Apache-2.0
// Watchlist yönetimi: borsa başına birden çok liste, gruplar, elle sıralama, sütunlar ve sıralama anahtarı. Saf mantık + localStorage (DOM yok).
import { useSyncExternalStore } from 'react'
import { PYTH_DEFAULTS, FX_EXOTICS, FX_MAJORS, FX_MINORS, INITIAL_BASES } from '../services/constants.ts'
import type { ExchangeId, Ticker } from '../services/types.ts'

export const WATCHLISTS_KEY = 'bgd.watchlists.v2'
const OLD_KEY = 'bgd.watchlist.v1'

export type Item = { k: 's'; s: string } | { k: 'g'; id: string; name: string; collapsed: boolean }
export interface WList { id: string; name: string; items: Item[] }
export interface ExState { lists: WList[]; activeId: string; favorites: string[] }
export type SortKey = 'manual' | 'name' | 'price' | 'volume' | 'change'
export interface Columns { price: boolean; change: boolean; volume: boolean }
export interface WatchState { ex: Record<ExchangeId, ExState>; columns: Columns; sort: { key: SortKey; dir: 'asc' | 'desc' } }
export const SORT_KEYS: SortKey[] = ['manual', 'name', 'price', 'volume', 'change']

interface StorageLike { getItem(k: string): string | null; setItem(k: string, v: string): void }
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

let idn = 0
const newId = (p: string) => `${p}${Date.now().toString(36)}${(idn++).toString(36)}${Math.random().toString(36).slice(2, 4)}`
const sym = (s: string): Item => ({ k: 's', s })

export function defaultState(): WatchState {
  const mk = (suffix: string): ExState => ({ lists: [{ id: 'main', name: 'Ana liste', items: INITIAL_BASES.map((b) => sym(`${b}${suffix}`)) }], activeId: 'main', favorites: [] })
  const mkFx = (): ExState => ({
    lists: [
      { id: 'fx-major', name: 'Majör', items: FX_MAJORS.map(sym) },
      { id: 'fx-minor', name: 'Minör / Çapraz', items: FX_MINORS.map(sym) },
      { id: 'fx-exotic', name: 'Egzotik', items: FX_EXOTICS.map(sym) },
    ],
    activeId: 'fx-major', favorites: [],
  })
  return { ex: { binance: mk('USDT'), coinbase: mk('-USD'), fx: mkFx(), fxcm: mkFx(), dukascopy: mkFx(), pyth: { lists: [{ id: 'pyth-main', name: 'Pyth', items: PYTH_DEFAULTS.map(sym) }], activeId: 'pyth-main', favorites: [] } }, columns: { price: true, change: true, volume: true }, sort: { key: 'manual', dir: 'asc' } }
}

function sanitizeEx(raw: unknown, fallback: ExState): ExState {
  if (!isObj(raw) || !Array.isArray(raw.lists)) return fallback
  const lists: WList[] = []
  const seen = new Set<string>()
  for (const l of raw.lists) {
    if (!isObj(l) || typeof l.id !== 'string' || typeof l.name !== 'string' || !Array.isArray(l.items) || seen.has(l.id)) continue
    seen.add(l.id)
    const items: Item[] = []
    const syms = new Set<string>()
    for (const it of l.items) {
      if (!isObj(it)) continue
      if (it.k === 's' && typeof it.s === 'string' && !syms.has(it.s)) { syms.add(it.s); items.push(sym(it.s)) }
      else if (it.k === 'g' && typeof it.id === 'string' && typeof it.name === 'string') items.push({ k: 'g', id: it.id, name: it.name.slice(0, 40), collapsed: it.collapsed === true })
    }
    lists.push({ id: l.id, name: l.name.slice(0, 40) || 'Liste', items })
  }
  if (!lists.length) return fallback
  const activeId = typeof raw.activeId === 'string' && lists.some((x) => x.id === raw.activeId) ? raw.activeId : lists[0].id
  return { lists, activeId, favorites: strs(raw.favorites) }
}

/** Kayıtlı durumu doğrular; yoksa eski (v1) tek listeli kaydı taşır; bozuksa varsayılana döner. */
export function loadState(storage: StorageLike | null): WatchState {
  const def = defaultState()
  if (!storage) return def
  try {
    const raw = storage.getItem(WATCHLISTS_KEY)
    if (raw) {
      const r = JSON.parse(raw) as unknown
      if (!isObj(r)) return def
      const ex = isObj(r.ex) ? r.ex : {}
      const c = isObj(r.columns) ? r.columns : {}
      const s = isObj(r.sort) ? r.sort : {}
      return {
        ex: { binance: sanitizeEx(ex.binance, def.ex.binance), coinbase: sanitizeEx(ex.coinbase, def.ex.coinbase), fx: sanitizeEx(ex.fx, def.ex.fx), fxcm: sanitizeEx(ex.fxcm, def.ex.fxcm), dukascopy: sanitizeEx(ex.dukascopy, def.ex.dukascopy), pyth: sanitizeEx(ex.pyth, def.ex.pyth) },
        columns: { price: c.price !== false, change: c.change !== false, volume: c.volume !== false },
        sort: { key: SORT_KEYS.includes(s.key as SortKey) ? (s.key as SortKey) : 'manual', dir: s.dir === 'desc' ? 'desc' : 'asc' },
      }
    }
    const old = storage.getItem(OLD_KEY)
    if (old) {
      const o = JSON.parse(old) as { lists?: Partial<Record<ExchangeId, unknown>>; favorites?: Partial<Record<ExchangeId, unknown>> }
      for (const e of ['binance', 'coinbase'] as ExchangeId[]) {
        const list = strs(o?.lists?.[e])
        if (list.length) def.ex[e].lists[0].items = [...new Set(list)].map(sym)
        def.ex[e].favorites = strs(o?.favorites?.[e])
      }
    }
  } catch (e) { console.error('[BGD] watchlist okunamadı:', e) }
  return def
}

export interface Row { kind: 'group'; id: string; name: string; collapsed: boolean; count: number }
export interface SymRow { kind: 'symbol'; symbol: string; index: number; groupId: string | null }

const metric = (key: SortKey, s: string, t: Map<string, Ticker>): number | string | null => {
  const k = t.get(s)
  if (key === 'name') return s
  if (key === 'price') return k?.price ?? null
  if (key === 'volume') return k?.volume_24h ?? null
  if (key === 'change') return k?.change_pct ?? null
  return null
}

/** Görünür satırlar: gruplar korunur; sıralama grup İÇİNDE uygulanır; bilinmeyen değerler her zaman sonda; kapalı gruplar gizlenir. */
export function viewRows(list: WList, sort: WatchState['sort'], tickers: Map<string, Ticker>, favOnly: boolean, favorites: string[]): (Row | SymRow)[] {
  const segs: { head: Extract<Item, { k: 'g' }> | null; syms: { s: string; index: number }[] }[] = [{ head: null, syms: [] }]
  list.items.forEach((it, index) => {
    if (it.k === 'g') segs.push({ head: it, syms: [] })
    else segs[segs.length - 1].syms.push({ s: it.s, index })
  })
  const out: (Row | SymRow)[] = []
  for (const seg of segs) {
    let syms = seg.syms.filter((x) => !favOnly || favorites.includes(x.s))
    if (sort.key !== 'manual') {
      const dir = sort.dir === 'desc' ? -1 : 1
      syms = [...syms].sort((a, b) => {
        const ma = metric(sort.key, a.s, tickers)
        const mb = metric(sort.key, b.s, tickers)
        if (ma === null && mb === null) return 0
        if (ma === null) return 1
        if (mb === null) return -1
        return (typeof ma === 'string' ? ma.localeCompare(mb as string) : ma - (mb as number)) * dir
      })
    }
    if (seg.head) out.push({ kind: 'group', id: seg.head.id, name: seg.head.name, collapsed: seg.head.collapsed, count: seg.syms.length })
    if (seg.head?.collapsed) continue
    for (const x of syms) out.push({ kind: 'symbol', symbol: x.s, index: x.index, groupId: seg.head?.id ?? null })
  }
  return out
}

export class WatchlistsStore {
  state: WatchState
  private listeners = new Set<() => void>()
  private version = 0
  private readonly storage: StorageLike | null
  constructor(storage: StorageLike | null = null) { this.storage = storage; this.state = loadState(storage) }
  getVersion = () => this.version
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  private commit(next: WatchState) {
    this.state = next; this.version += 1
    try { this.storage?.setItem(WATCHLISTS_KEY, JSON.stringify(next)) } catch (e) { console.error('[BGD] watchlist kaydedilemedi:', e) }
    this.listeners.forEach((l) => l())
  }
  private edit(ex: ExchangeId, fn: (s: ExState) => ExState) { this.commit({ ...this.state, ex: { ...this.state.ex, [ex]: fn(this.state.ex[ex]) } }) }
  private patchActive(ex: ExchangeId, fn: (l: WList) => WList) {
    this.edit(ex, (s) => ({ ...s, lists: s.lists.map((l) => (l.id === s.activeId ? fn(l) : l)) }))
  }
  active(ex: ExchangeId): WList { const s = this.state.ex[ex]; return s.lists.find((l) => l.id === s.activeId) ?? s.lists[0] }
  symbols(ex: ExchangeId): string[] { return this.active(ex).items.flatMap((i) => (i.k === 's' ? [i.s] : [])) }

  setActive(ex: ExchangeId, id: string) { if (this.state.ex[ex].lists.some((l) => l.id === id)) this.edit(ex, (s) => ({ ...s, activeId: id })) }
  /** Hata metni veya null. */
  createList(ex: ExchangeId, name: string): string | null {
    const nm = name.trim().slice(0, 40)
    if (!nm) return 'Liste adı boş olamaz'
    if (this.state.ex[ex].lists.some((l) => l.name.toLowerCase() === nm.toLowerCase())) return 'Bu adda bir liste zaten var'
    const id = newId('l')
    this.edit(ex, (s) => ({ ...s, lists: [...s.lists, { id, name: nm, items: [] }], activeId: id }))
    return null
  }
  renameList(ex: ExchangeId, id: string, name: string): string | null {
    const nm = name.trim().slice(0, 40)
    if (!nm) return 'Liste adı boş olamaz'
    if (this.state.ex[ex].lists.some((l) => l.id !== id && l.name.toLowerCase() === nm.toLowerCase())) return 'Bu adda bir liste zaten var'
    this.edit(ex, (s) => ({ ...s, lists: s.lists.map((l) => (l.id === id ? { ...l, name: nm } : l)) }))
    return null
  }
  deleteList(ex: ExchangeId, id: string): string | null {
    const s = this.state.ex[ex]
    if (s.lists.length <= 1) return 'Son liste silinemez'
    this.edit(ex, (st) => { const lists = st.lists.filter((l) => l.id !== id); return { ...st, lists, activeId: st.activeId === id ? lists[0].id : st.activeId } })
    return null
  }
  add(ex: ExchangeId, symbol: string) {
    if (this.symbols(ex).includes(symbol)) return
    this.patchActive(ex, (l) => ({ ...l, items: [...l.items, sym(symbol)] }))
  }
  remove(ex: ExchangeId, symbol: string) {
    this.edit(ex, (s) => ({
      ...s,
      lists: s.lists.map((l) => (l.id === s.activeId ? { ...l, items: l.items.filter((i) => !(i.k === 's' && i.s === symbol)) } : l)),
      // favori yalnızca hiçbir listede kalmadıysa düşer
      favorites: s.favorites,
    }))
  }
  toggleFavorite(ex: ExchangeId, symbol: string) {
    this.edit(ex, (s) => ({ ...s, favorites: s.favorites.includes(symbol) ? s.favorites.filter((x) => x !== symbol) : [...s.favorites, symbol] }))
  }
  /** Elle sıralama: öğeyi (sembol/grup) `from` dizininden `to` dizinine taşır. */
  move(ex: ExchangeId, from: number, to: number) {
    const l = this.active(ex)
    if (from === to || from < 0 || to < 0 || from >= l.items.length || to >= l.items.length) return
    this.patchActive(ex, (x) => { const items = [...x.items]; const [it] = items.splice(from, 1); items.splice(to, 0, it); return { ...x, items } })
  }
  addGroup(ex: ExchangeId, name: string): string | null {
    const nm = name.trim().slice(0, 40)
    if (!nm) return 'Grup adı boş olamaz'
    this.patchActive(ex, (l) => ({ ...l, items: [...l.items, { k: 'g', id: newId('g'), name: nm, collapsed: false }] }))
    return null
  }
  renameGroup(ex: ExchangeId, id: string, name: string): string | null {
    const nm = name.trim().slice(0, 40)
    if (!nm) return 'Grup adı boş olamaz'
    this.patchActive(ex, (l) => ({ ...l, items: l.items.map((i) => (i.k === 'g' && i.id === id ? { ...i, name: nm } : i)) }))
    return null
  }
  /** Grubu siler; içindeki semboller listede kalır. */
  removeGroup(ex: ExchangeId, id: string) { this.patchActive(ex, (l) => ({ ...l, items: l.items.filter((i) => !(i.k === 'g' && i.id === id)) })) }
  toggleGroup(ex: ExchangeId, id: string) { this.patchActive(ex, (l) => ({ ...l, items: l.items.map((i) => (i.k === 'g' && i.id === id ? { ...i, collapsed: !i.collapsed } : i)) })) }
  /** Sembolü bir grubun sonuna taşır (groupId null = grupsuz bölüm, listenin başı). */
  moveToGroup(ex: ExchangeId, symbol: string, groupId: string | null) {
    this.patchActive(ex, (l) => {
      const items = l.items.filter((i) => !(i.k === 's' && i.s === symbol))
      let at: number
      if (groupId === null) {
        const firstG = items.findIndex((i) => i.k === 'g')
        at = firstG < 0 ? items.length : firstG
      } else {
        const gi = items.findIndex((i) => i.k === 'g' && i.id === groupId)
        if (gi < 0) return l
        const next = items.findIndex((i, n) => n > gi && i.k === 'g')
        at = next < 0 ? items.length : next
      }
      items.splice(at, 0, sym(symbol))
      return { ...l, items }
    })
  }
  setColumns(c: Partial<Columns>) { this.commit({ ...this.state, columns: { ...this.state.columns, ...c } }) }
  setSort(key: SortKey, dir?: 'asc' | 'desc') { this.commit({ ...this.state, sort: { key, dir: dir ?? (key === this.state.sort.key ? (this.state.sort.dir === 'asc' ? 'desc' : 'asc') : key === 'name' ? 'asc' : 'desc') } }) }
}

let singleton: WatchlistsStore | null = null
export function watchlists(): WatchlistsStore {
  if (!singleton) {
    let st: StorageLike | null = null
    try { st = typeof localStorage !== 'undefined' ? localStorage : null } catch { st = null }
    singleton = new WatchlistsStore(st)
  }
  return singleton
}
export function useWatchlists() {
  const s = watchlists()
  useSyncExternalStore(s.subscribe, s.getVersion)
  return s
}
