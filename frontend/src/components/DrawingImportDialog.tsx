// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react'
import type { DrawingsStore, ImportPreview } from '../drawings/store.ts'

/** İçe aktarma önizlemesi: kapsam (borsa|sembol) başına yeni / yinelenen kimlik / geçersiz sayıları; birleştir veya değiştir seçimi. */
export function DrawingImportDialog({ store, text, preview, onClose, onDone }: {
  store: DrawingsStore; text: string; preview: ImportPreview; onClose: () => void; onDone: (msg: string) => void
}) {
  const [picked, setPicked] = useState<string[]>(() => preview.scopes.filter((s) => s.fresh + s.duplicates > 0).map((s) => s.scope))
  const [mode, setMode] = useState<'merge' | 'replace'>('merge')
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [onClose])
  const totals = preview.scopes.filter((s) => picked.includes(s.scope)).reduce((a, s) => ({ fresh: a.fresh + s.fresh, dup: a.dup + s.duplicates, bad: a.bad + s.invalid }), { fresh: 0, dup: 0, bad: 0 })
  const go = () => {
    try {
      const r = store.importSelected(text, mode, picked)
      onDone(mode === 'merge'
        ? `${r.added} çizim eklendi${totals.dup ? `, ${totals.dup} yinelenen kimlik atlandı` : ''}${r.skipped ? `, ${r.skipped} geçersiz kayıt atlandı` : ''}.`
        : `${r.added} çizim yüklendi, ${r.replaced} mevcut çizim değiştirildi${r.skipped ? `, ${r.skipped} geçersiz kayıt atlandı` : ''}. (Geri al: Ctrl+Z)`)
    } catch (e) { onDone(`İçe aktarma başarısız: ${e instanceof Error ? e.message : String(e)}`) }
    onClose()
  }
  const btn = 'h-8 rounded border border-bgd-border px-3 text-xs text-bgd-text hover:border-bgd-accent disabled:opacity-50'
  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-black/50 py-10" onMouseDown={onClose}>
      <div role="dialog" aria-label="Çizimleri içe aktar" className="w-[520px] max-w-[95vw] rounded border border-bgd-border bg-bgd-panel text-xs text-bgd-text shadow-xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="border-b border-bgd-border px-4 py-2.5 text-sm font-semibold">Çizimleri içe aktar — önizleme</div>
        <div className="space-y-3 p-4">
          <p className="text-bgd-muted">Dosya doğrulandı; henüz hiçbir şey değiştirilmedi. İçe aktarılacak sembolleri seçin.</p>
          <table className="w-full" aria-label="Önizleme">
            <thead><tr className="text-left text-bgd-muted"><th className="w-6" /><th>Borsa | Sembol</th><th>Yeni</th><th>Yinelenen ID</th><th>Geçersiz</th></tr></thead>
            <tbody>{preview.scopes.map((s) => (
              <tr key={s.scope} data-scope={s.scope} className="border-t border-bgd-border">
                <td><input type="checkbox" aria-label={`Seç: ${s.scope}`} checked={picked.includes(s.scope)} disabled={s.fresh + s.duplicates === 0}
                  onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.scope] : p.filter((x) => x !== s.scope)))} /></td>
                <td className="font-mono">{s.scope} {s.current ? <span className="text-bgd-accent">(açık grafik)</span> : <span className="text-bgd-muted">(başka sembol)</span>}</td>
                <td>{s.fresh}</td><td className={s.duplicates ? 'text-bgd-down' : ''}>{s.duplicates}</td><td className={s.invalid ? 'text-bgd-down' : ''}>{s.invalid}</td>
              </tr>))}</tbody>
          </table>
          <fieldset className="space-y-1">
            <label className="flex items-start gap-1.5"><input type="radio" name="imp" checked={mode === 'merge'} onChange={() => setMode('merge')} /><span><b>Birleştir</b> — mevcut çizimler korunur; aynı kimlikli çizimler atlanır.</span></label>
            <label className="flex items-start gap-1.5"><input type="radio" name="imp" checked={mode === 'replace'} onChange={() => setMode('replace')} /><span><b>Değiştir</b> — seçili sembollerin mevcut çizimleri dosyadakilerle değiştirilir.</span></label>
          </fieldset>
          {mode === 'replace' && <p role="alert" className="text-bgd-down">Seçili sembollerdeki mevcut çizimler silinip yerine dosyadakiler konacak (Ctrl+Z ile geri alınabilir).</p>}
          <p className="text-bgd-muted">Toplam: {totals.fresh} yeni{totals.dup ? `, ${totals.dup} yinelenen` : ''}{totals.bad ? `, ${totals.bad} geçersiz (atlanacak)` : ''}.</p>
          <div className="flex justify-end gap-2"><button className={btn} onClick={onClose}>Vazgeç</button><button className={btn} disabled={picked.length === 0} onClick={go}>İçe aktar</button></div>
        </div>
      </div>
    </div>
  )
}
