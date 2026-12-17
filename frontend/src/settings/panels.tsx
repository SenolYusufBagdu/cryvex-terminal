// SPDX-License-Identifier: Apache-2.0
import { useState } from 'react'
import { askText } from '../components/PromptDialog.tsx'
import { Copy, Star, Trash2 } from 'lucide-react'
import { CHART_TYPES, type ChartType } from '../services/constants.ts'
import { TIMEZONES, formatDateTime, offsetLabel, type TzId } from '../services/tz.ts'
import { useSettings, type LineKind, type ScaleMode } from '../settings/chartSettings.ts'
import { useChartTemplates } from '../settings/chartTemplates.ts'
import { CANDLE_KEYS, COLOR_FIELDS, type ThemeColors } from '../theme/tokens.ts'
import { useTheme } from '../theme/useTheme.ts'

const lbl = 'flex items-center justify-between gap-3 py-1'
const sel = 'h-6 rounded border border-bgd-border bg-bgd-raised px-1 text-bgd-text outline-none'

function Check({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className={lbl} title={hint}>
      <span className="text-bgd-text">{label}</span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-3.5 w-3.5 accent-[rgb(var(--bgd-accent))]" />
    </label>
  )
}

function ColorRow({ field }: { field: keyof ThemeColors }) {
  const { active, store } = useTheme()
  const f = COLOR_FIELDS.find((x) => x.key === field)
  return (
    <label className={lbl}>
      <span className="text-bgd-text">{f?.label ?? field}</span>
      <span className="flex items-center gap-1.5"><span className="font-mono text-[11px] text-bgd-muted">{active.colors[field]}</span>
        <input type="color" aria-label={f?.label ?? field} value={active.colors[field].toLowerCase()} onChange={(e) => store.patchActive({ [field]: e.target.value })} className="h-5 w-7 cursor-pointer border-0 bg-transparent p-0" /></span>
    </label>
  )
}

const H = ({ children }: { children: string }) => <h3 className="mb-2 font-semibold text-bgd-text">{children}</h3>
const Note = ({ children }: { children: string }) => <p className="mt-2 text-[12px] leading-snug text-bgd-muted">{children}</p>

export function LookTab() {
  const t = useTheme()
  const [name, setName] = useState('')
  const { store, active } = t
  const groups = ['Uygulama', 'Grafik', 'Mum', 'Diğer'] as const
  return (
    <>
    <section aria-label="Tema seçimi">
      <h3 className="mb-2 font-semibold text-bgd-text">Tema</h3>
      <div className="flex flex-wrap gap-2">
        {t.themes.map((th) => (
          <button key={th.id} data-testid={`theme-${th.id}`} aria-pressed={th.id === active.id} onClick={() => store.select(th.id)}
            className={`rounded border px-3 py-2 text-left ${th.id === active.id ? 'border-bgd-accent bg-bgd-raised' : 'border-bgd-border hover:border-bgd-muted'}`}>
            <div className="mb-1 flex gap-0.5">{[th.colors.appBg, th.colors.chartBg, th.colors.panelBg2, th.colors.accent, th.colors.up, th.colors.down].map((c, i) => <span key={i} className="h-3 w-3 rounded-sm border border-bgd-border" style={{ background: c }} />)}</div>
            <div className="text-bgd-text">{th.name}{th.id === t.defaultId ? ' ★' : ''}</div>
            <div className="text-[11px] text-bgd-muted">{th.builtin ? 'Hazır' : 'Özel'}</div>
          </button>))}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Yeni özel tema adı" maxLength={40} aria-label="Yeni tema adı" className="h-7 w-48 rounded border border-bgd-border bg-bgd-raised px-2 text-bgd-text outline-none focus:border-bgd-accent" />
        <button onClick={() => { store.create(name || `${active.name} (özel)`); setName('') }} className="flex h-7 items-center gap-1 rounded border border-bgd-border px-2 text-bgd-text hover:border-bgd-accent"><Copy size={12} />Etkin temadan oluştur</button>
        <button onClick={() => store.setDefault(active.id)} disabled={active.id === t.defaultId} className="flex h-7 items-center gap-1 rounded border border-bgd-border px-2 text-bgd-text hover:border-bgd-accent disabled:opacity-40"><Star size={12} />Varsayılan yap</button>
        {!active.builtin && (
          <>
            <button onClick={() => { void askText('Tema adı', active.name).then((n) => { if (n) store.rename(active.id, n) }) }} className="h-7 rounded border border-bgd-border px-2 text-bgd-text hover:border-bgd-accent">Yeniden adlandır</button>
            <button onClick={() => { if (window.confirm(`"${active.name}" silinsin mi?`)) store.remove(active.id) }} className="flex h-7 items-center gap-1 rounded border border-bgd-border px-2 text-bgd-down hover:border-bgd-down"><Trash2 size={12} />Sil</button>
          </>)}
      </div>
      {active.builtin && <p className="mt-2 text-[12px] text-bgd-muted">Hazır temalar değiştirilemez; bir rengi değiştirdiğinizde otomatik olarak özel bir kopya oluşturulur.</p>}
    </section>

    <section className="mt-5" aria-label="Renkler">
      <div className="mb-2 flex items-center justify-between"><h3 className="font-semibold text-bgd-text">Renkler</h3>
        <label className="flex items-center gap-1.5 text-bgd-muted">Mod
          <select value={active.mode} onChange={(e) => store.patchActive({}, e.target.value as 'dark' | 'light')} aria-label="Tema modu" className="h-6 rounded border border-bgd-border bg-bgd-raised px-1 text-bgd-text"><option value="dark">Koyu</option><option value="light">Açık</option></select></label></div>
      {groups.map((g) => (
        <div key={g} className="mb-3">
          <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-bgd-muted">{g}</h4>
          <div className="grid grid-cols-1 gap-x-6 gap-y-1 sm:grid-cols-2">
            {COLOR_FIELDS.filter((f) => f.group === g).map((f) => (
              <label key={f.key} className="flex items-center justify-between gap-2">
                <span className="text-bgd-text">{f.label}</span>
                <span className="flex items-center gap-1.5"><span className="font-mono text-[11px] text-bgd-muted">{active.colors[f.key]}</span>
                  <input type="color" aria-label={f.label} value={active.colors[f.key].toLowerCase()} onChange={(e) => store.patchActive({ [f.key]: e.target.value })} className="h-5 w-7 cursor-pointer border-0 bg-transparent p-0" /></span>
              </label>))}
          </div>
        </div>))}
    </section>

    </>
  )
}

