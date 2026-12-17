// SPDX-License-Identifier: Apache-2.0
// Grafik üzerinde indikatör çizimi. Hesap engine'de; burada yalnızca LWC seri/pane/primitif yönetimi var.
import { createSeriesMarkers, HistogramSeries, LineSeries, type IChartApi, type ISeriesMarkersPluginApi, type ISeriesApi, type SeriesType, type Time } from 'lightweight-charts'
import type { Candle } from '../services/types.ts'
import { computeVolumeProfile, VP_APPROXIMATION_NOTE } from '../volume-profile/engine.ts'
import { computeIndicator, INDICATORS, type IndicatorResult } from './engine.ts'
import { DEFAULT_COLORS, isVp, type Instance } from './catalog.ts'
import { computePivotProfiles } from '../volume-profile/pivot.ts'
import { BandFillPrimitive, BoxesPrimitive, PavpPrimitive, VolumeProfilePrimitive } from './primitives.ts'

type Api = ISeriesApi<SeriesType>
interface Live {
  inst: Instance
  series: { id: string; api: Api; offset: number }[]
  fills: { prim: BandFillPrimitive; host: Api; upper: string; lower: string }[]
  vp?: { prim: VolumeProfilePrimitive; host: Api }
  pavp?: { prim: PavpPrimitive; host: Api }
  boxes?: { prim: BoxesPrimitive; host: Api }
  markers?: ISeriesMarkersPluginApi<Time>
  shownIds?: Set<string>
  result?: IndicatorResult
  priceLines: { api: Api; line: ReturnType<Api['createPriceLine']> }[]
}

export interface LegendRow { uid: string; values: { id: string; value: number | null; color: string }[]; note?: string }

export class IndicatorRenderer {
  private live: Live[] = []
  private candles: Candle[] = []
  private index = new Map<number, number>()
  private upDown = { up: '#26a69a', down: '#ef5350' }

  private chart: IChartApi
  private main: () => Api | null

  constructor(chart: IChartApi, main: () => Api | null) {
    this.chart = chart
    this.main = main
  }

  private color(inst: Instance, id: string): string {
    return inst.colors[id] ?? DEFAULT_COLORS[id] ?? '#2962ff'
  }

  private step(): number {
    const n = this.candles.length
    return n >= 2 ? this.candles[n - 1].time - this.candles[n - 2].time : 86400
  }

  clear() {
    for (const l of this.live) {
      for (const f of l.fills) f.host.detachPrimitive(f.prim)
      if (l.vp) l.vp.host.detachPrimitive(l.vp.prim)
      if (l.pavp) l.pavp.host.detachPrimitive(l.pavp.prim)
      if (l.boxes) l.boxes.host.detachPrimitive(l.boxes.prim)
      if (l.markers) l.markers.detach()
      for (const pl of l.priceLines) { try { pl.api.removePriceLine(pl.line) } catch { /* seri zaten kaldırılmış */ } }
      for (const s of l.series) { try { this.chart.removeSeries(s.api) } catch { /* zaten kaldırılmış */ } }
    }
    this.live = []
  }

