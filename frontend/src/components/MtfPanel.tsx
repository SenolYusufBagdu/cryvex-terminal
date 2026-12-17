// SPDX-License-Identifier: Apache-2.0
// Çoklu zaman dilimi paneli (şartname G): tek sembol, 9 zaman dilimi. Yalnızca gerçek mumlardan hesaplanır.
import { useEffect, useMemo, useState } from 'react'
import { api } from '../services/api.ts'
import type { Candle, ExchangeId } from '../services/types.ts'
import type { Timeframe } from '../services/constants.ts'
import { formatPct, formatPrice } from '../services/format.ts'
import { computeMtf, describeMethod, sanitizeMtf, type Dir, type MtfRow, type MtfSettings, type Trend } from '../analysis/mtf.ts'

const KEY = 'bgd.mtf.v1'
const POLL_MS = 30_000
const FRESH_MS = 90_000

function loadSettings(): MtfSettings {
  try { const s = localStorage.getItem(KEY); return sanitizeMtf(s ? JSON.parse(s) : null) } catch { return sanitizeMtf(null) }
}

const ARROW: Record<Dir, string> = { up: '▲', down: '▼', flat: '▬' }
const DIR_CLS: Record<Dir, string> = { up: 'text-bgd-up', down: 'text-bgd-down', flat: 'text-bgd-muted' }
const TREND_LABEL: Record<Trend, string> = { up: 'Yükseliş', down: 'Düşüş', mixed: 'Kararsız', insufficient: 'Yetersiz veri' }
const TREND_CLS: Record<Trend, string> = { up: 'text-bgd-up', down: 'text-bgd-down', mixed: 'text-bgd-warn', insufficient: 'text-bgd-muted' }

interface Fetched { h: Candle[]; d: Candle[]; hOk: boolean; dOk: boolean; at: number; err: string | null }

