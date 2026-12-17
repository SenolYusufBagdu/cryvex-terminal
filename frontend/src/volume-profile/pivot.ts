// SPDX-License-Identifier: Apache-2.0
// "Volume Profile, Pivot Anchored" (dgtrd, Pine v6) portu. Pivot noktaları arasındaki her bölüm için profil,
// ayrıca son pivottan şimdiye "gelişen" profil. Pine kodundaki hesap sırası bilerek aynen korunmuştur:
//  - Pivot, L (=pivotLength) mum sonra doğrulanır (ta.pivothigh/low(L, L)); eşitlikler pivot sayılmaz.
//  - Profil fiyat aralığı [önceki pivot, bu pivot] mumlarını, hacim ise [önceki pivot, bu pivotun bir öncesi] mumlarını kapsar.
//  - Hacim paylaşımı: mumun her kesişen satırına hacim * (satırYüksekliği / mumAralığı) eklenir (yaklaşık; kenar
//    satırlarda gerçek kesişim oranı değil). Satır sayısı rows+1 dizi elemanıdır (Pine döngüsü gibi).
//  - Değerler yaklaşıktır: borsadan fiyat-seviyesi hacmi yoktur.
// Nedensellik: pivot i. mumda doğrulanır ve profil yalnızca 0..i mumlarını kullanır. Gelişen profil son mumu hariç tutar.
import type { Candle } from '../services/types.ts'

export interface PavpOptions {
  pivotLength: number
  rows: number
  /** 0..100 */
  valueAreaPct: number
}

export interface PavpProfile {
  developing: boolean
  /** Çizim sınırları (mum indeksleri) */
  from: number
  to: number
  low: number
  high: number
  step: number
  /** rows+1 eleman; çizimde ilk `rows` kullanılır */
  vols: number[]
  poc: number
  vaLow: number
  vaHigh: number
  length: number
  /** Etiket için toplam hacim */
  tradedVolume: number
  pivotKind?: 'H' | 'L'
  pivotPrice?: number
  /** Son karşıt pivota göre yüzde değişim */
  changePct?: number | null
}

export interface PavpResult {
  profiles: PavpProfile[]
  developing: PavpProfile | null
}

function build(c: Candle[], lo: number, step: number, volFrom: number, volTo: number, rows: number, vaPct: number) {
  const vols = new Array<number>(rows + 1).fill(0)
  for (let b = volFrom; b <= volTo; b++) {
    const k = c[b]
    const v = k.volume
    for (let level = 0; level <= rows; level++) {
      const pl = lo + level * step
      if (k.high >= pl && k.low < pl + step) vols[level] += v * (k.high - k.low === 0 ? 1 : step / (k.high - k.low))
    }
  }
  let max = -Infinity
  let poc = 0
  vols.forEach((v, i) => { if (v > max) { max = v; poc = i } })
  const target = vols.reduce((s, v) => s + v, 0) * vaPct
  let va = vols[poc]
  let above = poc
  let below = poc
  while (va < target) {
    if (below === 0 && above === rows - 1) break
    const upV = above < rows - 1 ? vols[above + 1] : 0
    const dnV = below > 0 ? vols[below - 1] : 0
    if (upV === 0 && dnV === 0) break
    if (upV >= dnV) { va += upV; above++ } else { va += dnV; below-- }
  }
  return { vols, poc, above, below }
}

export function computePivotProfiles(c: Candle[], o: PavpOptions): PavpResult {
  const L = Math.max(1, Math.floor(o.pivotLength))
  const rows = Math.max(2, Math.floor(o.rows))
  const vaPct = o.valueAreaPct / 100
  const n = c.length
  const profiles: PavpProfile[] = []
  let x1 = 0
  let x2 = 0
  let pvtHigh1 = NaN
  let pvtLow1 = NaN
  for (let i = 2 * L; i < n; i++) {
    const p = i - L
    let isH = true
    let isL = true
    for (let k = 1; k <= L; k++) {
      if (!(c[p].high > c[p - k].high) || !(c[p].high > c[p + k].high)) isH = false
      if (!(c[p].low < c[p - k].low) || !(c[p].low < c[p + k].low)) isL = false
    }
    if (!isH && !isL) continue
    x1 = x2
    x2 = i
    if (isH) pvtHigh1 = c[p].high
    if (isL) pvtLow1 = c[p].low
    const len = x2 - x1
    if (!(c[i].volume > 0) || !(i > len) || len <= 0) continue
    const first = p - len // önceki pivot mumu
    if (first < 0) continue
    let hi = -Infinity
    let lo = Infinity
    for (let b = first; b <= p; b++) { hi = Math.max(hi, c[b].high); lo = Math.min(lo, c[b].low) }
    const step = (hi - lo) / rows
    if (!(step > 0)) continue
    const r = build(c, lo, step, first, p - 1, rows, vaPct)
    let traded = 0
    for (let b = p - len + 1; b <= p; b++) traded += c[b].volume
    profiles.push({
      developing: false, from: first, to: p, low: lo, high: hi, step, vols: r.vols, poc: r.poc, vaLow: r.below, vaHigh: r.above,
      length: len, tradedVolume: traded,
      pivotKind: isH ? 'H' : 'L', pivotPrice: isH ? c[p].high : c[p].low,
      changePct: isH ? (Number.isNaN(pvtLow1) ? null : ((c[p].high - pvtLow1) * 100) / pvtLow1) : (Number.isNaN(pvtHigh1) ? null : ((pvtHigh1 - c[p].low) * 100) / pvtHigh1),
    })
  }
  // Gelişen profil: son pivottan (x2-L) son muma; hacim son mumu içermez
  let developing: PavpProfile | null = null
  const last = n - 1
  const len = last - x2 + L
  if (n > 0 && c[last].volume > 0 && len > 0 && last - len >= 0) {
    const first = last - len
    let hi = -Infinity
    let lo = Infinity
    for (let b = first; b <= last; b++) { hi = Math.max(hi, c[b].high); lo = Math.min(lo, c[b].low) }
    const step = (hi - lo) / rows
    if (step > 0) {
      const r = build(c, lo, step, first, last - 1, rows, vaPct)
      let traded = 0
      for (let b = last - len + 1; b <= last; b++) traded += c[b].volume
      developing = { developing: true, from: first, to: last, low: lo, high: hi, step, vols: r.vols, poc: r.poc, vaLow: r.below, vaHigh: r.above, length: len, tradedVolume: traded }
    }
  }
  return { profiles, developing }
}