  /** Örnek listesi veya ana seri değişince tamamen yeniden kurar. */
  rebuild(instances: Instance[], candles: Candle[], colors: { up: string; down: string }) {
    this.clear()
    this.upDown = colors
    this.setCandles(candles)
    let pane = 0
    for (const inst of instances) {
      if (!inst.visible) continue
      const l: Live = { inst, series: [], fills: [], priceLines: [] }
      if (isVp(inst.kind)) {
        const host = this.main()
        if (host && inst.kind === 'pavp') {
          const prim = new PavpPrimitive()
          host.attachPrimitive(prim)
          l.pavp = { prim, host }
        } else if (host) {
          const prim = new VolumeProfilePrimitive()
          host.attachPrimitive(prim)
          l.vp = { prim, host }
        }
      } else {
        const def = INDICATORS[inst.kind]
        const paneIdx = def.placement === 'pane' ? ++pane : 0
        const ref = computeIndicator(inst.kind, [], inst.params) // boş girdiyle: çizgi kimlikleri, dolgular, seviyeler
        if (inst.kind === 'wrte') {
          const host = this.main()
          if (host) { const prim = new BoxesPrimitive(); host.attachPrimitive(prim); l.boxes = { prim, host } }
        }
        for (const line of ref.lines) {
          l.series.push({ id: line.id, api: this.makeSeries(inst, line.id, paneIdx), offset: 0 })
        }
        for (const f of ref.fills ?? []) {
          const host = l.series.find((s) => s.id === f.upper)?.api
          if (host) {
            const prim = new BandFillPrimitive()
            host.attachPrimitive(prim)
            l.fills.push({ prim, host, upper: f.upper, lower: f.lower })
          }
        }
        if (paneIdx > 0) for (const lv of ref.levels ?? []) {
          const host = l.series[0]?.api
          if (host) l.priceLines.push({ api: host, line: host.createPriceLine({ price: lv, color: '#5b667a', lineWidth: 1, lineStyle: 2, axisLabelVisible: false, title: '' }) })
        }
      }
      this.live.push(l)
    }
    this.refreshData()
    const panes = this.chart.panes()
    if (panes.length > 1) {
      panes[0].setStretchFactor(4)
      for (let i = 1; i < panes.length; i++) panes[i].setStretchFactor(1)
    }
  }