export function MtfPanel({ exchange, symbol, timeframe, precision, onSelect }: { exchange: ExchangeId; symbol: string; timeframe: Timeframe; precision?: number | null; onSelect: (tf: Timeframe) => void }) {
  const [settings, setSettings] = useState<MtfSettings>(loadSettings)
  const [data, setData] = useState<Fetched | null>(null)
  const [tick, setTick] = useState(Date.now())
  const [showCfg, setShowCfg] = useState(false)

  const update = (p: Partial<MtfSettings>) => setSettings((s) => {
    const n = sanitizeMtf({ ...s, ...p })
    try { localStorage.setItem(KEY, JSON.stringify(n)) } catch { /* yerel depo kullanılamıyor */ }
    return n
  })

  useEffect(() => {
    setData(null)
    let alive = true
    const ctrl = new AbortController()
    let prev: Fetched | null = null
    const load = async () => {
      const [h, d] = await Promise.allSettled([
        api.candles(exchange, symbol, '1h', 1000, undefined, ctrl.signal),
        api.candles(exchange, symbol, '1d', 1000, undefined, ctrl.signal),
      ])
      if (!alive) return
      const msg = h.status === 'rejected' ? h.reason : d.status === 'rejected' ? d.reason : null
      if (msg instanceof DOMException) return
      // başarısız istekte eldeki son GERÇEK veri korunur ama taze sayılmaz
      const next: Fetched = {
        h: h.status === 'fulfilled' ? h.value : prev?.h ?? [], d: d.status === 'fulfilled' ? d.value : prev?.d ?? [],
        hOk: h.status === 'fulfilled', dOk: d.status === 'fulfilled', at: Date.now(),
        err: msg ? (msg instanceof Error ? msg.message : String(msg)) : null,
      }
      prev = next
      setData(next)
    }
    void load()
    const t = window.setInterval(() => void load(), POLL_MS)
    return () => { alive = false; ctrl.abort(); window.clearInterval(t) }
  }, [exchange, symbol])

  useEffect(() => { const t = window.setInterval(() => setTick(Date.now()), 5_000); return () => window.clearInterval(t) }, [])

  const rows = useMemo<MtfRow[] | null>(() => {
    if (!data) return null
    const ageOk = tick - data.at < FRESH_MS
    return computeMtf(data.h, data.d, Math.floor(tick / 1000), settings, { h: data.hOk && ageOk, d: data.dOk && ageOk })
  }, [data, settings, tick])

  const anyStale = rows ? rows.some((r) => !r.empty && r.stale) : false
  const fmt = (n: number | null) => (n === null ? '—' : formatPrice(n, precision))
  const sgn = (n: number | null) => (n === null ? '—' : `${n > 0 ? '+' : ''}${formatPrice(n, precision)}`)
  return (
    <div className="flex h-full min-h-0 flex-col text-xs" data-testid="mtf-panel">
      <div className="flex items-center justify-between border-b border-bgd-border px-3 py-1">
        <span className="text-[12px] text-bgd-muted">{symbol} · {exchange}</span>
        <button onClick={() => setShowCfg((v) => !v)} aria-expanded={showCfg} className="rounded border border-bgd-border px-1.5 py-0.5 text-[11px] hover:bg-bgd-raised">Trend yöntemi</button>
      </div>
      {showCfg && (
        <div className="space-y-2 border-b border-bgd-border px-3 py-2" data-testid="mtf-method">
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1">MA türü
              <select aria-label="MA türü" value={settings.maType} onChange={(e) => update({ maType: e.target.value as 'sma' | 'ema' })} className="rounded border border-bgd-border bg-bgd-bg px-1 py-0.5"><option value="sma">SMA</option><option value="ema">EMA</option></select></label>
            <label className="flex items-center gap-1">Periyot
              <input aria-label="MA periyodu" type="number" min={2} max={200} value={settings.maPeriod} onChange={(e) => update({ maPeriod: Number(e.target.value) })} className="w-14 rounded border border-bgd-border bg-bgd-bg px-1 py-0.5" /></label>
            <label className="flex items-center gap-1">Eğim (mum)
              <input aria-label="MA eğim mumu" type="number" min={1} max={20} value={settings.slopeBars} onChange={(e) => update({ slopeBars: Number(e.target.value) })} className="w-12 rounded border border-bgd-border bg-bgd-bg px-1 py-0.5" /></label>
            <label className="flex items-center gap-1">Yatay eşik %
              <input aria-label="Yatay eşik" type="number" min={0} max={5} step={0.01} value={settings.flatPct} onChange={(e) => update({ flatPct: Number(e.target.value) })} className="w-14 rounded border border-bgd-border bg-bgd-bg px-1 py-0.5" /></label>
          </div>
        </div>
      )}
      <p className="border-b border-bgd-border px-3 py-1.5 text-[11px] leading-snug text-bgd-muted" data-testid="mtf-desc">{describeMethod(settings)}</p>
      {data?.err && <div role="alert" className="border-b border-bgd-border bg-red-950/30 px-3 py-1 text-[11px] text-red-300" data-testid="mtf-error">Veri alınamadı: {data.err}. Gösterilen değerler son başarılı veridir ve CANLI DEĞİLDİR.</div>}
      {anyStale && !data?.err && <div className="border-b border-bgd-border bg-yellow-950/30 px-3 py-1 text-[11px] text-yellow-300" data-testid="mtf-stale">Bazı satırlarda son mum güncel kovada değil (piyasa kapalı veya veri eski); "eski" etiketli satırlar canlı değildir.</div>}
      <div className="min-h-0 flex-1 overflow-auto">
        {!rows && <div className="px-3 py-6 text-center text-bgd-muted">Yükleniyor…</div>}
        {rows && (
          <table className="w-full border-collapse">
            <thead className="sticky top-0 bg-bgd-panel text-[11px] text-bgd-muted">
              <tr className="text-right"><th className="px-2 py-1 text-left font-normal">TF</th><th className="px-1 font-normal">Fiyat</th><th className="px-1 font-normal" title="Güncel mumun açılışına göre">Mum %</th><th className="px-1 font-normal" title="Önceki mum kapanışına göre">Önc. kap.</th><th className="px-1 font-normal" title="Hareketli ortalama yönü">MA</th><th className="px-2 text-left font-normal">Trend</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.tf} data-testid={`mtf-row-${r.tf}`} data-stale={r.stale ? '1' : '0'} data-trend={r.trend} onClick={() => onSelect(r.tf)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(r.tf) } }} tabIndex={0} aria-label={`${r.tf} zaman dilimine geç`}
                  className={`cursor-pointer border-b border-bgd-border text-right hover:bg-bgd-raised ${r.tf === timeframe ? 'bg-bgd-raised' : ''} ${r.stale ? 'opacity-60' : ''}`}>
                  <td className="px-2 py-1.5 text-left font-semibold">{r.tf}{r.stale && !r.empty && <span className="ml-1 rounded bg-yellow-900/50 px-1 text-[10px] font-normal text-yellow-300" title="Son mum güncel kovada değil veya veri taze alınamadı">eski</span>}</td>
                  {r.empty ? <td colSpan={4} className="px-1 text-bgd-muted">Veri yok</td> : <>
                    <td className="px-1 font-mono">{fmt(r.price)} <span className={DIR_CLS[r.candleDir ?? 'flat']} title="Mum yönü (kapanış–açılış)">{ARROW[r.candleDir ?? 'flat']}</span></td>
                    <td className={`px-1 font-mono ${DIR_CLS[r.candleDir ?? 'flat']}`}>{formatPct(r.changePct)}</td>
                    <td className={`px-1 font-mono ${r.changeAbs === null ? '' : DIR_CLS[r.changeAbs > 0 ? 'up' : r.changeAbs < 0 ? 'down' : 'flat']}`} title={formatPct(r.changeVsPrevPct)}>{sgn(r.changeAbs)}</td>
                    <td className={`px-1 ${r.maDir === 'na' ? 'text-bgd-muted' : DIR_CLS[r.maDir]}`} title={r.maValue === null ? 'MA için yeterli kapanmış mum yok' : `MA = ${fmt(r.maValue)}`}>{r.maDir === 'na' ? '—' : ARROW[r.maDir]}</td>
                  </>}
                  <td className={`px-2 text-left ${TREND_CLS[r.trend]}`}>{TREND_LABEL[r.trend]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      <div className="border-t border-bgd-border px-3 py-1 text-[11px] text-bgd-muted">{data ? `REST ile ${POLL_MS / 1000} sn'de bir yenilenir · son: ${new Date(data.at).toISOString().slice(11, 19)} UTC` : ''} · Satıra tıklayınca grafik o zaman dilimine geçer.</div>
    </div>
  )
}
