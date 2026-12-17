// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react'
import { ACTIONS, ALIASES, RESERVED, comboFromEvent, useShortcutMap } from '../shortcuts/shortcuts.ts'

export function ShortcutsTab() {
  const { map, store } = useShortcutMap()
  const [rec, setRec] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ id: string; text: string } | null>(null)

  useEffect(() => {
    if (!rec) return
    const k = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation()
      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey) { setRec(null); return }
      const c = comboFromEvent(e)
      if (!c) return
      const err = store.set(rec, c)
      setMsg(err ? { id: rec, text: err } : null)
      if (!err) setRec(null)
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [rec, store])

  const row = (a: (typeof ACTIONS)[number]) => (
    <tr key={a.id} className="border-t border-bgd-border/60">
      <td className="py-1.5 pr-3 text-bgd-text">{a.label}{ALIASES[a.id] && <span className="ml-1 text-[11px] text-bgd-muted">(+ {ALIASES[a.id].join(', ')})</span>}</td>
      <td className="py-1.5 pr-2">
        <button data-testid={`sc-${a.id}`} onClick={() => { setMsg(null); setRec(rec === a.id ? null : a.id) }}
          className={`h-6 min-w-[96px] rounded border px-2 font-mono text-[12px] ${rec === a.id ? 'border-bgd-accent text-bgd-accent' : 'border-bgd-border text-bgd-text hover:border-bgd-muted'}`}>
          {rec === a.id ? 'Tuşa basın…' : map[a.id]}</button>
      </td>
      <td className="py-1.5 text-right"><button onClick={() => { const e = store.reset(a.id); setMsg(e ? { id: a.id, text: e } : null) }} disabled={map[a.id] === a.def} className="text-[12px] text-bgd-muted hover:text-bgd-text disabled:opacity-30">Varsayılan</button></td>
    </tr>
  )
  return (
    <div>
      <h3 className="mb-2 font-semibold text-bgd-text">Klavye kısayolları</h3>
      <p className="mb-2 text-[12px] text-bgd-muted">Bir kısayola tıklayın ve yeni tuş birleşimine basın (Esc: vazgeç). Kısayollar metin kutusu, arama ve seçim alanlarında çalışmaz.</p>
      {msg && <p role="alert" className="mb-2 rounded border border-bgd-down px-2 py-1 text-bgd-down">{msg.text}</p>}
      <h4 className="mb-1 mt-3 text-[11px] font-semibold uppercase tracking-wide text-bgd-muted">Grafik</h4>
      <table className="w-full"><tbody>{ACTIONS.filter((a) => a.scope === 'chart').map(row)}</tbody></table>
      <h4 className="mb-1 mt-3 text-[11px] font-semibold uppercase tracking-wide text-bgd-muted">Uygulama</h4>
      <table className="w-full"><tbody>{ACTIONS.filter((a) => a.scope === 'app').map(row)}</tbody></table>
      <div className="mt-3 flex items-center justify-between">
        <p className="text-[12px] leading-snug text-bgd-muted" title={RESERVED.join(', ')}>Tarayıcı/Electron/sistem tarafından kullanılan birleşimler (Ctrl+W, Ctrl+R, F5, F11, F12, Ctrl+Shift+I, Ctrl+1…9 vb.) atanamaz.</p>
        <button onClick={() => { store.resetAll(); setMsg(null) }} className="shrink-0 rounded border border-bgd-border px-2 py-1 text-bgd-text hover:border-bgd-accent">Tümünü sıfırla</button>
      </div>
    </div>
  )
}
