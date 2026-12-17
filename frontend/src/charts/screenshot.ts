// SPDX-License-Identifier: Apache-2.0
// Grafik ekran görüntüsü: görüntü, Lightweight Charts'ın gerçek render çıktısından (takeScreenshot) alınır;
// mumlar, çizimler, göstergeler ve arka plan grafik motorunun çizdiği gibidir (yeniden oluşturulmuş temsili görsel değildir).
export type ShotFormat = 'png' | 'jpeg'
export interface ShotOptions {
  format: ShotFormat
  /** JPEG kalitesi 0.5–1 */
  quality: number
  /** Çıktı ölçeği (1 = ekran çözünürlüğü, 0.5 = yarı) */
  scale: number
  /** Sembol/zaman dilimi/borsa/UTC zaman şeridini ekle */
  info: boolean
}
export const DEFAULT_SHOT: ShotOptions = { format: 'png', quality: 0.92, scale: 1, info: true }
export const SHOT_KEY = 'bgd.screenshot.v1'
export const SCALES = [1, 0.75, 0.5] as const

export function sanitizeShot(raw: unknown): ShotOptions {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<ShotOptions>
  const q = typeof r.quality === 'number' && Number.isFinite(r.quality) ? Math.min(1, Math.max(0.5, r.quality)) : DEFAULT_SHOT.quality
  return {
    format: r.format === 'jpeg' ? 'jpeg' : 'png',
    quality: q,
    scale: (SCALES as readonly number[]).includes(r.scale as number) ? (r.scale as number) : 1,
    info: typeof r.info === 'boolean' ? r.info : true,
  }
}

const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 40) || 'CHART'
/** BGD_EURUSD_1H_2026-12-12.png (tarih UTC). */
export function shotFileName(symbol: string, timeframe: string, now: Date, format: ShotFormat): string {
  return `BGD_${safe(symbol)}_${safe(timeframe)}_${now.toISOString().slice(0, 10)}.${format === 'jpeg' ? 'jpg' : 'png'}`
}

export function infoText(exchange: string, symbol: string, timeframe: string, now: Date): { left: string; right: string } {
  return { left: `${exchange} · ${symbol} · ${timeframe}`, right: `${now.toISOString().slice(0, 16).replace('T', ' ')} UTC · CRYVEX TERMINAL` }
}

/** Bilgi şeridi yüksekliği (tuval pikseli; ekran ölçeğiyle büyür). */
export const barHeight = (info: boolean): number => (info ? Math.round(26 * (window.devicePixelRatio || 1)) : 0)

/** Grafik tuvalini ölçekler ve (istenirse) üstüne bilgi şeridi ekler. Şerit grafiğin üzerine değil, ÜSTÜNE eklenir (mumları örtmez). */
export function compose(src: HTMLCanvasElement, opts: ShotOptions, info: { left: string; right: string }): HTMLCanvasElement {
  const bar = barHeight(opts.info)
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(src.width * opts.scale))
  out.height = Math.max(1, Math.round((src.height + bar) * opts.scale))
  const g = out.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  g.scale(opts.scale, opts.scale)
  const probe = src.getContext('2d')?.getImageData(0, 0, 1, 1).data
  const bg = probe ? `rgb(${probe[0]},${probe[1]},${probe[2]})` : '#131722'
  const lum = probe ? (0.299 * probe[0] + 0.587 * probe[1] + 0.114 * probe[2]) : 0
  if (bar) {
    g.fillStyle = bg; g.fillRect(0, 0, src.width, bar)
    g.fillStyle = lum > 140 ? '#131722' : '#d1d4dc'
    g.font = `${Math.round(bar * 0.5)}px system-ui, sans-serif`; g.textBaseline = 'middle'
    g.textAlign = 'left'; g.fillText(info.left, Math.round(bar * 0.4), bar / 2)
    g.textAlign = 'right'; g.globalAlpha = 0.7; g.fillText(info.right, src.width - Math.round(bar * 0.4), bar / 2); g.globalAlpha = 1
  }
  g.drawImage(src, 0, bar)
  return out
}

export function toBlob(c: HTMLCanvasElement, format: ShotFormat, quality: number): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Görüntü oluşturulamadı'))), format === 'jpeg' ? 'image/jpeg' : 'image/png', format === 'jpeg' ? quality : undefined))
}

type SavePicker = (o: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<{ createWritable(): Promise<{ write(b: Blob): Promise<void>; close(): Promise<void> }> }>

/** Dosya kaydetme penceresi (destekleniyorsa); yoksa tarayıcı indirmesi. 'cancelled': kullanıcı pencereyi kapattı. */
export async function saveBlob(blob: Blob, name: string, format: ShotFormat): Promise<'saved' | 'downloaded' | 'cancelled'> {
  const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker
  if (picker) {
    try {
      const h = await picker({ suggestedName: name, types: [{ description: format === 'jpeg' ? 'JPEG görüntü' : 'PNG görüntü', accept: { [format === 'jpeg' ? 'image/jpeg' : 'image/png']: [format === 'jpeg' ? '.jpg' : '.png'] } }] })
      const w = await h.createWritable(); await w.write(blob); await w.close()
      return 'saved'
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled'
      // desteklenmeyen/engellenen ortamda indirme yoluna düşülür
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = name
  document.body.appendChild(a); a.click(); a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return 'downloaded'
}
