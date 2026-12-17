// SPDX-License-Identifier: Apache-2.0
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronRight } from 'lucide-react'

export type CtxItem =
  | { type?: 'item'; label: string; shortcut?: string; checked?: boolean; disabled?: boolean; danger?: boolean; icon?: ReactNode; onClick?: () => void; children?: CtxItem[] }
  | { type: 'sep' }
  | { type: 'header'; label: string }

import { MARGIN, clampPosition } from './menuPos.ts'

function Panel({ x, y, items, onClose, sub }: { x: number; y: number; items: CtxItem[]; onClose: () => void; sub?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })
  const [open, setOpen] = useState<number | null>(null)
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    if (sub) {
      // alt menü: sağa sığmazsa tetikleyicinin soluna (x = tetikleyici sağ kenarı; sol kenar için genişlik düşülür)
      const left = x + r.width + MARGIN > window.innerWidth ? Math.max(MARGIN, x - r.width - (ref.current?.parentElement?.getBoundingClientRect().width ?? 0)) : x
      setPos({ left, top: Math.min(y, Math.max(MARGIN, window.innerHeight - r.height - MARGIN)) })
    } else setPos(clampPosition(x, y, r.width, r.height, window.innerWidth, window.innerHeight))
  }, [x, y, sub, items])
  return (
    <div ref={ref} role="menu" data-testid={sub ? 'ctx-sub' : 'ctx-menu'} style={{ left: pos.left, top: pos.top }} onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[80] min-w-[210px] max-w-[300px] rounded-md border border-bgd-border bg-bgd-menu py-1 text-xs shadow-2xl">
      {items.map((it, i) => {
        if (it.type === 'sep') return <div key={i} role="separator" className="my-1 h-px bg-bgd-border" />
        if (it.type === 'header') return <div key={i} className="px-3 pb-0.5 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-bgd-muted">{it.label}</div>
        const has = !!it.children?.length
        return (
          <div key={i} className="relative" onMouseEnter={() => setOpen(has ? i : null)}>
            <button role="menuitem" disabled={it.disabled} aria-haspopup={has || undefined}
              onClick={() => { if (has) setOpen(i); else { onClose(); it.onClick?.() } }}
              className={`flex w-full items-center gap-2 px-3 py-1.5 text-left enabled:hover:bg-bgd-raised disabled:cursor-not-allowed disabled:opacity-40 ${it.danger ? 'text-bgd-down' : 'text-bgd-text'}`}>
              <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center text-bgd-muted">{it.checked ? <Check size={12} /> : it.icon}</span>
              <span className="flex-1 truncate">{it.label}</span>
              {it.shortcut && <span className="font-mono text-[11px] text-bgd-muted">{it.shortcut}</span>}
              {has && <ChevronRight size={12} className="text-bgd-muted" />}
            </button>
            {has && open === i && ref.current && (
              <SubAnchor parent={ref.current} index={i}>
                {(sx, sy) => <Panel x={sx} y={sy} items={it.children!} onClose={onClose} sub />}
              </SubAnchor>)}
          </div>)
      })}
    </div>
  )
}

/** Alt menü, tetikleyici satırın sağ kenarında açılır. */
function SubAnchor({ parent, index, children }: { parent: HTMLElement; index: number; children: (x: number, y: number) => ReactNode }) {
  const row = parent.children[index] as HTMLElement | undefined
  const r = row?.getBoundingClientRect()
  const p = parent.getBoundingClientRect()
  if (!r) return null
  return <>{children(p.right - 2, r.top - 4)}</>
}

/** Özel sağ tık menüsü: imleç konumunda açılır, ekran dışına taşmaz; Escape, dışarı tıklama, kaydırma ve yeniden boyutlandırmada kapanır. */
export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: CtxItem[]; onClose: () => void }) {
  useEffect(() => {
    const down = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('[data-testid^="ctx-"]')) onClose() }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('mousedown', down, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', onClose)
    window.addEventListener('resize', onClose)
    window.addEventListener('wheel', onClose, { passive: true })
    return () => {
      window.removeEventListener('mousedown', down, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', onClose)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('wheel', onClose)
    }
  }, [onClose])
  return <Panel x={x} y={y} items={items} onClose={onClose} />
}
