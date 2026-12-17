// SPDX-License-Identifier: Apache-2.0
// Sekme + çoklu grafik (pano) modeli: düzenler, bağlantı grupları, boyutlar. Saf mantık (DOM/React yok).
import { TIMEFRAMES, type ChartType, type Exchange, type Timeframe } from '../services/constants.ts'
import { DEFAULT_PREFS, type Prefs } from '../services/prefs.ts'

/** "SÜTUNxSATIR": 2x1 = yan yana iki grafik, 1x2 = alt alta iki grafik. */
export const LAYOUTS = {
  '1': { cols: 1, rows: 1, label: 'Tek grafik' },
  '2x1': { cols: 2, rows: 1, label: '2×1 — yan yana' },
  '1x2': { cols: 1, rows: 2, label: '1×2 — alt alta' },
  '2x2': { cols: 2, rows: 2, label: '2×2' },
  '3x1': { cols: 3, rows: 1, label: '3×1 — yan yana' },
  '4x1': { cols: 4, rows: 1, label: '4×1 — yan yana' },
  '3x2': { cols: 3, rows: 2, label: '3×2 — altı grafik' },
} as const
export type LayoutId = keyof typeof LAYOUTS
export const LAYOUT_IDS = Object.keys(LAYOUTS) as LayoutId[]
export const GROUPS = ['A', 'B', 'C', 'D'] as const
export type Group = (typeof GROUPS)[number]
export const MIN_FR = 0.1
export const MAX_TABS = 12
const NEW_TF_ORDER: Timeframe[] = ['1H', '4H', '1D', '1W', '2H', '12H', '3H', '7H', '1A']

export interface PaneState {
  id: string
  exchange: Exchange
  symbol: string
  base: string
  timeframe: Timeframe
  chartType: ChartType
  /** Bağlantı grubu; yalnızca aynı gruptaki ve ilgili bayrağı açık grafikler birlikte değişir. */
  group: Group
  linkSymbol: boolean
  linkTf: boolean
  /** İmleç (crosshair) bağlantısı: aynı gruptaki bağlı grafiklerde dikey imleç birlikte hareket eder. */
  linkCrosshair: boolean
  /** Görünür zaman aralığı bağlantısı: kaydırma/yakınlaştırma aynı gruptaki bağlı grafiklerle eşlenir. */
  linkRange: boolean
}
export interface TabState {
  id: string
  layout: LayoutId
  panes: PaneState[]
  active: string
  /** Sütun/satır oranları (toplam 1). */
  cols: number[]
  rows: number[]
}
export interface TabsState { tabs: TabState[]; active: string }

let counter = 0
export const newId = (p: string): string => `${p}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 4)}`

export const equalFr = (n: number): number[] => Array.from({ length: n }, () => 1 / n)
export const prefsOf = (p: PaneState): Prefs => ({ exchange: p.exchange, symbol: p.symbol, base: p.base, timeframe: p.timeframe, chartType: p.chartType })

/** Varsayılan: grafikler BİRBİRİNDEN BAĞIMSIZDIR; bağlantılar yalnızca kullanıcı açarsa etkinleşir. */
export const NO_LINKS = { linkSymbol: false, linkTf: false, linkCrosshair: false, linkRange: false } as const
export const LINKS_VERSION = 2

export function paneFromPrefs(pr: Prefs, id: string = newId('p')): PaneState {
  const d = { ...DEFAULT_PREFS, ...pr }
  return { id, exchange: d.exchange, symbol: d.symbol, base: d.base, timeframe: d.timeframe, chartType: d.chartType, group: 'A', ...NO_LINKS }
}
export function newTab(pr: Prefs, paneId?: string): TabState {
  const p = paneFromPrefs(pr, paneId)
  return { id: newId('t'), layout: '1', panes: [p], active: p.id, cols: [1], rows: [1] }
}
export function initialState(pr: Prefs): TabsState {
  const t = newTab(pr, 'main')
  return { tabs: [t], active: t.id }
}

export const activeTab = (s: TabsState): TabState => s.tabs.find((t) => t.id === s.active) ?? s.tabs[0]
export const activePane = (t: TabState): PaneState => t.panes.find((p) => p.id === t.active) ?? t.panes[0]

// ---------- doğrulama ----------
const isFrArr = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= MIN_FR - 1e-9 && x <= 1)
const normFr = (a: number[]) => { const s = a.reduce((x, y) => x + y, 0); return a.map((x) => x / s) }

