// SPDX-License-Identifier: Apache-2.0
// Tasarım tokenları ve hazır temalar. Tek doğruluk kaynağı: renkler yalnızca burada tanımlanır,
// uygulama (Tailwind), grafik (Lightweight Charts) ve çizim katmanı bunları kullanır.

export interface ThemeColors {
  appBg: string
  chartBg: string
  /** Grafik üstündeki yazılar (başlık, OHLC, geri sayım); açık grafik zemininde okunur kalsın diye ayrı */
  chartText: string
  chartMuted: string
  /** Grafik üstü kontrol düğmelerinin zemini */
  chartCtl: string
  panelBg: string
  panelBg2: string
  menuBg: string
  border: string
  text: string
  /** Vurgulu metin: sembol adı, fiyat, başlık, değerler (ana metinden ayrı hiyerarşi) */
  textStrong: string
  textMuted: string
  accent: string
  up: string
  down: string
  warn: string
  selection: string
  crosshair: string
  grid: string
  // mum (varsayılan: yükseliş/düşüş rengi)
  bullBody: string
  bullWick: string
  bullBorder: string
  bearBody: string
  bearWick: string
  bearBorder: string
  // Bid / Ask çizgileri ve yeni çizim nesneleri için varsayılan renk
  bid: string
  ask: string
  drawing: string
}

export type ThemeColorKey = keyof ThemeColors

/** Arayüzde gösterilecek etiketler ve gruplama (tema düzenleyicisi bunlardan üretilir). */
export const COLOR_FIELDS: { key: ThemeColorKey; label: string; group: 'Uygulama' | 'Grafik' | 'Mum' | 'Diğer' }[] = [
  { key: 'appBg', label: 'Ana uygulama arka planı', group: 'Uygulama' },
  { key: 'panelBg', label: 'Panel arka planı', group: 'Uygulama' },
  { key: 'panelBg2', label: 'İkinci panel / girdi arka planı', group: 'Uygulama' },
  { key: 'menuBg', label: 'Menü arka planı', group: 'Uygulama' },
  { key: 'border', label: 'Kenarlık', group: 'Uygulama' },
  { key: 'text', label: 'Ana metin', group: 'Uygulama' },
  { key: 'textStrong', label: 'Vurgulu metin (sembol, fiyat, başlık)', group: 'Uygulama' },
  { key: 'textMuted', label: 'İkincil metin', group: 'Uygulama' },
  { key: 'accent', label: 'Vurgu', group: 'Uygulama' },
  { key: 'warn', label: 'Uyarı', group: 'Uygulama' },
  { key: 'chartBg', label: 'Grafik arka planı', group: 'Grafik' },
  { key: 'chartText', label: 'Grafik üstü yazı', group: 'Grafik' },
  { key: 'chartMuted', label: 'Grafik üstü ikincil yazı', group: 'Grafik' },
  { key: 'chartCtl', label: 'Grafik üstü düğme zemini', group: 'Grafik' },
  { key: 'grid', label: 'Grid çizgileri', group: 'Grafik' },
  { key: 'crosshair', label: 'Crosshair', group: 'Grafik' },
  { key: 'selection', label: 'Seçili nesne', group: 'Grafik' },
  { key: 'up', label: 'Yükseliş', group: 'Grafik' },
  { key: 'down', label: 'Düşüş', group: 'Grafik' },
  { key: 'bullBody', label: 'Yükseliş mumu gövdesi', group: 'Mum' },
  { key: 'bullWick', label: 'Yükseliş mumu fitili', group: 'Mum' },
  { key: 'bullBorder', label: 'Yükseliş mumu kenarlığı', group: 'Mum' },
  { key: 'bearBody', label: 'Düşüş mumu gövdesi', group: 'Mum' },
  { key: 'bearWick', label: 'Düşüş mumu fitili', group: 'Mum' },
  { key: 'bearBorder', label: 'Düşüş mumu kenarlığı', group: 'Mum' },
  { key: 'bid', label: 'Bid çizgisi', group: 'Diğer' },
  { key: 'ask', label: 'Ask çizgisi', group: 'Diğer' },
  { key: 'drawing', label: 'Yeni çizim nesneleri', group: 'Diğer' },
]

export interface ThemeDef {
  id: string
  name: string
  /** Hazır (silinemez/değiştirilemez) tema mı */
  builtin: boolean
  /** Açık/koyu: tarayıcı kontrolleri (kaydırma çubuğu, tarih seçici) için */
  mode: 'dark' | 'light'
  colors: ThemeColors
}

function candle(up: string, down: string) {
  return { bullBody: up, bullWick: up, bullBorder: up, bearBody: down, bearWick: down, bearBorder: down }
}

