// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react'

const LABEL: Record<BgdUpdateState['status'], string> = {
  idle: 'Henüz denetlenmedi', checking: 'Denetleniyor…', available: 'Yeni sürüm var', current: 'Güncelsiniz', downloading: 'İndiriliyor…',
  downloaded: 'İndirildi — kurmak için yeniden başlatın', error: 'Hata', disabled: 'Kapalı',
}

/** Güncelleme: yalnızca masaüstü uygulamasında. Telemetri yok; indirme/kurulum her zaman kullanıcı onayıyla. */
export function UpdateTab() {
  const api = window.bgd?.updater
  const [s, setS] = useState<BgdUpdateState | null>(null)
  useEffect(() => {
    if (!api) return
    void api.state().then(setS)
    return api.onChange(setS)
  }, [api])
  if (!api) return <div data-testid="update-tab" className="text-bgd-muted">Otomatik güncelleme yalnızca masaüstü (Electron) uygulamasında vardır. Tarayıcıda çalışıyorsanız yeni sürümü elle indirin.</div>
  if (!s) return <div data-testid="update-tab" className="text-bgd-muted">Yükleniyor…</div>
  const busy = s.status === 'checking' || s.status === 'downloading'
  const btn = 'rounded border border-bgd-border px-3 py-1 hover:bg-bgd-raised disabled:opacity-50'
  return (
    <div data-testid="update-tab" className="space-y-3">
      <div>Kurulu sürüm: <b data-testid="update-version">{s.version}</b>{s.repo && <> · Depo: {s.repo}</>}</div>
      <p className="text-bgd-muted">Güncelleme denetimi yalnızca GitHub Releases'a sürüm bilgisi sorar; kullanım verisi gönderilmez. İndirme ve kurulum her zaman sizin onayınızla yapılır.</p>
      {s.disabled && <div data-testid="update-disabled" className="rounded border border-bgd-border p-2 text-bgd-warn">{s.disabled}</div>}
      <label className="flex items-center justify-between gap-3">Kanal
        <select aria-label="Güncelleme kanalı" value={s.prefs.channel} disabled={!!s.disabled} onChange={(e) => void api.setPrefs({ ...s.prefs, channel: e.target.value as 'stable' | 'beta' })} className="rounded border border-bgd-border bg-bgd-bg px-1 py-0.5">
          <option value="stable">Kararlı</option><option value="beta">Beta (ön sürümler)</option>
        </select></label>
      <label className="flex items-center gap-2"><input type="checkbox" aria-label="Açılışta denetle" checked={s.prefs.checkOnStart} disabled={!!s.disabled} onChange={(e) => void api.setPrefs({ ...s.prefs, checkOnStart: e.target.checked })} /> Açılışta güncellemeyi denetle (yalnızca sürüm sorgusu)</label>
      <div data-testid="update-status" role="status">Durum: <b>{LABEL[s.status]}</b>{s.status === 'downloading' ? ` %${s.progress}` : ''}{s.available ? ` — ${s.available.version}` : ''}{s.error ? ` — ${s.error}` : ''}</div>
      {s.available?.notes && <pre className="max-h-32 overflow-auto whitespace-pre-wrap rounded border border-bgd-border p-2 text-bgd-muted">{s.available.notes}</pre>}
      <div className="flex gap-2">
        <button className={btn} data-testid="update-check" disabled={busy || !!s.disabled} onClick={() => void api.check()}>Güncellemeleri denetle</button>
        <button className={btn} data-testid="update-download" disabled={s.status !== 'available'} onClick={() => void api.download()}>İndir</button>
        <button className={btn} data-testid="update-install" disabled={s.status !== 'downloaded'} onClick={() => void api.install()}>Yeniden başlat ve kur</button>
      </div>
    </div>
  )
}
