// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useState } from 'react'
import { api, type LogsInfo } from '../services/api.ts'
import { BACKEND_HTTP } from '../services/marketSocket.ts'

const fmt = (b: number) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(2)} MB`)

/** Yerel hata günlükleri: boyut/saklama ayarı, elle dışa aktarma, temizleme. Hiçbir şey otomatik gönderilmez. */
export function LogsTab() {
  const [info, setInfo] = useState<LogsInfo | null>(null)
  const [msg, setMsg] = useState('')
  const load = useCallback(() => { api.logsInfo().then(setInfo).catch((e: Error) => setMsg(e.message)) }, [])
  useEffect(load, [load])
  const patch = (p: Partial<LogsInfo['config']>) => { api.logsSettings(p).then((i) => { setInfo(i); setMsg('Kaydedildi') }).catch((e: Error) => setMsg(e.message)) }
  const exportZip = async () => {
    try {
      const res = await fetch(new URL('/api/logs/export', BACKEND_HTTP))
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a'); a.href = url; a.download = `cryvex-logs-${new Date().toISOString().slice(0, 10)}.zip`
      document.body.appendChild(a); a.click(); a.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
      setMsg('Dışa aktarıldı (anahtar/token maskelenmiştir)')
    } catch (e) { setMsg(`Dışa aktarılamadı: ${(e as Error).message}`) }
  }
  if (!info) return <div data-testid="logs-tab" className="text-bgd-muted">{msg || 'Yükleniyor…'}</div>
  const c = info.config
  const num = (k: 'max_mb' | 'backups' | 'retention_days', label: string, unit: string) => (
    <label className="flex items-center justify-between gap-3">{label}
      <span><input type="number" aria-label={label} min={info.limits[k][0]} max={info.limits[k][1]} value={c[k]} onChange={(e) => patch({ [k]: Number(e.target.value) })} className="w-20 rounded border border-bgd-border bg-bgd-bg px-1 py-0.5" /> {unit}</span>
    </label>)
  return (
    <div data-testid="logs-tab" className="space-y-3">
      <p className="text-bgd-muted">{info.note}</p>
      <label className="flex items-center gap-2"><input type="checkbox" aria-label="Yerel günlüğü aç" checked={c.enabled} onChange={(e) => patch({ enabled: e.target.checked })} /> Yerel günlüğü aç</label>
      {num('max_mb', 'Dosya başına en çok boyut', 'MB')}
      {num('backups', 'Saklanan eski dosya sayısı', 'adet')}
      {num('retention_days', 'Saklama süresi', 'gün')}
      <label className="flex items-center justify-between gap-3">Ayrıntı düzeyi
        <select aria-label="Ayrıntı düzeyi" value={c.level} onChange={(e) => patch({ level: e.target.value })} className="rounded border border-bgd-border bg-bgd-bg px-1 py-0.5">
          {['DEBUG', 'INFO', 'WARNING', 'ERROR'].map((l) => <option key={l}>{l}</option>)}
        </select></label>
      <div className="rounded border border-bgd-border p-2">
        <div>Konum: <code data-testid="logs-dir">{info.dir}</code></div>
        <div>Toplam: <b data-testid="logs-total">{fmt(info.total_bytes)}</b> · {info.files.filter((f) => f.name !== 'config.json').length} dosya</div>
      </div>
      <div className="flex gap-2">
        <button data-testid="logs-export" onClick={() => void exportZip()} className="rounded border border-bgd-border px-3 py-1 hover:bg-bgd-raised">Dışa aktar (.zip)</button>
        <button data-testid="logs-clear" onClick={() => { if (window.confirm('Tüm yerel günlükler silinsin mi?')) api.logsClear().then(() => { setMsg('Günlükler silindi'); load() }).catch((e: Error) => setMsg(e.message)) }} className="rounded border border-bgd-border px-3 py-1 hover:bg-bgd-raised">Günlükleri temizle</button>
        <button onClick={load} className="rounded border border-bgd-border px-3 py-1 hover:bg-bgd-raised">Yenile</button>
      </div>
      <div role="status" data-testid="logs-msg" className="text-bgd-muted">{msg}</div>
    </div>
  )
}
