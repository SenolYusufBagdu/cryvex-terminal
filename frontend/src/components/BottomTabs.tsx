// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import type { AlertsState } from '../alerts/useAlerts.ts'
import { clearLog, useEventLog } from '../services/eventLog.ts'
import { useNotifications } from '../services/notifications.ts'
import { getJson } from '../services/api.ts'
import type { ConnectionStatus } from '../services/useConnectionStatus.ts'
import { formatDateTime, tzLabel } from '../services/tz.ts'
import { formatPrice } from '../services/format.ts'
import { utc } from './AlertsPanel.tsx'
import type { AlertDto } from '../alerts/types.ts'

const th = 'px-3 py-1 text-left text-[12px] font-medium text-bgd-muted'

export function ActiveAlerts({ alerts, onEdit, onError }: { alerts: AlertsState; onEdit: (a: AlertDto) => void; onError: (m: string) => void }) {
  const act = (p: Promise<unknown>) => p.catch((e) => onError(e instanceof Error ? e.message : String(e)))
  const rows = alerts.alerts.filter((a) => a.active)
  return (
    <div className="h-full overflow-auto text-xs">
      <table className="w-full"><thead className="sticky top-0 bg-bgd-panel"><tr><th className={th}>Ad</th><th className={th}>Sembol</th><th className={th}>TF</th><th className={th}>Koşul</th><th className={th}>Son fiyat</th><th className={th}>Durum</th><th className={th}></th></tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-bgd-muted">Aktif alarm yok</td></tr>}
          {rows.map((a) => (
            <tr key={a.id} className="border-t border-bgd-border/50 hover:bg-bgd-raised">
              <td className="px-3 py-1 text-bgd-text">{a.name || '—'}</td><td className="px-3 py-1">{a.exchange} {a.symbol}</td><td className="px-3 py-1">{a.timeframe}</td>
              <td className="px-3 py-1 text-bgd-muted">{a.description}</td><td className="px-3 py-1 font-mono">{a.runtime.last_price != null ? formatPrice(a.runtime.last_price) : '—'}</td>
              <td className="px-3 py-1 text-bgd-muted" title={a.runtime.message}>{a.runtime.status}</td>
              <td className="whitespace-nowrap px-3 py-1 text-right">
                <button className="mr-2 text-bgd-muted hover:text-bgd-text" onClick={() => onEdit(a)}>Düzenle</button>
                <button className="mr-2 text-bgd-muted hover:text-bgd-warn" onClick={() => void act(alerts.setActive(a.id, false))}>Durdur</button>
                <button className="text-bgd-muted hover:text-bgd-down" onClick={() => { if (window.confirm('Alarm silinsin mi?')) void act(alerts.remove(a.id)) }}>Sil</button>
              </td>
            </tr>))}
        </tbody></table>
    </div>
  )
}

export function NotificationsTab() {
  const { items, store } = useNotifications()
  return (
    <div className="flex h-full flex-col text-xs">
      <div className="flex justify-between border-b border-bgd-border px-3 py-1 text-[12px] text-bgd-muted"><span>{items.length} bildirim · zamanlar {tzLabel()}</span>
        <button disabled={!items.length} onClick={() => store.clear()} className="hover:text-bgd-down disabled:opacity-40">Temizle</button></div>
      <ul className="min-h-0 flex-1 overflow-auto">
        {items.length === 0 && <li className="px-3 py-6 text-center text-bgd-muted">Bildirim yok</li>}
        {items.map((n) => <li key={n.id} className="flex gap-3 border-b border-bgd-border/50 px-3 py-1.5"><span className="shrink-0 font-mono text-[11px] text-bgd-muted">{utc(n.ts)}</span><span className="font-medium text-bgd-text">{n.title}</span><span className="text-bgd-muted">{n.body}</span></li>)}
      </ul>
    </div>
  )
}

