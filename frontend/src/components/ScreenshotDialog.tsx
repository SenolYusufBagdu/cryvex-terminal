// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useRef, useState } from 'react'
import { DEFAULT_SHOT, barHeight, SCALES, SHOT_KEY, compose, infoText, sanitizeShot, saveBlob, shotFileName, toBlob, type ShotOptions } from '../charts/screenshot.ts'

interface Props {
  open: boolean
  onClose: () => void
  /** Grafik motorunun gerçek render çıktısı; grafik yoksa null. */
  capture: () => HTMLCanvasElement | null
  exchange: string
  symbol: string
  timeframe: string
}

function load(): ShotOptions {
  try { return sanitizeShot(JSON.parse(localStorage.getItem(SHOT_KEY) ?? 'null')) } catch { return DEFAULT_SHOT }
}

export function ScreenshotDialog({ open, onClose, capture, exchange, symbol, timeframe }: Props) {
  const [o, setO] = useState<ShotOptions>(DEFAULT_SHOT)
  const [src, setSrc] = useState<HTMLCanvasElement | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const closeRef = useRef(onClose); closeRef.current = onClose
  const capRef = useRef(capture); capRef.current = capture

  const snap = useCallback(() => {
    try { const c = capRef.current(); setSrc(c); setMsg(c ? null : { ok: false, text: 'Grafik henüz hazır değil; görüntü alınamadı.' }) }
    catch (e) { setSrc(null); setMsg({ ok: false, text: `Görüntü alınamadı: ${e instanceof Error ? e.message : String(e)}` }) }
  }, [])
  useEffect(() => { if (open) { setO(load()); snap() } }, [open, snap])
  useEffect(() => {
    if (!open) return
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open])
  const build = useCallback((now = new Date()) => (src ? compose(src, o, infoText(exchange, symbol, timeframe, now)) : null), [src, o, exchange, symbol, timeframe])
  useEffect(() => {
    if (!open || !src) { setPreview(null); return }
    try { setPreview(build()?.toDataURL('image/png') ?? null) } catch { setPreview(null) }
  }, [open, src, build])
  if (!open) return null
  const upd = (p: Partial<ShotOptions>) => { const n = sanitizeShot({ ...o, ...p }); setO(n); try { localStorage.setItem(SHOT_KEY, JSON.stringify(n)) } catch { /* tercih kaydedilemedi */ } }
  const save = async () => {
    try {
      const now = new Date(); const c = build(now); if (!c) return
      const blob = await toBlob(c, o.format, o.quality)
      const r = await saveBlob(blob, shotFileName(symbol, timeframe, now, o.format), o.format)
      setMsg(r === 'cancelled' ? { ok: false, text: 'Kaydetme iptal edildi.' } : { ok: true, text: r === 'saved' ? 'Görüntü kaydedildi.' : 'Görüntü indirildi (tarayıcı indirme klasörüne).' })
    } catch (e) { setMsg({ ok: false, text: `Kaydedilemedi: ${e instanceof Error ? e.message : String(e)}` }) }
  }
  const copy = async () => {
    try {
      const c = build(); if (!c) return
      const blob = await toBlob(c, 'png', 1)
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      setMsg({ ok: true, text: 'Görüntü panoya kopyalandı.' })
    } catch (e) { setMsg({ ok: false, text: `Panoya kopyalanamadı: ${e instanceof Error ? e.message : String(e)}` }) }
  }
  const dim = src ? `${Math.round(src.width * o.scale)} × ${Math.round((src.height + barHeight(o.info)) * o.scale)} px` : '—'
  const btn = 'h-7 rounded border border-bgd-border px-2.5 text-[11px] text-bgd-text hover:border-bgd-accent disabled:opacity-50'
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 py-10" onMouseDown={onClose}>
      <div role="dialog" aria-label="Ekran görüntüsü" className="w-[640px] max-w-[95vw] rounded border border-bgd-border bg-bgd-panel text-xs text-bgd-text shadow-xl" onMouseDown={(e) => e.stopPropagation()}>
        <div className="border-b border-bgd-border px-4 py-2.5 text-sm font-semibold">Grafik ekran görüntüsü</div>
        <div className="space-y-3 p-4">
          <div className="flex h-[220px] items-center justify-center overflow-hidden rounded border border-bgd-border bg-bgd-chart">
            {preview ? <img src={preview} alt="Önizleme" data-testid="shot-preview" className="max-h-full max-w-full object-contain" /> : <span className="text-bgd-muted">Önizleme yok</span>}
          </div>
          <p className="text-bgd-muted">Görüntü, grafik motorunun o anki gerçek çıktısıdır (mumlar, çizimler, göstergeler, arka plan). Sağ/sol paneller ve üstteki OHLC/gösterge yazıları dahil değildir. Çıktı boyutu: <span data-testid="shot-dim">{dim}</span></p>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex items-center gap-2">Biçim
              <select aria-label="Biçim" value={o.format} onChange={(e) => upd({ format: e.target.value as ShotOptions['format'] })} className="h-7 rounded border border-bgd-border bg-bgd-raised px-1">
                <option value="png">PNG</option><option value="jpeg">JPEG</option>
              </select></label>
            <label className="flex items-center gap-2">Boyut
              <select aria-label="Boyut" value={o.scale} onChange={(e) => upd({ scale: Number(e.target.value) })} className="h-7 rounded border border-bgd-border bg-bgd-raised px-1">
                {SCALES.map((s) => <option key={s} value={s}>%{s * 100}{s === 1 ? ' (ekran çözünürlüğü)' : ''}</option>)}
              </select></label>
            <label className="flex items-center gap-2">JPEG kalitesi
              <input type="range" aria-label="JPEG kalitesi" min={50} max={100} value={Math.round(o.quality * 100)} disabled={o.format !== 'jpeg'} onChange={(e) => upd({ quality: Number(e.target.value) / 100 })} />
              <span>{Math.round(o.quality * 100)}</span></label>
            <label className="flex items-center gap-1.5"><input type="checkbox" aria-label="Bilgi şeridi" checked={o.info} onChange={(e) => upd({ info: e.target.checked })} /> Sembol / zaman dilimi şeridi ekle</label>
          </div>
          {msg && <div role="status" data-testid="shot-msg" className={msg.ok ? 'text-emerald-400' : 'text-bgd-warn'}>{msg.text}</div>}
        </div>
        <div className="flex justify-end gap-2 border-t border-bgd-border px-4 py-2.5">
          <button className={btn} onClick={snap}>Yeniden çek</button>
          <button className={btn} onClick={() => void copy()} disabled={!src}>Panoya kopyala</button>
          <button className={`${btn} border-bgd-accent`} onClick={() => void save()} disabled={!src}>Kaydet…</button>
          <button className={btn} onClick={onClose}>Kapat</button>
        </div>
      </div>
    </div>
  )
}
