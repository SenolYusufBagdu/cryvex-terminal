// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { api } from '../services/api.ts'
import { marketSocket, type SocketState } from '../services/marketSocket.ts'
import { ageText, getOpens, onOpens, summarizeOpens } from '../services/openPerf.ts'
import type { ConnState, ConnectionInfo } from '../services/types.ts'

export const CONN_LABEL: Record<ConnState, string> = {
  connected: 'Bağlı', connecting: 'Bağlanıyor', disconnected: 'Bağlı değil', reconnecting: 'Yeniden bağlanıyor',
  auth_error: 'Kimlik doğrulama hatası', rate_limited: 'Hız sınırı', stale: 'Bayat veri',
}
const DOT: Record<ConnState, string> = {
  connected: 'bg-emerald-500', connecting: 'bg-sky-500', disconnected: 'bg-zinc-500', reconnecting: 'bg-amber-500',
  auth_error: 'bg-red-500', rate_limited: 'bg-orange-500', stale: 'bg-yellow-500',
}
const NAMES: Record<string, string> = { binance: 'Binance', coinbase: 'Coinbase', fx: 'FX (OANDA/Tiingo)', fxcm: 'FXCM', dukascopy: 'Dukascopy', pyth: 'Pyth Network' }
const utc = (t: number | null) => (t === null ? '' : new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC')

export function ConnectionsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [rows, setRows] = useState<ConnectionInfo[]>([])
  const [serverTime, setServerTime] = useState<number | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [sock, setSock] = useState<SocketState>('closed')
  const opens = useSyncExternalStore(onOpens, getOpens)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    if (!open) return
    let alive = true
    const ctrl = new AbortController()
    const load = () => api.connections(ctrl.signal)
      .then((r) => { if (alive) { setRows(r.providers); setServerTime(r.time); setErr(null) } })
      .catch((e: unknown) => { if (alive && !(e instanceof DOMException)) setErr(e instanceof Error ? e.message : String(e)) })
    void load()
    const t = window.setInterval(() => void load(), 2000)
    const off = marketSocket().onState(setSock)
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current() }
    window.addEventListener('keydown', k)
    return () => { alive = false; ctrl.abort(); window.clearInterval(t); off(); window.removeEventListener('keydown', k) }
  }, [open])

  if (!open) return null
  const now = serverTime ?? Date.now() / 1000
  const sum = summarizeOpens(opens)
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 py-10" onMouseDown={onClose}>
      <div role="dialog" aria-label="Bağlantı durumu" className="w-[980px] max-w-[96vw] rounded border border-bgd-border bg-bgd-panel text-xs text-bgd-text shadow-xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-bgd-border px-4 py-2.5">
          <span className="text-sm font-semibold">Bağlantı durumu</span>
          <button className="text-bgd-muted hover:text-bgd-text" onClick={onClose} aria-label="Kapat">✕</button>
        </div>
        <div className="space-y-3 p-4">
          <p className="text-bgd-muted">Her sağlayıcı bağımsız izlenir; birinin hatası diğerlerini etkilemez. Veriler sağlayıcılar arasında birleştirilmez. Arayüz ↔ backend bağlantısı: <b data-testid="sock-state">{sock === 'open' ? 'açık' : sock === 'connecting' ? 'bağlanıyor' : 'kapalı'}</b>. Zamanlar UTC saatindendir; liste 2 sn'de bir yenilenir.</p>
          {err && <div className="rounded border border-bgd-warn px-2 py-1 text-bgd-warn" data-testid="conn-error">Durum alınamadı: {err}</div>}
          <table className="w-full border-collapse" data-testid="conn-table">
            <thead><tr className="text-left text-bgd-muted">
              {['Sağlayıcı', 'Durum', 'Son başarılı veri', 'Son fiyat', 'Gecikme (REST)', 'Abonelik', 'Yeniden bağlanma', 'Hata / ayrıntı'].map((h) => <th key={h} className="border-b border-bgd-border px-2 py-1 font-medium">{h}</th>)}
            </tr></thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.name} data-testid={`conn-${p.name}`} data-state={p.state} className="align-top">
                  <td className="border-b border-bgd-border/50 px-2 py-1.5 font-medium">{NAMES[p.name] ?? p.name}</td>
                  <td className="border-b border-bgd-border/50 px-2 py-1.5"><span className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${DOT[p.state]}`} />{CONN_LABEL[p.state]}</span></td>
                  <td className="border-b border-bgd-border/50 px-2 py-1.5" title={utc(p.last_success_time)}>{p.last_success_time === null ? '—' : ageText(now - p.last_success_time)}</td>
                  <td className="border-b border-bgd-border/50 px-2 py-1.5" title={utc(p.last_price_time)}>{p.last_price_time === null ? '—' : ageText(now - p.last_price_time)}</td>
                  <td className="border-b border-bgd-border/50 px-2 py-1.5">{p.latency_ms === null ? '—' : `${Math.round(p.latency_ms)} ms${p.latency_avg_ms !== null ? ` (ort. ${Math.round(p.latency_avg_ms)})` : ''}`}</td>
                  <td className="border-b border-bgd-border/50 px-2 py-1.5">{p.subscriptions}</td>
                  <td className="border-b border-bgd-border/50 px-2 py-1.5">{p.reconnect.state === 'reconnecting' ? `deneme ${p.reconnect.attempt}` : p.reconnect.state ?? '—'}
                    <div className="text-bgd-muted" data-testid={`reconnects-${p.name}`} title={utc(p.reconnect.last_time)}>{p.reconnect.count} kez{p.reconnect.last_time !== null ? `, son ${ageText(now - p.reconnect.last_time)}` : ''}</div></td>
                  <td className="border-b border-bgd-border/50 px-2 py-1.5 text-bgd-muted">
                    {p.detail && <div>{p.detail}</div>}
                    {p.error && <div className="text-bgd-warn" title={utc(p.error_time)}>{p.error}</div>}
                    {!p.detail && !p.error && '—'}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && !err && <tr><td colSpan={8} className="px-2 py-3 text-bgd-muted">Yükleniyor…</td></tr>}
            </tbody>
          </table>
          <section aria-label="Grafik açılış süreleri" data-testid="open-perf">
            <div className="mb-1 font-semibold">Grafik açılış süreleri (bu oturum)</div>
            {opens.length === 0 ? <div className="text-bgd-muted">Henüz grafik açılmadı.</div> : (
              <>
                <div className="mb-1 text-bgd-muted">Medyan: önbellekten ilk çizim {sum.cacheMedian === null ? '—' : `${sum.cacheMedian} ms`} · taze veri {sum.liveMedian === null ? '—' : `${sum.liveMedian} ms`} ({sum.count} açılış). Ölçüm yalnızca bu bilgisayarda tutulur.</div>
                <table className="w-full border-collapse"><tbody>
                  {opens.slice(0, 8).map((o, i) => (
                    <tr key={i} className="text-bgd-muted">
                      <td className="px-2 py-0.5">{NAMES[o.exchange] ?? o.exchange} · {o.symbol} · {o.timeframe}</td>
                      <td className="px-2 py-0.5">önbellek: {o.cacheMs === null ? 'yok' : `${o.cacheMs} ms (${o.cacheRows} mum)`}</td>
                      <td className="px-2 py-0.5">taze: {o.liveMs === null ? (o.error ? 'başarısız' : '—') : `${o.liveMs} ms`}</td>
                    </tr>
                  ))}
                </tbody></table>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