export function ChartTab() {
  const { settings: s, store } = useSettings()
  return (
    <div>
      <H>Grafik</H>
      <Check label="Dikey grid çizgileri" checked={s.grid.vert} onChange={(v) => store.patch({ grid: { vert: v } })} />
      <Check label="Yatay grid çizgileri" checked={s.grid.horz} onChange={(v) => store.patch({ grid: { horz: v } })} />
      <Check label="Son fiyat çizgisi" checked={s.lastPriceLine} onChange={(v) => store.patch({ lastPriceLine: v })} />
      <Check label="Son fiyat etiketi (fiyat skalasında)" checked={s.lastPriceLabel} onChange={(v) => store.patch({ lastPriceLabel: v })} />
      <label className={lbl}><span className="text-bgd-text">Crosshair</span>
        <select aria-label="Crosshair modu" className={sel} value={s.crosshairMode} onChange={(e) => store.patch({ crosshairMode: e.target.value as 'normal' | 'magnet' })}>
          <option value="normal">Serbest</option><option value="magnet">Mum değerine yapışık</option></select></label>
      <ColorRow field="grid" /><ColorRow field="crosshair" /><ColorRow field="chartBg" />
      <Note>Çizim mıknatısı ayrıdır (Magnet sekmesi); burada yalnızca crosshair imlecinin davranışı ayarlanır.</Note>
    </div>
  )
}

function CandlePreview() {
  const { colors: c } = useTheme()
  const { settings: s } = useSettings()
  const body = (up: boolean) => ({ fill: up ? c.bullBody : c.bearBody, stroke: s.candle.borderVisible ? (up ? c.bullBorder : c.bearBorder) : 'none' })
  const wick = (up: boolean) => (up ? c.bullWick : c.bearWick)
  return (
    <svg width="120" height="64" aria-label="Mum önizleme" className="rounded border border-bgd-border" style={{ background: c.chartBg }}>
      {[{ x: 24, up: true, t: 8, b: 40, h: 14, l: 52 }, { x: 60, up: false, t: 14, b: 50, h: 6, l: 58 }, { x: 96, up: true, t: 10, b: 34, h: 4, l: 46 }].map((k) => (
        <g key={k.x}>
          {s.candle.wickVisible && <line x1={k.x} x2={k.x} y1={k.h} y2={k.l} stroke={wick(k.up)} strokeWidth="1" />}
          <rect x={k.x - 6} y={k.t} width="12" height={k.b - k.t} {...body(k.up)} />
        </g>))}
    </svg>
  )
}

