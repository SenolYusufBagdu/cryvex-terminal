// SPDX-License-Identifier: Apache-2.0
// Çizimlerin piksel geometrisi: render ve hit-test aynı kaynaktan beslenir. Saf fonksiyonlar (DOM yok).
import type { Drawing, FibLevel, Pt } from './types.ts'

export interface P { x: number; y: number }
export interface Mapper {
  toX: (time: number) => number | null
  toY: (price: number) => number | null
  /** metin genişliği ölçümü (px) */
  measure: (text: string, size: number, bold?: boolean, italic?: boolean, family?: string) => number
  /** iki zaman arasındaki mum sayısı (grafikteki gerçek mumlara göre); yoksa gösterilmez */
  bars?: (t0: number, t1: number) => number
}
export interface View { w: number; h: number }

export interface Line { a: P; b: P; color?: string; width?: number; dash?: number[]; hit?: boolean }
export interface Fill { pts: P[]; color: string; alpha: number; hit?: boolean }
export interface Label { x: number; y: number; text: string; color: string; bg?: string; bgAlpha?: number; align: 'left' | 'right' | 'center'; size: number; hit?: boolean; round?: boolean; bold?: boolean; italic?: boolean; border?: { color: string; width: number }; family?: string }
export interface Handle { id: string; x: number; y: number; setX: number[]; setY: number[] }
export interface Built { lines: Line[]; fills: Fill[]; labels: Label[]; handles: Handle[]; arrowHead?: { tip: P; from: P; size: number; color: string } }

