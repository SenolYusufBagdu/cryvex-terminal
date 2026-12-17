// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useRef, useState } from 'react'
import { moveIndex, rankCommands, type Command } from '../commands/palette.ts'

interface Props {
  open: boolean
  onClose: () => void
  /** Sorguya göre dinamik komutlar (ör. sembol sonuçları) dahil tüm komutlar. */
  getCommands: (query: string) => Command[]
}

export function CommandPalette({ open, onClose, getCommands }: Props) {
  const [q, setQ] = useState('')
  const [sel, setSel] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (open) { setQ(''); setSel(0); window.setTimeout(() => inputRef.current?.focus(), 0) } }, [open])
  const items = useMemo(() => (open ? rankCommands(getCommands(q), q) : []), [open, q, getCommands])
  useEffect(() => { setSel(0) }, [q])
  useEffect(() => { listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }) }, [sel, items])
  if (!open) return null
  const run = (c: Command | undefined) => { if (!c) return; onClose(); window.setTimeout(c.run, 0) }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => moveIndex(s, 1, items.length)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => moveIndex(s, -1, items.length)) }
    else if (e.key === 'Enter') { e.preventDefault(); run(items[sel]) }
    else if (e.key === 'Escape') { e.preventDefault(); onClose() }
  }
  let lastGroup = ''
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/50 pt-[12vh]" onMouseDown={onClose}>
      <div role="dialog" aria-label="Komut paleti" className="w-[560px] max-w-[94vw] overflow-hidden rounded border border-bgd-border bg-bgd-panel text-xs text-bgd-text shadow-xl" onMouseDown={(e) => e.stopPropagation()}>
        <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} aria-label="Komut ara" data-testid="palette-input"
          placeholder="Komut, sembol, zaman dilimi, gösterge, çizim aracı ara…" className="h-10 w-full border-b border-bgd-border bg-transparent px-3 text-sm outline-none" />
        <div ref={listRef} className="max-h-[50vh] overflow-y-auto py-1" role="listbox" data-testid="palette-list">
          {items.length === 0 && <div className="px-3 py-4 text-bgd-muted">Eşleşen komut yok.</div>}
          {items.map((c, i) => {
            const head = !q.trim() && c.group !== lastGroup
            lastGroup = c.group
            return (
              <div key={c.id}>
                {head && <div className="px-3 pb-0.5 pt-2 text-[10px] uppercase tracking-wide text-bgd-muted">{c.group}</div>}
                <div role="option" aria-selected={i === sel} data-active={i === sel} data-testid="palette-item" onMouseMove={() => setSel(i)} onClick={() => run(c)}
                  className={`flex cursor-pointer items-center justify-between px-3 py-1.5 ${i === sel ? 'bg-bgd-raised text-bgd-text' : ''}`}>
                  <span>{q.trim() && <span className="mr-2 text-bgd-muted">{c.group}</span>}{c.title}</span>
                  {c.hint && <span className="text-bgd-muted">{c.hint}</span>}
                </div>
              </div>
            )
          })}
        </div>
        <div className="border-t border-bgd-border px-3 py-1.5 text-[10px] text-bgd-muted">↑↓ gezin · Enter seç · Esc kapat</div>
      </div>
    </div>
  )
}
