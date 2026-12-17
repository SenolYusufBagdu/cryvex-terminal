// SPDX-License-Identifier: Apache-2.0
import { formatDateTime, offsetLabel } from '../services/tz.ts'
import type { AlertsState } from '../alerts/useAlerts.ts'
import type { AlertDto, AlertStatus } from '../alerts/types.ts'
import { formatPrice } from '../services/format.ts'

const STATUS: Record<AlertStatus, { label: string; cls: string }> = {
  ok: { label: 'İzleniyor', cls: 'text-bgd-up' },
  loading: { label: 'Yükleniyor', cls: 'text-bgd-muted' },
  waiting_data: { label: 'Yetersiz veri', cls: 'text-bgd-warn' },
  error: { label: 'Hata', cls: 'text-bgd-down' },
  paused: { label: 'Pasif', cls: 'text-bgd-muted' },
  unknown: { label: '—', cls: 'text-bgd-muted' },
}

/** Alarm/bildirim zamanı: seçili saat diliminde (veri UTC kalır). Ad geriye dönük uyumluluk için korunur. */
export function utc(ms: number): string {
  return formatDateTime(ms)
}

interface Props {
  state: AlertsState
  symbol: string
  exchange: string
  onNew: () => void
  onEdit: (a: AlertDto) => void
  onTelegram: () => void
  onError: (msg: string) => void
}

export function AlertsPanel({ state, symbol, exchange, onNew, onEdit, onTelegram, onError }: Props) {
  const act = (fn: () => Promise<unknown>) => void fn().catch((e) => onError(e instanceof Error ? e.message : String(e)))
  const mine = state.alerts.filter((a) => a.symbol === symbol && a.exchange === exchange.toLowerCase())
  const others = state.alerts.filter((a) => !mine.includes(a))
  const row = (a: AlertDto) => {
    const st = STATUS[a.runtime.status] ?? STATUS.unknown
    return (
      <li key={a.id} className="border-b border-bgd-border px-3 py-2 text-xs" data-testid="alert-row">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate font-medium text-bgd-text">{a.name || a.description}</div>
            <div className="font-mono text-[11px] text-bgd-muted">{a.exchange} · {a.symbol} · {a.timeframe}{a.repeat === 'continuous' ? ' · sürekli' : ' · tek sefer'}</div>
          </div>
          <label className="flex shrink-0 items-center gap-1 text-[11px] text-bgd-muted" title={a.active ? 'Pasifleştir' : 'Etkinleştir'}>
            <input type="checkbox" aria-label={`${a.name || a.description} etkin`} checked={a.active} onChange={(e) => act(() => state.setActive(a.id, e.target.checked))} />
          </label>
        </div>
        {a.name && <div className="mt-0.5 text-[12px] text-bgd-muted">{a.description}</div>}
        <div className="mt-1 flex items-center justify-between">
          <span className={`text-[11px] ${st.cls}`} title={a.runtime.message}>{st.label}{a.runtime.last_price != null && a.runtime.status === 'ok' ? ` · ${formatPrice(a.runtime.last_price)}` : ''}</span>
          <span className="flex gap-2 text-[12px]">
            <button className="text-bgd-muted hover:text-bgd-text" onClick={() => onEdit(a)}>Düzenle</button>
            <button className="text-bgd-muted hover:text-bgd-down" onClick={() => { if (window.confirm('Bu alarm silinsin mi?')) act(() => state.remove(a.id)) }}>Sil</button>
          </span>
        </div>
        {a.runtime.message && a.runtime.status !== 'ok' && <div className="mt-1 text-[11px] text-bgd-warn">{a.runtime.message}</div>}
        {a.trigger_count > 0 && a.last_triggered_at && <div className="mt-1 text-[11px] text-bgd-muted">Son tetiklenme: {utc(a.last_triggered_at * 1000)} {offsetLabel(a.last_triggered_at * 1000)} · {a.trigger_count}×</div>}
      </li>
    )
  }
  return (
    <div className="text-xs">
      <div className="flex items-center justify-between gap-2 border-b border-bgd-border px-3 py-2">
        <button onClick={onNew} className="h-7 rounded bg-bgd-accent px-3 text-[12px] font-semibold text-white" title="Alt+A">+ Alarm ekle</button>
        <button onClick={onTelegram} className="h-7 rounded border border-bgd-border px-2 text-[12px] text-bgd-muted hover:text-bgd-text">Telegram</button>
      </div>
      {state.error && <p role="alert" className="border-b border-bgd-border px-3 py-2 text-bgd-down">{state.error}</p>}
      {state.loaded && state.alerts.length === 0 && !state.error && <p className="px-3 py-4 text-center text-bgd-muted">Henüz alarm yok. “+ Alarm ekle” ile oluşturun.</p>}
      {mine.length > 0 && <h3 className="bg-bgd-raised px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-bgd-muted">{symbol}</h3>}
      <ul>{mine.map(row)}</ul>
      {others.length > 0 && <h3 className="bg-bgd-raised px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-bgd-muted">Diğer semboller</h3>}
      <ul>{others.map(row)}</ul>
    </div>
  )
}
