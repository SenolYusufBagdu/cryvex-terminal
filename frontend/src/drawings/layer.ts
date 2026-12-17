// SPDX-License-Identifier: Apache-2.0
// Çizim katmanı: ana serinin üstüne primitif olarak çizer ve fare/klavye etkileşimini yönetir.
// Çizimler (zaman, fiyat) koordinatlarında tutulur; ekrana mantıksal indeks üzerinden çevrilir (geleceğe/geçmişe taşabilir).
import type { IChartApi, ISeriesApi, ISeriesPrimitive, Logical, SeriesAttachedParameter, SeriesType, Time } from 'lightweight-charts'
import type { Candle } from '../services/types.ts'
import { build, hitTest, withAlpha, type Built, type Handle, type Mapper, type P, type View } from './geometry.ts'
import type { DrawingsStore } from './store.ts'
import { logicalToTime, timeToLogical, logicalToX } from './timeMap.ts'
import { snap, type MagnetMode } from './snap.ts'
import { FONT_STACKS, toolDef, type Drawing, type Pt, type ToolId } from './types.ts'
import { drawDefaults } from './defaults.ts'

type Api = ISeriesApi<SeriesType>
interface Scope { context: CanvasRenderingContext2D; horizontalPixelRatio: number; verticalPixelRatio: number; mediaSize: { width: number; height: number } }
interface Target { useBitmapCoordinateSpace: (cb: (s: Scope) => void) => void }

type Mode =
  | { k: 'idle' }
  | { k: 'creating'; tool: ToolId; pts: Pt[]; placed: number; down: P | null; cursor: Pt | null }
  | { k: 'dragging'; id: string; handle: Handle | null; startPx: P; startLogical: number; startPrice: number; startPoints: { l: number; price: number }[]; snapped: boolean; moved: boolean; startFont: number; startBoxW: number }


export class DrawingsLayer implements ISeriesPrimitive<Time> {
  private store: DrawingsStore
  private host: HTMLElement
  private chart: IChartApi | null = null
  private series: Api | null = null
  private req: (() => void) | null = null
  private getCandles: () => Candle[]
  private mode: Mode = { k: 'idle' }
  private timesKey = ''
  private times: number[] = []
  private unsub: (() => void) | null = null
  private hoverRaf = 0
  /** Üzerinde durulan nesne / tutamaç (yalnızca görsel geri bildirim) */
  private hoverId: string | null = null
  private hoverHandle: string | null = null
  private lastCursor = ''
  /** Çizime çift tıklanınca (ayar penceresi) veya metin oluşturulunca çağrılır */
  onEdit: (id: string) => void = () => {}
  /** Kullanıcıya gösterilecek ipucu (araç seçiliyken) */
  onHint: (text: string | null) => void = () => {}

  constructor(store: DrawingsStore, host: HTMLElement, getCandles: () => Candle[]) {
    this.store = store
    this.host = host
    this.getCandles = getCandles
  }

  // ---------- yaşam döngüsü ----------
  attach(chart: IChartApi, series: Api) {
    this.chart = chart
    this.series = series
    series.attachPrimitive(this)
    this.unsub = this.store.subscribe(() => {
      this.syncHint()
      this.req?.()
    })
    this.host.addEventListener('mousedown', this.onDown, true)
    this.host.addEventListener('mousemove', this.onHover)
    this.host.addEventListener('dblclick', this.onDbl, true)
    window.addEventListener('mousemove', this.onMove)
    window.addEventListener('mouseup', this.onUp)
    this.syncHint()
  }
  detach() {
    this.host.removeEventListener('mousedown', this.onDown, true)
    this.host.removeEventListener('mousemove', this.onHover)
    this.host.removeEventListener('dblclick', this.onDbl, true)
    window.removeEventListener('mousemove', this.onMove)
    window.removeEventListener('mouseup', this.onUp)
    this.unsub?.()
    cancelAnimationFrame(this.hoverRaf)
    this.setCursor('')
    try { this.series?.detachPrimitive(this) } catch { /* seri zaten kaldırılmış olabilir */ }
    this.chart = null
    this.series = null
    this.req = null
  }
  /** Ana seri yeniden oluşturulduğunda (grafik türü değişimi) yeniden bağlanır. */
  rebind(chart: IChartApi, series: Api) {
    try { this.series?.detachPrimitive(this) } catch { /* yoksay */ }
    this.chart = chart
    this.series = series
    series.attachPrimitive(this)
  }

