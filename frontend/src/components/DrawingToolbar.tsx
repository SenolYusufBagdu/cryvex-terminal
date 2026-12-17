// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  ArrowUpRight, Columns2, Download, Eraser, Eye, EyeOff, GitCommitHorizontal, Lock, Magnet, MousePointer2, MoveRight, Minus, MoveVertical,
  ArrowDown, ArrowUp, Circle, Crosshair, Info, MoveHorizontal, Ruler, CalendarRange, Redo2, Repeat, Square, StretchHorizontal, TrendingUp, Trash2, Type, Undo2, Unlock, Upload, Waypoints, TrendingDown, ChevronRight,
} from 'lucide-react'
import type { DrawingsStore, ImportPreview } from '../drawings/store.ts'
import { DrawingImportDialog } from './DrawingImportDialog.tsx'
import { MAGNET_LABEL, MAGNET_MODES } from '../drawings/snap.ts'
import { useShortcutMap } from '../shortcuts/shortcuts.ts'
import { TOOLS, type ToolId } from '../drawings/types.ts'

const ICON: Record<ToolId, ReactNode> = {
  trend: <TrendingUp size={17} />, horizontal: <Minus size={17} />, vertical: <MoveVertical size={17} />, ray: <MoveRight size={17} />,
  extended: <GitCommitHorizontal size={17} />, channel: <Columns2 size={17} />, rect: <Square size={16} />, fibRetr: <StretchHorizontal size={17} />,
  fibExt: <Waypoints size={17} />, text: <Type size={17} />, arrow: <ArrowUpRight size={17} />, long: <TrendingUp size={17} className="text-bgd-up" />, short: <TrendingDown size={17} className="text-bgd-down" />,
  hray: <MoveHorizontal size={17} />, cross: <Crosshair size={17} />, info: <Info size={17} />, angle: <TrendingUp size={17} className="-rotate-12" />, circle: <Circle size={16} />,
  arrowUp: <ArrowUp size={17} className="text-bgd-up" />, arrowDown: <ArrowDown size={17} className="text-bgd-down" />, priceRange: <Ruler size={17} />, dateRange: <CalendarRange size={17} />, datePrice: <Ruler size={17} className="rotate-45" />,
}

// Favori araçlar (yıldız): yalnızca tercih; çizim verisine dokunmaz
export const TOOL_FAVS_KEY = 'bgd.toolFavs.v1'
const favListeners = new Set<() => void>()
let favCache: ToolId[] | null = null
export function loadFavs(): ToolId[] {
  if (favCache) return favCache
  try { const v = JSON.parse(localStorage.getItem(TOOL_FAVS_KEY) ?? '[]'); favCache = Array.isArray(v) ? v.filter((x): x is ToolId => TOOLS.some((t) => t.id === x)) : [] } catch { favCache = [] }
  return favCache
}
function toggleFav(id: ToolId) {
  const cur = loadFavs(); favCache = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]
  try { localStorage.setItem(TOOL_FAVS_KEY, JSON.stringify(favCache)) } catch (e) { console.error('[BGD] favori araçlar kaydedilemedi:', e) }
  favListeners.forEach((f) => f())
}
const useFavs = () => useSyncExternalStore((f) => { favListeners.add(f); return () => { favListeners.delete(f) } }, loadFavs)

const GROUPS: { id: string; label: string; tools: ToolId[] }[] = [
  { id: 'lines', label: 'Çizgiler', tools: ['trend', 'info', 'angle', 'ray', 'extended', 'hray', 'horizontal', 'vertical', 'cross', 'channel'] },
  { id: 'fib', label: 'Fibonacci', tools: ['fibRetr', 'fibExt'] },
  { id: 'shapes', label: 'Şekiller', tools: ['rect', 'circle'] },
  { id: 'measure', label: 'Ölçüm', tools: ['priceRange', 'dateRange', 'datePrice'] },
  { id: 'notes', label: 'Metin / Ok', tools: ['text', 'arrow', 'arrowUp', 'arrowDown'] },
  { id: 'pos', label: 'Pozisyon', tools: ['long', 'short'] },
]

