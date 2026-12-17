// SPDX-License-Identifier: Apache-2.0
// Electron'da window.prompt() desteklenmez (null döner). Uygulama içi metin girişi: askText() bir söz (Promise) döndürür.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

interface Req { title: string; label?: string; initial: string; resolve: (v: string | null) => void }
let current: Req | null = null
let version = 0
const listeners = new Set<() => void>()
const emit = () => { version++; listeners.forEach((l) => l()) }

/** Kullanıcıdan bir metin ister. İptal/Escape: null. Aynı anda yalnızca bir istek; yenisi eskisini iptal eder. */
export function askText(title: string, initial = '', label?: string): Promise<string | null> {
  current?.resolve(null)
  return new Promise((resolve) => { current = { title, initial, label, resolve }; emit() })
}

export function PromptHost() {
  useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn) } }, () => version)
  const req = current
  const [value, setValue] = useState('')
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (req) { setValue(req.initial); setTimeout(() => ref.current?.select(), 0) } }, [req])
  if (!req) return null
  const done = (v: string | null) => { current = null; emit(); req.resolve(v) }
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40" onMouseDown={(e) => { if (e.target === e.currentTarget) done(null) }}>
      <form role="dialog" aria-label={req.title} className="w-[340px] rounded-lg border border-bgd-border bg-bgd-panel p-4 shadow-2xl"
        onSubmit={(e) => { e.preventDefault(); done(value) }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null) } }}>
        <h2 className="mb-2 text-sm font-semibold text-bgd-text">{req.title}</h2>
        {req.label && <p className="mb-2 text-[12px] text-bgd-muted">{req.label}</p>}
        <input ref={ref} autoFocus value={value} onChange={(e) => setValue(e.target.value)} maxLength={60} aria-label={req.title}
          className="h-8 w-full rounded border border-bgd-border bg-bgd-raised px-2 text-xs text-bgd-text outline-none focus:border-bgd-accent" />
        <div className="mt-3 flex justify-end gap-2 text-xs">
          <button type="button" onClick={() => done(null)} className="h-7 rounded border border-bgd-border px-3 text-bgd-muted hover:text-bgd-text">İptal</button>
          <button type="submit" className="h-7 rounded bg-bgd-accent px-3 font-medium text-bgd-bg hover:opacity-90">Tamam</button>
        </div>
      </form>
    </div>
  )
}
