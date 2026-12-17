// SPDX-License-Identifier: Apache-2.0
// Zaman <-> mantıksal indeks eşlemesi. Çizim noktaları (zaman) mum dizisinin ötesine (geleceğe/geçmişe) de taşabilir;
// bu yüzden dizinin kenarlarında bitişik mum aralığıyla doğrusal olarak uzatılır. Saf fonksiyonlar.
const DEFAULT_STEP = 3600

function edgeStep(times: number[], atEnd: boolean): number {
  const n = times.length
  if (n < 2) return DEFAULT_STEP
  const s = atEnd ? times[n - 1] - times[n - 2] : times[1] - times[0]
  return s > 0 ? s : DEFAULT_STEP
}

export function timeToLogical(times: number[], t: number): number {
  const n = times.length
  if (n === 0) return 0
  if (t <= times[0]) return (t - times[0]) / edgeStep(times, false)
  if (t >= times[n - 1]) return n - 1 + (t - times[n - 1]) / edgeStep(times, true)
  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (times[mid] <= t) lo = mid
    else hi = mid
  }
  return lo + (t - times[lo]) / (times[lo + 1] - times[lo])
}

export function logicalToTime(times: number[], l: number): number {
  const n = times.length
  if (n === 0) return 0
  if (l <= 0) return times[0] + l * edgeStep(times, false)
  if (l >= n - 1) return times[n - 1] + (l - (n - 1)) * edgeStep(times, true)
  const i = Math.floor(l)
  return times[i] + (l - i) * (times[i + 1] - times[i])
}

/**
 * Mantıksal indeksi piksele çevirir. Lightweight Charts 5.3 `logicalToCoordinate`, KESİRLİ indekste 0 döndürür
 * (tam sayıda doğru); çizimin zamanı mumların arasına düştüğünde (ör. 1H'de çizilen nesnenin 4H/1D'de görünümü) nesne
 * bu yüzden sol kenara yapışıp kayboluyordu. Çözüm: komşu TAM SAYI indekslerin koordinatları arasında doğrusal ara değer.
 */
export function logicalToX(coord: (i: number) => number | null, l: number): number | null {
  if (!Number.isFinite(l)) return null
  const i = Math.floor(l)
  const a = coord(i)
  if (a === null) return null
  const f = l - i
  if (f < 1e-9) return a
  const b = coord(i + 1)
  return b === null ? null : a + f * (b - a)
}
