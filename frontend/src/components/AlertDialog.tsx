// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useState } from 'react'
import { buildParams, CONDITION_FORMS, defaultParams, formFor, GROUPS, timeframeAllowed } from '../alerts/forms.ts'
import { ensureNotificationPermission } from '../alerts/useAlerts.ts'
import type { AlertDto, AlertInput } from '../alerts/types.ts'
import { TIMEFRAMES } from '../services/constants.ts'
import type { ExchangeId } from '../services/types.ts'

interface Props {
  open: boolean
  /** Düzenlenen alarm; null ise yeni alarm */
  editing: AlertDto | null
  exchange: ExchangeId
  exchangeLabel: string
  symbol: string
  timeframe: string
  lastPrice: number | null
  /** Grafik sağ tık menüsünden: seviye önceden doldurulur (yeni alarm) */
  preset?: { price: number; condition: 'price_above' | 'price_below' } | null
  onClose: () => void
  onSave: (a: AlertInput, id: string | null) => Promise<void>
}

const BAR_CLOSE_OK = ['price_above', 'price_below', 'price_touch']
const COOLDOWNS: [number, string][] = [[0, 'Her temasta (en az 5 sn arayla)'], [60, '1 dk'], [300, '5 dk'], [900, '15 dk'], [3600, '1 saat'], [14400, '4 saat'], [86400, '1 gün']]

const inputCls = 'h-8 w-full rounded border border-bgd-border bg-bgd-raised px-2 text-sm text-bgd-text outline-none focus:border-bgd-accent'

