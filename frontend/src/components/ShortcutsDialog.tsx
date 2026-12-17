// SPDX-License-Identifier: Apache-2.0
import { useEffect } from 'react'
import { X } from 'lucide-react'
import { ACTIONS, useShortcutMap } from '../shortcuts/shortcuts.ts'

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { map } = useShortcutMap()
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div role="dialog" aria-label="Klavye kısayolları" className="max-h-[85vh] w-[400px] overflow-auto rounded-lg border border-bgd-border bg-bgd-panel shadow-2xl">
        <header className="flex h-10 items-center justify-between border-b border-bgd-border px-4"><h2 className="text-sm font-semibold text-bgd-text">Klavye kısayolları</h2><button aria-label="Kapat" onClick={onClose} className="text-bgd-muted hover:text-bgd-text"><X size={16} /></button></header>
        <dl className="divide-y divide-bgd-border text-xs">{ACTIONS.map((a) => <div key={a.id} className="flex justify-between px-4 py-1.5"><dt className="text-bgd-muted">{a.label}</dt><dd className="font-mono text-bgd-text">{map[a.id]}</dd></div>)}</dl>
      </div>
    </div>
  )
}