const btn = (active: boolean, disabled = false) =>
  `relative flex h-8 w-8 items-center justify-center rounded transition-colors ${disabled ? 'cursor-not-allowed opacity-40' : 'hover:bg-bgd-raised hover:text-bgd-text'} ${active ? 'bg-bgd-accent/20 text-bgd-accent ring-1 ring-bgd-accent/60' : 'text-bgd-muted'}`

function Group({ g, store, last, setLast }: { g: (typeof GROUPS)[number]; store: DrawingsStore; last: ToolId; setLast: (t: ToolId) => void }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const d = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    window.addEventListener('mousedown', d)
    return () => window.removeEventListener('mousedown', d)
  }, [open])
  const { map: sc } = useShortcutMap()
  const favs = useFavs()
  const keyOf = (id: ToolId) => sc[`tool_${id}`]
  const cur = g.tools.includes(store.tool as ToolId) ? (store.tool as ToolId) : last
  const def = TOOLS.find((t) => t.id === cur)!
  const active = store.tool !== null && g.tools.includes(store.tool)
  const toggle = (v: boolean) => { if (v && ref.current) { const r = ref.current.getBoundingClientRect(); setPos({ x: r.right + 4, y: Math.min(r.top, window.innerHeight - 220) }) } setOpen(v) }
  const pick = (id: ToolId) => { setLast(id); store.setTool(store.tool === id ? null : id); setOpen(false) }
  return (
    <div ref={ref} className="relative">
      <button title={`${def.name}${keyOf(cur) ? ` (${keyOf(cur)})` : ''} — ${def.hint}`} aria-label={def.name} aria-pressed={active} className={btn(active)} onClick={() => pick(cur)} onContextMenu={(e) => { e.preventDefault(); toggle(true) }}>
        {ICON[cur]}
        {g.tools.length > 1 && <span role="button" aria-label={`${g.label} araçları`} title={`${g.label} araçları`} onClick={(e) => { e.stopPropagation(); toggle(!open) }} className="absolute -right-0.5 bottom-0 flex h-4 w-2.5 items-center justify-center text-bgd-muted hover:text-bgd-text"><ChevronRight size={9} /></span>}
      </button>
      {open && (
        <div role="menu" aria-label={g.label} style={{ left: pos.x, top: pos.y }} className="fixed z-50 min-w-[200px] rounded border border-bgd-border bg-bgd-menu py-1 shadow-xl">
          <div className="px-3 pb-0.5 pt-1 text-[11px] font-semibold uppercase tracking-wide text-bgd-muted">{g.label}</div>
          {g.tools.map((id) => { const t = TOOLS.find((x) => x.id === id)!; return (
            <div key={id} className="flex items-center hover:bg-bgd-raised">
              <button role="menuitem" onClick={() => pick(id)} className={`flex min-w-0 flex-1 items-center gap-2 px-3 py-1.5 text-left text-xs ${store.tool === id ? 'text-bgd-accent' : 'text-bgd-text'}`}>{ICON[id]}<span className="flex-1">{t.name}</span>{keyOf(id) && <kbd className="font-mono text-[11px] text-bgd-muted">{keyOf(id)}</kbd>}</button>
              <button aria-label={`${t.name} favorilere ${favs.includes(id) ? 'çıkar' : 'ekle'}`} aria-pressed={favs.includes(id)} title="Favorilere ekle/çıkar" onClick={() => toggleFav(id)} className={`px-2 text-sm ${favs.includes(id) ? 'text-bgd-warn' : 'text-bgd-border hover:text-bgd-muted'}`}>★</button>
            </div>) })}
        </div>)}
    </div>
  )
}

const FAVBAR_KEY = 'bgd.favBar.v1'
function loadFavBar(): { x: number; y: number; open: boolean } {
  try { const v = JSON.parse(localStorage.getItem(FAVBAR_KEY) ?? 'null'); if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) return { x: v.x, y: v.y, open: v.open !== false } } catch { /* varsayılan */ }
  return { x: 64, y: 56, open: true } // x: soldan, y: alttan (px)
}