export function AlertDialog({ open, editing, exchange, exchangeLabel, symbol, timeframe, lastPrice, preset, onClose, onSave }: Props) {
  const [condition, setCondition] = useState('price_above')
  const [raw, setRaw] = useState<Record<string, number | string>>({})
  const [tf, setTf] = useState(timeframe)
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [repeat, setRepeat] = useState<'once' | 'continuous'>('once')
  const [cooldown, setCooldown] = useState(300)
  const [customCd, setCustomCd] = useState(false)
  const [snd, setSnd] = useState(true)
  const [triggerOn, setTriggerOn] = useState<'tick' | 'bar_close'>('tick')
  const [tg, setTg] = useState(true)
  const [desk, setDesk] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Her açılışta formu başlat (düzenleme: mevcut değerler, yeni: seçili sembol/zaman dilimi/son fiyat)
  useEffect(() => {
    if (!open) return
    setErr(null)
    setBusy(false)
    if (editing) {
      setCondition(editing.condition)
      setRaw({ ...defaultParams(editing.condition), ...editing.params })
      setTf(editing.timeframe)
      setName(editing.name)
      setNote(editing.note)
      setRepeat(editing.repeat)
      setCooldown(editing.cooldown_sec)
      setCustomCd(!COOLDOWNS.some(([v]) => v === editing.cooldown_sec))
      setSnd(editing.notify_sound)
      setTriggerOn(editing.trigger_on)
      setTg(editing.notify_telegram)
      setDesk(editing.notify_desktop)
    } else {
      const c0 = preset?.condition ?? 'price_above'
      setCondition(c0)
      setRaw(preset ? { ...defaultParams(c0, lastPrice), level: preset.price } : defaultParams(c0, lastPrice))
      setTf(timeframe); setCustomCd(false); setSnd(true); setTriggerOn('tick')
      setName('')
      setNote('')
      setRepeat('once')
      setCooldown(300)
      setTg(true)
      setDesk(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing])

  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])

  const form = useMemo(() => formFor(condition), [condition])
  if (!open) return null
  const sym = editing?.symbol ?? symbol
  const ex = editing?.exchange ?? exchange
  const tfOk = timeframeAllowed(condition, tf)

  const pickCondition = (c: string) => {
    setCondition(c)
    setRaw(defaultParams(c, lastPrice))
    setErr(null)
    if (!timeframeAllowed(c, tf)) setTf('1D')
    setCooldown(formFor(c).kind === 'bar' ? 0 : 300)
  }

  const submit = async () => {
    setErr(null)
    const built = buildParams(condition, raw)
    if ('error' in built) return setErr(built.error)
    if (!tfOk) return setErr(`${form.label} koşulu ${tf} zaman diliminde desteklenmiyor`)
    if (!tg && !desk && !snd) return setErr('En az bir bildirim yolu seçin')
    setBusy(true)
    try {
      if (desk) await ensureNotificationPermission()
      await onSave({
        name: name.trim(), exchange: ex, symbol: sym, timeframe: tf, condition, params: built.params, repeat,
        cooldown_sec: cooldown, notify_telegram: tg, notify_desktop: desk, notify_sound: snd,
        trigger_on: BAR_CLOSE_OK.includes(condition) ? triggerOn : 'tick', active: editing?.active ?? true, note: note.trim(),
      }, editing?.id ?? null)
      onClose()
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 py-10" onMouseDown={onClose}>
      <div role="dialog" aria-label={editing ? 'Alarmı düzenle' : 'Yeni alarm'} className="w-[480px] max-w-[95vw] rounded border border-bgd-border bg-bgd-panel shadow-xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-bgd-border px-4 py-2.5">
          <h3 className="text-sm font-semibold text-bgd-text">{editing ? 'Alarmı düzenle' : 'Yeni alarm'}</h3>
          <span className="font-mono text-xs text-bgd-muted">{exchangeLabel} · {sym}</span>
        </div>
        <div className="space-y-3 p-4 text-xs">
          <label className="block">
            <span className="mb-1 block text-bgd-muted">Koşul</span>
            <select aria-label="Koşul" value={condition} onChange={(e) => pickCondition(e.target.value)} className={inputCls}>
              {GROUPS.map((g) => (
                <optgroup key={g} label={g}>
                  {CONDITION_FORMS.filter((c) => c.group === g).map((c) => <option key={c.type} value={c.type}>{c.label}</option>)}
                </optgroup>
              ))}
            </select>
            <span className="mt-1 block text-[12px] leading-snug text-bgd-muted">{form.hint}</span>
          </label>

          <label className="block">
            <span className="mb-1 block text-bgd-muted">Zaman dilimi {form.kind === 'tick' && form.type !== 'vp_level' ? '(fiyat alarmında hesabı etkilemez)' : ''}</span>
            <select aria-label="Zaman dilimi" value={tf} onChange={(e) => setTf(e.target.value)} className={inputCls}>
              {TIMEFRAMES.filter((t) => timeframeAllowed(condition, t)).map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-3">
            {form.fields.filter((f) => !f.showIf || raw[f.showIf.key] === f.showIf.equals).map((f) => (
              <label key={f.key} className="block">
                <span className="mb-1 block text-bgd-muted">{f.label}</span>
                {f.kind === 'select' ? (
                  <select aria-label={f.label} value={String(raw[f.key] ?? f.def)} onChange={(e) => setRaw((r) => ({ ...r, [f.key]: e.target.value }))} className={inputCls}>
                    {f.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                ) : (
                  <input aria-label={f.label} type="number" inputMode="decimal" step={f.step} min={f.min} max={f.max} value={raw[f.key] ?? ''}
                    onChange={(e) => setRaw((r) => ({ ...r, [f.key]: e.target.value === '' ? '' : Number(e.target.value) }))} className={inputCls} />
                )}
              </label>
            ))}
          </div>

          <fieldset className="rounded border border-bgd-border p-3">
            <legend className="px-1 text-bgd-muted">Tekrar</legend>
            <div className="flex gap-4">
              <label className="flex items-center gap-1.5"><input type="radio" name="rep" checked={repeat === 'once'} onChange={() => setRepeat('once')} /> Tek seferlik (tetiklenince kapanır)</label>
              <label className="flex items-center gap-1.5"><input type="radio" name="rep" checked={repeat === 'continuous'} onChange={() => setRepeat('continuous')} /> Sürekli</label>
            </div>
            {repeat === 'continuous' && (
              <label className="mt-2 flex items-center gap-2">
                <span className="text-bgd-muted">İki tetiklenme arası en az</span>
                <select aria-label="Tekrar sıklığı" value={customCd ? -1 : cooldown} onChange={(e) => { const v = Number(e.target.value); if (v === -1) { setCustomCd(true); setCooldown(600) } else { setCustomCd(false); setCooldown(v) } }} className="h-7 rounded border border-bgd-border bg-bgd-raised px-1 text-xs text-bgd-text">
                  {COOLDOWNS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  <option value={-1}>Özel aralık…</option>
                </select>
                {customCd && <><input aria-label="Özel aralık (dakika)" type="number" min={1} max={10080} value={Math.round(cooldown / 60)} onChange={(e) => setCooldown(Math.max(1, Math.min(10080, Number(e.target.value) || 1)) * 60)} className="h-7 w-20 rounded border border-bgd-border bg-bgd-raised px-1 text-xs text-bgd-text" /><span className="text-bgd-muted">dakika</span></>}
              </label>
            )}
            {BAR_CLOSE_OK.includes(condition) && (
              <label className="mt-2 flex items-center gap-2">
                <span className="text-bgd-muted">Kontrol</span>
                <select aria-label="Kontrol zamanı" value={triggerOn} onChange={(e) => setTriggerOn(e.target.value as 'tick' | 'bar_close')} className="h-7 rounded border border-bgd-border bg-bgd-raised px-1 text-xs text-bgd-text">
                  <option value="tick">Anlık fiyata göre</option>
                  <option value="bar_close">Mum kapanışında ({tf} kapanış fiyatına göre)</option>
                </select>
              </label>
            )}
          </fieldset>

          <div className="flex gap-4">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={tg} onChange={(e) => setTg(e.target.checked)} /> Telegram</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={desk} onChange={(e) => setDesk(e.target.checked)} /> Masaüstü bildirimi</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={snd} onChange={(e) => setSnd(e.target.checked)} /> Sesli bildirim</label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block"><span className="mb-1 block text-bgd-muted">Ad (isteğe bağlı)</span><input aria-label="Alarm adı" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} /></label>
            <label className="block"><span className="mb-1 block text-bgd-muted">Not (isteğe bağlı)</span><input aria-label="Alarm notu" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} /></label>
          </div>

          {err && <p role="alert" className="rounded border border-bgd-down px-2 py-1.5 text-bgd-down">{err}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-bgd-border px-4 py-2.5">
          <button onClick={onClose} className="h-8 rounded border border-bgd-border px-3 text-xs text-bgd-muted hover:text-bgd-text">İptal</button>
          <button onClick={() => void submit()} disabled={busy} className="h-8 rounded bg-bgd-accent px-4 text-xs font-semibold text-white disabled:opacity-50">{editing ? 'Kaydet' : 'Alarm oluştur'}</button>
        </div>
      </div>
    </div>
  )
}
