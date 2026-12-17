// SPDX-License-Identifier: Apache-2.0
// Seri primitifleri: bant/bulut dolgusu ve Volume Profile çizimi (yalnızca çizim; hesaplar engine'de).
import type { IChartApi, ISeriesApi, ISeriesPrimitive, SeriesAttachedParameter, SeriesType, Time } from 'lightweight-charts'
import type { VolumeProfile } from '../volume-profile/engine.ts'
import type { PavpProfile } from '../volume-profile/pivot.ts'

type Ctx = CanvasRenderingContext2D
interface Scope { context: Ctx; horizontalPixelRatio: number; verticalPixelRatio: number; mediaSize: { width: number; height: number } }
interface Target { useBitmapCoordinateSpace: (cb: (s: Scope) => void) => void }

export interface FillPoint { time: number; upper: number | null; lower: number | null }

class Base implements ISeriesPrimitive<Time> {
  protected chart: IChartApi | null = null
  protected series: ISeriesApi<SeriesType> | null = null
  protected req: (() => void) | null = null
  attached(p: SeriesAttachedParameter<Time>) {
    this.chart = p.chart
    this.series = p.series
    this.req = p.requestUpdate
  }
  detached() { this.chart = null; this.series = null; this.req = null }
  update() { this.req?.() }
  updateAllViews() {}
  protected draw(_s: Scope): void {}
  paneViews() {
    return [{ zOrder: () => 'bottom' as const, renderer: () => ({ draw: (t: Target) => t.useBitmapCoordinateSpace((s) => this.draw(s)) }) }]
  }
}

/** İki çizgi arası dolgu. colorUp: upper>=lower, colorDown: aksi (bulut için); bantlarda ikisi aynı verilir. */
export class BandFillPrimitive extends Base {
  points: FillPoint[] = []
  colorUp = 'rgba(41,98,255,0.08)'
  colorDown = 'rgba(41,98,255,0.08)'
  protected draw(s: Scope) {
    const chart = this.chart
    const series = this.series
    if (!chart || !series) return
    const ts = chart.timeScale()
    const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr } = s
    let prev: { x: number; yu: number; yl: number; up: boolean } | null = null
    for (const p of this.points) {
      if (p.upper === null || p.lower === null) { prev = null; continue }
      const x = ts.timeToCoordinate(p.time as Time)
      const yu = series.priceToCoordinate(p.upper)
      const yl = series.priceToCoordinate(p.lower)
      if (x === null || yu === null || yl === null) { prev = null; continue }
      if (prev) {
        ctx.fillStyle = prev.up ? this.colorUp : this.colorDown
        ctx.beginPath()
        ctx.moveTo(prev.x * hr, prev.yu * vr)
        ctx.lineTo(x * hr, yu * vr)
        ctx.lineTo(x * hr, yl * vr)
        ctx.lineTo(prev.x * hr, prev.yl * vr)
        ctx.closePath()
        ctx.fill()
      }
      prev = { x, yu, yl, up: p.upper >= p.lower }
    }
  }
}