export const PRESETS: ThemeDef[] = [
  {
    id: 'bgd-dark', name: 'CRYVEX Dark', builtin: true, mode: 'dark',
    colors: { appBg: '#0B1018', chartBg: '#131722', chartText: '#E6E9F0', chartMuted: '#9AA3B5', chartCtl: '#1B2230', panelBg: '#111923', panelBg2: '#182332', menuBg: '#162030', border: '#263241',
      text: '#D1D4DC', textStrong: '#F3F6FB', textMuted: '#8D9CAE', accent: '#12B8C4', up: '#16B8A5', down: '#F05260', warn: '#E3B341',
      selection: '#4C9AFF', crosshair: '#5B6B80', grid: '#1C2635', ...candle('#16B8A5', '#F05260'), bid: '#4C9AFF', ask: '#F05260', drawing: '#4C9AFF' },
  },
  {
    id: 'bgd-light', name: 'CRYVEX Light', builtin: true, mode: 'light',
    colors: { appBg: '#EEF1F5', chartBg: '#FFFFFF', chartText: '#1E2633', chartMuted: '#5B6678', chartCtl: '#FFFFFF', panelBg: '#F7F9FB', panelBg2: '#E8EDF3', menuBg: '#FFFFFF', border: '#D3DAE3',
      text: '#1E2633', textStrong: '#0B1220', textMuted: '#5F6B7A', accent: '#0A96A3', up: '#0E9F8E', down: '#D6404F', warn: '#B7791F',
      selection: '#2F6FED', crosshair: '#8A94A3', grid: '#E8ECF1', ...candle('#0E9F8E', '#D6404F'), bid: '#2F6FED', ask: '#D6404F', drawing: '#2F6FED' },
  },
  {
    id: 'midnight', name: 'Midnight', builtin: true, mode: 'dark',
    colors: { appBg: '#060A14', chartBg: '#0A1020', chartText: '#E6E9F0', chartMuted: '#9AA3B5', chartCtl: '#1B2230', panelBg: '#0C1424', panelBg2: '#131D33', menuBg: '#101A2E', border: '#1E2B45',
      text: '#CBD5E8', textStrong: '#F1F4FF', textMuted: '#7C8CAB', accent: '#7C6CFF', up: '#2DD4A7', down: '#FF5C7A', warn: '#E3B341',
      selection: '#9A8CFF', crosshair: '#54648A', grid: '#131C30', ...candle('#2DD4A7', '#FF5C7A'), bid: '#7C6CFF', ask: '#FF5C7A', drawing: '#9A8CFF' },
  },
  {
    id: 'graphite', name: 'Graphite', builtin: true, mode: 'dark',
    colors: { appBg: '#141414', chartBg: '#1B1B1D', chartText: '#E6E9F0', chartMuted: '#9AA3B5', chartCtl: '#1B2230', panelBg: '#1E1E21', panelBg2: '#28282C', menuBg: '#242427', border: '#38383D',
      text: '#DADADD', textStrong: '#FAFAFB', textMuted: '#9A9AA2', accent: '#F0A63A', up: '#4CB782', down: '#E5534B', warn: '#E3B341',
      selection: '#F0A63A', crosshair: '#6B6B73', grid: '#26262A', ...candle('#4CB782', '#E5534B'), bid: '#F0A63A', ask: '#E5534B', drawing: '#F0A63A' },
  },
]

export const DEFAULT_THEME_ID = 'bgd-dark'

const HEX = /^#[0-9a-fA-F]{6}$/

export function isHex(v: unknown): v is string {
  return typeof v === 'string' && HEX.test(v)
}

/** Eksik/bozuk alanları tabandan doldurur (eski kayıtlar ve elle bozulmuş veri sessizce yanlış renk üretmesin). */
export function normalizeColors(input: Partial<Record<string, unknown>> | undefined, base: ThemeColors): ThemeColors {
  const out = { ...base }
  for (const k of Object.keys(base) as ThemeColorKey[]) {
    const v = input?.[k]
    if (isHex(v)) out[k] = v.toUpperCase()
  }
  // Grafik üstü renkler kayıtlı eski temalarda yok: grafik zemininin parlaklığından türet (açık zeminde beyaz yazı görünmez kalmasın)
  const light = luminance(out.chartBg) > 150
  if (!isHex(input?.chartText)) out.chartText = light ? '#1E2633' : '#E6E9F0'
  if (!isHex(input?.chartMuted)) out.chartMuted = light ? '#5B6678' : '#9AA3B5'
  if (!isHex(input?.chartCtl)) out.chartCtl = light ? '#FFFFFF' : '#1B2230'
  return out
}

function luminance(hex: string): number { const [r, g, b] = hexToRgb(hex); return r * 0.299 + g * 0.587 + b * 0.114 }

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Tailwind'in `rgb(var(--x) / <alpha>)` biçimi için "r g b". */
export function rgbTriplet(hex: string): string {
  return hexToRgb(hex).join(' ')
}

/** Tema renk anahtarı -> CSS değişkeni adı (tailwind.config.js ile aynı). */
export const CSS_VARS: Record<ThemeColorKey, string> = {
  appBg: '--bgd-bg', chartBg: '--bgd-chart', chartText: '--bgd-chart-text', chartMuted: '--bgd-chart-muted', chartCtl: '--bgd-chart-ctl', panelBg: '--bgd-panel', panelBg2: '--bgd-raised', menuBg: '--bgd-menu',
  border: '--bgd-border', text: '--bgd-text', textStrong: '--bgd-strong', textMuted: '--bgd-muted', accent: '--bgd-accent', up: '--bgd-up', down: '--bgd-down',
  warn: '--bgd-warn', selection: '--bgd-select', crosshair: '--bgd-cross', grid: '--bgd-grid',
  bullBody: '--bgd-bull-body', bullWick: '--bgd-bull-wick', bullBorder: '--bgd-bull-border',
  bearBody: '--bgd-bear-body', bearWick: '--bgd-bear-wick', bearBorder: '--bgd-bear-border',
  bid: '--bgd-bid', ask: '--bgd-ask', drawing: '--bgd-drawing',
}

export function toCssVars(c: ThemeColors): Record<string, string> {
  const out: Record<string, string> = {}
  for (const k of Object.keys(CSS_VARS) as ThemeColorKey[]) out[CSS_VARS[k]] = rgbTriplet(c[k])
  return out
}

/** Hex rengi alfa ile rgba() metnine çevirir (canvas/LWC için). */
export function withAlpha(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r},${g},${b},${a})`
}

/** Mum renkleri alt kümesi (grafik şablonlarında saklanır) */
export const CANDLE_KEYS = ['bullBody', 'bullWick', 'bullBorder', 'bearBody', 'bearWick', 'bearBorder'] as const
export type CandleColors = Record<(typeof CANDLE_KEYS)[number], string>
