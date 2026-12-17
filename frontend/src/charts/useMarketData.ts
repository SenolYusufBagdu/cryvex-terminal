// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { api } from '../services/api.ts'
import { marketSocket } from '../services/marketSocket.ts'
import type { Candle, ExchangeId, SourceInterval } from '../services/types.ts'
import type { Timeframe } from '../services/constants.ts'
import type { ChartHandle } from './ChartView'
import { recordOpen } from '../services/openPerf.ts'
import { SourceStore } from './seriesStore.ts'
import { TIMEFRAME_SPECS } from './timeframes.ts'

const INITIAL_LIMIT = 1000
const PAGE_LIMIT = 1000
const RESYNC_LIMIT = 300

export interface MarketData {
  candles: Candle[]
  /** Değişince grafik görünümü sıfırlanır (sembol/borsa/zaman dilimi); aynı kalırsa görünüm korunur. */
  dataKey: string
  status: 'idle' | 'loading' | 'ready' | 'error'
  error?: string
  exhausted: boolean
  /** 'cache': yerel önbellek gösteriliyor (taze veri yükleniyor/alınamadı); 'live': güncel veri. */
  source: 'cache' | 'live' | null
  /** Önbellek serisinin son başarılı güncelleme zamanı (UTC sn); yoksa null. */
  cachedAt: number | null
  loadOlder: () => void
  retry: () => void
}

interface Options {
  exchange: ExchangeId
  symbol: string
  timeframe: Timeframe
  /** false: sembol bu borsada yok / sembol listesi yok; hiçbir istek yapılmaz. */
  enabled: boolean
  chartRef: RefObject<ChartHandle | null>
}