export function CandlesTab({ chartType, onChartType }: { chartType: ChartType; onChartType: (t: ChartType) => void }) {
  const { settings: s, store } = useSettings()
  return (
    <div>
      <H>Mumlar</H>
      <div className="mb-3 flex items-start gap-4">
        <CandlePreview />
        <div className="flex-1">
          <label className={lbl}><span className="text-bgd-text">Grafik türü</span>
            <select aria-label="Grafik türü" className={sel} value={chartType} onChange={(e) => onChartType(e.target.value as ChartType)}>{CHART_TYPES.map((x) => <option key={x}>{x}</option>)}</select></label>
          <Check label="Mum kenarlığı" checked={s.candle.borderVisible} onChange={(v) => store.patch({ candle: { borderVisible: v } })} />
          <Check label="Fitil" checked={s.candle.wickVisible} onChange={(v) => store.patch({ candle: { wickVisible: v } })} />
          <Check label="İnce barlar (Bar türü)" checked={s.candle.thinBars} onChange={(v) => store.patch({ candle: { thinBars: v } })} />
        </div>
      </div>
      <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-bgd-muted">Renkler (etkin temaya yazılır)</h4>
      {CANDLE_KEYS.map((k) => <ColorRow key={k} field={k} />)}
      <Note>Hollow Candles: yükselen mum içi boş, kenarlık/fitil renginde çizilir. Heikin Ashi, Bar, Line ve Area grafik türünden seçilir. Hazır temada renk değiştirirseniz otomatik özel bir tema kopyası oluşur.</Note>
    </div>
  )
}

export function PriceScaleTab() {
  const { settings: s, store } = useSettings()
  return (
    <div>
      <H>Fiyat skalası</H>
      <label className={lbl}><span className="text-bgd-text">Ölçek türü</span>
        <select aria-label="Ölçek türü" className={sel} value={s.priceScale.mode} onChange={(e) => store.patch({ priceScale: { mode: e.target.value as ScaleMode } })}>
          <option value="normal">Normal</option><option value="log">Logaritmik</option><option value="percent">Yüzde</option></select></label>
      <Check label="Skalayı ters çevir" checked={s.priceScale.invert} onChange={(v) => store.patch({ priceScale: { invert: v } })} />
      <Note>Logaritmik ölçek yalnızca pozitif fiyatlarla anlamlıdır. Yüzde modu, görünür aralığın ilk değerine göre değişimi gösterir.</Note>
    </div>
  )
}

export function TimeScaleTab() {
  const { settings: s, store } = useSettings()
  return (
    <div>
      <H>Zaman skalası</H>
      <Check label="Saat bilgisini göster (1H–12H)" checked={s.timeScale.showTime} onChange={(v) => store.patch({ timeScale: { showTime: v } })} />
      <label className={lbl}><span className="text-bgd-text">Sağ boşluk (mum sayısı)</span>
        <input type="number" min={0} max={50} aria-label="Sağ boşluk" value={s.timeScale.rightOffset} onChange={(e) => store.patch({ timeScale: { rightOffset: Number(e.target.value) } })} className={`${sel} w-16 text-right`} /></label>
      <Note>Eksendeki saatler Saat Dilimi sekmesindeki seçime göre gösterilir; zaman dilimi (1H, 4H, 1D…) seçiminden bağımsızdır.</Note>
    </div>
  )
}

