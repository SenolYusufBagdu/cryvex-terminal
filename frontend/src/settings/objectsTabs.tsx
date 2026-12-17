// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { askText } from '../components/PromptDialog.tsx'
import { useActiveStore } from '../drawings/activePane.ts'
import { MAGNET_LABEL, MAGNET_MODES, MAGNET_RADIUS } from '../drawings/snap.ts'
import { useStyleTemplates } from '../drawings/styleTemplates.ts'
import { toolDef } from '../drawings/types.ts'
import { useSyncExternalStore } from 'react'

const H = ({ children }: { children: string }) => <h4 className="mb-2 mt-3 text-[11px] font-semibold uppercase tracking-wide text-bgd-muted first:mt-0">{children}</h4>
const btn = 'h-6 rounded border border-bgd-border px-2 text-bgd-text hover:border-bgd-accent disabled:cursor-not-allowed disabled:opacity-40'

/** Ayarlar > Nesneler: stil şablon kitaplığı (yerleşik BGD şablonları + kullanıcı şablonları). */
export function ObjectsTab() {
  const tpl = useStyleTemplates()
  const store = useActiveStore()
  useSyncExternalStore(store.subscribe, store.getVersion)
  const sel = store.selected()
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const say = (m: string) => { setMsg(m); setErr(null) }
  const applySel = (id: string) => {
    const t = tpl.get(id)
    if (!t) return
    const n = store.applyStyle([...store.selectionIds], t.style)
    n ? say(`"${t.name}" ${n} nesneye uygulandı`) : setErr('Uygulanacak (kilitsiz) seçili nesne yok')
  }
  const applyAll = (id: string) => {
    const t = tpl.get(id)
    if (!t) return
    const n = store.applyStyle(store.list().filter((d) => d.tool === t.tool).map((d) => d.id), t.style)
    n ? say(`"${t.name}" bu grafikteki ${n} ${toolDef(t.tool).name} nesnesine uygulandı`) : setErr(`Bu grafikte uygulanacak ${toolDef(t.tool).name} nesnesi yok`)
  }
  return (
    <div>
      <H>Nesne stil şablonları</H>
      <p className="mb-2 text-bgd-muted">Şablon, bir nesnenin renk/kalınlık/dolgu/yazı stilini saklar. Seçili nesneye veya bu grafikteki aynı türdeki tüm nesnelere uygulanır (tek geri alma adımı).</p>
      <div className="mb-2 flex items-center gap-2">
        <button className={btn} disabled={!sel} onClick={async () => {
          if (!sel) return
          const n = await askText('Seçili nesnenin stilini şablon olarak kaydet', '', 'Şablon adı')
          if (n === null) return
          const e = tpl.save(n, sel.tool, sel.style); e ? setErr(e) : say(`"${n.trim()}" şablonu kaydedildi`)
        }}>Seçili nesneden şablon oluştur</button>
        <span className="text-bgd-muted">{sel ? `Seçili: ${sel.name || toolDef(sel.tool).name}` : 'Grafikten bir nesne seçin'}</span>
      </div>
      {msg && <p role="status" className="mb-1 text-bgd-up">{msg}</p>}
      {err && <p role="alert" className="mb-1 text-bgd-down">{err}</p>}
      <ul className="divide-y divide-bgd-border rounded border border-bgd-border" data-testid="style-templates">
        {tpl.all().map((t) => (
          <li key={t.id} className="flex items-center gap-2 px-3 py-1.5">
            <span className="h-3 w-3 shrink-0 rounded-sm border border-bgd-border" style={{ background: t.style.fillColor || t.style.color || '#787b86' }} />
            <span className="flex-1 truncate text-bgd-text">{t.name}{t.builtin && <span className="ml-1 text-[11px] text-bgd-muted">(yerleşik)</span>}<span className="ml-2 text-[11px] text-bgd-muted">{toolDef(t.tool).name}</span></span>
            <button className={btn} disabled={!sel} onClick={() => applySel(t.id)}>Seçiliye uygula</button>
            <button className={btn} onClick={() => applyAll(t.id)}>Tümüne uygula</button>
            {!t.builtin && <>
              <button className={btn} onClick={async () => { const n = await askText('Şablonu yeniden adlandır', t.name, 'Ad'); if (n !== null) { const e = tpl.rename(t.id, n); e ? setErr(e) : setMsg(null) } }}>Ad</button>
              <button className={`${btn} text-bgd-down`} onClick={() => { if (window.confirm(`"${t.name}" şablonu silinsin mi?`)) tpl.remove(t.id) }}>Sil</button>
            </>}
          </li>))}
      </ul>
    </div>
  )
}

/** Ayarlar > Magnet. */
export function MagnetTab() {
  const store = useActiveStore()
  useSyncExternalStore(store.subscribe, store.getVersion)
  return (
    <div>
      <H>Mıknatıs (çizim sırasında)</H>
      <div className="space-y-1" role="radiogroup" aria-label="Mıknatıs modu">
        {MAGNET_MODES.map((m) => (
          <label key={m} className="flex cursor-pointer items-start gap-2 rounded px-2 py-1.5 hover:bg-bgd-raised">
            <input type="radio" name="magnet" aria-label={`Mıknatıs ${MAGNET_LABEL[m]}`} checked={store.magnetMode === m} onChange={() => store.setMagnetMode(m)} className="mt-0.5" />
            <span><b className="text-bgd-text">{MAGNET_LABEL[m]}</b>
              <span className="block text-bgd-muted">{m === 'off' ? 'Noktalar serbest yerleşir.' : m === 'weak' ? `Yalnızca mumun açılış/yüksek/düşük/kapanış değerine ve diğer nesne noktalarına ${MAGNET_RADIUS.weak}px yakınlıkta yapışır.` : `${MAGNET_RADIUS.strong}px yarıçapta OHLC değerine ve nesne noktalarına yapışır; zaman her zaman en yakın muma oturur.`}</span></span>
          </label>))}
      </div>
      <p className="mt-3 text-bgd-muted">Mıknatıs yalnızca çizim araçlarıyla nokta koyarken ve nesne köşesini sürüklerken etkindir; grafikte gezinirken veya nesneyi bütün olarak taşırken devreye girmez. Araç çubuğundaki mıknatıs düğmesi modları sırayla değiştirir.</p>
    </div>
  )
}