const LBL = { info: 'BİLGİ', warn: 'UYARI', error: 'HATA' } as const
const LV = { info: 'text-bgd-muted', warn: 'text-bgd-warn', error: 'text-bgd-down' } as const
export function LogsTab() {
  const log = useEventLog()
  return (
    <div className="flex h-full flex-col text-xs">
      <div className="flex justify-between border-b border-bgd-border px-3 py-1 text-[12px] text-bgd-muted"><span>{log.length} kayıt · bu oturum, bellekte · {tzLabel()}</span>
        <button disabled={!log.length} onClick={clearLog} className="flex items-center gap-1 hover:text-bgd-down disabled:opacity-40"><Trash2 size={11} />Temizle</button></div>
      <ul className="min-h-0 flex-1 overflow-auto font-mono" data-testid="log-list">
        {log.length === 0 && <li className="px-3 py-6 text-center font-sans text-bgd-muted">Henüz olay yok</li>}
        {log.map((e) => <li key={e.id} className="flex gap-3 border-b border-bgd-border/40 px-3 py-1"><span className="shrink-0 text-bgd-muted">{formatDateTime(e.ts).slice(11)}</span><span className={`w-12 shrink-0 ${LV[e.level]}`}>{LBL[e.level]}</span><span className="w-16 shrink-0 text-bgd-muted">{e.source}</span><span className="text-bgd-text">{e.message}{e.count > 1 ? ` (×${e.count})` : ''}</span></li>)}
      </ul>
    </div>
  )
}

/** Gerçek ölçümler: backend /api/health gidiş-dönüş süresi, WebSocket/akış durumu, alarm çalışma durumu. */
export function SystemTab({ status, exchangeLabel, alerts }: { status: ConnectionStatus; exchangeLabel: string; alerts: AlertsState }) {
  const [health, setHealth] = useState<{ ok: boolean; ms: number | null; err?: string } | null>(null)
  useEffect(() => {
    let dead = false
    const probe = async () => {
      const t0 = performance.now()
      try { await getJson('/api/health', {}); if (!dead) setHealth({ ok: true, ms: Math.round(performance.now() - t0) }) }
      catch (e) { if (!dead) setHealth({ ok: false, ms: null, err: e instanceof Error ? e.message : String(e) }) }
    }
    void probe(); const t = window.setInterval(() => void probe(), 10_000)
    return () => { dead = true; window.clearInterval(t) }
  }, [])
  const act = alerts.alerts.filter((a) => a.active)
  const byStatus = (s: string) => act.filter((a) => a.runtime.status === s).length
  const row = (k: string, v: string, cls = 'text-bgd-text') => <div key={k} className="flex justify-between border-b border-bgd-border/50 px-3 py-1.5"><dt className="text-bgd-muted">{k}</dt><dd className={`font-mono ${cls}`}>{v}</dd></div>
  const v = window.bgd?.versions
  return (
    <dl className="grid h-full grid-cols-1 content-start overflow-auto text-xs md:grid-cols-2" data-testid="system-tab">
      <div>
        {row('Backend REST', health == null ? 'ölçülüyor…' : health.ok ? `çalışıyor · ${health.ms} ms` : `ULAŞILAMIYOR — ${health.err}`, health?.ok ? 'text-bgd-up' : health ? 'text-bgd-down' : 'text-bgd-muted')}
        {row('Backend WebSocket', status.backend === 'open' ? 'bağlı' : status.backend === 'connecting' ? 'bağlanıyor' : 'kapalı', status.backend === 'open' ? 'text-bgd-up' : 'text-bgd-down')}
        {row(`${exchangeLabel} akışı`, status.stream ? `${status.stream.state}${status.stream.attempt ? ` (deneme ${status.stream.attempt})` : ''}` : 'bilinmiyor')}
        {row('Son akış hatası', status.lastError ?? 'yok', status.lastError ? 'text-bgd-warn' : 'text-bgd-text')}
      </div>
      <div>
        {row('Aktif alarm', String(act.length))}
        {row('İzleniyor / yetersiz veri / hata', `${byStatus('ok')} / ${byStatus('waiting_data')} / ${byStatus('error')}`)}
        {row('Alarm listesi', alerts.error ? `Hata: ${alerts.error}` : alerts.loaded ? 'alındı' : 'yükleniyor', alerts.error ? 'text-bgd-down' : 'text-bgd-text')}
        {row('Çalışma ortamı', v ? `Electron ${v.electron ?? '?'} · Chromium ${v.chrome ?? '?'}` : 'Tarayıcı')}
      </div>
    </dl>
  )
}