// ---------- yardımcılar ----------
export function withAlpha(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return hex
  const n = parseInt(m[1], 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

export function distPointSegment(p: P, a: P, b: P): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

export function pointInPolygon(p: P, poly: P[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** Doğruyu (a->b) dikdörtgene (0,0,w,h) keser; extA/extB ile uçlar sonsuza uzatılabilir. Liang-Barsky. */
export function clipLine(a: P, b: P, view: View, extA: boolean, extB: boolean): { a: P; b: P } | null {
  const dx = b.x - a.x
  const dy = b.y - a.y
  let t0 = extA ? -Infinity : 0
  let t1 = extB ? Infinity : 1
  const edges: [number, number][] = [[-dx, a.x], [dx, view.w - a.x], [-dy, a.y], [dy, view.h - a.y]]
  for (const [p, q] of edges) {
    if (p === 0) { if (q < 0) return null; continue }
    const r = q / p
    if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r }
    else { if (r < t0) return null; if (r < t1) t1 = r }
  }
  if (!Number.isFinite(t0) || !Number.isFinite(t1)) return null // a==b ve uzatılmış: çizgi tanımsız
  return { a: { x: a.x + t0 * dx, y: a.y + t0 * dy }, b: { x: a.x + t1 * dx, y: a.y + t1 * dy } }
}

// ---------- fiyat hesapları (Fibonacci / pozisyon) ----------
/** Retracement: 0 seviyesi 2. noktada (bitiş), 1 seviyesi 1. noktada (başlangıç). */
export const fibRetrPrice = (a: number, b: number, level: number): number => b + (a - b) * level
/** Trend tabanlı extension: seviyeler 3. noktadan (C) ölçülür: C + (B - A) * seviye. */
export const fibExtPrice = (a: number, b: number, c: number, level: number): number => c + (b - a) * level

export function positionMetrics(entry: number, target: number, stop: number) {
  const reward = Math.abs(target - entry)
  const risk = Math.abs(entry - stop)
  return { rewardPct: (reward / entry) * 100, riskPct: (risk / entry) * 100, rr: risk === 0 ? Infinity : reward / risk }
}

const fmtPrice = (v: number) => (Math.abs(v) >= 1000 ? v.toFixed(2) : Math.abs(v) >= 1 ? v.toFixed(3) : v.toPrecision(4))
export const formatPrice = fmtPrice

/** Süre biçimi (saniye): 2g 4sa 30dk */
export function fmtDuration(sec: number): string {
  const s = Math.abs(Math.round(sec)); const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60)
  const parts = [d ? `${d}g` : '', h ? `${h}sa` : '', m && d === 0 ? `${m}dk` : ''].filter(Boolean)
  return parts.length ? parts.join(' ') : '0'
}

const dashOf = (s: string, w: number): number[] | undefined => (s === 'dashed' ? [6 + w, 4 + w] : s === 'dotted' ? [1, 3 + w] : undefined)

// ---------- ana inşa ----------

const ALIGNS = ['left', 'center', 'right'] as const
/** Metin hizası: textAlign yoksa (eski nesne) `legacy` yerleşim aynen korunur; varsa x0..x1 kapsama kutusuna göre sol/orta/sağ. */
/** Sözcük bazlı satır kaydırma; tek sözcük sığmazsa harf bazlı böler. Açık satır sonlarını korur. */
export function wrapText(text: string, maxW: number, measure: (s: string) => number): string[] {
  const out: string[] = []
  for (const para of text.split('\n')) {
    let cur = ''
    for (const word of para.split(' ')) {
      const t = cur ? `${cur} ${word}` : word
      if (measure(t) <= maxW) { cur = t; continue }
      if (cur) { out.push(cur); cur = '' }
      if (measure(word) <= maxW) { cur = word; continue }
      let chunk = ''
      for (const ch of word) { if (chunk && measure(chunk + ch) > maxW) { out.push(chunk); chunk = ch } else chunk += ch }
      cur = chunk
    }
    out.push(cur)
  }
  return out
}
export function placeText(st: { textAlign?: string }, legacy: { x: number; align: 'left' | 'center' | 'right' }, x0: number, x1: number, pad = 6): { x: number; align: 'left' | 'center' | 'right' } {
  const a = ALIGNS.find((v) => v === st.textAlign)
  if (!a) return legacy
  const lo = Math.min(x0, x1), hi = Math.max(x0, x1)
  return a === 'left' ? { x: lo + pad, align: 'left' } : a === 'right' ? { x: hi - pad, align: 'right' } : { x: (lo + hi) / 2, align: 'center' }
}
/** Her nesneye bağlı etiket (style.label): nesnenin ilk görünür noktasının yanında, nesneyle birlikte hareket eder. */
export function build(d: Drawing, m: Mapper, view: View): Built | null {
  const out = buildBase(d, m, view)
  const st = d.style
  if (out && st.label && d.tool !== 'text') {
    const a = out.handles[0]
    const ax = d.tool === 'horizontal' ? 8 : a ? a.x : 0
    const ay = a ? a.y : 0
    const xs = out.handles.map((h) => h.x)
    const pl = d.tool === 'horizontal' ? placeText(st, { x: ax + 6, align: 'left' }, 0, view.w) : placeText(st, { x: ax + 6, align: 'left' }, Math.min(...xs, ax), Math.max(...xs, ax))
    out.labels.push({ x: pl.x, y: ay - 10, text: st.label, color: st.textColor || st.color, bg: st.bgColor || '#1b2030', bgAlpha: st.bgOpacity, align: pl.align, size: st.fontSize, bold: st.bold, italic: st.italic, family: st.fontFamily, border: st.borderWidth > 0 ? { color: st.borderColor || st.color, width: st.borderWidth } : undefined })
  }
  return out
}

function buildBase(d: Drawing, m: Mapper, view: View): Built | null {
  const px: P[] = []
  for (const pt of d.points) {
    const x = m.toX(pt.time)
    const y = m.toY(pt.price)
    if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) return null
    px.push({ x, y })
  }
  const st = d.style
  const fc = st.fillColor || st.color
  const txt = st.textColor || st.color
  const dash = dashOf(st.lineStyle, st.width)
  const out: Built = { lines: [], fills: [], labels: [], handles: [] }
  const pointHandles = () => px.forEach((_, i) => out.handles.push({ id: `p${i}`, x: px[i].x, y: px[i].y, setX: [i], setY: [i] }))
  const need = (n: number) => px.length >= n

  switch (d.tool) {
    case 'trend': case 'ray': case 'extended': {
      if (!need(2)) return null
      const extL = d.tool === 'extended' ? true : d.tool === 'ray' ? false : st.extendLeft
      const extR = d.tool === 'trend' ? st.extendRight : true
      const seg = clipLine(px[0], px[1], view, extL, extR) ?? { a: px[0], b: px[1] }
      out.lines.push({ a: seg.a, b: seg.b, color: st.color, width: st.width, dash })
      if (st.showLabels) {
        const dp = d.points[1].price - d.points[0].price
        const pct = (dp / d.points[0].price) * 100
        out.labels.push({ x: px[1].x + 6, y: px[1].y - 8, text: `${dp >= 0 ? '+' : ''}${pct.toFixed(2)}%  (${fmtPrice(dp)})`, color: st.color, align: 'left', size: st.fontSize })
      }
      pointHandles()
      return out
    }
    case 'horizontal': {
      if (!need(1)) return null
      out.lines.push({ a: { x: 0, y: px[0].y }, b: { x: view.w, y: px[0].y }, color: st.color, width: st.width, dash })
      out.labels.push({ x: view.w - 4, y: px[0].y - 9, text: fmtPrice(d.points[0].price), color: st.color, align: 'right', size: st.fontSize - 1 })
      out.handles.push({ id: 'p0', x: px[0].x, y: px[0].y, setX: [0], setY: [0] })
      return out
    }
    case 'vertical': {
      if (!need(1)) return null
      out.lines.push({ a: { x: px[0].x, y: 0 }, b: { x: px[0].x, y: view.h }, color: st.color, width: st.width, dash })
      out.handles.push({ id: 'p0', x: px[0].x, y: px[0].y, setX: [0], setY: [0] })
      return out
    }
    case 'rect': {
      if (!need(2)) return null
      const [a, b] = px
      const poly = [{ x: a.x, y: a.y }, { x: b.x, y: a.y }, { x: b.x, y: b.y }, { x: a.x, y: b.y }]
      if (st.fill > 0) out.fills.push({ pts: poly, color: fc, alpha: st.fill })
      for (let i = 0; i < 4; i++) out.lines.push({ a: poly[i], b: poly[(i + 1) % 4], color: st.color, width: st.width, dash })
      if (d.text) { const pl = placeText(st, { x: (a.x + b.x) / 2, align: 'center' }, a.x, b.x); out.labels.push({ x: pl.x, y: (a.y + b.y) / 2, text: d.text, color: txt, align: pl.align, size: st.fontSize, bold: st.bold, italic: st.italic, family: st.fontFamily }) }
      const mx = (a.x + b.x) / 2
      const my = (a.y + b.y) / 2
      out.handles.push(
        { id: 'c0', x: a.x, y: a.y, setX: [0], setY: [0] }, { id: 'c1', x: b.x, y: a.y, setX: [1], setY: [0] },
        { id: 'c2', x: b.x, y: b.y, setX: [1], setY: [1] }, { id: 'c3', x: a.x, y: b.y, setX: [0], setY: [1] },
        { id: 'eL', x: a.x, y: my, setX: [0], setY: [] }, { id: 'eR', x: b.x, y: my, setX: [1], setY: [] },
        { id: 'eT', x: mx, y: a.y, setX: [], setY: [0] }, { id: 'eB', x: mx, y: b.y, setX: [], setY: [1] },
      )
      return out
    }
    case 'channel': {
      if (!need(3)) return null
      const [a, b, c] = px
      const dx = b.x - a.x
      // 3. noktanın tabana dik değil, düşey uzaklığı (TradingView paralel kanalı gibi)
      const lineY = Math.abs(dx) < 1e-9 ? a.y : a.y + ((c.x - a.x) / dx) * (b.y - a.y)
      const off = c.y - lineY
      const a2 = { x: a.x, y: a.y + off }
      const b2 = { x: b.x, y: b.y + off }
      const extL = st.extendLeft
      const extR = st.extendRight
      const base = clipLine(a, b, view, extL, extR) ?? { a, b }
      const par = clipLine(a2, b2, view, extL, extR) ?? { a: a2, b: b2 }
      if (st.fill > 0) out.fills.push({ pts: [base.a, base.b, par.b, par.a], color: fc, alpha: st.fill })
      out.lines.push({ a: base.a, b: base.b, color: st.color, width: st.width, dash }, { a: par.a, b: par.b, color: st.color, width: st.width, dash })
      const mid = clipLine({ x: a.x, y: a.y + off / 2 }, { x: b.x, y: b.y + off / 2 }, view, extL, extR)
      if (mid) out.lines.push({ a: mid.a, b: mid.b, color: st.color, width: 1, dash: [4, 4] })
      pointHandles()
      return out
    }
    case 'fibRetr': case 'fibExt': {
      const ext = d.tool === 'fibExt'
      if (!need(ext ? 3 : 2)) return null
      const [A, B] = d.points
      const C = d.points[2]
      const levels = (st.fibLevels as FibLevel[]).filter((l) => l.on)
      const xa = px[ext ? 1 : 0].x
      const xb = px[ext ? 2 : 1].x
      const left = st.extendLeft ? 0 : Math.min(xa, xb)
      const right = st.extendRight ? view.w : Math.max(xa, xb)
      const ys: { y: number; l: FibLevel; price: number }[] = []
      for (const l of levels) {
        const price = ext ? fibExtPrice(A.price, B.price, (C as Pt).price, l.value) : fibRetrPrice(A.price, B.price, l.value)
        const y = m.toY(price)
        if (y === null) continue
        ys.push({ y, l, price })
      }
      ys.sort((p, q) => p.y - q.y)
      for (let i = 0; i + 1 < ys.length && st.fill > 0; i++) {
        out.fills.push({ pts: [{ x: left, y: ys[i].y }, { x: right, y: ys[i].y }, { x: right, y: ys[i + 1].y }, { x: left, y: ys[i + 1].y }], color: ys[i + 1].l.color, alpha: st.fill })
      }
      for (const e of ys) {
        out.lines.push({ a: { x: left, y: e.y }, b: { x: right, y: e.y }, color: e.l.color, width: st.width, dash })
        out.labels.push({ x: left - 4, y: e.y, text: `${e.l.value} (${fmtPrice(e.price)})`, color: e.l.color, align: 'right', size: Math.max(9, st.fontSize - 2) })
      }
      // bağlayıcı çizgiler
      out.lines.push({ a: px[0], b: px[1], color: '#787b86', width: 1, dash: [4, 4] })
      if (ext) out.lines.push({ a: px[1], b: px[2], color: '#787b86', width: 1, dash: [4, 4] })
      pointHandles()
      return out
    }
    case 'text': {
      if (!need(1)) return null
      const text = d.text || 'Metin'
      const fam = st.fontFamily ?? 'sans'
      const pad = st.padding ?? 5
      const meas = (s: string) => m.measure(s, st.fontSize, st.bold, st.italic, fam)
      const fixedW = (st.boxWidth ?? 0) > 0 ? Math.max(40, st.boxWidth as number) : 0
      const lines = fixedW ? wrapText(text, fixedW - pad * 2, meas) : text.split('\n')
      const lh = st.fontSize * 1.25
      const w = fixedW ? fixedW - pad * 2 : Math.max(...lines.map(meas))
      const x0 = px[0].x
      const left = st.align === 'left' ? x0 - pad : st.align === 'center' ? x0 - w / 2 - pad : x0 - w - pad
      const top = px[0].y - st.fontSize - pad + 2
      const boxW = w + pad * 2
      const boxH = lines.length * lh + pad * 2 - 4
      const tx = st.align === 'left' ? left + pad : st.align === 'center' ? left + boxW / 2 : left + boxW - pad
      lines.forEach((l, i) => out.labels.push({ x: tx, y: top + pad + st.fontSize - 2 + i * lh, text: l, color: txt, align: st.align, size: st.fontSize, bold: st.bold, italic: st.italic, family: fam, hit: true }))
      const box = [{ x: left, y: top }, { x: left + boxW, y: top }, { x: left + boxW, y: top + boxH }, { x: left, y: top + boxH }]
      out.fills.push({ pts: box, color: st.bgColor || '#1b2030', alpha: st.bgOpacity, hit: true })
      if (st.borderWidth > 0) for (let k = 0; k < 4; k++) out.lines.push({ a: box[k], b: box[(k + 1) % 4], color: st.borderColor || st.color, width: st.borderWidth })
      out.handles.push({ id: 'p0', x: x0, y: px[0].y, setX: [0], setY: [0] })
      // sağ-alt köşe: yazı boyutunu sürükleyerek değiştirir
      out.handles.push({ id: 'fs', x: left + boxW, y: top + boxH, setX: [], setY: [] })
      // sağ kenar ortası: kutu genişliğini sürükleyerek değiştirir (satır kaydırma)
      out.handles.push({ id: 'bw', x: left + boxW, y: top + boxH / 2, setX: [], setY: [] })
      return out
    }
    case 'hray': {
      if (!need(1)) return null
      out.lines.push({ a: px[0], b: { x: view.w, y: px[0].y }, color: st.color, width: st.width, dash })
      out.handles.push({ id: 'p0', x: px[0].x, y: px[0].y, setX: [0], setY: [0] })
      return out
    }
    case 'cross': {
      if (!need(1)) return null
      out.lines.push({ a: { x: 0, y: px[0].y }, b: { x: view.w, y: px[0].y }, color: st.color, width: st.width, dash })
      out.lines.push({ a: { x: px[0].x, y: 0 }, b: { x: px[0].x, y: view.h }, color: st.color, width: st.width, dash })
      out.handles.push({ id: 'p0', x: px[0].x, y: px[0].y, setX: [0], setY: [0] })
      return out
    }
    case 'info': case 'angle': {
      if (!need(2)) return null
      out.lines.push({ a: px[0], b: px[1], color: st.color, width: st.width, dash })
      const dp = d.points[1].price - d.points[0].price
      const pct = (dp / d.points[0].price) * 100
      if (d.tool === 'info') {
        const ang = (Math.atan2(px[0].y - px[1].y, Math.abs(px[1].x - px[0].x) || 1e-9) * 180) / Math.PI
        const nb = m.bars ? Math.round(m.bars(d.points[0].time, d.points[1].time)) : null
        const lines = [
          `${dp >= 0 ? '' : '-'}${fmtPrice(Math.abs(dp))} (${dp >= 0 ? '+' : '-'}${Math.abs(pct).toFixed(2)}%)`,
          `${nb !== null ? `${nb} mum · ` : ''}${fmtDuration(d.points[1].time - d.points[0].time)}`,
          `${(px[1].x >= px[0].x ? ang : -ang).toFixed(1)}°`,
        ]
        out.labels.push({ x: px[1].x + 12, y: px[1].y - 22, text: lines.join('\n'), color: '#ffffff', bg: '#101319', bgAlpha: 0.92, align: 'left', size: st.fontSize, bold: st.bold, italic: st.italic, round: true })
      } else {
        const ang = (Math.atan2(px[0].y - px[1].y, Math.abs(px[1].x - px[0].x) || 1e-9) * 180) / Math.PI
        const ref = { x: px[0].x + Math.max(60, Math.abs(px[1].x - px[0].x)), y: px[0].y }
        out.lines.push({ a: px[0], b: ref, color: st.color, width: 1, dash: [4, 4], hit: false })
        out.labels.push({ x: px[0].x + 8, y: px[0].y - 8, text: `${ang.toFixed(1)}°`, color: txt, bg: '#1b2030', bgAlpha: 0.85, align: 'left', size: st.fontSize, bold: st.bold, italic: st.italic, family: st.fontFamily })
      }
      pointHandles()
      return out
    }
    case 'circle': {
      if (!need(2)) return null
      const cx = (px[0].x + px[1].x) / 2, cy = (px[0].y + px[1].y) / 2
      const rx = Math.abs(px[1].x - px[0].x) / 2, ry = Math.abs(px[1].y - px[0].y) / 2
      const poly: P[] = Array.from({ length: 64 }, (_, i) => ({ x: cx + rx * Math.cos((i / 64) * 2 * Math.PI), y: cy + ry * Math.sin((i / 64) * 2 * Math.PI) }))
      if (st.fill > 0) out.fills.push({ pts: poly, color: fc, alpha: st.fill })
      for (let i = 0; i < poly.length; i++) out.lines.push({ a: poly[i], b: poly[(i + 1) % poly.length], color: st.color, width: st.width, dash })
      if (d.text) { const pl = placeText(st, { x: cx, align: 'center' }, cx - rx, cx + rx); out.labels.push({ x: pl.x, y: cy, text: d.text, color: txt, align: pl.align, size: st.fontSize, bold: st.bold, italic: st.italic, family: st.fontFamily }) }
      pointHandles()
      return out
    }
    case 'arrowUp': case 'arrowDown': {
      if (!need(1)) return null
      const L = 34
      const from = { x: px[0].x, y: px[0].y + (d.tool === 'arrowUp' ? L : -L) }
      out.lines.push({ a: from, b: px[0], color: st.color, width: st.width, dash })
      out.arrowHead = { tip: px[0], from, size: 8 + st.width * 2, color: st.color }
      if (d.text) out.labels.push({ x: px[0].x, y: from.y + (d.tool === 'arrowUp' ? 14 : -6), text: d.text, color: txt, align: 'center', size: st.fontSize, bold: st.bold, italic: st.italic, family: st.fontFamily })
      out.handles.push({ id: 'p0', x: px[0].x, y: px[0].y, setX: [0], setY: [0] })
      return out
    }
    case 'priceRange': case 'dateRange': case 'datePrice': {
      if (!need(2)) return null
      const [a, b] = px
      const dp = d.points[1].price - d.points[0].price
      const pct = (dp / d.points[0].price) * 100
      const sg = (v: number) => (v >= 0 ? '+' : '')
      const dur = fmtDuration(d.points[1].time - d.points[0].time)
      const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y)
      const col = dp >= 0 ? '#26a69a' : '#ef5350'
      let text: string
      if (d.tool === 'priceRange') {
        const mx = (a.x + b.x) / 2
        out.lines.push({ a: { x: x0, y: a.y }, b: { x: x1, y: a.y }, color: st.color, width: st.width, dash })
        out.lines.push({ a: { x: x0, y: b.y }, b: { x: x1, y: b.y }, color: st.color, width: st.width, dash })
        out.lines.push({ a: { x: mx, y: a.y }, b: { x: mx, y: b.y }, color: col, width: st.width })
        out.arrowHead = { tip: { x: mx, y: b.y }, from: { x: mx, y: a.y }, size: 8, color: col }
        text = `${sg(dp)}${fmtPrice(dp)} (${sg(dp)}${pct.toFixed(2)}%)`
        out.fills.push({ pts: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], color: col, alpha: st.fill })
      } else if (d.tool === 'dateRange') {
        const my = (a.y + b.y) / 2
        out.lines.push({ a: { x: a.x, y: 0 }, b: { x: a.x, y: view.h }, color: st.color, width: st.width, dash })
        out.lines.push({ a: { x: b.x, y: 0 }, b: { x: b.x, y: view.h }, color: st.color, width: st.width, dash })
        out.lines.push({ a: { x: a.x, y: my }, b: { x: b.x, y: my }, color: st.color, width: st.width })
        out.arrowHead = { tip: { x: b.x, y: my }, from: { x: a.x, y: my }, size: 8, color: st.color }
        text = dur
        out.fills.push({ pts: [{ x: x0, y: 0 }, { x: x1, y: 0 }, { x: x1, y: view.h }, { x: x0, y: view.h }], color: st.color, alpha: st.fill / 2 })
      } else {
        for (let i = 0; i < 4; i++) { const q = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]; out.lines.push({ a: q[i], b: q[(i + 1) % 4], color: st.color, width: st.width, dash }) }
        out.fills.push({ pts: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], color: col, alpha: st.fill })
        text = `${sg(dp)}${fmtPrice(dp)} (${sg(dp)}${pct.toFixed(2)}%) · ${dur}`
      }
      const lx = d.tool === 'dateRange' ? (a.x + b.x) / 2 : (x0 + x1) / 2
      const ly = d.tool === 'dateRange' ? Math.min(Math.max(a.y, b.y) + 22, view.h - 8) : (b.y < a.y ? y0 - 8 : y1 + 18)
      out.labels.push({ x: lx, y: ly, text, color: '#ffffff', bg: col === '#26a69a' && d.tool === 'dateRange' ? '#4c525e' : col, bgAlpha: 0.9, align: 'center', size: st.fontSize, bold: st.bold, italic: st.italic, family: st.fontFamily })
      pointHandles()
      return out
    }
    case 'arrow': {
      if (!need(2)) return null
      const [a, b] = px
      out.lines.push({ a, b, color: st.color, width: st.width, dash })
      out.arrowHead = { tip: b, from: a, size: 8 + st.width * 2, color: st.color }
      if (d.text) { const pl = placeText(st, { x: a.x, align: 'left' }, a.x, b.x); out.labels.push({ x: pl.x, y: a.y - 8, text: d.text, color: txt, align: pl.align, size: st.fontSize, bold: st.bold, italic: st.italic, family: st.fontFamily }) }
      pointHandles()
      return out
    }
    case 'long': case 'short': {
      if (!need(3)) return null
      const [e, t, s] = px
      const x0 = Math.min(e.x, t.x)
      const x1 = Math.max(e.x, t.x)
      const metrics = positionMetrics(d.points[0].price, d.points[1].price, d.points[2].price)
      out.fills.push(
        { pts: [{ x: x0, y: e.y }, { x: x1, y: e.y }, { x: x1, y: t.y }, { x: x0, y: t.y }], color: fc, alpha: st.fill },
        { pts: [{ x: x0, y: e.y }, { x: x1, y: e.y }, { x: x1, y: s.y }, { x: x0, y: s.y }], color: st.colorAlt, alpha: st.fill },
      )
      out.lines.push(
        { a: { x: x0, y: e.y }, b: { x: x1, y: e.y }, color: '#9aa4b5', width: 1 },
        { a: { x: x0, y: t.y }, b: { x: x1, y: t.y }, color: st.color, width: 1 },
        { a: { x: x0, y: s.y }, b: { x: x1, y: s.y }, color: st.colorAlt, width: 1 },
      )
      const cx = (x0 + x1) / 2
      const tSign = d.points[1].price >= d.points[0].price ? '+' : '−'
      const sSign = d.points[2].price >= d.points[0].price ? '+' : '−'
      out.labels.push(
        { x: cx, y: (e.y + t.y) / 2, text: `Hedef: ${fmtPrice(d.points[1].price)}  (${tSign}${metrics.rewardPct.toFixed(2)}%)`, color: '#ffffff', align: 'center', size: st.fontSize },
        { x: cx, y: (e.y + s.y) / 2, text: `Stop: ${fmtPrice(d.points[2].price)}  (${sSign}${metrics.riskPct.toFixed(2)}%)`, color: '#ffffff', align: 'center', size: st.fontSize },
        { x: cx, y: e.y - (d.tool === 'long' ? 0 : 0), text: `Risk/Ödül ${Number.isFinite(metrics.rr) ? metrics.rr.toFixed(2) : '∞'}`, color: '#e6e8ec', bg: '#1b2030', bgAlpha: 0.8, align: 'center', size: st.fontSize },
      )
      out.handles.push(
        { id: 'entry', x: e.x, y: e.y, setX: [0], setY: [0] },
        { id: 'target', x: x1, y: t.y, setX: [], setY: [1] },
        { id: 'stop', x: x1, y: s.y, setX: [], setY: [2] },
        { id: 'right', x: x1, y: e.y, setX: [1, 2], setY: [] },
      )
      return out
    }
  }
}

// ---------- hit-test ----------
export type Hit = { kind: 'handle'; handle: Handle } | { kind: 'body'; dist: number } | null

export function hitTest(b: Built, p: P, opts: { tol?: number; handleRadius?: number; handlesActive: boolean }): Hit {
  const tol = opts.tol ?? 6
  const r = opts.handleRadius ?? 7
  if (opts.handlesActive) {
    // üstteki (sonraki) tutamaç öncelikli
    for (let i = b.handles.length - 1; i >= 0; i--) {
      const h = b.handles[i]
      if (Math.hypot(p.x - h.x, p.y - h.y) <= r) return { kind: 'handle', handle: h }
    }
  }
  // gövde: en yakın çizgi mesafesi (üst üste binen nesnelerde en yakın olan seçilsin); dolgu içi = tol (çizgiler öncelikli)
  let best = Infinity
  for (const l of b.lines) if (l.hit !== false) { const dd = distPointSegment(p, l.a, l.b); if (dd <= tol && dd < best) best = dd }
  if (best === Infinity) for (const f of b.fills) if (f.hit !== false && pointInPolygon(p, f.pts) && (f.alpha > 0 || f.hit)) { best = tol; break }
  return best === Infinity ? null : { kind: 'body', dist: best }
}
