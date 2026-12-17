// SPDX-License-Identifier: Apache-2.0
import { useEffect, useState } from 'react'
import type { DrawingsStore } from '../drawings/store.ts'
import { FONT_LABELS, toolDef, type Drawing } from '../drawings/types.ts'
import { drawDefaults } from '../drawings/defaults.ts'
import { capabilities } from '../drawings/capabilities.ts'
import { useStyleTemplates } from '../drawings/styleTemplates.ts'
import { askText } from './PromptDialog.tsx'
import { TIMEFRAMES } from '../services/constants.ts'

const ib = 'h-7 w-7 rounded text-xs text-bgd-muted hover:bg-bgd-raised hover:text-bgd-text'

/** Seçili çizim için yüzen özellik çubuğu (renk, kalınlık, stil, kilit, gizle, çoğalt, ayarlar, sil). */
export function DrawingBar({ store, onSettings }: { store: DrawingsStore; onSettings: (id: string) => void }) {
  const d = store.selected()
  if (!d) return null
  const set = (patch: Parameters<DrawingsStore['update']>[1]) => store.update(d.id, patch)
  const hasFill = ['rect', 'channel', 'fibRetr', 'fibExt', 'long', 'short', 'text', 'circle', 'priceRange', 'dateRange', 'datePrice'].includes(d.tool)
  const noWidth = ['text', 'long', 'short'].includes(d.tool)
  return (
    <div role="toolbar" aria-label="Çizim özellikleri" className="absolute left-1/2 top-2 z-20 flex -translate-x-1/2 items-center gap-1 rounded border border-bgd-border bg-bgd-panel px-2 py-1 text-xs text-bgd-text shadow">
      <span className="mr-1 text-bgd-muted">{toolDef(d.tool).name}</span>
      <input type="color" aria-label="Renk" title="Renk" value={d.style.color} disabled={d.locked} onChange={(e) => set({ style: { color: e.target.value } })} className="h-6 w-7 cursor-pointer border-0 bg-transparent p-0" />
      {!noWidth && (
        <select aria-label="Çizgi kalınlığı" title="Çizgi kalınlığı" value={d.style.width} disabled={d.locked} onChange={(e) => set({ style: { width: Number(e.target.value) } })} className="h-7 rounded border border-bgd-border bg-bgd-raised px-1">
          {[1, 2, 3, 4].map((w) => <option key={w} value={w}>{w}px</option>)}
        </select>
      )}
      {!noWidth && (
        <select aria-label="Çizgi stili" title="Çizgi stili" value={d.style.lineStyle} disabled={d.locked} onChange={(e) => set({ style: { lineStyle: e.target.value as Drawing['style']['lineStyle'] } })} className="h-7 rounded border border-bgd-border bg-bgd-raised px-1">
          <option value="solid">Düz</option><option value="dashed">Kesikli</option><option value="dotted">Noktalı</option>
        </select>
      )}
      {hasFill && (
        <label className="flex items-center gap-1 text-bgd-muted" title="Dolgu opaklığı">
          Dolgu
          <input type="range" min={0} max={0.6} step={0.02} aria-label="Dolgu opaklığı" value={d.style.fill} disabled={d.locked} onChange={(e) => set({ style: { fill: Number(e.target.value) } })} className="w-16" />
        </label>
      )}
      <button className={ib} title={d.locked ? 'Kilidi aç' : 'Kilitle'} aria-label="Kilitle" aria-pressed={d.locked} onClick={() => set({ locked: !d.locked })}>{d.locked ? '🔒' : '🔓'}</button>
      <button className={ib} title="Gizle" aria-label="Gizle" onClick={() => { set({ hidden: true }); store.select(null) }}>👁</button>
      <button className={ib} title="Çoğalt (Ctrl+D)" aria-label="Çoğalt" onClick={() => store.duplicate(d.id)}>⧉</button>
      <button className={ib} title="Ayarlar (çift tıklama)" aria-label="Çizim ayarları" onClick={() => onSettings(d.id)}>⚙</button>
      <button className={ib} title="Sil (Delete)" aria-label="Sil" disabled={d.locked} onClick={() => store.remove(d.id)}>🗑</button>
    </div>
  )
}

const row = 'mb-1.5 flex items-center justify-between gap-2'
const inp = 'h-7 rounded border border-bgd-border bg-bgd-raised px-1'
const colorInp = 'h-6 w-10 cursor-pointer border-0 bg-transparent p-0'
const toLocal = (t: number) => new Date(t * 1000).toISOString().slice(0, 16)
const fromLocal = (v: string) => Date.parse(`${v}:00Z`) / 1000
const pct = (v: number) => `${Math.round(v * 100)}%`