function sanitizePane(raw: unknown, fallback: Prefs, links: boolean): PaneState | null {
  const r = raw as Partial<PaneState> | null
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id) return null
  const tf = (TIMEFRAMES as readonly string[]).includes(r.timeframe as string) ? (r.timeframe as Timeframe) : fallback.timeframe
  const base = paneFromPrefs({
    exchange: typeof r.exchange === 'string' ? (r.exchange as Exchange) : fallback.exchange,
    symbol: typeof r.symbol === 'string' && r.symbol ? r.symbol : fallback.symbol,
    base: typeof r.base === 'string' && r.base ? r.base : fallback.base,
    timeframe: tf,
    chartType: typeof r.chartType === 'string' ? (r.chartType as ChartType) : fallback.chartType,
  }, r.id)
  return { ...base, group: (GROUPS as readonly string[]).includes(r.group as string) ? (r.group as Group) : 'A', linkSymbol: links && r.linkSymbol === true, linkTf: links && r.linkTf === true, linkCrosshair: links && r.linkCrosshair === true, linkRange: links && r.linkRange === true }
}

/** Kayıtlı durumu doğrular; geçersizse/yoksa null (çağıran tercihlerden başlangıç durumu üretir). */
export function sanitizeTabs(raw: unknown, fallback: Prefs): TabsState | null {
  const r = raw as { tabs?: unknown; active?: unknown; linksV?: unknown } | null
  if (!r || !Array.isArray(r.tabs)) return null
  // Eski sürümlerde sembol bağlantısı varsayılan olarak AÇIKTI (bir grafikte parite değişince hepsi değişiyordu).
  // Bu bayrakları kullanıcı seçmediği için eski kayıtlarda sıfırlanır; yeni kayıtlar linksV ile işaretlenir.
  const links = r.linksV === LINKS_VERSION
  const tabs: TabState[] = []
  const seen = new Set<string>()
  for (const t0 of r.tabs.slice(0, MAX_TABS)) {
    const t = t0 as Partial<TabState> | null
    if (!t || typeof t.id !== 'string' || seen.has(t.id) || !(t.layout && t.layout in LAYOUTS) || !Array.isArray(t.panes)) continue
    const L = LAYOUTS[t.layout as LayoutId]
    const n = L.cols * L.rows
    const panes = t.panes.map((p) => sanitizePane(p, fallback, links)).filter((p): p is PaneState => !!p)
    if (panes.length !== n || new Set(panes.map((p) => p.id)).size !== n) continue
    seen.add(t.id)
    tabs.push({
      id: t.id, layout: t.layout as LayoutId, panes,
      active: panes.some((p) => p.id === t.active) ? (t.active as string) : panes[0].id,
      cols: isFrArr(t.cols, L.cols) ? normFr(t.cols) : equalFr(L.cols),
      rows: isFrArr(t.rows, L.rows) ? normFr(t.rows) : equalFr(L.rows),
    })
  }
  if (!tabs.length) return null
  return { tabs, active: tabs.some((t) => t.id === r.active) ? (r.active as string) : tabs[0].id }
}

// ---------- düzen ----------
function nextTf(used: Timeframe[], prefer: Timeframe): Timeframe {
  return NEW_TF_ORDER.find((x) => !used.includes(x)) ?? prefer
}

/** Düzeni değiştirir: mevcut grafikler sırayla korunur; yeni grafikler etkin grafiğin sembolüyle ama BAĞIMSIZ (bağlantısız) ve farklı zaman diliminde açılır. */
export function setLayout(tab: TabState, layout: LayoutId): TabState {
  if (layout === tab.layout) return tab
  const L = LAYOUTS[layout]
  const n = L.cols * L.rows
  let panes = tab.panes.slice(0, n)
  if (!panes.some((p) => p.id === tab.active)) {
    // etkin grafik kesilecekse başa alınır (kullanıcının baktığı grafik kaybolmasın)
    const a = activePane(tab)
    panes = [a, ...tab.panes.filter((p) => p.id !== a.id)].slice(0, n)
  }
  const proto = activePane(tab)
  while (panes.length < n) {
    const tf = nextTf(panes.map((p) => p.timeframe), proto.timeframe)
    panes = [...panes, { ...proto, id: newId('p'), timeframe: tf, ...NO_LINKS, group: proto.group }]
  }
  return { ...tab, layout, panes, active: panes.some((p) => p.id === tab.active) ? tab.active : panes[0].id, cols: equalFr(L.cols), rows: equalFr(L.rows) }
}