/** Grafik üstünde yüzen favori araç çubuğu: ★ düğmesiyle aç/kapa, tutamaçtan sürüklenir, konumu kalıcı. */
export function FavoritesBar({ store }: { store: DrawingsStore }) {
  const favs = useFavs()
  useSyncExternalStore(store.subscribe, store.getVersion)
  const { map: sc } = useShortcutMap()
  const [st, setSt] = useState(loadFavBar)
  const save = (v: typeof st) => { try { localStorage.setItem(FAVBAR_KEY, JSON.stringify(v)) } catch (e) { console.error('[BGD] favori çubuğu konumu kaydedilemedi:', e) } }
  const drag = useRef<{ sx: number; sy: number; x: number; y: number } | null>(null)
  return (
    <div data-testid="fav-bar" className="absolute z-20 flex items-center gap-1.5" style={{ left: st.x, bottom: st.y }}>
      <button aria-label="Favori araçlar" aria-pressed={st.open} title="Favori araçlar çubuğunu göster/gizle" onClick={() => { const v = { ...st, open: !st.open }; setSt(v); save(v) }}
        className={`flex h-9 w-9 items-center justify-center rounded-full border text-base shadow-lg ${st.open ? 'border-bgd-accent bg-bgd-accent/25 text-bgd-accent' : 'border-bgd-border bg-bgd-panel text-bgd-muted hover:text-bgd-text'}`}>★</button>
      {st.open && (
        <div role="group" aria-label="Favori araçlar" data-testid="fav-tools" className="flex items-center gap-0.5 rounded-full border border-bgd-border bg-bgd-panel/95 px-1.5 py-1 shadow-lg shadow-black/40">
          <span role="separator" aria-label="Taşı" title="Sürükleyerek taşıyın" className="flex h-8 w-4 cursor-grab touch-none items-center justify-center text-bgd-muted active:cursor-grabbing"
            onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drag.current = { sx: e.clientX, sy: e.clientY, x: st.x, y: st.y } }}
            onPointerMove={(e) => { const d = drag.current; if (d) setSt((c) => ({ ...c, x: Math.max(0, d.x + e.clientX - d.sx), y: Math.max(0, d.y - (e.clientY - d.sy)) })) }}
            onPointerUp={() => { drag.current = null; save(st) }}>⠿</span>
          {favs.length === 0 && <span className="px-2 text-[12px] text-bgd-muted">Araç menülerinde ★ ile favori ekleyin</span>}
          {favs.map((id) => { const t = TOOLS.find((x) => x.id === id)!; const k = sc[`tool_${id}`]; return (
            <button key={id} title={`${t.name}${k ? ` (${k})` : ''} — ${t.hint}`} aria-label={`Favori: ${t.name}`} aria-pressed={store.tool === id} className={btn(store.tool === id)} onClick={() => store.setTool(store.tool === id ? null : id)}>{ICON[id]}</button>) })}
        </div>)}
    </div>
  )
}

interface Props { store: DrawingsStore; onMessage: (m: string) => void }

