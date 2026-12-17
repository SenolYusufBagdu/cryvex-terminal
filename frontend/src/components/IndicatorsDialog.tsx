// SPDX-License-Identifier: Apache-2.0
import { useEffect, useMemo, useState } from 'react'
import { CATALOG, type InstanceKind } from '../indicators/catalog.ts'

interface Props {
  open: boolean
  onClose: () => void
  onAdd: (kind: InstanceKind) => void
}

export function IndicatorsDialog({ open, onClose, onAdd }: Props) {
  const [q, setQ] = useState('')
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  const groups = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase('tr')
    const m = new Map<string, typeof CATALOG>()
    for (const e of CATALOG) {
      if (needle && !`${e.name} ${e.description}`.toLocaleLowerCase('tr').includes(needle)) continue
      m.set(e.category, [...(m.get(e.category) ?? []), e])
    }
    return [...m.entries()]
  }, [q])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-16" onMouseDown={onClose}>
      <div role="dialog" aria-label="İndikatörler" className="flex max-h-[70vh] w-[520px] flex-col rounded border border-bgd-border bg-bgd-panel shadow-xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-bgd-border p-3">
          <input
            autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="İndikatör ara…" aria-label="İndikatör ara"
            className="h-8 flex-1 rounded border border-bgd-border bg-bgd-raised px-2 text-sm text-bgd-text outline-none focus:border-bgd-accent"
          />
          <button onClick={onClose} className="h-8 rounded border border-bgd-border px-2 text-xs text-bgd-muted hover:text-bgd-text">Kapat</button>
        </div>
        <div className="overflow-y-auto p-2">
          {groups.length === 0 && <p className="p-3 text-xs text-bgd-muted">Eşleşen indikatör yok.</p>}
          {groups.map(([cat, list]) => (
            <section key={cat} className="mb-2">
              <h3 className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wide text-bgd-muted">{cat}</h3>
              {list.map((e) => (
                <button
                  key={e.kind}
                  onClick={() => { onAdd(e.kind); onClose() }}
                  className="flex w-full flex-col items-start rounded px-2 py-1.5 text-left hover:bg-bgd-raised"
                >
                  <span className="text-sm text-bgd-text">{e.name}{e.placement ? <span className="ml-2 text-[11px] text-bgd-accent">grafikte nokta seç</span> : null}</span>
                  <span className="text-[12px] text-bgd-muted">{e.description}</span>
                </button>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
