// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState } from 'react'
import { Bell, BellRing } from 'lucide-react'
import { useNotifications } from '../services/notifications.ts'
import { utc } from './AlertsPanel.tsx'

/** Başlık çubuğundaki bildirim merkezi: tetiklenen alarmlar ve sistem olayları. */
export function NotificationCenter({ onOpenAll }: { onOpenAll: () => void }) {
  const { items, unread, store } = useNotifications()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('mousedown', down); window.addEventListener('keydown', key)
    return () => { window.removeEventListener('mousedown', down); window.removeEventListener('keydown', key) }
  }, [open])
  return (
    <div ref={ref} className="no-drag relative">
      <button aria-label={`Bildirim merkezi${unread ? `, ${unread} okunmamış` : ''}`} title="Bildirimler"
        onClick={() => { setOpen((o) => !o); if (!open) window.setTimeout(() => store.markAllRead(), 1200) }}
        className="relative flex h-7 w-7 items-center justify-center rounded text-bgd-muted hover:bg-bgd-raised hover:text-bgd-text">
        {unread ? <BellRing size={15} className="text-bgd-accent" /> : <Bell size={15} />}
        {unread > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-[14px] rounded-full bg-bgd-down px-1 text-center text-[11px] font-bold leading-[14px] text-white">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div role="dialog" aria-label="Bildirimler" className="absolute right-0 top-full z-50 mt-1 w-80 rounded border border-bgd-border bg-bgd-menu shadow-xl">
          <div className="flex items-center justify-between border-b border-bgd-border px-3 py-2 text-xs">
            <span className="font-semibold text-bgd-text">Bildirimler</span>
            <span className="flex gap-3 text-bgd-muted">
              <button className="hover:text-bgd-text" onClick={() => { setOpen(false); onOpenAll() }}>Tümü</button>
              <button className="hover:text-bgd-down" disabled={items.length === 0} onClick={() => store.clear()}>Temizle</button>
            </span>
          </div>
          <ul className="max-h-80 overflow-auto">
            {items.length === 0 && <li className="px-3 py-6 text-center text-xs text-bgd-muted">Bildirim yok</li>}
            {items.slice(0, 20).map((n) => (
              <li key={n.id} className={`border-b border-bgd-border px-3 py-2 text-xs ${n.read ? '' : 'bg-bgd-raised/60'}`}>
                <div className="flex justify-between gap-2"><span className="truncate font-medium text-bgd-text">{n.kind === 'alert' ? '🔔 ' : ''}{n.title}</span><span className="shrink-0 font-mono text-[11px] text-bgd-muted">{utc(n.ts).slice(5, 16)}</span></div>
                <div className="mt-0.5 text-bgd-muted">{n.body}</div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
