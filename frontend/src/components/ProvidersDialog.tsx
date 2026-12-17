// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useState } from 'react'
import { api } from '../services/api.ts'
import type { ProviderInfo, ProviderTest } from '../services/types.ts'

const btn = 'h-8 rounded border border-bgd-border px-3 text-xs text-bgd-text hover:border-bgd-accent disabled:opacity-50'
const inp = 'h-8 w-full rounded border border-bgd-border bg-bgd-raised px-2 font-mono text-sm outline-none focus:border-bgd-accent'

/** FX veri sağlayıcıları: kendi hesabınızla, bu bilgisayardan bağlanın. Anahtarlar yalnızca yerelde saklanır; geri okunmaz. */
export function ProvidersDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [list, setList] = useState<ProviderInfo[] | null>(null)
  const [vals, setVals] = useState<Record<string, Record<string, string>>>({})
  const [msg, setMsg] = useState<Record<string, { ok: boolean; text: string }>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(async () => {
    try { setList(await api.providers()); setErr(null) } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
  }, [])
  useEffect(() => { if (open) { setVals({}); setMsg({}); void load() } }, [open, load])
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  if (!open) return null

  const setField = (id: string, name: string, v: string) => setVals((s) => ({ ...s, [id]: { ...s[id], [name]: v } }))
  const run = async (id: string, fn: () => Promise<{ ok: boolean; text: string }>) => {
    setBusy(id)
    try { setMsg((m) => ({ ...m, [id]: { ok: false, text: '…' } })); const r = await fn(); setMsg((m) => ({ ...m, [id]: r })) }
    catch (e) { setMsg((m) => ({ ...m, [id]: { ok: false, text: e instanceof Error ? e.message : String(e) } })) }
    setBusy(null)
  }
  const test = async (id: ProviderInfo['id']): Promise<{ ok: boolean; text: string }> => {
    const t: ProviderTest = await api.providerTest(id)
    void load()  // test feed/geçmiş durumunu günceller: paneli yenile
    return { ok: t.ok, text: t.ok ? `Gerçek bağlantı başarılı: ${t.detail} · ${t.latency_ms} ms` : `Bağlantı kurulamadı: ${t.detail}` }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 py-8" onMouseDown={onClose}>
      <div role="dialog" aria-label="Veri sağlayıcıları" className="w-[680px] max-w-[96vw] rounded border border-bgd-border bg-bgd-panel shadow-xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="border-b border-bgd-border px-4 py-2.5 text-sm font-semibold text-bgd-text">Veri sağlayıcıları (FX + Pyth)</div>
        <div className="space-y-3 p-4 text-xs text-bgd-text">
          <p className="rounded border border-bgd-border p-2 leading-snug text-bgd-muted" data-testid="prov-intro">
            CRYVEX TERMINAL açık kaynaklı bir masaüstü yazılımıdır; <b>merkezi bir veri sunucusu yoktur</b>. FX verisi, <b>sizin hesabınızla</b> bu bilgisayardan seçtiğiniz sağlayıcıdan gelir.
            Anahtarlar yalnızca bu bilgisayarda saklanır (işletim sistemi anahtar zinciri ya da yalnızca sizin okuyabildiğiniz bir dosya), arayüze geri gösterilmez, loglara ve GitHub'a gitmez.
            Yazılımın kaynak kod lisansı <b>veri lisansı değildir</b>: veriyi başkalarına dağıtma hakkı vermez.
          </p>
          {err && <p role="alert" className="rounded border border-bgd-down p-2 text-bgd-down">Sağlayıcılar alınamadı: {err}</p>}
          {list?.map((p) => {
            const m = msg[p.id]
            return (
              <section key={p.id} data-testid={`prov-${p.id}`} className="rounded border border-bgd-border">
                <header className="flex items-center justify-between border-b border-bgd-border px-3 py-2">
                  <span className="font-semibold">{p.label}</span>
                  <span className="text-bgd-muted" data-testid={`prov-${p.id}-state`}>
                    {p.adapter === 'pyth' ? (p.status?.enabled ? 'etkin (Hermes yoklaması)' : p.configured ? 'kayıtlı' : 'yapılandırılmadı')
                      : p.adapter === 'fx' ? (p.active && p.status?.enabled ? 'etkin FX kaynağı' : p.configured ? 'kayıtlı' : 'yapılandırılmadı')
                      : p.status?.enabled ? 'köprü bekleniyor/etkin' : 'kapalı'}
                  </span>
                </header>
                <div className="space-y-2 p-3">
                  <p className="text-bgd-muted">{p.setup}</p>
                  {p.fields.map((f) => (
                    <label key={f.name} className="block">
                      <span className="mb-0.5 block text-bgd-muted">{f.label}{f.secret && f.set ? <span className="ml-2 text-bgd-up">kayıtlı (gizli)</span> : null}</span>
                      {f.choices?.length ? (
                        <select className={inp} value={vals[p.id]?.[f.name] ?? f.value ?? f.choices[0]} onChange={(e) => setField(p.id, f.name, e.target.value)}>
                          {f.choices.map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      ) : (
                        <input className={inp} type={f.secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} aria-label={`${p.label} ${f.label}`}
                          placeholder={f.secret && f.set ? '•••••• (değiştirmek için yeni değer girin)' : f.value ?? ''} value={vals[p.id]?.[f.name] ?? ''}
                          onChange={(e) => setField(p.id, f.name, e.target.value)} />
                      )}
                    </label>
                  ))}
                  <div className="flex flex-wrap gap-2">
                    <button className={btn} disabled={busy === p.id} onClick={() => void run(p.id, async () => { setList(await api.providerSave(p.id, vals[p.id] ?? {})); setVals((s) => ({ ...s, [p.id]: {} })); return { ok: true, text: 'Kaydedildi (yalnızca bu bilgisayarda)' } })}>Kaydet</button>
                    <button className={btn} disabled={busy === p.id} onClick={() => void run(p.id, () => test(p.id))}>Gerçek bağlantıyı dene</button>
                    {(p.adapter === 'fx' || p.adapter === 'pyth') && p.configured && <button className={btn} disabled={busy === p.id} onClick={() => void run(p.id, async () => { setList(await api.providerClear(p.id)); return { ok: true, text: 'Kayıtlı anahtar silindi' } })}>Anahtarı sil</button>}
                  </div>
                  {m && <p role="status" className={`rounded border px-2 py-1.5 ${m.ok ? 'border-bgd-up text-bgd-up' : 'border-bgd-down text-bgd-down'}`}>{m.text}</p>}
                  {p.id === 'pyth' && p.status && p.status.enabled && (
                    <div data-testid="pyth-details" className="rounded border border-bgd-border p-2 text-bgd-muted">
                      <div>Feed: <b>{p.status.feeds ?? 0}</b> · Gruplar: {Object.entries(p.status.groups ?? {}).map(([k, v]) => `${k} ${v}`).join(', ') || '— (henüz keşfedilmedi; "Gerçek bağlantıyı dene")'}</div>
                      <div>Son yayın: {p.status.freshness_s != null ? `${Math.round(p.status.freshness_s)} sn önce` : '—'} · Geçmiş OHLC: {p.status.history}</div>
                      <div>Mum kaynağı: {p.status.candle_source}</div>
                      {p.status.skipped_long ? <div>Sembol uzunluğu nedeniyle desteklenmeyen feed: {p.status.skipped_long}</div> : null}
                      {p.status.last_error && <div className="text-bgd-down">Son hata: {p.status.last_error}</div>}
                    </div>)}
                  {p.status && !p.status.enabled && p.status.reason && <p className="text-bgd-warn">Durum: {p.status.reason}</p>}
                  <details>
                    <summary className="cursor-pointer text-bgd-muted">Kullanım ve lisans koşulları</summary>
                    <dl className="mt-1 space-y-1 leading-snug">
                      <div><dt className="inline text-bgd-muted">Kişisel kullanım: </dt><dd className="inline">{p.license.personal}</dd></div>
                      <div><dt className="inline text-bgd-muted">Açık kaynak yazılımla: </dt><dd className="inline">{p.license.open_source}</dd></div>
                      <div><dt className="inline text-bgd-muted">Ticari kullanım: </dt><dd className="inline">{p.license.commercial}</dd></div>
                      <div><dt className="inline text-bgd-muted">Veriyi başkalarına dağıtma: </dt><dd className="inline">{p.license.redistribution}</dd></div>
                      <div><dt className="inline text-bgd-muted">Doğrulama durumu: </dt><dd className="inline">{p.license.verified}</dd></div>
                      {p.license.url && <div className="font-mono text-bgd-muted">{p.license.url}</div>}
                    </dl>
                  </details>
                </div>
              </section>
            )
          })}
          {list && <p className="text-bgd-muted">Anahtar saklama: {list[0]?.secret_storage === 'keyring' ? 'işletim sistemi anahtar zinciri' : 'yerel dosya (yalnızca kullanıcı okuyabilir)'}. Bir sağlayıcının hata vermesi diğerlerini etkilemez.</p>}
        </div>
        <div className="flex justify-end border-t border-bgd-border px-4 py-2.5"><button onClick={onClose} className={btn}>Kapat</button></div>
      </div>
    </div>
  )
}