export function DrawingToolbar({ store, onMessage }: Props) {
  useSyncExternalStore(store.subscribe, store.getVersion)
  const fileRef = useRef<HTMLInputElement>(null)
  const [imp, setImp] = useState<{ text: string; preview: ImportPreview } | null>(null)
  const [last, setLastMap] = useState<Record<string, ToolId>>({})
  const list = store.list()
  const allLocked = list.length > 0 && list.every((d) => d.locked)
  const exportFile = () => {
    store.save()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([store.exportJSON()], { type: 'application/json' }))
    a.download = `bgd-cizimler-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  const importFile = async (f: File | undefined) => {
    if (!f) return
    try {
      if (f.size > 20_000_000) throw new Error('Dosya çok büyük')
      const text = await f.text()
      setImp({ text, preview: store.previewImport(text) })   // önce doğrula + önizle; değişiklik onaydan sonra
    } catch (err) { onMessage(`İçe aktarma başarısız: ${err instanceof SyntaxError ? 'geçerli bir JSON dosyası değil' : err instanceof Error ? err.message : String(err)}`) }
  }
  const sep = <div className="my-1 h-px w-6 bg-bgd-border" />
  return (
    <div aria-label="Çizim araçları" role="toolbar" data-testid="drawing-toolbar" className="flex w-11 shrink-0 flex-col items-center gap-0.5 overflow-y-auto overflow-x-visible border-r border-bgd-border bg-bgd-panel py-1">
      <button title="İmleç (çizim aracını bırak, Esc)" aria-label="İmleç" aria-pressed={store.tool === null} className={btn(store.tool === null)} onClick={() => store.setTool(null)}><MousePointer2 size={17} /></button>
      {sep}
      {GROUPS.map((g) => <Group key={g.id} g={g} store={store} last={last[g.id] ?? g.tools[0]} setLast={(t) => setLastMap((m) => ({ ...m, [g.id]: t }))} />)}
      {sep}
      <button title={`Mıknatıs: ${MAGNET_LABEL[store.magnetMode]} (tıklayarak değiştir: Kapalı → Zayıf → Güçlü). Çizim sırasında mum OHLC değerlerine ve diğer nesnelere yapışır`} aria-label="Mıknatıs" data-magnet={store.magnetMode} aria-pressed={store.magnet} className={`${btn(store.magnet)} relative`}
        onClick={() => store.setMagnetMode(MAGNET_MODES[(MAGNET_MODES.indexOf(store.magnetMode) + 1) % 3])}><Magnet size={16} />{store.magnet && <span className="absolute bottom-0.5 right-0.5 text-[8px] font-bold leading-none">{store.magnetMode === 'strong' ? 'G' : 'Z'}</span>}</button>
      <button title="Çizim modunda kal" aria-label="Çizim modunda kal" aria-pressed={store.stayInMode} className={btn(store.stayInMode)} onClick={() => store.setStayInMode(!store.stayInMode)}><Repeat size={16} /></button>
      <button title={allLocked ? 'Tüm çizimlerin kilidini aç' : 'Tüm çizimleri kilitle'} aria-label="Tüm çizimleri kilitle" aria-pressed={allLocked} disabled={!list.length} className={btn(allLocked, !list.length)} onClick={() => store.setLockAll(!allLocked)}>{allLocked ? <Lock size={16} /> : <Unlock size={16} />}</button>
      <button title={store.hideAll ? 'Tüm çizimleri göster' : 'Tüm çizimleri gizle'} aria-label="Tüm çizimleri gizle" aria-pressed={store.hideAll} className={btn(store.hideAll)} onClick={() => store.setHideAll(!store.hideAll)}>{store.hideAll ? <EyeOff size={16} /> : <Eye size={16} />}</button>
      {sep}
      <button title="Geri al (Ctrl+Z)" aria-label="Geri al" className={btn(false, !store.canUndo())} disabled={!store.canUndo()} onClick={() => store.undo()}><Undo2 size={16} /></button>
      <button title="Yinele (Ctrl+Y)" aria-label="Yinele" className={btn(false, !store.canRedo())} disabled={!store.canRedo()} onClick={() => store.redo()}><Redo2 size={16} /></button>
      <button title="Bu sembolün tüm çizimlerini sil (Ctrl+Z ile geri alınır)" aria-label="Tüm çizimleri sil" className={btn(false, !list.length)} disabled={!list.length}
        onClick={() => { if (window.confirm(`Bu sembolün ${list.length} çizimi silinsin mi? (Ctrl+Z ile geri alınabilir)`)) store.clearScope() }}><Eraser size={16} /></button>
      <button title="Seçili çizimi sil (Delete)" aria-label="Seçiliyi sil" className={btn(false, !store.selectedId)} disabled={!store.selectedId} onClick={() => store.selectedId && store.remove(store.selectedId)}><Trash2 size={16} /></button>
      {sep}
      <button title="Çizimleri yedekle (JSON)" aria-label="Çizimleri dışa aktar" className={btn(false)} onClick={exportFile}><Download size={16} /></button>
      <button title="Yedekten çizim yükle (JSON)" aria-label="Çizimleri içe aktar" className={btn(false)} onClick={() => fileRef.current?.click()}><Upload size={16} /></button>
 {imp && <DrawingImportDialog store={store} text={imp.text} preview={imp.preview} onClose={() => setImp(null)} onDone={onMessage} />}
      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = '' }} />
    </div>
  )
}
