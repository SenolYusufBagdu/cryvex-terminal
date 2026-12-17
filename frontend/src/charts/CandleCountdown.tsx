// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState, type RefObject } from 'react'
import type { ChartHandle } from './ChartView'
import { closeInfo, countdownState, formatCountdown, type CountdownState } from './countdown.ts'
import type { Timeframe } from '../services/constants.ts'

export function useCountdown(tf: Timeframe, connected: boolean, lastCandleTime: number | null) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    setNow(Date.now())
    // saniye sınırına hizalı: sayaç her gerçek saniyede bir güncellenir
    let timer = 0
    const tick = () => { setNow(Date.now()); timer = window.setTimeout(tick, 1000 - (Date.now() % 1000) + 5) }
    timer = window.setTimeout(tick, 1000 - (Date.now() % 1000) + 5)
    return () => window.clearTimeout(timer)
  }, [tf])
  const info = closeInfo(now, tf)
  const state = countdownState({ connected, lastCandleTime, start: info.start, nowMs: now })
  return { info, state, text: formatCountdown(info.remainingSec) }
}

const TITLE: Record<CountdownState, string> = {
  live: 'Mum kapanışına kalan süre (UTC mum sınırlarına göre)',
  offline: 'Canlı veri akışı yok: süre yalnızca bilgisayar saatine göre TAHMİNİ olarak gösteriliyor',
  waiting: 'Mum sınırı geçti, borsadan yeni mum henüz gelmedi',
}

/** Başlık satırı: "Mum kapanışına: 24:36". */
export function CountdownLabel({ text, state }: { text: string; state: CountdownState }) {
  return (
    <span data-testid="candle-countdown" data-state={state} title={TITLE[state]} className={`font-mono ${state === 'live' ? 'text-bgd-chart-text' : 'text-bgd-warn'}`}>
      <span className="font-sans text-bgd-chart-muted">Mum kapanışına: </span>{state === 'offline' ? '≈ ' : ''}{state === 'waiting' ? 'yeni mum bekleniyor' : text}
    </span>
  )
}

/** Fiyat ekseninde son fiyat etiketinin hemen altında küçük sayaç (referans terminaldeki gibi). */
export function CountdownAxisTag({ chartRef, price, text, state, color }: { chartRef: RefObject<ChartHandle | null>; price: number | null; text: string; state: CountdownState; color: string }) {
  const [pos, setPos] = useState<{ y: number; w: number } | null>(null)
  useEffect(() => {
    let raf = 0
    const tick = () => {
      const h = chartRef.current
      const y = price === null ? null : h?.getSeries()?.priceToCoordinate(price)
      const w = h?.getChart()?.priceScale('right').width() ?? 0
      setPos((p) => (y === null || y === undefined || !w ? (p === null ? p : null) : p && Math.abs(p.y - (y as number)) < 0.5 && p.w === w ? p : { y: y as number, w }))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [chartRef, price])
  if (!pos) return null
  return (
    <div data-testid="candle-countdown-axis" className="pointer-events-none absolute right-0 z-[12] flex items-center justify-center rounded-sm text-[12px] font-mono font-semibold text-white"
      style={{ top: pos.y + 11, width: pos.w, height: 18, background: color, opacity: state === 'live' ? 1 : 0.6 }}>
      {state === 'offline' ? '≈' : ''}{state === 'waiting' ? '…' : text}
    </div>)
}
