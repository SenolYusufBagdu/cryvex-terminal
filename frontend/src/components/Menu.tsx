// SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check } from 'lucide-react'

export type MenuItem =
  | { type?: 'item'; label: string; shortcut?: string; checked?: boolean; disabled?: boolean; icon?: ReactNode; onClick: () => void }
  | { type: 'sep' }
  | { type: 'header'; label: string }

interface Props {
  /** Tetikleyici düğmenin içeriği */
  trigger: ReactNode
  label: string
  items: MenuItem[]
  align?: 'left' | 'right'
  className?: string
  /** Menü açıkken tetikleyicinin vurgulanması için */
  activeClassName?: string
  width?: number
}

/** Basit, erişilebilir açılır menü: dışarı tıklama ve Escape ile kapanır; ekran dışına taşmaz (sağa hizalama seçeneği). */
export function Menu({ trigger, label, items, align = 'left', className = '', activeClassName = 'bg-bgd-raised text-bgd-text', width = 220 }: Props) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('mousedown', down)
    window.addEventListener('keydown', key)
    return () => { window.removeEventListener('mousedown', down); window.removeEventListener('keydown', key) }
  }, [open])

  return (
    <div ref={ref} className="no-drag relative">
      <button aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className={`${className} ${open ? activeClassName : ''}`}>
        {trigger}
      </button>
      {open && (
        <div role="menu" aria-label={label} style={{ minWidth: width }}
          className={`absolute top-full z-50 mt-1 max-h-[70vh] overflow-auto rounded border border-bgd-border bg-bgd-menu py-1 shadow-xl ${align === 'right' ? 'right-0' : 'left-0'}`}>
          {items.map((it, i) => {
            if (it.type === 'sep') return <div key={i} className="my-1 h-px bg-bgd-border" />
            if (it.type === 'header') return <div key={i} className="px-3 pb-0.5 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-bgd-muted">{it.label}</div>
            return (
              <button key={i} role="menuitem" disabled={it.disabled}
                onClick={() => { setOpen(false); it.onClick() }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-bgd-text hover:bg-bgd-raised disabled:opacity-40 disabled:hover:bg-transparent">
                <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-bgd-accent">{it.checked ? <Check size={13} /> : it.icon}</span>
                <span className="flex-1 truncate">{it.label}</span>
                {it.shortcut && <span className="ml-3 shrink-0 font-mono text-[11px] text-bgd-muted">{it.shortcut}</span>}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
