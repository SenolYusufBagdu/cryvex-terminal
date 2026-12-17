// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { catalogEntry, DEFAULT_COLORS, PARAM_LABELS, PARAM_OPTIONS, isVp, type Instance } from '../indicators/catalog.ts'
import type { LegendRow } from '../indicators/renderer.ts'

interface Props {
  items: Instance[]
  rows: LegendRow[]
  onToggle: (uid: string) => void
  onRemove: (uid: string) => void
  onUpdate: (uid: string, patch: Partial<Instance>) => void
}

const fmt = (v: number | null) => (v === null ? '—' : Math.abs(v) >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : v.toPrecision(5).replace(/\.?0+$/, ''))
const iconBtn = 'h-5 w-5 rounded text-[12px] text-bgd-muted hover:bg-bgd-raised hover:text-bgd-text'

function paramText(i: Instance) {
  return Object.entries(i.params).filter(([k]) => !['anchorTime', 'from', 'to'].includes(k)).map(([, v]) => v).join(', ')
}

export function IndicatorLegend({ items, rows, onToggle, onRemove, onUpdate }: Props) {
  const [editing, setEditing] = useState<string | null>(null)
  if (items.length === 0) return null
  const byUid = new Map(rows.map((r) => [r.uid, r]))
  const edit = items.find((i) => i.uid === editing) ?? null
  return (
    <>
      <div className="pointer-events-none absolute left-2 top-10 z-10 flex max-w-[60%] flex-col gap-0.5 text-[12px]">
        {items.map((i) => {
          const row = byUid.get(i.uid)
          return (
            <div key={i.uid} className="pointer-events-auto flex items-center gap-1 rounded bg-bgd-panel/80 px-1.5 py-0.5 text-bgd-text">
              <span className={i.visible ? '' : 'opacity-50'}>{catalogEntry(i.kind).name} {paramText(i) && <span className="text-bgd-muted">({paramText(i)})</span>}</span>
              {i.visible && row?.values.map((v) => <span key={v.id} style={{ color: v.color }}>{fmt(v.value)}</span>)}
              {i.visible && row?.note && <span className="text-bgd-warn" title={row.note}>~yaklaşık</span>}
              <button className={iconBtn} title={i.visible ? 'Gizle' : 'Göster'} aria-label="Göster/gizle" onClick={() => onToggle(i.uid)}>{i.visible ? '👁' : '⊘'}</button>
              <button className={iconBtn} title="Ayarlar" aria-label="Ayarlar" onClick={() => setEditing(i.uid)}>⚙</button>
              <button className={iconBtn} title="Kaldır" aria-label="Kaldır" onClick={() => onRemove(i.uid)}>✕</button>
            </div>
          )
        })}
      </div>
      {edit && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-24" onMouseDown={() => setEditing(null)}>
          <div role="dialog" aria-label="İndikatör ayarları" className="w-[360px] rounded border border-bgd-border bg-bgd-panel p-3 text-xs text-bgd-text shadow-xl" onMouseDown={(e) => e.stopPropagation()}>
            <h3 className="mb-2 text-sm font-semibold">{catalogEntry(edit.kind).name} — Ayarlar</h3>
            {Object.entries(edit.params).filter(([k]) => !(isVp(edit.kind) && (k === 'from' || k === 'to')) && k !== 'anchorTime').map(([k, v]) => (
              <label key={k} className="mb-1.5 flex items-center justify-between gap-2">
                {PARAM_LABELS[k] ?? k}
                {PARAM_OPTIONS[k] ? (
                  <select value={String(v)} onChange={(e) => onUpdate(edit.uid, { params: { ...edit.params, [k]: e.target.value } })} className="h-7 w-40 rounded border border-bgd-border bg-bgd-raised px-1">
                    {PARAM_OPTIONS[k].map(([val, label]) => <option key={val} value={val}>{label}</option>)}
                  </select>
                ) : (
                  <input
                    type="number" step="any" min={0} value={Number(v)}
                    onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n) && n >= 0) onUpdate(edit.uid, { params: { ...edit.params, [k]: n } }) }}
                    className="h-7 w-28 rounded border border-bgd-border bg-bgd-raised px-1"
                  />
                )}
              </label>
            ))}
            <h4 className="mb-1 mt-3 text-[11px] uppercase text-bgd-muted">Renkler</h4>
            <div className="flex flex-wrap gap-3">
              {(edit.kind === 'pavp' ? ['pavpVa', 'pavpOut', 'pavpPoc', 'pavpVah', 'pavpBg'] : isVp(edit.kind) ? ['vpUp', 'vpDown', 'poc', 'va'] : (rows.find((r) => r.uid === edit.uid)?.values.map((v) => v.id) ?? [])).concat(edit.kind === 'ichimoku' ? ['spanA', 'spanB'] : edit.kind === 'wrte' ? ['hot', 'cold'] : []).map((id) => (
                <label key={id} className="flex items-center gap-1">
                  {id}
                  <input type="color" value={edit.colors[id] ?? DEFAULT_COLORS[id] ?? '#2962ff'} onChange={(e) => onUpdate(edit.uid, { colors: { ...edit.colors, [id]: e.target.value } })} className="h-5 w-6 border-0 bg-transparent p-0" />
                </label>
              ))}
            </div>
            <div className="mt-3 flex justify-end"><button onClick={() => setEditing(null)} className="h-7 rounded border border-bgd-border px-3 hover:border-bgd-accent">Tamam</button></div>
          </div>
        </div>
      )}
    </>
  )
}
