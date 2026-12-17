// SPDX-License-Identifier: Apache-2.0
import { useState, useSyncExternalStore } from 'react'
import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, Lock, Settings2, Trash2, Unlock } from 'lucide-react'
import { requestDrawingEdit } from '../drawings/useDrawings.ts'
import { useActiveStore } from '../drawings/activePane.ts'
import { toolDef } from '../drawings/types.ts'
import { conditionMark } from '../alerts/forms.ts'
import type { AlertDto } from '../alerts/types.ts'

export interface ObjectListAlerts {
  /** Bu sembolün fiyat seviyeli alarmları */
  items: { alert: AlertDto; level: number }[]
  fmt: (p: number) => string
  onEdit: (a: AlertDto) => void
  onToggle: (a: AlertDto) => void
  onDelete: (a: AlertDto) => void
}

/** Nesne Listesi: bu sembolün çizimleri (üstteki = en önde). Seçim grafikle iki yönlü senkron (aynı depo). */
export function ObjectList({ alerts }: { alerts?: ObjectListAlerts }) {
  const store = useActiveStore()
  useSyncExternalStore(store.subscribe, store.getVersion)
  const [renaming, setRenaming] = useState<string | null>(null)
  const items = [...store.list()].reverse()
  const ib = 'flex h-5 w-5 items-center justify-center rounded text-bgd-muted hover:bg-bgd-panel hover:text-bgd-text'

  return (
    <div className="flex h-full flex-col text-xs" data-testid="object-list">
      <div className="flex items-center justify-between border-b border-bgd-border px-3 py-1 text-[12px] text-bgd-muted">
        <span>{items.length} nesne · {store.scope || '—'}</span>
        <span className="flex gap-1">
          <button className={ib} title="Tümünü kilitle" aria-label="Tümünü kilitle" disabled={!items.length} onClick={() => store.setLockAll(true)}><Lock size={13} /></button>
          <button className={ib} title="Tüm kilitleri aç" aria-label="Tüm kilitleri aç" disabled={!items.length} onClick={() => store.setLockAll(false)}><Unlock size={13} /></button>
        </span>
      </div>
      <ul className="min-h-0 flex-1 overflow-auto">
        {items.length === 0 && <li className="px-3 py-6 text-center text-bgd-muted">Bu sembolde çizim yok. Soldaki araç çubuğundan bir çizim aracı seçin.</li>}
        {items.map((d, idx) => {
          const sel = store.isSelected(d.id)
          const label = d.name || toolDef(d.tool).name
          return (
            <li key={d.id} data-testid="object-row" aria-selected={sel} onClick={() => store.select(d.id)} onDoubleClick={() => requestDrawingEdit(d.id)}
              className={`group flex cursor-pointer flex-wrap items-center gap-1.5 border-b border-bgd-border/50 px-2 py-1.5 ${sel ? 'bg-bgd-accent/15' : 'hover:bg-bgd-raised'} ${d.hidden ? 'opacity-50' : ''}`}>
              <span className="h-3 w-3 shrink-0 rounded-sm border border-bgd-border" style={{ background: d.style.color }} title={`Renk ${d.style.color}`} />
              <div className="min-w-0 flex-1">
                {renaming === d.id ? (
                  <input autoFocus defaultValue={d.name} maxLength={60} placeholder={toolDef(d.tool).name} onClick={(e) => e.stopPropagation()}
                    className="h-5 w-full rounded border border-bgd-accent bg-bgd-raised px-1 text-xs text-bgd-text outline-none"
                    onBlur={(e) => { store.update(d.id, { name: e.target.value.trim() }); setRenaming(null) }}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null) }} />
                ) : (
                  <div className="truncate font-medium text-bgd-text" onDoubleClick={(e) => { e.stopPropagation(); setRenaming(d.id) }} title="Çift tıkla: yeniden adlandır">{label}</div>
                )}
                <div className="truncate text-[11px] text-bgd-muted">{toolDef(d.tool).name}{d.locked ? ' · kilitli' : ''}</div>
              </div>
              <div className="flex shrink-0 items-center opacity-70 group-hover:opacity-100" onClick={(e) => e.stopPropagation()}>
                <button className={ib} aria-label={d.hidden ? 'Göster' : 'Gizle'} title={d.hidden ? 'Göster' : 'Gizle'} onClick={() => store.update(d.id, { hidden: !d.hidden })}>{d.hidden ? <EyeOff size={13} /> : <Eye size={13} />}</button>
                <button className={ib} aria-label={d.locked ? 'Kilidi aç' : 'Kilitle'} title={d.locked ? 'Kilidi aç' : 'Kilitle'} onClick={() => store.update(d.id, { locked: !d.locked })}>{d.locked ? <Lock size={13} /> : <Unlock size={13} />}</button>
                <button className={ib} aria-label="Ayarlar" title="Nesne ayarları" onClick={() => requestDrawingEdit(d.id)}><Settings2 size={13} /></button>
                <button className={ib} aria-label="Öne al" title="Bir öne al" disabled={idx === 0} onClick={() => store.moveOrder(d.id, 1)}><ArrowUp size={13} /></button>
                <button className={ib} aria-label="Geri al (sıra)" title="Bir arkaya al" disabled={idx === items.length - 1} onClick={() => store.moveOrder(d.id, -1)}><ArrowDown size={13} /></button>
                <button className={ib} aria-label="Çoğalt" title="Çoğalt" onClick={() => store.duplicate(d.id)}><Copy size={13} /></button>
                <button className={`${ib} hover:text-bgd-down`} aria-label="Sil" title="Sil" onClick={() => store.remove(d.id)}><Trash2 size={13} /></button>
              </div>
              {sel && (
                <div className="basis-full pl-5 pt-1" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center gap-2 text-[11px] text-bgd-muted">
                    <input type="color" aria-label="Nesne rengi" value={d.style.color} disabled={d.locked} onChange={(e) => store.update(d.id, { style: { color: e.target.value } })} className="h-5 w-7 border-0 bg-transparent p-0" />
                    <select aria-label="Çizgi kalınlığı" value={d.style.width} disabled={d.locked} onChange={(e) => store.update(d.id, { style: { width: Number(e.target.value) } })} className="h-5 rounded border border-bgd-border bg-bgd-raised px-1 text-bgd-text">{[1, 2, 3, 4, 5].map((w) => <option key={w} value={w}>{w}px</option>)}</select>
                    <select aria-label="Çizgi stili" value={d.style.lineStyle} disabled={d.locked} onChange={(e) => store.update(d.id, { style: { lineStyle: e.target.value as 'solid' | 'dashed' | 'dotted' } })} className="h-5 rounded border border-bgd-border bg-bgd-raised px-1 text-bgd-text"><option value="solid">Düz</option><option value="dashed">Kesikli</option><option value="dotted">Noktalı</option></select>
                  </div>
                </div>)}
            </li>
          )
        })}
        {!!alerts?.items.length && (
          <>
            <li className="border-b border-t border-bgd-border bg-bgd-panel px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-bgd-muted">Fiyat alarmları ({alerts.items.length})</li>
            {alerts.items.map(({ alert: a, level }) => {
              const cm = conditionMark(a.condition)
              return (
                <li key={a.id} data-testid="object-alert-row" className={`group flex items-center gap-1.5 border-b border-bgd-border/50 px-2 py-1.5 ${a.active ? '' : 'opacity-50'}`}>
                  <span>🔔</span>
                  <div className="min-w-0 flex-1"><div className="truncate font-medium text-bgd-text">{a.name || 'Fiyat alarmı'}</div><div className="truncate text-[11px] text-bgd-muted" title={cm.text}>{cm.mark} {alerts.fmt(level)}{a.active ? '' : ' · duraklatıldı'}</div></div>
                  <button className={ib} aria-label="Alarmı düzenle" title="Düzenle" onClick={() => alerts.onEdit(a)}><Settings2 size={13} /></button>
                  <button className={ib} aria-label={a.active ? 'Alarmı duraklat' : 'Alarmı etkinleştir'} title={a.active ? 'Duraklat' : 'Etkinleştir'} onClick={() => alerts.onToggle(a)}>{a.active ? <EyeOff size={13} /> : <Eye size={13} />}</button>
                  <button className={`${ib} hover:text-bgd-down`} aria-label="Alarmı sil" title="Sil" onClick={() => alerts.onDelete(a)}><Trash2 size={13} /></button>
                </li>)
            })}
          </>)}
      </ul>
    </div>
  )
}