export function useMarketData({ exchange, symbol, timeframe, enabled, chartRef }: Options): MarketData {
  const interval: SourceInterval = TIMEFRAME_SPECS[timeframe].source === '1H' ? '1h' : '1d'
  const dataKey = `${exchange}|${symbol}|${timeframe}` // yalnızca ilk state için

  const [view, setView] = useState<{ key: string; candles: Candle[] }>({ key: dataKey, candles: [] })
  const idRef = useRef('')
  const [status, setStatus] = useState<MarketData['status']>('idle')
  const [error, setError] = useState<string | undefined>()
  const [exhausted, setExhausted] = useState(false)
  const [reloadToken, setReloadToken] = useState(0)
  const [source, setSource] = useState<'cache' | 'live' | null>(null)
  const [cachedAt, setCachedAt] = useState<number | null>(null)

  const store = useRef(new SourceStore())
  const agg = useRef<Candle[]>([])
  const tfRef = useRef(timeframe)
  const exhaustedRef = useRef(false)
  const busyRef = useRef(false)
  const readyRef = useRef(false)
  const keyRef = useRef('')
  tfRef.current = timeframe

  const publish = useCallback(() => {
    agg.current = store.current.aggregate(tfRef.current, !exhaustedRef.current)
    // anahtar ve mumlar AYNI state'te: grafik, eski veriyle yeni anahtarı asla görmez
    setView({ key: `${idRef.current}|${tfRef.current}`, candles: agg.current.map((c) => ({ ...c })) })
  }, [])

  // Yükleme: borsa/sembol/kaynak aralığı değişince depo sıfırlanır.
  useEffect(() => {
    store.current.clear()
    agg.current = []
    idRef.current = `${exchange}|${symbol}`
    exhaustedRef.current = false
    readyRef.current = false
    setExhausted(false)
    setView({ key: `${exchange}|${symbol}|${timeframe}`, candles: [] })
    setError(undefined)
    if (!enabled) {
      setStatus('idle')
      return
    }
    setStatus('loading')
    setSource(null)
    setCachedAt(null)
    const ctrl = new AbortController()
    const myKey = `${exchange}|${symbol}|${interval}`
    keyRef.current = myKey
    const t0 = performance.now()
    const rec = { cacheMs: null as number | null, cacheRows: 0 }
    let freshOk = false
    // Önbellek-önce: yerel kapanmış mumlar hemen çizilir; taze veri aynı anda arka planda istenir (birbirini beklemez).
    const cachedP = api
      .candlesCached(exchange, symbol, interval, INITIAL_LIMIT, ctrl.signal)
      .then((res) => {
        if (keyRef.current !== myKey || freshOk || res.candles.length === 0) return
        store.current.upsert(res.candles)
        publish()
        rec.cacheMs = Math.round(performance.now() - t0)
        rec.cacheRows = res.candles.length
        setSource('cache')
        setCachedAt(res.updated_at)
        setStatus('ready') // canlı mum akışı taze veri gelene dek uygulanmaz (readyRef false)
      })
      .catch(() => { /* önbellek yoksa/başarısızsa sessizce taze veriye güvenilir */ })
    api
      .candles(exchange, symbol, interval, INITIAL_LIMIT, undefined, ctrl.signal)
      .then((rows) => {
        if (keyRef.current !== myKey) return
        freshOk = true
        store.current.upsert(rows)
        if (rows.length < INITIAL_LIMIT) {
          exhaustedRef.current = true
          setExhausted(true)
        }
        publish()
        readyRef.current = true
        setSource('live')
        setError(undefined)
        setStatus('ready')
        recordOpen({ at: Date.now(), exchange, symbol, timeframe: interval, cacheMs: rec.cacheMs, cacheRows: rec.cacheRows, liveMs: Math.round(performance.now() - t0), error: false })
      })
      .catch(async (err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return
        await cachedP // önbellek yanıtı henüz gelmediyse beklenir: taze veri hızlı hata verse de önbellek gösterilebilsin
        if (keyRef.current !== myKey) return
        const msg = err instanceof Error ? err.message : String(err)
        recordOpen({ at: Date.now(), exchange, symbol, timeframe: interval, cacheMs: rec.cacheMs, cacheRows: rec.cacheRows, liveMs: null, error: true })
        if (rec.cacheMs !== null) {
          // Önbellek gösteriliyor: bayat olduğu açıkça belirtilir, canlı gibi sunulmaz.
          setError(`Güncel veri alınamadı, önbellek gösteriliyor: ${msg}`)
          setStatus('ready')
          return
        }
        setError(msg)
        setStatus('error')
      })
    return () => ctrl.abort()
  }, [exchange, symbol, interval, enabled, reloadToken, publish])

  // Zaman dilimi değişimi aynı kaynaktan yeniden birleştirilir (REST gerekmez).
  useEffect(() => {
    if (readyRef.current) publish()
  }, [timeframe, publish])

  // Canlı akış + kopma sonrası senkronizasyon
  useEffect(() => {
    if (!enabled) return
    const sock = marketSocket()
    const unsub = sock.subscribe({ exchange, kind: 'candles', symbol, interval })

    const resync = () => {
      if (!readyRef.current) return
      api
        .candles(exchange, symbol, interval, RESYNC_LIMIT)
        .then((rows) => {
          if (keyRef.current !== `${exchange}|${symbol}|${interval}`) return
          store.current.upsert(rows)
          publish()
        })
        .catch((err: unknown) => setError(`Senkronizasyon başarısız: ${err instanceof Error ? err.message : String(err)}`))
    }

    const off = sock.on((m) => {
      if (m.type === 'candle') {
        if (m.exchange !== exchange || m.symbol !== symbol || m.interval !== interval || !readyRef.current) return
        const res = store.current.applyLive(m.candle, tfRef.current, agg.current)
        if (res.kind === 'update') {
          // Grafik henüz başka bir zaman diliminin verisini gösteriyorsa (geçiş anı) tam yeniden yayın yapılır.
          if (chartRef.current?.updateCandle(res.candle) === false) publish()
        } else publish()
      } else if (m.type === 'resync' || (m.type === 'status' && m.exchange === exchange && m.resync)) {
        resync()
      }
    })
    return () => {
      off()
      unsub()
    }
  }, [exchange, symbol, interval, enabled, chartRef, publish])

  const loadOlder = useCallback(() => {
    const earliest = store.current.earliest
    if (!readyRef.current || busyRef.current || exhaustedRef.current || earliest === undefined) return
    busyRef.current = true
    const myKey = keyRef.current
    api
      .candles(exchange, symbol, interval, PAGE_LIMIT, earliest)
      .then((rows) => {
        if (keyRef.current !== myKey) return
        if (rows.length === 0) {
          exhaustedRef.current = true
          setExhausted(true)
        } else {
          store.current.upsert(rows)
        }
        publish()
      })
      .catch((err: unknown) => setError(`Geçmiş veri alınamadı: ${err instanceof Error ? err.message : String(err)}`))
      .finally(() => {
        busyRef.current = false
      })
  }, [exchange, symbol, interval, publish])

  const retry = useCallback(() => setReloadToken((n) => n + 1), [])

  return { candles: view.candles, dataKey: view.key, status, error, exhausted, source, cachedAt, loadOlder, retry }
}