  private makeSeries(inst: Instance, id: string, paneIdx: number): Api {
    const isHist = inst.kind === 'volume' || (inst.kind === 'volumeMa' && id === 'volume')
    if (isHist) {
      return this.chart.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false }, paneIdx) as Api
    }
    const width = id === 'chikou' || id === 'basis' ? 1 : 2
    return this.chart.addSeries(LineSeries, {
      color: this.color(inst, id), lineWidth: width as 1 | 2, priceLineVisible: false, lastValueVisible: paneIdx > 0,
      crosshairMarkerVisible: false,
    }, paneIdx) as Api
  }

  setCandles(candles: Candle[]) {
    this.candles = candles
    this.index = new Map(candles.map((c, i) => [c.time, i]))
  }

  /** Mumlar değişince (yükleme / canlı) verileri yeniden hesaplar ve mevcut serilere yazar. */
  refreshData(candles?: Candle[]) {
    if (candles) this.setCandles(candles)
    const c = this.candles
    const n = c.length
    const step = this.step()
    for (const l of this.live) {
      if (l.pavp) {
        const p = l.inst.params
        const r = n ? computePivotProfiles(c, { pivotLength: Number(p.pivotLength), rows: Number(p.rows), valueAreaPct: Number(p.valueAreaPct) }) : { profiles: [], developing: null }
        const prim = l.pavp.prim
        prim.profiles = r.developing ? [...r.profiles, r.developing] : r.profiles
        prim.times = c.map((k) => k.time)
        prim.style = {
          width: Number(p.width), placement: p.placement === 'right' ? 'right' : 'left', showPoc: p.showPoc !== 'off', showVa: p.showVa !== 'off',
          showBackground: p.showBackground !== 'off', showLabels: p.showLabels !== 'off',
          colors: { va: this.color(l.inst, 'pavpVa'), out: this.color(l.inst, 'pavpOut'), poc: this.color(l.inst, 'pavpPoc'), vah: this.color(l.inst, 'pavpVah'), bg: this.color(l.inst, 'pavpBg') },
        }
        prim.update()
        continue
      }
      if (l.vp) {
        const p = l.inst.params
        const to = l.inst.kind === 'vpFixed' ? Number(p.to) : Infinity
        const vp = n ? computeVolumeProfile(c, Number(p.from), to, { rows: Number(p.rows), valueAreaPct: Number(p.valueAreaPct) / 100 }) : null
        l.vp.prim.profile = vp
        l.vp.prim.colors = { up: this.color(l.inst, 'vpUp'), down: this.color(l.inst, 'vpDown'), poc: this.color(l.inst, 'poc'), va: this.color(l.inst, 'va') }
        l.vp.prim.label = `Volume Profile (yaklaşık${vp ? `, ${vp.candleCount} mum` : ''})`
        l.vp.prim.update()
        continue
      }
      const res = computeIndicator(l.inst.kind as never, c, l.inst.params)
      l.result = res
      l.shownIds = new Set(res.lines.filter((x) => x.values.some((v) => v !== null)).map((x) => x.id))
      if (l.boxes && res.boxes) {
        l.boxes.prim.boxes = res.boxes.map((b) => ({ t1: c[b.start].time, t2: c[Math.max(b.start, b.end)].time, top: b.top, bottom: b.bottom, side: b.side }))
        l.boxes.prim.colors = { ob: this.color(l.inst, 'hot'), os: this.color(l.inst, 'cold') }
        l.boxes.prim.update()
      }
      if (res.markers && l.series.length) {
        const host = l.series.find((s) => s.id === (l.inst.params.formula === 'average' ? 'avg' : 'fast'))?.api ?? l.series[0].api
        const hot = this.color(l.inst, 'hot')
        const cold = this.color(l.inst, 'cold')
        const list = res.markers.map((m) => ({
          time: c[m.index].time as Time,
          position: m.kind === 'obReversal' || m.kind === 'obStart' ? ('aboveBar' as const) : ('belowBar' as const),
          shape: m.kind === 'obReversal' ? ('arrowDown' as const) : m.kind === 'osReversal' ? ('arrowUp' as const) : ('circle' as const),
          color: m.kind.startsWith('ob') ? hot : cold,
          size: m.kind.endsWith('Reversal') ? 1.5 : 0.7,
        }))
        if (!l.markers) l.markers = createSeriesMarkers(host as never, list)
        else l.markers.setMarkers(list)
      }
      for (const s of l.series) {
        const line = res.lines.find((x) => x.id === s.id)
        if (!line) continue
        const off = line.offset ?? 0
        const data: unknown[] = []
        for (let i = 0; i < n; i++) {
          const j = i + off
          if (j < 0) continue
          const time = j < n ? c[j].time : c[n - 1].time + (j - (n - 1)) * step
          const v = line.values[i]
          if (v === null) data.push({ time })
          else if (s.api.seriesType() === 'Histogram') {
            data.push({ time, value: v, color: c[i].close >= c[i].open ? `${this.upDown.up}99` : `${this.upDown.down}99` })
          } else data.push({ time, value: v })
        }
        s.api.setData(data as never[])
      }
      for (const f of l.fills) {
        const up = res.lines.find((x) => x.id === f.upper)
        const lo = res.lines.find((x) => x.id === f.lower)
        if (!up || !lo) continue
        const off = up.offset ?? 0
        f.prim.points = up.values.map((v, i) => {
          const j = i + off
          const time = j < n ? c[Math.max(0, j)].time : c[n - 1].time + (j - (n - 1)) * step
          return { time, upper: v, lower: lo.values[i] }
        })
        if (l.inst.kind === 'ichimoku') {
          f.prim.colorUp = `${this.color(l.inst, 'spanA')}33`
          f.prim.colorDown = `${this.color(l.inst, 'spanB')}33`
        } else {
          f.prim.colorUp = f.prim.colorDown = `${this.color(l.inst, 'upper')}18`
        }
        f.prim.update()
      }
    }
  }

  /** Legend değerleri: zaman verilmezse son mum. */
  legend(time: number | null): LegendRow[] {
    const i = time === null ? this.candles.length - 1 : this.index.get(time) ?? -1
    return this.live.map((l) => ({
      uid: l.inst.uid,
      note: l.vp || l.pavp ? VP_APPROXIMATION_NOTE : undefined,
      values: (l.result?.lines ?? [])
        .filter((x) => !x.offset && (!l.shownIds || l.shownIds.has(x.id)))
        .map((x) => ({ id: x.id, value: i >= 0 ? x.values[i] : null, color: this.color(l.inst, x.id) })),
    }))
  }

  destroy() { this.clear() }
}

export type { Time }