export class VolumeProfilePrimitive extends Base {
  profile: VolumeProfile | null = null
  /** Çapalı profil: sağ kenar son mum */
  colors = { up: '#2962ff', down: '#ff9800', poc: '#ffeb3b', va: '#9c27b0' }
  label = ''
  protected draw(s: Scope) {
    const chart = this.chart
    const series = this.series
    const vp = this.profile
    if (!chart || !series || !vp) return
    const ts = chart.timeScale()
    const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr, mediaSize } = s
    const x0 = ts.timeToCoordinate(vp.from as Time)
    const x1 = ts.timeToCoordinate(vp.to as Time)
    if (x0 === null || x1 === null) return
    const maxW = Math.max(60, Math.min((x1 - x0) * 0.6, mediaSize.width * 0.4))
    const maxTotal = vp.rows[vp.poc].total || 1
    ctx.save()
    vp.rows.forEach((r, i) => {
      const yt = series.priceToCoordinate(r.high)
      const yb = series.priceToCoordinate(r.low)
      if (yt === null || yb === null) return
      const inVa = i >= vp.vaLowIdx && i <= vp.vaHighIdx
      const upW = (r.up / maxTotal) * maxW
      const dnW = (r.down / maxTotal) * maxW
      const top = yt * vr
      const h = Math.max(1, (yb - yt) * vr - 1)
      ctx.globalAlpha = inVa ? 0.55 : 0.25
      ctx.fillStyle = this.colors.up
      ctx.fillRect(x0 * hr, top, upW * hr, h)
      ctx.fillStyle = this.colors.down
      ctx.fillRect((x0 + upW) * hr, top, dnW * hr, h)
    })
    ctx.globalAlpha = 1
    const line = (price: number, color: string, dash: number[]) => {
      const y = series.priceToCoordinate(price)
      if (y === null) return
      ctx.strokeStyle = color
      ctx.lineWidth = Math.max(1, hr)
      ctx.setLineDash(dash.map((d) => d * hr))
      ctx.beginPath()
      ctx.moveTo(x0 * hr, y * vr)
      ctx.lineTo(Math.max(x1, x0 + maxW) * hr, y * vr)
      ctx.stroke()
    }
    const poc = vp.rows[vp.poc]
    line((poc.low + poc.high) / 2, this.colors.poc, [])
    line(vp.vah, this.colors.va, [4, 3])
    line(vp.val, this.colors.va, [4, 3])
    // sol ve sağ sınır
    ctx.setLineDash([2 * hr, 3 * hr])
    ctx.strokeStyle = this.colors.va
    ctx.globalAlpha = 0.5
    ctx.beginPath()
    ctx.moveTo(x0 * hr, 0); ctx.lineTo(x0 * hr, mediaSize.height * vr)
    ctx.stroke()
    ctx.globalAlpha = 1
    ctx.setLineDash([])
    const yTop = series.priceToCoordinate(vp.rows[vp.rows.length - 1].high)
    ctx.fillStyle = this.colors.va
    ctx.font = `${11 * hr}px sans-serif`
    ctx.fillText(this.label, (x0 + 4) * hr, ((yTop ?? 14) + 12) * vr)
    ctx.restore()
  }
}

export interface BoxItem { t1: number; t2: number; top: number; bottom: number; side: 'ob' | 'os' }

/** Ana grafikte aşırı alım/satım kutuları (%R Trend Exhaustion). */
export class BoxesPrimitive extends Base {
  boxes: BoxItem[] = []
  colors = { ob: '#CA0017', os: '#2466A7' }
  protected draw(s: Scope) {
    const chart = this.chart
    const series = this.series
    if (!chart || !series) return
    const ts = chart.timeScale()
    const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr } = s
    for (const b of this.boxes) {
      const x1 = ts.timeToCoordinate(b.t1 as Time)
      const x2 = ts.timeToCoordinate(b.t2 as Time)
      const y1 = series.priceToCoordinate(b.top)
      const y2 = series.priceToCoordinate(b.bottom)
      if (x1 === null || x2 === null || y1 === null || y2 === null) continue
      const col = b.side === 'ob' ? this.colors.ob : this.colors.os
      ctx.fillStyle = `${col}33`
      ctx.strokeStyle = `${col}cc`
      ctx.lineWidth = Math.max(1, hr)
      ctx.fillRect(x1 * hr, y1 * vr, Math.max(1, (x2 - x1) * hr), Math.max(1, (y2 - y1) * vr))
      ctx.strokeRect(x1 * hr, y1 * vr, Math.max(1, (x2 - x1) * hr), Math.max(1, (y2 - y1) * vr))
    }
  }
}