  attached(p: SeriesAttachedParameter<Time>) { this.req = p.requestUpdate }
  detached() { this.req = null }
  updateAllViews() {}
  update() { this.req?.() }
  paneViews() {
    return [{ zOrder: () => 'top' as const, renderer: () => ({ draw: (t: Target) => t.useBitmapCoordinateSpace((s) => this.draw(s)) }) }]
  }

  // ---------- koordinat eşleme ----------
  private timesNow(): number[] {
    const c = this.getCandles()
    const key = `${c.length}|${c[0]?.time}|${c[c.length - 1]?.time}`
    if (key !== this.timesKey) { this.timesKey = key; this.times = c.map((k) => k.time) }
    return this.times
  }
  private measureCtx: CanvasRenderingContext2D | null = null
  private mapper(): Mapper | null {
    const chart = this.chart
    const series = this.series
    if (!chart || !series) return null
    const ts = chart.timeScale()
    const times = this.timesNow()
    if (!this.measureCtx) this.measureCtx = document.createElement('canvas').getContext('2d')
    const mc = this.measureCtx
    return {
      toX: (t) => logicalToX((i) => ts.logicalToCoordinate(i as Logical), timeToLogical(times, t)),
      toY: (p) => series.priceToCoordinate(p),
      bars: (t0, t1) => Math.abs(timeToLogical(times, t1) - timeToLogical(times, t0)),
      measure: (text, size, bold, italic, family) => { if (!mc) return text.length * size * 0.6; mc.font = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${size}px ${FONT_STACKS[(family as 'sans') ?? 'sans'] ?? 'sans-serif'}`; return mc.measureText(text).width },
    }
  }
  private view(): View | null {
    if (!this.chart) return null
    const s = this.chart.paneSize(0)
    return { w: s.width, h: s.height }
  }
  private logicalAt(x: number): number | null {
    const l = this.chart?.timeScale().coordinateToLogical(x)
    return l === null || l === undefined ? null : (l as number)
  }
  private priceAt(y: number): number | null {
    const p = this.series?.coordinateToPrice(y)
    return p === null || p === undefined ? null : (p as number)
  }
  /** `mode` yalnızca çizim/sürükleme sırasında verilir; 'off' (veya false) ham koordinat döner. excludeId: kendi noktalarına yapışmasın. */
  private ptAt(px: P, mode: MagnetMode | boolean, excludeId?: string): Pt | null {
    const l = this.logicalAt(px.x)
    const price = this.priceAt(px.y)
    if (l === null || price === null) return null
    const m: MagnetMode = mode === true ? this.store.magnetMode : mode === false ? 'off' : mode
    const times = this.timesNow()
    const raw: Pt = { time: logicalToTime(times, l), price }
    if (m === 'off') return raw
    const mapper = this.mapper()
    if (!mapper) return raw
    const anchors: Pt[] = []
    if (!this.store.hideAll) for (const d of this.store.list()) if (this.store.isShown(d) && d.id !== excludeId) anchors.push(...d.points)
    const r = snap({ mode: m, px, logical: l, candles: this.getCandles(), toX: mapper.toX, toY: mapper.toY, anchors })
    if (r.kind === 'none') return raw
    if (r.kind === 'object') return { time: r.time, price: r.price }
    return { time: r.time, price: r.price ?? price }
  }
  private posOf(e: MouseEvent): P {
    const r = this.host.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  private inPane(p: P): boolean {
    const v = this.view()
    return !!v && p.x >= 0 && p.y >= 0 && p.x <= v.w && p.y <= v.h
  }

  // ---------- çizim ----------
  private draw(s: Scope) {
    const mapper = this.mapper()
    const view = this.view()
    if (!mapper || !view) return
    const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr } = s
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, view.w * hr, view.h * vr)
    ctx.clip()
    const selected = this.store.selectedId
    if (!this.store.hideAll) {
      for (const d of this.store.list()) {
        if (!this.store.isShown(d)) continue
        const b = build(d, mapper, view)
        if (b) this.paint(ctx, b, hr, vr, d.id === selected && !d.locked && this.store.selectionIds.length === 1, d)
      }
    }
    const pv = this.previewDrawing()
    if (pv) {
      const b = build(pv, mapper, view)
      if (b) { ctx.globalAlpha = 0.85; this.paint(ctx, b, hr, vr, true, pv); ctx.globalAlpha = 1 }
    }
    ctx.restore()
  }

  private paint(ctx: CanvasRenderingContext2D, b: Built, hr: number, vr: number, handles: boolean, d: Drawing) {
    const baseAlpha = ctx.globalAlpha
    ctx.globalAlpha = baseAlpha * Math.min(1, Math.max(0.1, d.style.opacity ?? 1))
    // eksenlere paralel çizgi/dikdörtgenleri cihaz pikseline hizala (bulanık/yarım piksel kenar olmasın)
    const crisp = (v: number, lw: number) => { const odd = Math.round(lw) % 2 === 1; return Math.round(v - (odd ? 0.5 : 0)) + (odd ? 0.5 : 0) }
    const rectLw = d.tool === 'rect' ? d.style.width * hr : 0
    for (const f of b.fills) {
      if (f.alpha <= 0) continue
      ctx.fillStyle = withAlpha(f.color, f.alpha)
      ctx.beginPath()
      f.pts.forEach((p, i) => { const x = rectLw ? crisp(p.x * hr, rectLw) : p.x * hr, y = rectLw ? crisp(p.y * vr, rectLw) : p.y * vr; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y) })
      ctx.closePath()
      ctx.fill()
    }
    const sel = this.store.isSelected(d.id)
    const hov = !sel && d.id === this.hoverId && d.id !== '__preview'
    ctx.lineJoin = 'round'
    for (const l of b.lines) {
      const col = l.color ?? d.style.color
      const lw = ((l.width ?? d.style.width) + (sel ? 0.5 : hov ? 0.75 : 0)) * hr
      let ax = l.a.x * hr, ay = l.a.y * vr, bx = l.b.x * hr, by = l.b.y * vr
      if (Math.abs(ay - by) < 0.01) ay = by = crisp(ay, lw)
      if (Math.abs(ax - bx) < 0.01) ax = bx = crisp(ax, lw)
      ctx.setLineDash((l.dash ?? []).map((v) => v * hr))
      if (sel || hov) {
        // seçili/üzerine gelinen nesne: yumuşak hale (gölge) ile ayırt edilir
        const ga = ctx.globalAlpha
        ctx.globalAlpha = ga * (sel ? 0.22 : 0.14)
        ctx.strokeStyle = col; ctx.lineWidth = lw + 5 * hr
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke()
        ctx.globalAlpha = ga
      }
      ctx.strokeStyle = col
      ctx.lineWidth = lw
      ctx.beginPath()
      ctx.moveTo(ax, ay)
      ctx.lineTo(bx, by)
      ctx.stroke()
    }
    ctx.setLineDash([])
    if (b.arrowHead) {
      const { tip, from, size, color } = b.arrowHead
      const ang = Math.atan2(tip.y - from.y, tip.x - from.x)
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.moveTo(tip.x * hr, tip.y * vr)
      ctx.lineTo((tip.x - size * Math.cos(ang - 0.4)) * hr, (tip.y - size * Math.sin(ang - 0.4)) * vr)
      ctx.lineTo((tip.x - size * Math.cos(ang + 0.4)) * hr, (tip.y - size * Math.sin(ang + 0.4)) * vr)
      ctx.closePath()
      ctx.fill()
    }
    for (const lb of b.labels) {
      ctx.font = `${lb.italic ? 'italic ' : ''}${lb.bold ? 'bold ' : ''}${lb.size * hr}px ${FONT_STACKS[(lb.family as 'sans') ?? 'sans'] ?? 'sans-serif'}`
      const rows = lb.text.split('\n')
      const lh = rows.length > 1 ? lb.size * 1.35 : lb.size
      const w = Math.max(...rows.map((r) => ctx.measureText(r).width))
      const x = lb.align === 'left' ? lb.x * hr : lb.align === 'right' ? lb.x * hr - w : lb.x * hr - w / 2
      const padX = lb.round ? 8 : 4
      const boxH = rows.length > 1 ? lh * rows.length + 10 : lb.size + 6
      const boxY = (lb.y - lb.size) * vr - (rows.length > 1 ? 3 : 0)
      const path = () => {
        ctx.beginPath()
        if (lb.round && 'roundRect' in ctx) (ctx as CanvasRenderingContext2D).roundRect(x - padX * hr, boxY, w + 2 * padX * hr, boxH * vr, 6 * hr)
        else ctx.rect(x - padX * hr, boxY, w + 2 * padX * hr, boxH * vr)
      }
      if (lb.bg) { ctx.fillStyle = withAlpha(lb.bg, lb.bgAlpha ?? 0.6); path(); ctx.fill() }
      if (lb.border) { ctx.strokeStyle = lb.border.color; ctx.lineWidth = lb.border.width * hr; path(); ctx.stroke() }
      ctx.fillStyle = lb.color
      ctx.textBaseline = 'alphabetic'
      rows.forEach((r, i) => ctx.fillText(r, x, lb.y * vr + 3 * vr + i * lh * vr))
    }
    ctx.globalAlpha = baseAlpha
    if (handles) {
      const col = d.style.color === '#787b86' ? '#2962ff' : d.style.color
      for (const h of b.handles) {
        const hovered = d.id === this.hoverId && h.id === this.hoverHandle
        const edge = /^(eL|eR|eT|eB|bw|fs)$/.test(h.id)
        const r = (edge ? 3.6 : 4.8) * (hovered ? 1.3 : 1) * hr
        const x = h.x * hr, y = h.y * vr
        ctx.beginPath()
        if (edge) { const k = r * 0.9; if ('roundRect' in ctx) ctx.roundRect(x - r, y - k, 2 * r, 2 * k, 2 * hr); else (ctx as CanvasRenderingContext2D).rect(x - r, y - k, 2 * r, 2 * k) } else ctx.arc(x, y, r, 0, Math.PI * 2)
        // dış koyu halka: açık ve koyu temada kontrast
        ctx.lineWidth = 3 * hr; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.stroke()
        ctx.fillStyle = hovered ? col : '#ffffff'
        ctx.fill()
        ctx.lineWidth = 1.5 * hr
        ctx.strokeStyle = col
        ctx.stroke()
      }
    }
  }

  // ---------- oluşturma önizlemesi ----------
  private previewDrawing(): Drawing | null {
    const m = this.mode
    if (m.k !== 'creating' || !m.cursor) return null
    const need = toolDef(m.tool).clicks
    if (m.tool === 'long' || m.tool === 'short') return null
    const pts: Pt[] = [...m.pts.slice(0, m.placed)]
    while (pts.length < need) pts.push(m.cursor)
    return this.draft(m.tool, pts)
  }
  private draft(tool: ToolId, points: Pt[]): Drawing {
    return { id: '__preview', tool, points, style: this.draftStyle(tool), text: tool === 'text' ? 'Metin' : '', name: '', locked: false, hidden: false, scope: this.store.scope, createdAt: 0 }
  }
  /** Otomatik genişlikteki metin kutusunun genişliği (px): sürükleme başlangıç değeri. */
  private textAutoWidth(d: Drawing): number {
    const mp = this.mapper()
    if (!mp) return 160
    const st = d.style
    const w = Math.max(...(d.text || 'Metin').split('\n').map((l) => mp.measure(l, st.fontSize, st.bold, st.italic, st.fontFamily)))
    return Math.round(w + (st.padding ?? 5) * 2)
  }
  private draftVer = 0
  private draftStyleCache = new Map<ToolId, Drawing['style']>()
  private draftStyle(tool: ToolId) {
    const dd = drawDefaults()
    if (this.draftVer !== dd.version) { this.draftStyleCache.clear(); this.draftVer = dd.version }
    let s = this.draftStyleCache.get(tool)
    if (!s) { s = dd.styleFor(tool); this.draftStyleCache.set(tool, s) }
    return s
  }

  // ---------- olaylar ----------
  private setCursor(c: string) {
    if (c === this.lastCursor) return
    this.lastCursor = c
    this.host.classList.remove('bgd-cur-move', 'bgd-cur-handle', 'bgd-cur-cross')
    if (c) this.host.classList.add(c)
  }
  private syncHint() {
    const t = this.store.tool
    this.onHint(t ? `${toolDef(t).name}: ${toolDef(t).hint} · Esc ile iptal` : null)
    if (!t && this.mode.k === 'creating') this.mode = { k: 'idle' }
    this.setCursor(t ? 'bgd-cur-cross' : '')
  }

  private hitAt(p: P): { d: Drawing; hit: NonNullable<ReturnType<typeof hitTest>> } | null {
    const mapper = this.mapper()
    const view = this.view()
    if (!mapper || !view || this.store.hideAll) return null
    const list = this.store.list()
    let best: { d: Drawing; hit: NonNullable<ReturnType<typeof hitTest>> } | null = null
    for (let i = list.length - 1; i >= 0; i--) {
      const d = list[i]
      if (!this.store.isShown(d)) continue
      const b = build(d, mapper, view)
      if (!b) continue
      const h = hitTest(b, p, { handlesActive: d.id === this.store.selectedId && !d.locked && this.store.selectionIds.length === 1 })
      if (!h) continue
      if (h.kind === 'handle') return { d, hit: h } // seçili nesnenin tutamacı her zaman öncelikli
      // üst üste binen nesnelerde imlece en yakın olan; eşitlikte üstteki (sonra çizilen)
      if (!best || (best.hit.kind === 'body' && h.dist < best.hit.dist - 0.5)) best = { d, hit: h }
    }
    return best
  }

  private setHover(id: string | null, handle: string | null) {
    if (id === this.hoverId && handle === this.hoverHandle) return
    this.hoverId = id; this.hoverHandle = handle
    this.req?.()
  }

  private onHover = (e: MouseEvent) => {
    if (this.mode.k !== 'idle' || this.store.tool) return
    if (e.buttons & 1) { cancelAnimationFrame(this.hoverRaf); this.setCursor(''); this.setHover(null, null); return }  // kaydırırken çizimler hover/imleç etkileşimine girmez
    const p = this.posOf(e)
    cancelAnimationFrame(this.hoverRaf)
    this.hoverRaf = requestAnimationFrame(() => {
      if (!this.inPane(p)) { this.setHover(null, null); return this.setCursor('') }
      const h = this.hitAt(p)
      this.setHover(h ? h.d.id : null, h && h.hit.kind === 'handle' ? h.hit.handle.id : null)
      this.setCursor(!h ? '' : h.hit.kind === 'handle' ? 'bgd-cur-handle' : 'bgd-cur-move')
    })
  }

  private onDown = (e: MouseEvent) => {
    if (e.button !== 0) return
    const p = this.posOf(e)
    if (!this.inPane(p)) return
    const tool = this.store.tool
    if (tool) {
      e.stopPropagation()
      e.preventDefault()
      this.creationDown(tool, p)
      return
    }
    const h = this.hitAt(p)
    if (!h) { this.store.select(null); return }
    e.stopPropagation()
    e.preventDefault()
    this.store.select(h.d.id)
    if (h.d.locked) return
    const l = this.logicalAt(p.x)
    const price = this.priceAt(p.y)
    if (l === null || price === null) return
    const times = this.timesNow()
    this.mode = {
      k: 'dragging', id: h.d.id, handle: h.hit.kind === 'handle' ? h.hit.handle : null, startPx: p, startLogical: l, startPrice: price,
      startPoints: h.d.points.map((pt) => ({ l: timeToLogical(times, pt.time), price: pt.price })), snapped: false, moved: false, startFont: h.d.style.fontSize, startBoxW: h.d.style.boxWidth || this.textAutoWidth(h.d),
    }
  }

  private creationDown(tool: ToolId, p: P) {
    const pt = this.ptAt(p, true)
    if (!pt) return
    const need = toolDef(tool).clicks
    const m = this.mode
    if (m.k !== 'creating' || m.tool !== tool) {
      if (need === 1) return this.finish(tool, [pt])
      this.mode = { k: 'creating', tool, pts: [pt], placed: 1, down: p, cursor: pt }
      this.req?.()
      return
    }
    m.pts[m.placed] = pt
    m.placed++
    m.down = null
    if (m.placed >= need) return this.finish(tool, m.pts.slice(0, need))
    m.cursor = pt
    this.req?.()
  }

  private finish(tool: ToolId, pts: Pt[]) {
    this.mode = { k: 'idle' }
    let points = pts
    if (tool === 'long' || tool === 'short') points = this.positionPoints(tool, pts[0])
    const d = this.store.create(tool, points)
    if (!this.store.stayInMode) this.store.setTool(null)
    this.store.select(d.id)
    if (tool === 'text') this.onEdit(d.id)
    this.req?.()
  }

  /** Long/Short: tek tıklamayla giriş; varsayılan hedef %2, stop %1, genişlik 20 mum (sürükleyerek ayarlanır). */
  private positionPoints(tool: 'long' | 'short', entry: Pt): Pt[] {
    const times = this.timesNow()
    const t1 = logicalToTime(times, timeToLogical(times, entry.time) + 20)
    const up = tool === 'long'
    return [entry, { time: t1, price: entry.price * (up ? 1.02 : 0.98) }, { time: t1, price: entry.price * (up ? 0.99 : 1.01) }]
  }

  private onMove = (e: MouseEvent) => {
    const m = this.mode
    if (m.k === 'idle') return
    const p = this.posOf(e)
    if (m.k === 'creating') {
      const pt = this.ptAt(p, true)
      if (pt) { m.cursor = pt; this.req?.() }
      return
    }
    // sürükleme
    if (!m.moved && Math.hypot(p.x - m.startPx.x, p.y - m.startPx.y) < 3) return
    if (!m.moved) { this.store.snapshot(); m.moved = true }
    const d = this.store.get(m.id)
    if (!d) { this.mode = { k: 'idle' }; return }
    const times = this.timesNow()
    const l = this.logicalAt(p.x)
    const price = this.priceAt(p.y)
    if (l === null || price === null) return
    if (m.handle?.id === 'fs') {
      // metin kutusunun sağ-alt köşesi: dikey sürükleme yazı boyutunu değiştirir
      const size = Math.max(8, Math.min(72, Math.round(m.startFont + (p.y - m.startPx.y) / 1.25)))
      if (size !== d.style.fontSize) this.store.update(m.id, { style: { fontSize: size } }, false)
      return
    }
    if (m.handle?.id === 'bw') {
      // metin kutusunun sağ kenarı: yatay sürükleme genişliği değiştirir; sol kenar sabit kalır (hizaya göre)
      const dir = d.style.align === 'right' ? -1 : d.style.align === 'center' ? 2 : 1
      const w = Math.max(60, Math.min(1200, Math.round(m.startBoxW + dir * (p.x - m.startPx.x))))
      if (w !== d.style.boxWidth) this.store.update(m.id, { style: { boxWidth: w } }, false)
      return
    }
    let points: Pt[]
    if (!m.handle) {
      const dl = l - m.startLogical
      const dp = price - m.startPrice
      points = m.startPoints.map((s) => ({ time: logicalToTime(times, s.l + dl), price: s.price + dp }))
    } else {
      points = d.points.map((x) => ({ ...x }))
      const snapped = this.store.magnetMode !== 'off' && m.handle.setX.length && m.handle.setY.length ? this.ptAt(p, true, m.id) : null
      for (const i of m.handle.setX) points[i].time = snapped ? snapped.time : logicalToTime(times, l)
      for (const i of m.handle.setY) points[i].price = snapped ? snapped.price : price
    }
    this.store.update(m.id, { points }, false)
  }

  private onUp = (e: MouseEvent) => {
    const m = this.mode
    if (m.k === 'dragging') { this.mode = { k: 'idle' }; return }
    if (m.k === 'creating' && m.placed === 1 && m.down) {
      const p = this.posOf(e)
      if (Math.hypot(p.x - m.down.x, p.y - m.down.y) > 6) {
        // basılı tutup sürükleyerek ikinci noktayı bırakma
        const pt = this.ptAt(p, true)
        if (pt) {
          m.pts[1] = pt
          m.placed = 2
          m.down = null
          const need = toolDef(m.tool).clicks
          if (m.placed >= need) this.finish(m.tool, m.pts.slice(0, need))
          else { m.cursor = pt; this.req?.() }
        }
      }
    }
  }

  private onDbl = (e: MouseEvent) => {
    if (this.store.tool) return
    const p = this.posOf(e)
    if (!this.inPane(p)) return
    const h = this.hitAt(p)
    if (h) { e.stopPropagation(); this.store.select(h.d.id); this.onEdit(h.d.id) }
  }

  /** Escape: sürmekte olan çizim yerleştirmesini iptal eder (araç/seçim temizliği kısayol katmanındadır). */
  /** Sağ tık menüsü için: imleç altındaki ham (mıknatıssız) nokta ve varsa üstündeki çizim. */
  inspect(clientX: number, clientY: number): { inPane: boolean; pt: Pt | null; drawing: Drawing | null } {
    const p = this.posOf({ clientX, clientY } as MouseEvent)
    const inPane = this.inPane(p)
    if (!inPane) return { inPane, pt: null, drawing: null }
    return { inPane, pt: this.ptAt(p, false), drawing: this.hitAt(p)?.d ?? null }
  }
  cancelCreating(): boolean {
    if (this.mode.k !== 'creating') return false
    this.mode = { k: 'idle' }
    this.req?.()
    return true
  }
}