/** i. ile i+1. iz arasındaki sınırı `delta` (oran) kadar kaydırır; her iz en az MIN_FR kalır. */
export function resizeFr(fr: number[], i: number, delta: number): number[] {
  if (i < 0 || i >= fr.length - 1) return fr
  const a = fr[i] + delta
  const b = fr[i + 1] - delta
  if (a < MIN_FR || b < MIN_FR) {
    const d = delta > 0 ? Math.min(delta, fr[i + 1] - MIN_FR) : Math.max(delta, MIN_FR - fr[i])
    const out = fr.slice(); out[i] = fr[i] + d; out[i + 1] = fr[i + 1] - d; return out
  }
  const out = fr.slice(); out[i] = a; out[i + 1] = b; return out
}

// ---------- pano güncelleme / bağlantılar ----------
export type PanePatch = Partial<Pick<PaneState, 'exchange' | 'symbol' | 'base' | 'timeframe' | 'chartType'>>

/** Panoyu günceller; sembol/zaman dilimi değişimi yalnızca aynı gruptaki, ilgili bağlantısı açık panolara yayılır. */
export function patchPane(tab: TabState, paneId: string, patch: PanePatch): TabState {
  const src = tab.panes.find((p) => p.id === paneId)
  if (!src) return tab
  const symPatch: PanePatch = {}
  if (patch.exchange !== undefined) symPatch.exchange = patch.exchange
  if (patch.symbol !== undefined) symPatch.symbol = patch.symbol
  if (patch.base !== undefined) symPatch.base = patch.base
  const hasSym = Object.keys(symPatch).length > 0
  const hasTf = patch.timeframe !== undefined
  const panes = tab.panes.map((p) => {
    if (p.id === paneId) return { ...p, ...patch }
    if (p.group !== src.group) return p
    let q = p
    if (hasSym && src.linkSymbol && p.linkSymbol) q = { ...q, ...symPatch }
    if (hasTf && src.linkTf && p.linkTf) q = { ...q, timeframe: patch.timeframe! }
    return q
  })
  return { ...tab, panes }
}

export type LinkPatch = Partial<Pick<PaneState, 'group' | 'linkSymbol' | 'linkTf' | 'linkCrosshair' | 'linkRange'>>
/** Bağlantı ayarını değiştirir; bağlantı AÇILIRKEN pano, gruptaki ilk bağlı üyenin değerlerini alır (tutarlılık). */
export function setLink(tab: TabState, paneId: string, patch: LinkPatch): TabState {
  const cur = tab.panes.find((p) => p.id === paneId)
  if (!cur) return tab
  let next: PaneState = { ...cur, ...patch }
  const peer = (flag: 'linkSymbol' | 'linkTf') => tab.panes.find((p) => p.id !== paneId && p.group === next.group && p[flag])
  if (next.linkSymbol && (patch.linkSymbol === true || patch.group)) {
    const s = peer('linkSymbol'); if (s) next = { ...next, exchange: s.exchange, symbol: s.symbol, base: s.base }
  }
  if (next.linkTf && (patch.linkTf === true || patch.group)) {
    const s = peer('linkTf'); if (s) next = { ...next, timeframe: s.timeframe }
  }
  return { ...tab, panes: tab.panes.map((p) => (p.id === paneId ? next : p)) }
}

// ---------- sekmeler ----------
export function addTab(s: TabsState, pr: Prefs): TabsState {
  if (s.tabs.length >= MAX_TABS) return s
  const t = newTab(pr)
  return { tabs: [...s.tabs, t], active: t.id }
}
export function closeTab(s: TabsState, id: string): TabsState {
  if (s.tabs.length <= 1) return s
  const i = s.tabs.findIndex((t) => t.id === id)
  if (i < 0) return s
  const tabs = s.tabs.filter((t) => t.id !== id)
  return { tabs, active: s.active === id ? tabs[Math.min(i, tabs.length - 1)].id : s.active }
}
export function moveTab(s: TabsState, from: number, to: number): TabsState {
  if (from === to || from < 0 || to < 0 || from >= s.tabs.length || to >= s.tabs.length) return s
  const tabs = s.tabs.slice(); const [t] = tabs.splice(from, 1); tabs.splice(to, 0, t)
  return { ...s, tabs }
}
export function cycleTab(s: TabsState, delta: number): TabsState {
  const i = s.tabs.findIndex((t) => t.id === s.active)
  return { ...s, active: s.tabs[(((i + delta) % s.tabs.length) + s.tabs.length) % s.tabs.length].id }
}
