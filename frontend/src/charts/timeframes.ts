// SPDX-License-Identifier: Apache-2.0
// Zaman dilimi motoru. Saf fonksiyonlar: DOM/React bağımlılığı yok, kolay test edilir.
// Tüm hesaplar UTC'dir. Eksik mumlar uydurma fiyatlarla DOLDURULMAZ.
import type { Candle } from '../services/types'
import type { Timeframe } from '../services/constants'

const HOUR = 3600
const DAY = 24 * HOUR

export type Granularity = '1H' | '1D'

export interface TimeframeSpec {
  /** Kova uzunluğu (saniye). Aylık için null (takvim ayı). */
  seconds: number | null
  /** Birleştirmenin kaynağı olan temel veri aralığı */
  source: Granularity
  kind: 'hour' | 'day' | 'week' | 'month'
}

export const TIMEFRAME_SPECS: Record<Timeframe, TimeframeSpec> = {
  '1H': { seconds: HOUR, source: '1H', kind: 'hour' },
  '2H': { seconds: 2 * HOUR, source: '1H', kind: 'hour' },
  '3H': { seconds: 3 * HOUR, source: '1H', kind: 'hour' },
  '4H': { seconds: 4 * HOUR, source: '1H', kind: 'hour' },
  '7H': { seconds: 7 * HOUR, source: '1H', kind: 'hour' },
  '12H': { seconds: 12 * HOUR, source: '1H', kind: 'hour' },
  '1D': { seconds: DAY, source: '1D', kind: 'day' },
  '1W': { seconds: 7 * DAY, source: '1D', kind: 'week' },
  '1A': { seconds: null, source: '1D', kind: 'month' },
}

/**
 * Mumun ait olduğu kovanın UTC başlangıcı.
 * - Saatlik dilimler her UTC gününün 00:00'ından başlayarak dilimlenir (TradingView'in 7/24 kripto
 *   seanslarındaki davranışı): 7H için 00-07, 07-14, 14-21 ve günün son KISA kovası 21-24 (3 saat);
 *   ertesi gün yeniden 00:00'dan başlar. 2H/3H/4H/12H zaten 24'e bölündüğünden tam kovalardır.
 * - 1D: UTC gün başlangıcı. 1W: pazartesi 00:00 UTC. 1A: ayın 1'i 00:00 UTC.
 */
export function bucketStart(time: number, tf: Timeframe): number {
  const spec = TIMEFRAME_SPECS[tf]
  switch (spec.kind) {
    case 'hour': {
      const dayStart = Math.floor(time / DAY) * DAY
      return dayStart + Math.floor((time - dayStart) / spec.seconds!) * spec.seconds!
    }
    case 'day':
      return Math.floor(time / spec.seconds!) * spec.seconds!
    case 'week': {
      // 1970-01-01 perşembe; ilk pazartesi 1970-01-05 (epoch + 4 gün). Hizayı oraya sabitleriz.
      const monday0 = 4 * DAY
      return Math.floor((time - monday0) / (7 * DAY)) * 7 * DAY + monday0
    }
    case 'month': {
      const d = new Date(time * 1000)
      return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000
    }
  }
}

/** Kovanın bitiş (hariç) zamanı. */
export function bucketEnd(start: number, tf: Timeframe): number {
  const spec = TIMEFRAME_SPECS[tf]
  if (spec.kind === 'month') {
    const d = new Date(start * 1000)
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) / 1000
  }
  if (spec.kind === 'hour') {
    // günün son kovası gün sonunda kesilir (ör. 7H: 21:00-24:00)
    const dayEnd = (Math.floor(start / DAY) + 1) * DAY
    return Math.min(start + spec.seconds!, dayEnd)
  }
  return start + spec.seconds!
}

/**
 * Kaynak mumları hedef zaman dilimine birleştirir.
 * Girdi zamana göre artan sıralı ve tekrarsız olmalıdır (aksi halde hata fırlatılır;
 * sessizce yanlış sonuç üretilmez).
 * open=ilk open, high=max, low=min, close=son close, volume=toplam.
 * Kovada hiç kaynak mum yoksa kova üretilmez (boşluk doldurulmaz).
 */
export function aggregateCandles(source: Candle[], tf: Timeframe): Candle[] {
  const out: Candle[] = []
  let prevTime = -Infinity
  for (const c of source) {
    if (!(c.time > prevTime)) {
      throw new Error(`Mumlar artan sırada ve tekrarsız olmalı (time=${c.time}, önceki=${prevTime})`)
    }
    prevTime = c.time

    const start = bucketStart(c.time, tf)
    const last = out[out.length - 1]
    if (last && last.time === start) {
      if (c.high > last.high) last.high = c.high
      if (c.low < last.low) last.low = c.low
      last.close = c.close
      last.volume += c.volume
    } else {
      out.push({ time: start, open: c.open, high: c.high, low: c.low, close: c.close, volume: c.volume })
    }
  }
  return out
}

/**
 * Canlı güncelleme: gelen (kaynak aralığındaki) mumu mevcut hedef seri üzerine uygular.
 * Yeni kovaya düşerse yeni mum ekler, aksi halde son mumu yerinde günceller.
 * `prevSourceVolume`: aynı kaynak mumun önceki hacmi (hacmin iki kez eklenmemesi için fark alınır).
 * Girdi seriyi DEĞİŞTİRİR ve değişen (veya eklenen) mumu döndürür.
 */
export function applySourceCandle(
  series: Candle[],
  incoming: Candle,
  tf: Timeframe,
  prevSourceVolume = 0,
): Candle {
  const start = bucketStart(incoming.time, tf)
  const last = series[series.length - 1]

  if (!last || start > last.time) {
    const fresh: Candle = { ...incoming, time: start }
    series.push(fresh)
    return fresh
  }
  if (start < last.time) {
    throw new Error(`Eski zamanlı mum canlı güncellemeye uygulanamaz (kova=${start}, son=${last.time})`)
  }
  if (incoming.high > last.high) last.high = incoming.high
  if (incoming.low < last.low) last.low = incoming.low
  last.close = incoming.close
  last.volume += incoming.volume - prevSourceVolume
  return last
}