export function BidAskTab({ exchangeLabel }: { exchangeLabel: string }) {
  const { settings: s, store } = useSettings()
  const b = s.bidAsk
  return (
    <div>
      <H>Bid / Ask çizgileri</H>
      <Check label="Bid çizgisini göster" checked={b.showBid} onChange={(v) => store.patch({ bidAsk: { showBid: v } })} />
      <Check label="Ask çizgisini göster" checked={b.showAsk} onChange={(v) => store.patch({ bidAsk: { showAsk: v } })} />
      <ColorRow field="bid" /><ColorRow field="ask" />
      <label className={lbl}><span className="text-bgd-text">Çizgi kalınlığı</span>
        <select aria-label="Çizgi kalınlığı" className={sel} value={b.width} onChange={(e) => store.patch({ bidAsk: { width: Number(e.target.value) } })}>{[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}</select></label>
      <label className={lbl}><span className="text-bgd-text">Çizgi stili</span>
        <select aria-label="Çizgi stili" className={sel} value={b.style} onChange={(e) => store.patch({ bidAsk: { style: e.target.value as LineKind } })}>
          <option value="solid">Düz</option><option value="dashed">Kesikli</option><option value="dotted">Noktalı</option></select></label>
      <Check label="Fiyat skalasında etiket göster" checked={b.labels} onChange={(v) => store.patch({ bidAsk: { labels: v } })} />
      <Note>{`Değerler borsanın canlı ticker akışındaki en iyi alış/satış fiyatıdır (${exchangeLabel}). Borsa bir sembol için bu değeri iletmezse çizgi çizilmez ve grafikte "Bid/Ask verisi yok" uyarısı görünür; hiçbir değer türetilmez veya uydurulmaz.`}</Note>
    </div>
  )
}

export function TimezoneTab() {
  const { settings: s, store } = useSettings()
  const now = Date.now()
  return (
    <div>
      <H>Saat dilimi</H>
      <div role="radiogroup" aria-label="Saat dilimi">
        {TIMEZONES.map((z) => (
          <label key={z.id} className={`${lbl} cursor-pointer rounded px-2 ${s.timezone === z.id ? 'bg-bgd-raised' : 'hover:bg-bgd-raised'}`}>
            <span className="flex items-center gap-2"><input type="radio" name="tz" checked={s.timezone === z.id} onChange={() => store.patch({ timezone: z.id as TzId })} className="accent-[rgb(var(--bgd-accent))]" /><span className="text-bgd-text">{z.label}</span><span className="text-bgd-muted">{z.id}</span></span>
            <span className="font-mono text-[12px] text-bgd-muted">{formatDateTime(now, z.id).slice(5, 16)} · {offsetLabel(now, z.id)}</span>
          </label>))}
      </div>
      <Note>Veri her yerde UTC olarak saklanır; saat dilimi yalnızca görüntülemeyi etkiler (zaman ekseni, crosshair, alarm/bildirim/günlük zamanları). Yaz/kış saati geçişleri sistem saat dilimi veritabanıyla otomatik yönetilir. 1D/1W/1A mumları UTC 00:00'da açıldığından bu zaman dilimlerinde tarih etiketleri UTC gününe göre gösterilir.</Note>
    </div>
  )
}

export function TemplatesTab({ chartType, onApplyType }: { chartType: ChartType; onApplyType: (t: ChartType) => void }) {
  const { templates, store: ts } = useChartTemplates()
  const { settings, store } = useSettings()
  const { colors, store: theme } = useTheme()
  const [name, setName] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const save = () => {
    try {
      const { timezone: _tz, ...rest } = settings
      void _tz
      const cc = Object.fromEntries(CANDLE_KEYS.map((k) => [k, colors[k]])) as never
      ts.save(name, { chartType, candleColors: cc, settings: rest }); setName(''); setErr(null)
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
  }
  return (
    <div>
      <H>Grafik şablonları</H>
      <div className="flex gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Şablon adı" maxLength={40} aria-label="Şablon adı" className="h-7 flex-1 rounded border border-bgd-border bg-bgd-raised px-2 text-bgd-text outline-none focus:border-bgd-accent" />
        <button onClick={save} disabled={!name.trim()} className="h-7 rounded border border-bgd-border px-3 text-bgd-text hover:border-bgd-accent disabled:opacity-40">Mevcut grafiği kaydet</button>
      </div>
      {err && <p role="alert" className="mt-1 text-bgd-down">{err}</p>}
      <ul className="mt-3 divide-y divide-bgd-border rounded border border-bgd-border" data-testid="chart-templates">
        {templates.length === 0 && <li className="px-3 py-4 text-center text-bgd-muted">Kayıtlı şablon yok</li>}
        {templates.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-2 px-3 py-2">
            <div><div className="font-medium text-bgd-text">{t.name}</div><div className="text-[11px] text-bgd-muted">{t.chartType} · {Object.values(t.candleColors).slice(0, 1)[0]}…</div></div>
            <div className="flex gap-1.5">
              <button onClick={() => { onApplyType(t.chartType); theme.patchActive(t.candleColors); store.patch(t.settings) }} className="rounded border border-bgd-border px-2 py-0.5 text-bgd-text hover:border-bgd-accent">Uygula</button>
              <button onClick={() => { void askText('Şablon adı', t.name).then((n) => { if (n) { try { ts.rename(t.id, n) } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } } }) }} className="rounded border border-bgd-border px-2 py-0.5 text-bgd-muted hover:text-bgd-text">Adlandır</button>
              <button aria-label={`${t.name} sil`} onClick={() => { if (window.confirm(`"${t.name}" silinsin mi?`)) ts.remove(t.id) }} className="rounded border border-bgd-border px-1.5 py-0.5 text-bgd-down hover:border-bgd-down"><Trash2 size={12} /></button>
            </div>
          </li>))}
      </ul>
      <Note>Şablon; grafik türünü, mum renklerini ve grafik ayarlarını (grid, crosshair, ölçekler, mum seçenekleri, bid/ask) saklar. Saat dilimi ve kısayollar şablona dahil değildir.</Note>
    </div>
  )
}