const fmtNum = (v: number) => (Math.abs(v) >= 1000 ? v.toFixed(2) : Math.abs(v) >= 1 ? v.toFixed(3) : v.toPrecision(4))
const fmtVol = (v: number) => (v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(2)}K` : v.toFixed(2))

export interface PavpStyle {
  width: number; placement: 'left' | 'right'; showPoc: boolean; showVa: boolean; showBackground: boolean; showLabels: boolean
  colors: { va: string; out: string; poc: string; vah: string; bg: string }
}

/** Pivot bazlı hacim profilleri (PAVP). `times[i]` = i. mumun zamanı. */
export class PavpPrimitive extends Base {
  profiles: PavpProfile[] = []
  times: number[] = []
  style: PavpStyle = { width: 30, placement: 'left', showPoc: true, showVa: true, showBackground: true, showLabels: true, colors: { va: '#fbc02d', out: '#434651', poc: '#ff0000', vah: '#2962ff', bg: '#2962ff' } }
  protected draw(s: Scope) {
    const chart = this.chart
    const series = this.series
    if (!chart || !series) return
    const ts = chart.timeScale()
    const { context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr, mediaSize } = s
    const st = this.style
    const X = (i: number) => (this.times[i] === undefined ? null : ts.timeToCoordinate(this.times[i] as Time))
    const Y = (p: number) => series.priceToCoordinate(p)
    ctx.save()
    for (const p of this.profiles) {
      const xa = X(p.from)
      const xb = X(p.to)
      if (xa === null || xb === null || xb < -50 || xa > mediaSize.width + 50) continue
      const rows = p.vols.length - 1
      const max = Math.max(...p.vols)
      const pxPerBar = p.to > p.from ? (xb - xa) / (p.to - p.from) : 0
      if (st.showBackground) {
        const yt = Y(p.high)
        const yb = Y(p.low)
        if (yt !== null && yb !== null) { ctx.globalAlpha = 0.05; ctx.fillStyle = st.colors.bg; ctx.fillRect(xa * hr, yt * vr, (xb - xa) * hr, (yb - yt) * vr) }
      }
      if (st.showVa) {
        const yt = Y(p.low + (p.vaHigh + 1) * p.step)
        const yb = Y(p.low + p.vaLow * p.step)
        if (yt !== null && yb !== null) { ctx.globalAlpha = 0.11; ctx.fillStyle = st.colors.vah; ctx.fillRect(xa * hr, yt * vr, (xb - xa) * hr, (yb - yt) * vr) }
      }
      for (let lv = 0; lv < rows; lv++) {
        const bars = max > 0 ? Math.trunc((p.vols[lv] / max) * p.length * (st.width / 100)) : 0
        if (bars <= 0) continue
        const yt = Y(p.low + (lv + 0.9) * p.step)
        const yb = Y(p.low + (lv + 0.1) * p.step)
        if (yt === null || yb === null) continue
        const w = bars * pxPerBar
        const x0 = st.placement === 'left' ? xa : xb - w
        ctx.globalAlpha = 0.65
        ctx.fillStyle = lv >= p.vaLow && lv <= p.vaHigh ? st.colors.va : st.colors.out
        ctx.fillRect(x0 * hr, yt * vr, Math.max(1, w * hr), Math.max(1, (yb - yt) * vr))
      }
      ctx.globalAlpha = 1
      if (st.showPoc) {
        const yt = Y(p.low + (p.poc + 0.6) * p.step)
        const yb = Y(p.low + (p.poc + 0.4) * p.step)
        if (yt !== null && yb !== null) { ctx.fillStyle = st.colors.poc; ctx.fillRect(xa * hr, yt * vr, (xb - xa) * hr, Math.max(1, (yb - yt) * vr)) }
      }
      if (st.showVa) {
        ctx.strokeStyle = st.colors.vah
        ctx.lineWidth = 2 * hr
        for (const price of [p.low + (p.vaHigh + 1) * p.step, p.low + p.vaLow * p.step]) {
          const y = Y(price)
          if (y === null) continue
          ctx.beginPath(); ctx.moveTo(xa * hr, y * vr); ctx.lineTo(xb * hr, y * vr); ctx.stroke()
        }
      }
      if (st.showLabels && !p.developing && p.pivotKind && p.pivotPrice !== undefined) {
        const y = Y(p.pivotPrice)
        if (y !== null) {
          const l1 = `${fmtNum(p.pivotPrice)}${p.changePct != null ? ` ${p.pivotKind === 'H' ? '↑' : '↓'} %${p.changePct.toFixed(2)}` : ''}`
          const l2 = fmtVol(p.tradedVolume)
          ctx.font = `${10 * hr}px sans-serif`
          const w = Math.max(ctx.measureText(l1).width, ctx.measureText(l2).width) + 8 * hr
          const h = 26 * hr
          const top = p.pivotKind === 'H' ? y * vr - h - 4 * vr : y * vr + 4 * vr
          ctx.fillStyle = p.pivotKind === 'H' ? '#d4a5a5' : '#8faadc'
          ctx.fillRect(xb * hr - w / 2, top, w, h)
          ctx.fillStyle = '#ffffff'
          ctx.textAlign = 'center'
          ctx.fillText(l1, xb * hr, top + 11 * hr)
          ctx.fillText(l2, xb * hr, top + 22 * hr)
        }
      }
    }
    ctx.restore()
  }
}
