// SPDX-License-Identifier: Apache-2.0
import { useMemo, useState } from 'react'
import { tzLabel } from '../services/tz.ts'
import type { AlertsState } from '../alerts/useAlerts.ts'
import type { DeliveryStatus } from '../alerts/types.ts'
import { CONDITION_FORMS } from '../alerts/forms.ts'
import { EMPTY_FILTER, entryChannels, entryStatus, filterHistory, type HistoryFilter } from '../alerts/historyFilter.ts'
import { utc } from './AlertsPanel.tsx'

const TG: Record<DeliveryStatus, { label: string; cls: string }> = {
  sent: { label: 'Telegram ✓', cls: 'text-bgd-up' },
  failed: { label: 'Telegram ✗', cls: 'text-bgd-down' },
  unconfigured: { label: 'Telegram ayarsız', cls: 'text-bgd-warn' },
  disabled: { label: '', cls: 'text-bgd-muted' },
}
const STATUS = { ok: ['Tamam', 'text-bgd-up'], telegram_failed: ['Telegram hatası', 'text-bgd-down'], telegram_unconfigured: ['Telegram ayarsız', 'text-bgd-warn'] } as const
const typeLabel = (t: string) => CONDITION_FORMS.find((f) => f.type === t)?.label ?? (t || '—')
const sel = 'h-6 rounded border border-bgd-border bg-bgd-raised px-1 text-[12px] text-bgd-text'

export function AlertHistory({ state, onError }: { state: AlertsState; onError: (m: string) => void }) {
  const [f, setF] = useState<HistoryFilter>(EMPTY_FILTER)
  const all = state.history
  const rows = useMemo(() => filterHistory(all, f), [all, f])
  const symbols = useMemo(() => [...new Set(all.map((e) => e.symbol))].sort(), [all])
  const types = useMemo(() => [...new Set(all.map((e) => e.condition_type).filter(Boolean))].sort(), [all])
  const set = (p: Partial<HistoryFilter>) => setF((x) => ({ ...x, ...p }))
  const filtered = JSON.stringify(f) !== JSON.stringify(EMPTY_FILTER)
  return (
    <div className="flex h-full flex-col text-xs">
      <div className="flex flex-wrap items-center gap-2 border-b border-bgd-border px-3 py-1">
        <input aria-label="Geçmişte ara" placeholder="Ara (alarm, sembol, koşul…)" value={f.q} onChange={(e) => set({ q: e.target.value })} className={`${sel} w-48`} />
        <select aria-label="Sembol filtresi" value={f.symbol} onChange={(e) => set({ symbol: e.target.value })} className={sel}><option value="">Tüm semboller</option>{symbols.map((s) => <option key={s} value={s}>{s}</option>)}</select>
        <select aria-label="Tür filtresi" value={f.type} onChange={(e) => set({ type: e.target.value })} className={sel}><option value="">Tüm türler</option>{types.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}</select>
        <select aria-label="Durum filtresi" value={f.status} onChange={(e) => set({ status: e.target.value })} className={sel}>
          <option value="">Tüm durumlar</option><option value="ok">Tamam</option><option value="telegram_failed">Telegram hatası</option><option value="telegram_unconfigured">Telegram ayarsız</option></select>
        <select aria-label="Kanal filtresi" value={f.channel} onChange={(e) => set({ channel: e.target.value })} className={sel}>
          <option value="">Tüm kanallar</option><option value="telegram">Telegram</option><option value="desktop">Masaüstü</option><option value="sound">Ses</option></select>
        {filtered && <button className="text-[12px] text-bgd-accent hover:underline" onClick={() => setF(EMPTY_FILTER)}>Filtreyi temizle</button>}
        <span className="ml-auto text-[12px] text-bgd-muted" data-testid="history-count">{filtered ? `${rows.length} / ${all.length}` : all.length} kayıt · zamanlar {tzLabel()}</span>
        <button disabled={all.length === 0} onClick={() => { if (window.confirm('Tüm alarm geçmişi silinsin mi?')) void state.clearHistory().catch((e) => onError(String(e instanceof Error ? e.message : e))) }}
          className="rounded border border-bgd-border px-2 py-0.5 text-[12px] text-bgd-muted hover:text-bgd-down disabled:opacity-40">Geçmişi temizle</button>
      </div>
      {all.length === 0 ? (
        <p className="p-4 text-center text-bgd-muted">Henüz tetiklenen alarm yok.</p>
      ) : rows.length === 0 ? (
        <p className="p-4 text-center text-bgd-muted">Filtreyle eşleşen kayıt yok.</p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full border-collapse">
            <thead className="sticky top-0 bg-bgd-panel text-left text-[11px] uppercase tracking-wide text-bgd-muted">
              <tr><th className="px-3 py-1">Zaman ({tzLabel()})</th><th className="px-2">Alarm</th><th className="px-2">Sembol</th><th className="px-2">Borsa</th><th className="px-2">TF</th>
                <th className="px-2">Tür</th><th className="px-2">Koşul</th><th className="px-2 text-right">Seviye</th><th className="px-2 text-right">Gerçekleşen fiyat</th><th className="px-2">Kanal</th><th className="px-2">Durum</th></tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id} className="border-t border-bgd-border" data-testid="history-row">
                  <td className="whitespace-nowrap px-3 py-1 font-mono">{utc(e.triggered_at)}</td>
                  <td className="px-2">{e.alert_name || '—'}</td>
                  <td className="px-2 font-mono">{e.symbol}</td>
                  <td className="px-2">{e.exchange}</td>
                  <td className="px-2">{e.timeframe}</td>
                  <td className="whitespace-nowrap px-2" title={e.trigger_on === 'bar_close' ? 'Mum kapanışında kontrol' : 'Anlık fiyat'}>{typeLabel(e.condition_type)} · {e.repeat === 'continuous' ? 'sürekli' : 'tek sefer'}{e.trigger_on === 'bar_close' ? ' · mum kapanışı' : ''}</td>
                  <td className="px-2" title={e.message}>{e.condition_text}</td>
                  <td className="px-2 text-right font-mono">{e.trigger_level ?? '—'}</td>
                  <td className="px-2 text-right font-mono">{e.price}</td>
                  <td className="whitespace-nowrap px-2" title={e.telegram_error ?? ''}>
                    {entryChannels(e).map((c) => <span key={c} className={`mr-1 ${c === 'telegram' ? TG[e.telegram].cls : 'text-bgd-muted'}`}>{c === 'telegram' ? TG[e.telegram].label : c === 'desktop' ? 'Masaüstü' : 'Ses'}</span>)}
                    {entryChannels(e).length === 0 && <span className="text-bgd-muted">—</span>}
                  </td>
                  <td className={`whitespace-nowrap px-2 ${STATUS[entryStatus(e)][1]}`} title={e.telegram_error ?? ''}>{STATUS[entryStatus(e)][0]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