type TabId = 'style' | 'text' | 'coords' | 'vis'
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className={row}><span>{label}</span><span className="flex items-center gap-1">{children}</span></div>
}
function Slider({ label, value, min, max, step, onChange, aria }: { label: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void; aria?: string }) {
  return <Field label={label}><input type="range" aria-label={aria ?? label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-32" /><span className="w-9 text-right tabular-nums text-bgd-muted">{pct(value)}</span></Field>
}

/** Çizim ayarları: sekmeli (Stil / Metin / Koordinatlar / Görünürlük); yalnızca nesne türüne uygun seçenekler gösterilir.
 *  Her değişiklik anında o nesne örneğine uygulanır ve otomatik kaydedilir; şablon ve varsayılanlardan bağımsızdır. */
export function DrawingSettings({ store, id, onClose }: { store: DrawingsStore; id: string | null; onClose: () => void }) {
  const d = id ? store.get(id) : undefined
  const tpl = useStyleTemplates()
  const dd = drawDefaults()
  const [tab, setTab] = useState<TabId>('style')
  const [msg, setMsg] = useState('')
  useEffect(() => { setTab('style'); setMsg('') }, [id])
  useEffect(() => {
    if (!d) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    // yakalama aşaması: çizim katmanının Escape işleyicisi (seçimi kaldırıp yeniden çizdirir) diyaloğu kapatmayı engellemesin
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [d, onClose])
  if (!d) return null
  const set = (patch: Parameters<DrawingsStore['update']>[1]) => store.update(d.id, patch)
  const setStyle = (style: Partial<Drawing['style']>) => set({ style })
  const t = d.tool
  const cap = capabilities(t)
  const st = d.style
  const showBox = cap.textBox || !!st.label || (cap.textField && !!d.text)
  const tabs: [TabId, string][] = [['style', 'Stil'], ['text', cap.textBox ? 'Metin' : 'Etiket / Metin'], ['coords', 'Koordinatlar'], ['vis', 'Görünürlük']]
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-12" onMouseDown={onClose}>
      <div role="dialog" aria-label="Çizim ayarları" className="flex max-h-[84vh] w-[460px] flex-col rounded border border-bgd-border bg-bgd-panel text-xs text-bgd-text shadow-xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-bgd-border px-3 py-2">
          <h3 className="text-sm font-semibold">{toolDef(t).name} — Ayarlar</h3>
          <span className="text-[11px] text-bgd-muted" data-testid="autosave-note">Değişiklikler otomatik kaydedilir</span>
        </div>
        <div role="tablist" aria-label="Ayar bölümleri" className="flex border-b border-bgd-border px-2">
          {tabs.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} data-testid={`tab-${k}`} onClick={() => setTab(k)} className={`px-3 py-1.5 ${tab === k ? 'border-b-2 border-bgd-accent text-bgd-strong' : 'text-bgd-muted hover:text-bgd-text'}`}>{l}</button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-3">
          {tab === 'style' && (
            <div role="tabpanel" aria-label="Stil">
              <Field label={cap.twoColors ? 'Kâr rengi' : cap.line ? 'Çizgi rengi' : 'Renk'}><input type="color" aria-label="Renk" value={st.color} onChange={(e) => setStyle({ color: e.target.value })} className={colorInp} /></Field>
              {cap.twoColors && <Field label="Zarar rengi"><input type="color" aria-label="Zarar rengi" value={st.colorAlt} onChange={(e) => setStyle({ colorAlt: e.target.value })} className={colorInp} /></Field>}
              {cap.line && (
                <>
                  <Field label="Kalınlık"><select aria-label="Kalınlık" value={st.width} onChange={(e) => setStyle({ width: Number(e.target.value) })} className={inp}>{[1, 2, 3, 4, 5].map((w) => <option key={w} value={w}>{w}px</option>)}</select></Field>
                  <Field label="Çizgi tipi"><select aria-label="Çizgi tipi" value={st.lineStyle} onChange={(e) => setStyle({ lineStyle: e.target.value as Drawing['style']['lineStyle'] })} className={inp}><option value="solid">Düz</option><option value="dashed">Kesikli</option><option value="dotted">Noktalı</option></select></Field>
                </>
              )}
              {cap.fill && (
                <>
                  <Field label="Dolgu rengi"><input type="color" aria-label="Dolgu rengi" value={st.fillColor || st.color} onChange={(e) => setStyle({ fillColor: e.target.value })} className={colorInp} /><button className="text-bgd-muted hover:text-bgd-text" onClick={() => setStyle({ fillColor: '' })}>çizgi rengi</button></Field>
                  <Slider label="Dolgu şeffaflığı (opaklık)" aria="Dolgu opaklığı" value={st.fill} min={0} max={0.6} step={0.02} onChange={(n) => setStyle({ fill: n })} />
                </>
              )}
              <Slider label="Nesne opaklığı" aria="Nesne opaklığı" value={st.opacity} min={0.1} max={1} step={0.05} onChange={(n) => setStyle({ opacity: n })} />
              {cap.extend && (
                <>
                  <Field label="Sola uzat"><input type="checkbox" aria-label="Sola uzat" checked={st.extendLeft} onChange={(e) => setStyle({ extendLeft: e.target.checked })} /></Field>
                  <Field label="Sağa uzat"><input type="checkbox" aria-label="Sağa uzat" checked={st.extendRight} onChange={(e) => setStyle({ extendRight: e.target.checked })} /></Field>
                </>
              )}
              {cap.changeLabel && <Field label="Değişim etiketi (% / fark)"><input type="checkbox" aria-label="Değişim etiketi" checked={st.showLabels} onChange={(e) => setStyle({ showLabels: e.target.checked })} /></Field>}
              {cap.fib && (
                <section className="mt-2 border-t border-bgd-border pt-2">
                  <h4 className="mb-1 text-[11px] uppercase text-bgd-muted">Seviyeler</h4>
                  {st.fibLevels.map((l, i) => (
                    <div key={i} className="mb-1 flex items-center gap-2">
                      <input type="checkbox" aria-label={`Seviye ${l.value} göster`} checked={l.on} onChange={(e) => setStyle({ fibLevels: st.fibLevels.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)) })} />
                      <input type="number" step="any" aria-label="Seviye değeri" value={l.value} onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) setStyle({ fibLevels: st.fibLevels.map((x, j) => (j === i ? { ...x, value: n } : x)) }) }} className={`${inp} w-24`} />
                      <input type="color" aria-label="Seviye rengi" value={l.color} onChange={(e) => setStyle({ fibLevels: st.fibLevels.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)) })} className={colorInp} />
                    </div>
                  ))}
                </section>
              )}
            </div>
          )}

          {tab === 'text' && (
            <div role="tabpanel" aria-label="Metin">
              {cap.textBox
                ? <label className="mb-2 block">Metin<textarea aria-label="Metin" rows={4} value={d.text} maxLength={1000} onChange={(e) => set({ text: e.target.value })} className="mt-1 block w-full rounded border border-bgd-border bg-bgd-raised p-1.5" /></label>
                : cap.textField && <Field label="Nesne içi metin"><input type="text" aria-label="Nesne metni" value={d.text} maxLength={200} onChange={(e) => set({ text: e.target.value })} className={`${inp} w-60`} /></Field>}
              {!cap.textBox && <Field label="Etiket (nesneye bağlı)"><input type="text" aria-label="Nesne etiketi" value={st.label} maxLength={60} onChange={(e) => setStyle({ label: e.target.value })} className={`${inp} w-60`} /></Field>}
              <Field label="Yazı tipi"><select aria-label="Yazı tipi" value={st.fontFamily ?? 'sans'} onChange={(e) => setStyle({ fontFamily: e.target.value as 'sans' })} className={inp}>{(Object.keys(FONT_LABELS) as (keyof typeof FONT_LABELS)[]).map((k) => <option key={k} value={k}>{FONT_LABELS[k]}</option>)}</select></Field>
              <Field label="Yazı boyutu"><input type="number" aria-label="Yazı boyutu" min={8} max={72} value={st.fontSize} onChange={(e) => { const n = Number(e.target.value); if (n >= 8 && n <= 72) setStyle({ fontSize: n }) }} className={`${inp} w-20`} /></Field>
              <Field label="Biçim">
                <button aria-label="Kalın" aria-pressed={st.bold} onClick={() => setStyle({ bold: !st.bold })} className={`h-6 w-7 rounded border font-bold ${st.bold ? 'border-bgd-accent text-bgd-accent' : 'border-bgd-border'}`}>B</button>
                <button aria-label="İtalik" aria-pressed={st.italic} onClick={() => setStyle({ italic: !st.italic })} className={`h-6 w-7 rounded border italic ${st.italic ? 'border-bgd-accent text-bgd-accent' : 'border-bgd-border'}`}>I</button>
              </Field>
              <Field label="Metin hizalama">
                <span className="flex items-center gap-1" role="group" aria-label="Metin Hizalama">
                  {(['left', 'center', 'right'] as const).map((a) => {
                    const cur = cap.textBox ? st.align : st.textAlign
                    const lbl = a === 'left' ? 'Sol' : a === 'center' ? 'Orta' : 'Sağ'
                    return <button key={a} data-testid={`align-${a}`} title={`Metin hizalama: ${lbl}`} aria-label={`Hizala ${lbl.toLowerCase()}`} aria-pressed={cur === a} onClick={() => setStyle(cap.textBox ? { align: a } : { textAlign: a })} className={`flex h-6 w-8 items-center justify-center rounded border ${cur === a ? 'border-bgd-accent text-bgd-accent' : 'border-bgd-border'}`}>
                      <svg width="14" height="12" viewBox="0 0 14 12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d={a === 'left' ? 'M1 2h12M1 6h8M1 10h10' : a === 'center' ? 'M1 2h12M3 6h8M2 10h10' : 'M1 2h12M5 6h8M3 10h10'} /></svg>
                    </button>
                  })}
                </span>
              </Field>
              <Field label="Yazı rengi"><input type="color" aria-label="Yazı rengi" value={st.textColor || st.color} onChange={(e) => setStyle({ textColor: e.target.value })} className={colorInp} /><button className="text-bgd-muted hover:text-bgd-text" onClick={() => setStyle({ textColor: '' })}>çizgi rengi</button></Field>
              {showBox && (
                <section className="mt-2 border-t border-bgd-border pt-2">
                  <h4 className="mb-1 text-[11px] uppercase text-bgd-muted">Kutu</h4>
                  <Field label="Arka plan rengi"><input type="color" aria-label="Arka plan rengi" value={st.bgColor || '#1b2030'} onChange={(e) => setStyle({ bgColor: e.target.value })} className={colorInp} /></Field>
                  <Slider label="Arka plan şeffaflığı (opaklık)" aria="Arka plan opaklığı" value={st.bgOpacity} min={0} max={1} step={0.05} onChange={(n) => setStyle({ bgOpacity: n })} />
                  <Field label="Kenarlık kalınlığı"><select aria-label="Kenarlık kalınlığı" value={st.borderWidth} onChange={(e) => setStyle({ borderWidth: Number(e.target.value) })} className={inp}>{[0, 1, 2, 3].map((w) => <option key={w} value={w}>{w === 0 ? 'Yok' : `${w}px`}</option>)}</select></Field>
                  {st.borderWidth > 0 && <Field label="Kenarlık rengi"><input type="color" aria-label="Kenarlık rengi" value={st.borderColor || st.color} onChange={(e) => setStyle({ borderColor: e.target.value })} className={colorInp} /></Field>}
                  {cap.textBox && (
                    <>
                      <Field label="İç boşluk (dolgu)"><input type="number" aria-label="İç boşluk" min={0} max={30} value={st.padding ?? 5} onChange={(e) => { const n = Number(e.target.value); if (n >= 0 && n <= 30) setStyle({ padding: n }) }} className={`${inp} w-20`} /></Field>
                      <Field label="Kutu genişliği (px)">
                        <input type="number" aria-label="Kutu genişliği" min={60} max={1200} placeholder="otomatik" value={st.boxWidth || ''} onChange={(e) => { const n = Number(e.target.value); if (e.target.value === '') setStyle({ boxWidth: 0 }); else if (n >= 60 && n <= 1200) setStyle({ boxWidth: Math.round(n) }) }} className={`${inp} w-24`} />
                        <button className="text-bgd-muted hover:text-bgd-text" onClick={() => setStyle({ boxWidth: 0 })}>otomatik</button>
                      </Field>
                      <p className="text-[11px] text-bgd-muted">Genişlik verilirse uzun metin satır kaydırır. Grafikte kutunun sağ kenarındaki tutamaçla da ayarlanır.</p>
                    </>
                  )}
                </section>
              )}
            </div>
          )}

          {tab === 'coords' && (
            <div role="tabpanel" aria-label="Koordinatlar">
              <h4 className="mb-1 text-[11px] uppercase text-bgd-muted">Koordinatlar (UTC)</h4>
              {d.points.map((p, i) => (
                <div key={i} className="mb-1 flex items-center gap-2">
                  <span className="w-4 text-bgd-muted">{i + 1}</span>
                  <input type="datetime-local" aria-label={`Nokta ${i + 1} zamanı`} value={toLocal(p.time)} onChange={(e) => { const v = fromLocal(e.target.value); if (Number.isFinite(v)) set({ points: d.points.map((q, j) => (j === i ? { ...q, time: v } : q)) }) }} className={`${inp} w-44`} />
                  <input type="number" step="any" aria-label={`Nokta ${i + 1} fiyatı`} value={p.price} onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) set({ points: d.points.map((q, j) => (j === i ? { ...q, price: v } : q)) }) }} className={`${inp} w-28`} />
                </div>
              ))}
            </div>
          )}

          {tab === 'vis' && (
            <div role="tabpanel" aria-label="Görünürlük" className="space-y-1">
              <div className="text-bgd-muted">Görünür zaman dilimleri <span className="text-[10px]">(hiçbiri seçili değilse tümünde görünür; çizim sembole bağlıdır)</span></div>
              <div className="flex flex-wrap gap-2">
                {TIMEFRAMES.map((tf) => {
                  const on = !d.timeframes?.length || d.timeframes.includes(tf)
                  return (
                    <label key={tf} className="flex items-center gap-1"><input type="checkbox" aria-label={`Görünür: ${tf}`} checked={on} disabled={d.locked}
                      onChange={(e) => {
                        const cur = d.timeframes?.length ? d.timeframes : [...TIMEFRAMES]
                        const next = e.target.checked ? [...new Set([...cur, tf])] : cur.filter((x) => x !== tf)
                        set({ timeframes: next.length === 0 || next.length === TIMEFRAMES.length ? undefined : next })
                      }} />{tf}</label>)
                })}
              </div>
              <div className="mt-3 flex gap-4">
                <label className="flex items-center gap-1"><input type="checkbox" checked={d.locked} onChange={(e) => set({ locked: e.target.checked })} />Kilitli</label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={d.hidden} onChange={(e) => set({ hidden: e.target.checked })} />Gizli</label>
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-bgd-border px-3 py-2">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <select aria-label="Stil şablonu uygula" value="" onChange={(e) => { const tp = tpl.get(e.target.value); if (tp) store.applyStyle([d.id], tp.style) }} className={`${inp} w-40`}>
              <option value="">Şablon uygula…</option>
              {tpl.all().map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <button className="h-7 rounded border border-bgd-border px-2 hover:border-bgd-accent" onClick={async () => { const n = await askText('Stili şablon olarak kaydet', '', 'Şablon adı'); if (n !== null) { const e = tpl.save(n, d.tool, d.style); if (e) window.alert(e) } }}>Şablon olarak kaydet</button>
            <button className="h-7 rounded border border-bgd-border px-2 hover:border-bgd-accent" data-testid="set-default" title="Bu araçla çizilecek YENİ nesneler bu stille başlar; mevcut nesneleri değiştirmez" onClick={() => { dd.set(d.tool, d.style); setMsg(`${toolDef(t).name} için yeni nesne varsayılanı kaydedildi`) }}>Varsayılan yap</button>
            {dd.has(d.tool) && <button className="h-7 rounded border border-bgd-border px-2 hover:border-bgd-accent" data-testid="reset-default" onClick={() => { dd.clear(d.tool); setMsg('Varsayılan sıfırlandı (mevcut nesneler değişmedi)') }}>Varsayılanı sıfırla</button>}
          </div>
          {msg && <div className="mb-2 text-bgd-muted" data-testid="default-msg">{msg}</div>}
          <div className="flex justify-end gap-2">
            <button className="h-7 rounded border border-bgd-border px-3 text-bgd-warn hover:border-bgd-warn" onClick={() => { store.remove(d.id); onClose() }}>Sil</button>
            <button className="h-7 rounded border border-bgd-border px-3 hover:border-bgd-accent" onClick={onClose}>Tamam</button>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Gizli çizimleri yeniden gösterme: araç çubuğundaki "tümünü gizle" yalnızca geçicidir; tek tek gizlenenler için liste. */
export function HiddenDrawings({ store }: { store: DrawingsStore }) {
  const [open, setOpen] = useState(false)
  const hidden = store.list().filter((d) => d.hidden)
  if (!hidden.length) return null
  return (
    <div className="absolute bottom-10 left-2 z-20 text-xs">
      <button onClick={() => setOpen(!open)} className="rounded border border-bgd-border bg-bgd-panel px-2 py-1 text-bgd-muted hover:text-bgd-text">{hidden.length} gizli çizim</button>
      {open && (
        <div className="mt-1 rounded border border-bgd-border bg-bgd-panel p-1">
          {hidden.map((d) => (
            <button key={d.id} onClick={() => store.update(d.id, { hidden: false })} className="block w-full rounded px-2 py-1 text-left text-bgd-text hover:bg-bgd-raised">👁 {toolDef(d.tool).name} göster</button>
          ))}
        </div>
      )}
    </div>
  )
}
