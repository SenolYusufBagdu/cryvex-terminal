// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react'
import { DEFAULT_NOTIFY, SOUNDS, loadNotify, playSound, saveNotify, type NotifyPrefs, type SoundId } from '../alerts/notify.ts'
import { ensureNotificationPermission, showDesktopNotification } from '../alerts/useAlerts.ts'

const permText = (p: string) => (p === 'granted' ? 'izin verildi' : p === 'denied' ? 'izin reddedildi (işletim sistemi/uygulama ayarlarından açın)' : p === 'unsupported' ? 'bu ortamda desteklenmiyor' : 'henüz izin istenmedi')

export function NotifySettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [p, setP] = useState<NotifyPrefs>(DEFAULT_NOTIFY)
  const [perm, setPerm] = useState('default')
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => {
    if (!open) return
    setP(loadNotify()); setMsg(null)
    setPerm(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission)
  }, [open])   // yalnızca açılışta başlat: üst bileşen yeniden çizilince mesaj/tercih sıfırlanmasın
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open])
  if (!open) return null
  const upd = (patch: Partial<NotifyPrefs>) => { const n = { ...p, ...patch }; setP(n); saveNotify(n) }
  const btn = 'h-7 rounded border border-bgd-border px-2 text-[11px] text-bgd-text hover:border-bgd-accent'
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 py-10" onMouseDown={onClose}>
      <div role="dialog" aria-label="Bildirim ayarları" className="w-[460px] max-w-[95vw] rounded border border-bgd-border bg-bgd-panel text-xs text-bgd-text shadow-xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="border-b border-bgd-border px-4 py-2.5 text-sm font-semibold">Bildirim ayarları</div>
        <div className="space-y-3 p-4">
          <p className="text-bgd-muted">Genel tercihler bu bilgisayarda saklanır. Bir alarm bildirim vermek için hem burada hem alarmın kendi ayarında ilgili kanalın açık olması gerekir. Telegram ayrıdır (Dosya → Telegram ayarları). Uygulama açıkken (arka planda/küçültülmüşken de) bildirimler çalışır; uygulama kapalıyken alarm kontrolü yapılmaz.</p>
          <section className="space-y-2" aria-label="Masaüstü">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={p.desktop} onChange={(e) => upd({ desktop: e.target.checked })} /> Masaüstü bildirimleri</label>
            <div className="flex items-center gap-2 text-bgd-muted">Durum: <span data-testid="perm">{permText(perm)}</span>
              <button className={btn} onClick={() => void (async () => {
                const r = await ensureNotificationPermission(); setPerm(r)
                const ok = r === 'granted' && showDesktopNotification('CRYVEX TERMINAL', 'Masaüstü bildirimi deneme')
                setMsg(ok ? 'Deneme bildirimi gönderildi.' : `Bildirim gösterilemedi (${permText(r)}).`)
              })()}>Masaüstü bildirimini dene</button></div>
          </section>
          <section className="space-y-2" aria-label="Ses">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={p.sound} onChange={(e) => upd({ sound: e.target.checked })} /> Sesli bildirim</label>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Alarm sesi" value={p.soundId} onChange={(e) => upd({ soundId: e.target.value as SoundId })} className="h-7 rounded border border-bgd-border bg-bgd-raised px-1">
                {SOUNDS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
              <label className="flex items-center gap-1.5">Ses düzeyi
                <input aria-label="Ses düzeyi" type="range" min={0} max={1} step={0.05} value={p.volume} onChange={(e) => upd({ volume: Number(e.target.value) })} /></label>
              <button className={btn} onClick={() => setMsg(playSound(p.soundId, p.volume) ? 'Ses çalındı.' : 'Bu ortamda ses çalınamadı.')}>Sesi dene</button>
            </div>
          </section>
          {msg && <div role="status" className="text-bgd-muted">{msg}</div>}
          <div className="flex justify-end"><button className={btn} onClick={onClose}>Kapat</button></div>
        </div>
      </div>
    </div>
  )
}
