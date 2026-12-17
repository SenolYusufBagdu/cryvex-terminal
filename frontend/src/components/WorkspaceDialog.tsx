// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { syncer, workspaceActions } from '../userdata/client.ts'
import { AUTOSAVE_KEY, type WorkspaceRec } from '../userdata/engine.ts'

const readAuto = () => { try { return localStorage.getItem(AUTOSAVE_KEY) !== '0' } catch { return true } }

export function WorkspaceDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [list, setList] = useState<WorkspaceRec[]>([])
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null)
  const [confirmDel, setConfirmDel] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [auto, setAuto] = useState(readAuto)
  const sync = useSyncExternalStore(syncer.subscribe, syncer.getState)
  const activeId = sync.activeId ?? workspaceActions.activeId()

  const load = useCallback(async () => {
    try { setList(await workspaceActions.list()) } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }) }
  }, [])
  useEffect(() => { if (open) { setMsg(null); setConfirmDel(null); setEditing(null); setAuto(readAuto()); void load() } }, [open, load])
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  if (!open) return null

  const run = async (fn: () => Promise<string | void>) => {
    setMsg(null)
    try { const t = await fn(); if (t) setMsg({ ok: true, text: t }); await load() } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) }) }
  }
  const btn = 'h-7 rounded border border-bgd-border px-2 text-[11px] text-bgd-text hover:border-bgd-accent disabled:opacity-50'
  const fmt = (t: number) => new Date(t).toLocaleString('tr-TR', { timeZone: 'UTC' }) + ' UTC'

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 py-10" onMouseDown={onClose}>
      <div role="dialog" aria-label="Çalışma alanları" className="w-[560px] max-w-[95vw] rounded border border-bgd-border bg-bgd-panel shadow-xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="border-b border-bgd-border px-4 py-2.5 text-sm font-semibold text-bgd-text">Çalışma alanları</div>
        <div className="space-y-3 p-4 text-xs text-bgd-text">
          <p className="text-bgd-muted">Bir çalışma alanı; sembol, zaman dilimi, paneller, göstergeler, izleme listeleri, tema ve grafik ayarlarını kaydeder. Çizimler sembole bağlıdır ve tüm çalışma alanlarında ortaktır. Veriler yalnızca bu bilgisayarda saklanır.</p>
          {!sync.online && <div role="alert" className="rounded border border-bgd-down/50 p-2 text-bgd-down">Arka uca ulaşılamıyor; değişiklikler yerelde tutuluyor, bağlantı gelince kaydedilecek. {sync.lastError}</div>}
          <div className="flex gap-2">
            <input aria-label="Yeni çalışma alanı adı" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Yeni çalışma alanı adı (ör. Scalp)"
              className="h-8 flex-1 rounded border border-bgd-border bg-bgd-raised px-2 text-sm outline-none focus:border-bgd-accent" />
            <button className="h-8 rounded border border-bgd-border px-3 text-xs text-bgd-text hover:border-bgd-accent disabled:opacity-50" disabled={!name.trim()}
              onClick={() => void run(async () => { const w = await workspaceActions.create(name.trim()); setName(''); return `"${w.name}" oluşturuldu (mevcut düzen kaydedildi)` })}>Mevcut düzenden oluştur</button>
          </div>
          <ul className="divide-y divide-bgd-border rounded border border-bgd-border" aria-label="Çalışma alanı listesi">
            {list.length === 0 && <li className="p-3 text-bgd-muted">Henüz kayıtlı çalışma alanı yok.</li>}
            {list.map((w) => (
              <li key={w.id} data-ws={w.name} className="space-y-1 p-2">
                <div className="flex items-center gap-2">
                  {editing?.id === w.id ? (
                    <input autoFocus aria-label="Yeni ad" value={editing.name} maxLength={40} onChange={(e) => setEditing({ id: w.id, name: e.target.value })}
                      onKeyDown={(e) => { if (e.key === 'Enter') void run(async () => { await workspaceActions.rename(w.id, editing.name); setEditing(null) }); if (e.key === 'Escape') { e.stopPropagation(); setEditing(null) } }}
                      className="h-7 flex-1 rounded border border-bgd-border bg-bgd-raised px-2 text-sm outline-none focus:border-bgd-accent" />
                  ) : <span className="flex-1 truncate text-sm font-medium">{w.name}</span>}
                  {w.id === activeId && <span className="rounded bg-bgd-accent/20 px-1.5 text-[10px] text-bgd-accent">etkin</span>}
                  {w.is_default && <span className="rounded bg-bgd-raised px-1.5 text-[10px] text-bgd-muted">varsayılan</span>}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button className={btn} disabled={w.id === activeId} onClick={() => void run(async () => { await workspaceActions.switchTo(w.id) })}>Geç</button>
                  <button className={btn} onClick={() => setEditing({ id: w.id, name: w.name })}>Adı değiştir</button>
                  <button className={btn} onClick={() => void run(async () => { const c = await workspaceActions.duplicate(w.id); return `"${c.name}" oluşturuldu` })}>Kopyala</button>
                  <button className={btn} disabled={w.is_default} onClick={() => void run(async () => { await workspaceActions.setDefault(w.id); return `"${w.name}" varsayılan yapıldı` })}>Varsayılan yap</button>
                  {confirmDel === w.id ? (
                    <span className="flex items-center gap-1.5 text-bgd-down">"{w.name}" silinsin mi?
                      <button className={btn + ' !border-bgd-down text-bgd-down'} onClick={() => void run(async () => { await workspaceActions.remove(w.id); setConfirmDel(null); return 'Silindi' })}>Evet, sil</button>
                      <button className={btn} onClick={() => setConfirmDel(null)}>Vazgeç</button></span>
                  ) : <button className={btn} onClick={() => setConfirmDel(w.id)}>Sil</button>}
                  <span className="ml-auto text-[10px] text-bgd-muted">güncellendi {fmt(w.updated)}</span>
                </div>
              </li>))}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={auto} onChange={(e) => { setAuto(e.target.checked); try { localStorage.setItem(AUTOSAVE_KEY, e.target.checked ? '1' : '0') } catch { /* depolama yok */ } }} />
              Etkin çalışma alanını otomatik kaydet</label>
            <button className={btn} disabled={!activeId} onClick={() => void run(async () => { const w = await workspaceActions.saveActive(); return w ? `"${w.name}" kaydedildi` : 'Etkin çalışma alanı yok' })}>Şimdi kaydet</button>
            <span className="text-bgd-muted">{sync.lastSyncAt ? `Son eşitleme: ${new Date(sync.lastSyncAt).toLocaleTimeString('tr-TR')}` : ''}</span>
          </div>
          {msg && <div role="status" className={msg.ok ? 'text-bgd-up' : 'text-bgd-down'}>{msg.text}</div>}
          <div className="flex justify-end"><button className={btn} onClick={onClose}>Kapat</button></div>
        </div>
      </div>
    </div>
  )
}
